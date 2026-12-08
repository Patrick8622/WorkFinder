// 补 JD 正文：按候选顺序抓详情，写进 data/details.json（不入库）
// 用法：
//   node workfinder\scripts\fetch-details.mjs --limit 30
//   node workfinder\scripts\fetch-details.mjs --limit 200 --source BOSS,智联
//   node workfinder\scripts\fetch-details.mjs --candidates --force
import { load, save } from '../lib/store.mjs';
import { prescreenAll } from '../lib/prescreen.mjs';
import { ensureMany, detailStats, detailOf, closeDetailBrowser } from '../lib/detail-cache.mjs';

const args = process.argv.slice(2);
const val = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : d;
};

const LIMIT = Number(val('limit', 30));
const DELAY = Number(val('delay', 900));
const FORCE = args.includes('--force');
const ONLY_CANDIDATES = args.includes('--candidates');
const SOURCES = String(val('source', '')).split(',').map(s => s.trim()).filter(Boolean);

const db = load();
let pool = db.jobs;
if (ONLY_CANDIDATES) {
  const { candidates } = prescreenAll(db.jobs);
  const byUrl = new Map(db.jobs.map(j => [j.url, j]));
  pool = candidates.map(c => byUrl.get(c.url)).filter(Boolean);
}
if (SOURCES.length) pool = pool.filter(j => SOURCES.includes(j.source));

const todo = pool.filter(j => FORCE || !detailOf(j.url)).slice(0, LIMIT);
console.log(`候选池 ${pool.length} 条，本次抓 ${todo.length} 条（来源：${SOURCES.join('/') || '全部'}）`);

const t0 = Date.now();
const stat = await ensureMany(todo, {
  limit: LIMIT,
  delay: DELAY,
  force: FORCE,
  onProgress: ({ job, rec, stat: s }) => {
    const n = s.tried;
    const mark = rec && rec.text ? '✓ ' + rec.text.length + '字' : '✗ ' + (rec ? rec.status : '?');
    console.log(`[${n}/${todo.length}] ${job.source} ${mark} ${rec ? rec.ms + 'ms' : ''} ${String(job.title).slice(0, 24)}`);
  }
});

console.log(`\n完成：成功 ${stat.ok}，被拦 ${stat.blocked}，失败 ${stat.failed}，跳过已缓存 ${stat.skipped}，耗时 ${Math.round((Date.now() - t0) / 1000)}s`);
for (const [src, v] of Object.entries(stat.bySource)) console.log(`  ${src}: ${v.ok}/${v.tried}`);
console.log('缓存总量：' + JSON.stringify(detailStats()));

await closeDetailBrowser();
save(db);
