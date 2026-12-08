// JD 正文缓存：单独存一份 data/details.json，不和 jobs.json 抢写
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './mcp.mjs';
import { fetchDetailDom, closeDetailBrowser } from './detail.mjs';

const FILE = path.join(DATA_DIR, 'details.json');
const FAIL_RETRY_MS = 6 * 60 * 60 * 1000; // 失败状态 6 小时内不重复撞
const MAX_TEXT = 8000;

let cache = null;

export function loadDetails() {
  if (cache) return cache;
  try {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    cache = { version: 1, items: j.items || {} };
  } catch {
    cache = { version: 1, items: {} };
  }
  return cache;
}

let lastSave = 0;
export function saveDetails(force = true) {
  if (!cache) return;
  const now = Date.now();
  if (!force && now - lastSave < 5000) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify({ ...cache, updatedAt: new Date().toISOString() }), 'utf8');
  lastSave = now;
}

export function detailOf(url) {
  const it = loadDetails().items[String(url || '')];
  return it && it.text ? it : null;
}

export function hasDetail(url) {
  return Boolean(detailOf(url));
}

export function detailStats() {
  const items = Object.values(loadDetails().items);
  const byStatus = {};
  for (const it of items) byStatus[it.status || '?'] = (byStatus[it.status || '?'] || 0) + 1;
  return { cached: items.length, withText: items.filter(i => i.text).length, byStatus };
}

/**
 * 抓一条并写缓存。target 可以是 url 字符串，也可以是岗位记录（带 raw.securityId 时走 BOSS 接口更快）。
 * 成功直接返回正文；失败也会记状态，避免反复撞同一个墙。
 */
export async function ensureDetail(target, opts = {}) {
  const c = loadDetails();
  const job = typeof target === 'string' ? { url: target } : (target || {});
  const key = String(job.url || '');
  if (!key) return null;
  const cur = c.items[key];
  if (cur && cur.text && !opts.force) return cur;
  if (cur && !opts.force && cur.at) {
    const age = Date.now() - Date.parse(cur.at);
    if (age < (opts.retryMs ?? FAIL_RETRY_MS)) return cur;
  }

  const r = await fetchDetailDom(key, {
    ...opts,
    securityId: job.raw?.securityId || job.securityId || opts.securityId,
    platform: job.source || undefined
  });
  const rec = {
    text: (r.text || '').slice(0, MAX_TEXT),
    status: r.status || (r.ok ? 'ok' : 'error'),
    at: new Date().toISOString(),
    ms: r.ms || 0
  };
  if (r.error) rec.error = String(r.error).slice(0, 160);
  c.items[key] = rec;
  saveDetails();
  return rec;
}

/**
 * 批量补正文
 * @param {Array} jobs 岗位记录（需要有 url/source）
 */
export async function ensureMany(jobs, opts = {}) {
  const limit = opts.limit ?? 20;
  const delay = opts.delay ?? 900;
  const onProgress = opts.onProgress || (() => {});
  const queue = jobs.filter(j => j && j.url).slice(0, limit);
  const stat = { tried: 0, ok: 0, blocked: 0, failed: 0, skipped: 0, bySource: {} };

  for (const job of queue) {
    const src = job.source || '未知';
    stat.bySource[src] ||= { tried: 0, ok: 0 };
    if (!opts.force && detailOf(job.url)) { stat.skipped++; continue; }
    stat.tried++;
    stat.bySource[src].tried++;
    const r = await ensureDetail(job, opts);
    if (r && r.text) { stat.ok++; stat.bySource[src].ok++; }
    else if (r && /blocked/.test(r.status)) stat.blocked++;
    else stat.failed++;
    onProgress({ job, rec: r, stat });
    if (delay) await new Promise(res => setTimeout(res, delay));
  }
  return stat;
}

export { closeDetailBrowser };
