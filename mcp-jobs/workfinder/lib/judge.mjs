// 判断层编排：给一批候选打判定，合并进 analysis.json
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './mcp.mjs';
import { buildMessages, parseJudgement } from './prompt.mjs';
import { chat } from './llm.mjs';
import { detailOf, ensureDetail } from './detail-cache.mjs';

const OUT = path.join(DATA_DIR, 'analysis.json');

// 判断前把 JD 正文补上（有缓存用缓存，没缓存按需抓；抓不到就只凭字段判断）
export async function attachDetails(jobs, opts = {}) {
  const fetchMissing = opts.fetchDetail !== false && process.env.WF_DETAIL_ON_JUDGE !== '0';
  const delay = opts.detailDelay ?? 500;
  const out = [];
  for (const j of jobs) {
    let rec = detailOf(j.url);
    if (!rec && fetchMissing) {
      rec = await ensureDetail(j).catch(() => null);
      if (delay) await new Promise(r => setTimeout(r, delay));
    }
    out.push({ ...j, detailText: rec?.text || '' });
  }
  return out;
}

export function readAnalysis() {
  if (!fs.existsSync(OUT)) return { generatedAt: null, model: null, items: [] };
  try {
    return JSON.parse(fs.readFileSync(OUT, 'utf8'));
  } catch {
    return { generatedAt: null, model: null, items: [] };
  }
}

export function writeAnalysis(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(OUT, JSON.stringify(data, null, 1), 'utf8');
}

export function judgeUrls() {
  return new Set(readAnalysis().items.map(i => i.url));
}

// 返回 { judged, failed }
export async function judgeBatch(profile, batch, opts = {}) {
  const cache = readAnalysis();
  const byUrl = new Map(cache.items.map(i => [i.url, i]));
  const judged = [];
  const failed = [];
  const size = opts.batchSize ?? 8;
  const onProgress = opts.onProgress ?? (() => {});

  for (let i = 0; i < batch.length; i += size) {
    const slice = batch.slice(i, i + size);
    try {
      const withDetail = await attachDetails(slice, opts);
      const res = await chat(buildMessages(profile, withDetail), { maxTokens: 3000 });
      const arr = parseJudgement(res.content);
      for (const item of arr) {
        if (!item.url) continue;
        const src = slice.find(b => b.url === item.url);
        const rec = {
          url: item.url,
          title: src?.title ?? '',
          company: src?.company ?? '',
          salary: src?.salary ?? '',
          city: src?.city ?? '',
          source: src?.source ?? '',
          verdict: item.verdict,
          score: Number(item.score) || 0,
          reasons: item.reasons ?? [],
          gaps: item.gaps ?? [],
          note: item.note ?? '',
          model: res.model,
          at: new Date().toISOString()
        };
        byUrl.set(rec.url, rec);
        judged.push(rec);
      }
      writeAnalysis({
        generatedAt: new Date().toISOString(),
        model: res.model,
        items: [...byUrl.values()]
      });
    } catch (e) {
      failed.push({ urls: slice.map(s => s.url), error: e.message });
      if (/DEEPSEEK_API_KEY/.test(e.message)) break;
    }
    onProgress(Math.min(i + size, batch.length));
  }

  return { judged, failed };
}
