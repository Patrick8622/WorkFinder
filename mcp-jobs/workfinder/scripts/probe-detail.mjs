// 正文可得率探针：抽样进详情页，统计四平台能拿到多少 JD 正文
import fs from 'node:fs';
import path from 'node:path';
import { fetchDetail } from '../lib/detail.mjs';
import { closeClient, DATA_DIR } from '../lib/mcp.mjs';
import { load, save } from '../lib/store.mjs';

const args = process.argv.slice(2);
const getArg = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : d;
};

const N = Number(getArg('n', 24));
const DELAY = Number(getArg('delay', 1200));

const db = load();
if (!db.jobs.length) {
  console.error('库里没有岗位，先跑 import-legacy');
  process.exit(1);
}

// 按来源分层抽样，避免样本全是 BOSS
const bySource = {};
for (const j of db.jobs) (bySource[j.source] ||= []).push(j);

const picked = [];
const perSource = Math.max(3, Math.ceil(N / Object.keys(bySource).length));
for (const [src, list] of Object.entries(bySource)) {
  // 分散取，不只取头部
  const step = Math.max(1, Math.floor(list.length / perSource));
  for (let i = 0; i < perSource && i * step < list.length; i++) picked.push(list[i * step]);
}
const sample = picked.slice(0, N);

console.log(`抽样 ${sample.length} 条，来源分布：` +
  Object.entries(sample.reduce((a, j) => (a[j.source] = (a[j.source] || 0) + 1, a), {}))
    .map(([k, v]) => k + ':' + v).join(' '));

const results = [];
for (const [i, job] of sample.entries()) {
  const r = await fetchDetail(job.url);
  const hasBody = r.ok && r.text.length > 100;
  results.push({
    url: job.url, source: job.source, title: job.title,
    ok: r.ok, hasBody, len: r.text.length, ms: r.ms,
    reason: r.reason || ''
  });
  console.log(`[${i + 1}/${sample.length}] ${job.source} ${hasBody ? '正文 ' + r.text.length + ' 字' : '失败:' + (r.reason || '无正文')} (${r.ms}ms) ${job.title.slice(0, 22)}`);

  // 成功的把正文回写库
  if (hasBody) {
    const rec = db.jobs.find(x => x.url === job.url);
    if (rec) {
      rec.detailText = r.text.slice(0, 20000);
      rec.detailAt = new Date().toISOString();
    }
  }
  if (DELAY) await new Promise(res => setTimeout(res, DELAY));
}

save(db);

const total = results.length;
const got = results.filter(r => r.hasBody).length;
const bySrc = {};
for (const r of results) {
  bySrc[r.source] ||= { n: 0, ok: 0 };
  bySrc[r.source].n++;
  if (r.hasBody) bySrc[r.source].ok++;
}
const avgMs = Math.round(results.reduce((a, r) => a + r.ms, 0) / total);

const report = {
  sampledAt: new Date().toISOString(),
  total, got,
  rate: +(got / total * 100).toFixed(1),
  avgMs,
  bySource: Object.fromEntries(Object.entries(bySrc).map(([k, v]) =>
    [k, { n: v.n, ok: v.ok, rate: +(v.ok / v.n * 100).toFixed(0) + '%' }])),
  results
};

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.writeFileSync(path.join(DATA_DIR, 'detail-probe.json'), JSON.stringify(report, null, 1), 'utf8');

console.log('\n=== 正文可得率 ===');
console.log(`总体：${got}/${total} = ${report.rate}%   平均 ${avgMs}ms/条`);
for (const [k, v] of Object.entries(report.bySource)) {
  console.log(`  ${k}: ${v.ok}/${v.n} = ${v.rate}`);
}
console.log('明细已写入 data/detail-probe.json');

await closeClient();
