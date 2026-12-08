// 本地 JSON 存储：单文件、原子写、按 URL 去重合并
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './mcp.mjs';
import { dedupKey } from './normalize.mjs';

const DB_PATH = path.join(DATA_DIR, 'jobs.json');
const TMP_PATH = DB_PATH + '.tmp';

const EMPTY = { version: 1, updatedAt: null, jobs: [], runs: [] };

export function dbPath() {
  return DB_PATH;
}

export function load() {
  if (!fs.existsSync(DB_PATH)) return { ...EMPTY, jobs: [], runs: [] };
  try {
    const raw = JSON.parse(fs.readFileSync(DB_PATH, 'utf8'));
    return {
      version: raw.version ?? 1,
      updatedAt: raw.updatedAt ?? null,
      jobs: Array.isArray(raw.jobs) ? raw.jobs : [],
      runs: Array.isArray(raw.runs) ? raw.runs : []
    };
  } catch (e) {
    // 文件损坏时保留现场，不静默覆盖
    const bak = DB_PATH + '.corrupt-' + Date.now();
    fs.copyFileSync(DB_PATH, bak);
    throw new Error('jobs.json 解析失败，已备份到 ' + bak + '：' + e.message);
  }
}

export function save(db) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const payload = { ...db, updatedAt: new Date().toISOString() };
  fs.writeFileSync(TMP_PATH, JSON.stringify(payload, null, 1), 'utf8');
  fs.renameSync(TMP_PATH, DB_PATH);
  return payload;
}

export function matchKey(url) {
  return String(url || '').split('#')[0].trim();
}

// 合并一批岗位，返回 { added, updated, dup }
// 同一岗位在别的平台已存在时，新记录打上 mergedInto，看板默认不重复展示，但保留链接
export function upsertJobs(db, incoming) {
  const index = new Map(db.jobs.map(j => [matchKey(j.url), j]));
  const dedup = new Map();
  for (const j of db.jobs) {
    if (j.mergedInto) continue;
    const k = dedupKey(j);
    if (k && !dedup.has(k)) dedup.set(k, j);
  }
  let added = 0, updated = 0, dup = 0;
  const now = new Date().toISOString();

  for (const job of incoming) {
    const key = matchKey(job.url);
    if (!key) continue;
    const exist = index.get(key);
    if (exist) {
      // 只补空缺字段，不覆盖已有正文
      for (const [k, v] of Object.entries(job)) {
        if (v === undefined || v === null || v === '') continue;
        if (exist[k] === undefined || exist[k] === null || exist[k] === '') exist[k] = v;
      }
      exist.lastSeen = now;
      updated++;
      continue;
    }

    const dk = dedupKey(job);
    const twin = dk ? dedup.get(dk) : null;
    if (twin) {
      const rec = { ...job, firstSeen: now, lastSeen: now, mergedInto: twin.url };
      db.jobs.push(rec);
      index.set(key, rec);
      dup++;
      continue;
    }

    const rec = { ...job, firstSeen: now, lastSeen: now };
    db.jobs.push(rec);
    index.set(key, rec);
    if (dk) dedup.set(dk, rec);
    added++;
  }
  return { added, updated, dup };
}

// 给存量数据补去重标记（第一次启用时跑一遍）
export function mergeDuplicateJobs(db) {
  const seen = new Map();
  let marked = 0;
  for (const j of db.jobs) {
    if (j.mergedInto) continue;
    const k = dedupKey(j);
    if (!k) continue;
    const first = seen.get(k);
    if (!first) { seen.set(k, j); continue; }
    j.mergedInto = first.url;
    marked++;
  }
  return { marked, groups: seen.size };
}

export function searchJobs(db, filter = {}) {
  const { q = '', cities = [], sources = [], minPay = 0, limit = 0 } = filter;
  const needle = String(q || '').trim().toLowerCase();
  let list = db.jobs.filter(j => {
    if (cities.length && !cities.includes(j.city)) return false;
    if (sources.length && !sources.includes(j.source)) return false;
    if (minPay && (j.salaryMin || 0) < minPay) return false;
    if (needle) {
      const hay = (j.title + ' ' + (j.company || '') + ' ' + (j.address || '')).toLowerCase();
      if (!hay.includes(needle)) return false;
    }
    return true;
  });
  list = list.sort((a, b) => String(b.lastSeen || '').localeCompare(String(a.lastSeen || '')));
  if (limit > 0) list = list.slice(0, limit);
  return list;
}

export function stats(db) {
  const bySource = {};
  const byCity = {};
  let withDetail = 0;
  for (const j of db.jobs) {
    bySource[j.source] = (bySource[j.source] || 0) + 1;
    byCity[j.city] = (byCity[j.city] || 0) + 1;
    if (j.detailText && String(j.detailText).length > 100) withDetail++;
  }
  return { total: db.jobs.length, withDetail, bySource, byCity, updatedAt: db.updatedAt };
}
