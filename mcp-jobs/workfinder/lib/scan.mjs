// 采集编排：接收任务参数，逐城市逐关键词跑，每轮落盘，支持断点续跑
import fs from 'node:fs';
import path from 'node:path';
import { callTool, sourceOf, DATA_DIR } from './mcp.mjs';
import { load, save, upsertJobs, matchKey } from './store.mjs';

const STATE_PATH = path.join(DATA_DIR, 'scan-state.json');

function readState() {
  try {
    return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
  } catch {
    return null;
  }
}

function writeState(state) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(STATE_PATH, JSON.stringify(state, null, 1), 'utf8');
}

// 薪资字符串转下限数字：12-15K / 12-18万 / 面议
export function parseSalaryMin(text) {
  const s = String(text || '');
  const m = s.match(/(\d+(?:\.\d+)?)\s*[-~]\s*(\d+(?:\.\d+)?)/);
  if (!m) {
    const one = s.match(/(\d+(?:\.\d+)?)\s*(K|k|千|万)/);
    if (!one) return 0;
    const v = parseFloat(one[1]);
    return Math.round(/万/.test(one[2]) ? v * 10 * 1000 : v * 1000);
  }
  const low = parseFloat(m[1]);
  const isWan = /万/.test(s);
  return Math.round(isWan ? low * 10 * 1000 : low * 1000);
}

function toRecord(job, ctx) {
  const url = job.jobDetail || '';
  return {
    url,
    title: job.title ?? '',
    company: job.company ?? '',
    salary: job.salary ?? '',
    salaryMin: parseSalaryMin(job.salary),
    address: job.address ?? '',
    city: ctx.city,
    keyword: ctx.keyword,
    track: ctx.track ?? '',
    source: sourceOf(url),
    cityVerified: job.cityVerified === true,
    raw: job
  };
}

export function makeSignature(cities, keywords) {
  return JSON.stringify({
    cities: [...cities].sort(),
    keywords: keywords.map(k => k.kw).sort()
  });
}

export async function runScan({ cities, keywords, maxPages = 1, delayMs = 2500, resume = true, onEvent = () => {} }) {
  if (!cities?.length || !keywords?.length) throw new Error('cities 与 keywords 不能为空');

  const signature = makeSignature(cities, keywords);
  const prev = readState();
  let state;
  if (resume && prev && prev.signature === signature && !prev.finished) {
    state = prev;
    onEvent({ type: 'resume', done: state.done.length, total: state.total });
  } else {
    state = {
      runId: new Date().toISOString().replace(/[:.]/g, '-'),
      signature,
      cities,
      keywords: keywords.map(k => k.kw),
      total: cities.length * keywords.length,
      done: [],
      finished: false,
      startedAt: new Date().toISOString()
    };
    writeState(state);
  }

  const db = load();
  const startedAll = Date.now();
  let roundAdded = 0;

  for (const city of cities) {
    for (const { kw, track } of keywords) {
      const id = city + '|' + kw;
      if (state.done.includes(id)) continue;

      const t0 = Date.now();
      let hits = 0, added = 0, error = null;
      try {
        const res = await callTool('mcp_search_job', { keyword: kw, city, maxPages }, 240000);
        const jobs = Array.isArray(res.jobs) ? res.jobs : [];
        hits = jobs.length;
        const records = jobs.map(j => toRecord(j, { city, keyword: kw, track })).filter(r => r.url);
        const r = upsertJobs(db, records);
        added = r.added;
        roundAdded += added;
        state.done.push(id);
        state.lastRoundAt = new Date().toISOString();
        writeState(state);
        save(db);
      } catch (e) {
        error = e.message;
        // 失败不标记完成，便于下一轮重试
      }

      onEvent({
        type: 'round',
        city, keyword: kw,
        hits, added, error,
        total: db.jobs.length,
        progress: state.done.length + '/' + state.total,
        ms: Date.now() - t0
      });

      if (delayMs > 0) await new Promise(r => setTimeout(r, delayMs));
    }
  }

  state.finished = true;
  state.finishedAt = new Date().toISOString();
  writeState(state);

  db.runs = (db.runs || []).slice(-19).concat([{
    runId: state.runId,
    cities, keywords: keywords.map(k => k.kw),
    added: roundAdded,
    total: db.jobs.length,
    ms: Date.now() - startedAll,
    finishedAt: state.finishedAt
  }]);
  save(db);

  const summary = { added: roundAdded, total: db.jobs.length, rounds: state.done.length, ms: Date.now() - startedAll };
  onEvent({ type: 'done', ...summary });
  return summary;
}

// 把历史 岗位池_原始.json 导入新库，一次性迁移用
export function importLegacy(file) {
  if (!fs.existsSync(file)) throw new Error('文件不存在: ' + file);
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
  const rows = Array.isArray(raw) ? raw : raw.rows ?? [];
  const db = load();
  const incoming = rows.map(r => toRecord(r.原始 ?? r, {
    city: r.城市 ?? r.city ?? '',
    keyword: r.关键词 ?? '',
    track: r.赛道 ?? ''
  })).filter(r => r.url);
  const res = upsertJobs(db, incoming);
  save(db);
  return { ...res, total: db.jobs.length, key: matchKey };
}
