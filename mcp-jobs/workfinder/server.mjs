// 本地服务：同源提供页面与接口，页面不再依赖发布快照
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, stats } from './lib/store.mjs';
import { normalize, expBucket, daysAgo } from './lib/normalize.mjs';
import { detailOf, ensureDetail, detailStats, closeDetailBrowser } from './lib/detail-cache.mjs';
import { runScan } from './lib/scan.mjs';
import { dbPath } from './lib/store.mjs';
import { prescreenAll } from './lib/prescreen.mjs';
import { judgeBatch } from './lib/judge.mjs';
import { readResume, readAllResumes, listDocuments, addDocument, removeDocument, extractText, analyzeResume } from './lib/resume.mjs';
import { answer } from './lib/chat.mjs';
import { readHistory, appendTurn, clearHistory, historyForModel } from './lib/conversation.mjs';
import { readApps, addApp, updateApp, removeApp, stats as appStats, appsByUrl } from './lib/apps.mjs';
import { loadProfile } from './lib/profile.mjs';
import { loadConfig, saveScanPrefs } from './lib/config.mjs';
import { modelStatus, providerCatalog, setPreferred } from './lib/llm.mjs';
import { usageSummary } from './lib/usage.mjs';
import { balances } from './lib/balance.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.WF_PORT || 8787);
const PUBLIC = path.join(here, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml'
};

const scan = {
  running: false,
  startedAt: null,
  finishedAt: null,
  progress: '0/0',
  added: 0,
  log: []
};
const clients = new Set();

function broadcast(ev) {
  const payload = 'data: ' + JSON.stringify(ev) + '\n\n';
  for (const res of clients) {
    try { res.write(payload); } catch {}
  }
}

function sendJson(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body)
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 1e6) reject(new Error('请求体过大')); });
    req.on('end', () => {
      try { resolve(raw ? JSON.parse(raw) : {}); } catch (e) { reject(e); }
    });
    req.on('error', reject);
  });
}

function readRaw(req, limit = 20 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const bufs = [];
    let size = 0;
    req.on('data', c => {
      size += c.length;
      if (size > limit) { reject(new Error('文件过大，请控制在 20MB 内')); req.destroy(); return; }
      bufs.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(bufs)));
    req.on('error', reject);
  });
}

function readAnalysis() {
  const file = path.join(path.dirname(dbPath()), 'analysis.json');
  if (!fs.existsSync(file)) return { map: new Map(), meta: null };
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    return {
      map: new Map((raw.items || []).map(i => [i.url, i])),
      meta: { model: raw.model, generatedAt: raw.generatedAt, count: (raw.items || []).length }
    };
  } catch {
    return { map: new Map(), meta: null };
  }
}

function listJobs(url) {
  const db = load();
  const { map: judged, meta } = readAnalysis();
  const apps = appsByUrl();
  const p = url.searchParams;
  const cities = (p.get('cities') || '').split(',').filter(Boolean);
  const sources = (p.get('sources') || '').split(',').filter(Boolean);
  const verdicts = (p.get('verdicts') || '').split(',').filter(Boolean);
  const q = (p.get('q') || '').trim().toLowerCase();
  const minPay = Number(p.get('minPay') || 0);
  const showDups = p.get('dups') === '1';

  // 跨平台重复：mergedInto 指向保留的那条，这里反过来聚合成"其他平台也有"
  const dupMap = new Map();
  for (const j of db.jobs) {
    if (!j.mergedInto) continue;
    if (!dupMap.has(j.mergedInto)) dupMap.set(j.mergedInto, []);
    dupMap.get(j.mergedInto).push({ url: j.url, source: j.source, title: j.title });
  }

  const jobs = db.jobs
    .filter(j => showDups || !j.mergedInto)
    .map(normalize).map(j => {
    const g = judged.get(j.url);
    const app = apps.get(j.url);
    const d = detailOf(j.url);
    const staleDays = daysAgo(j.lastSeen);
    return {
      ...j,
      expBucket: expBucket(j.exp),
      verdict: g?.verdict || '',
      verdictScore: g?.score ?? null,
      reasons: g?.reasons || [],
      gaps: g?.gaps || [],
      note: g?.note || '',
      appId: app?.id || '',
      appStatus: app?.status || '',
      appNote: app?.note || '',
      hasDetail: Boolean(d && d.text),
      detailStatus: d?.status || '',
      detailLen: d?.text ? d.text.length : 0,
      ageDays: daysAgo(j.firstSeen),
      staleDays,
      stale: staleDays != null && staleDays >= 21,
      alts: dupMap.get(j.url) || []
    };
  }).filter(j => {
    if (cities.length && !cities.includes(j.city)) return false;
    if (sources.length && !sources.includes(j.source)) return false;
    if (verdicts.length && !verdicts.includes(j.verdict || '未判')) return false;
    if (minPay && j.salaryMin < minPay) return false;
    if (q) {
      const hay = (j.title + ' ' + j.company + ' ' + j.address + ' ' + j.tags.join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return { total: db.jobs.length, count: jobs.length, updatedAt: db.updatedAt, analysis: meta, jobs };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || '127.0.0.1'));
  const pathname = decodeURIComponent(url.pathname);

  try {
    if (pathname === '/api/jobs' && req.method === 'GET') {
      return sendJson(res, 200, listJobs(url));
    }

    // 岗位正文：先查缓存，POST 才去抓
    if (pathname === '/api/detail' && req.method === 'GET') {
      const u = url.searchParams.get('url') || '';
      const rec = detailOf(u);
      return sendJson(res, 200, {
        ok: true,
        url: u,
        hasText: Boolean(rec && rec.text),
        status: rec?.status || '',
        len: rec?.text ? rec.text.length : 0,
        text: rec?.text || ''
      });
    }

    if (pathname === '/api/detail' && req.method === 'POST') {
      const body = await readBody(req);
      const u = String(body.url || '').trim();
      if (!u) return sendJson(res, 400, { ok: false, error: '缺少 url' });
      const db = load();
      const job = db.jobs.find(j => j.url === u) || { url: u };
      try {
        const rec = await ensureDetail(job, { force: Boolean(body.force) });
        return sendJson(res, 200, {
          ok: Boolean(rec && rec.text),
          url: u,
          status: rec?.status || '',
          len: rec?.text ? rec.text.length : 0,
          text: rec?.text || '',
          error: rec?.text ? undefined : '这次没取到正文（可能要滑块验证/登录，或平台改版）'
        });
      } catch (e) {
        return sendJson(res, 200, { ok: false, url: u, error: e.message });
      }
    }

    if (pathname === '/api/detail-stats' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, ...detailStats() });
    }

    if (pathname === '/api/stats' && req.method === 'GET') {
      return sendJson(res, 200, { ...stats(load()), scan, db: dbPath() });
    }

    if (pathname === '/api/model' && req.method === 'GET') {
      const st = modelStatus();
      const usage = usageSummary();
      const catalog = providerCatalog();
      let bal = {};
      try { bal = await balances(); } catch {}
      const used = new Set(st.providers.map(p => p.name));
      const providers = catalog.map(c => {
        const live = st.providers.find(p => p.name === c.name);
        return {
          ...c,
          ready: used.has(c.name),
          cooling: live ? live.cooling : false,
          error: live ? live.error : '',
          usage: { today: usage.today[c.name] || null, total: usage.total[c.name] || null },
          balance: bal[c.name] ?? null
        };
      });
      // 面板上的"使用中"：手动选过的优先，没选过就看最近一次实际成功的，都没有才按顺序第一个
      const names = st.providers.map(p => p.name);
      const active = names.includes(st.preferred)
        ? st.preferred
        : (st.lastUsed && st.lastUsed.provider && names.includes(st.lastUsed.provider) ? st.lastUsed.provider : (names[0] || ''));
      return sendJson(res, 200, {
        ok: true,
        order: st.order,
        preferred: st.preferred,
        active,
        lastUsed: st.lastUsed,
        day: usage.day,
        providers
      });
    }

    if (pathname === '/api/model' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const preferred = setPreferred(body.provider || '');
        return sendJson(res, 200, { ok: true, preferred });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message, hint: '把对应 key 写进 mcp-jobs/.env 后重启服务' });
      }
    }

    if (pathname === '/api/resume' && req.method === 'GET') {
      const docs = listDocuments();
      const primary = readResume();
      return sendJson(res, 200, {
        ok: true,
        documents: docs,
        resume: primary ? { file: primary.file, uploadedAt: primary.uploadedAt, chars: primary.chars, analysis: primary.analysis, model: primary.model } : null
      });
    }

    if (pathname === '/api/resume' && req.method === 'DELETE') {
      const id = url.searchParams.get('id');
      try {
        const left = removeDocument(id);
        return sendJson(res, 200, { ok: true, left, documents: listDocuments() });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    if (pathname === '/api/resume/upload' && req.method === 'POST') {
      const raw = await readRaw(req);
      let filename = 'resume';
      try { filename = decodeURIComponent(req.headers['x-filename'] || 'resume'); } catch {}
      let text;
      try {
        text = await extractText(raw, filename);
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
      if (!text || text.replace(/\s/g, '').length < 80) {
        return sendJson(res, 400, { ok: false, error: '没读到文字，可能是扫描件或图片版 PDF，请换一份文字版文件' });
      }
      const { analysis, model } = await analyzeResume(text, filename);
      const doc = addDocument({ file: filename, text, analysis, model });
      return sendJson(res, 200, {
        ok: true,
        chars: text.length,
        model,
        analysis,
        document: { id: doc.id, file: doc.file, kind: doc.kind, uploadedAt: doc.uploadedAt, chars: doc.chars, analysis, model },
        documents: listDocuments()
      });
    }

    if (pathname === '/api/chat' && req.method === 'GET') {
      const h = readHistory();
      return sendJson(res, 200, { ok: true, messages: h.messages, updatedAt: h.updatedAt });
    }

    if (pathname === '/api/chat' && req.method === 'DELETE') {
      clearHistory();
      return sendJson(res, 200, { ok: true, messages: [] });
    }

    if (pathname === '/api/chat' && req.method === 'POST') {
      const body = await readBody(req);
      const question = String(body.question || '').trim();
      if (!question) return sendJson(res, 400, { ok: false, error: '问题不能为空' });
      const db = load();
      const { map } = readAnalysis();
      const jobs = db.jobs
        .map(j => {
          const g = map.get(j.url);
          return {
            ...normalize(j),
            verdict: g?.verdict || '',
            verdictScore: g?.score ?? null,
            reasons: g?.reasons || []
          };
        })
        .sort((a, b) => (b.verdictScore ?? -1) - (a.verdictScore ?? -1));
      const strong = [...map.values()].filter(x => x.verdict === '强推').length;
      const ans = await answer({
        question,
        resumes: readAllResumes(),
        jobs,
        stats: { total: db.jobs.length, judged: map.size, strong },
        history: historyForModel(8)
      });
      appendTurn({ question, answer: ans.text, scan: ans.scan });
      return sendJson(res, 200, { ok: true, answer: ans.text, scan: ans.scan, model: ans.model, provider: ans.provider });
    }

    if (pathname === '/api/config' && req.method === 'GET') {
      const cfg = loadConfig();
      return sendJson(res, 200, {
        ok: true,
        cities: cfg.cities,
        keywords: cfg.keywords,
        minPay: cfg.minPay,
        directions: (cfg.targetDirections || []).map(d => d.tag)
      });
    }

    if (pathname === '/api/config' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const cfg = saveScanPrefs({ cities: body.cities, keywords: body.keywords });
        return sendJson(res, 200, { ok: true, cities: cfg.cities, keywords: cfg.keywords });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    if (pathname === '/api/apps' && req.method === 'GET') {
      const data = readApps();
      return sendJson(res, 200, { ok: true, items: data.items, stats: appStats(data.items), updatedAt: data.updatedAt });
    }

    if (pathname === '/api/apps' && req.method === 'POST') {
      const body = await readBody(req);
      try {
        const r = addApp(body);
        return sendJson(res, 200, { ok: true, item: r.item, duplicated: r.duplicated });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    if (pathname === '/api/apps' && req.method === 'PATCH') {
      const body = await readBody(req);
      if (!body.id) return sendJson(res, 400, { ok: false, error: '缺少 id' });
      try {
        const item = updateApp(body.id, { status: body.status, note: body.note });
        return sendJson(res, 200, { ok: true, item });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    if (pathname === '/api/apps' && req.method === 'DELETE') {
      const id = url.searchParams.get('id');
      try {
        const item = removeApp(id);
        return sendJson(res, 200, { ok: true, item });
      } catch (e) {
        return sendJson(res, 400, { ok: false, error: e.message });
      }
    }

    if (pathname === '/api/scan' && req.method === 'POST') {
      if (scan.running) return sendJson(res, 409, { ok: false, error: '已有采集任务在跑' });
      const body = await readBody(req);
      const cities = (body.cities || []).filter(Boolean);
      const keywords = (body.keywords || []).filter(Boolean);
      if (!cities.length || !keywords.length) {
        return sendJson(res, 400, { ok: false, error: 'cities 与 keywords 必填' });
      }

      scan.running = true;
      scan.startedAt = new Date().toISOString();
      scan.finishedAt = null;
      scan.added = 0;
      scan.log = [];
      scan.progress = '0/' + cities.length * keywords.length;
      broadcast({ type: 'start', cities, keywords });

      sendJson(res, 202, { ok: true, started: true });

      runScan({
        cities,
        keywords: keywords.map(kw => ({ kw, track: '' })),
        maxPages: Number(body.maxPages || 1),
        delayMs: Number(body.delayMs ?? 2500),
        onEvent: (e) => {
          if (e.type === 'round') {
            scan.progress = e.progress;
            scan.log.push(`${e.city}/${e.keyword} 命中${e.hits} 新增${e.added}${e.error ? ' 失败:' + e.error : ''}`);
            if (scan.log.length > 60) scan.log.shift();
          }
          if (e.type === 'done') {
            scan.added = e.added;
          }
          broadcast(e);
        }
      })
        .then(async (summary) => {
          // 采完自动判断新增候选，页面不用再手工跑一轮
          const limit = Number(body.judgeLimit ?? 24);
          const db = load();
          const { candidates } = prescreenAll(db.jobs);
          const judged = new Set(readAnalysis().map.keys());
          const todo = candidates.filter(c => !judged.has(c.url)).slice(0, limit);
          if (!todo.length) {
            scan.log.push('采完：没有待判断的新候选');
            broadcast({ type: 'judge', state: 'skip' });
            return;
          }
          scan.log.push(`采完：开始判断 ${todo.length} 条新候选`);
          broadcast({ type: 'judge', state: 'start', total: todo.length });
          const profile = loadProfile({ 说明: '简历文件缺失' });
          let done = 0;
          const r = await judgeBatch(profile, todo, {
            batchSize: 8,
            onProgress: (n) => {
              done = n;
              scan.log.push(`判断进度 ${done}/${todo.length}`);
              broadcast({ type: 'judge', state: 'progress', done, total: todo.length });
            }
          });
          scan.log.push(`判断完成：成功 ${r.judged.length}，失败批次 ${r.failed.length}`);
          broadcast({ type: 'judge', state: 'done', ok: r.judged.length, failed: r.failed.length });
        })
        .catch(err => {
          scan.running = false;
          scan.finishedAt = new Date().toISOString();
          scan.log.push('任务异常：' + err.message);
          broadcast({ type: 'error', message: err.message });
        })
        .finally(() => {
          scan.running = false;
          scan.finishedAt = new Date().toISOString();
          broadcast({ type: 'end' });
        });
      return;
    }

    if (pathname === '/api/scan/events' && req.method === 'GET') {
      res.writeHead(200, {
        'content-type': 'text/event-stream; charset=utf-8',
        'cache-control': 'no-cache',
        connection: 'keep-alive'
      });
      res.write('data: ' + JSON.stringify({ type: 'state', scan }) + '\n\n');
      clients.add(res);
      const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
      req.on('close', () => { clearInterval(ping); clients.delete(res); });
      return;
    }

    // 静态文件
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const file = path.join(PUBLIC, rel);
    if (!file.startsWith(PUBLIC)) return sendJson(res, 403, { error: 'forbidden' });
    if (fs.existsSync(file) && fs.statSync(file).isFile()) {
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
      return res.end(fs.readFileSync(file));
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (e) {
    sendJson(res, 500, { ok: false, error: e.message });
  }
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`WorkFinder 本地服务已启动：http://127.0.0.1:${PORT}`);
  console.log(`数据文件：${dbPath()}`);
});
