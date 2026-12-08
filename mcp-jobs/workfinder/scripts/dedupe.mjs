// 给存量岗位补去重标记：同公司+同标题+同城市的重复岗位打上 mergedInto
// 用法：node workfinder\scripts\dedupe.mjs [--dry]
import { load, save, mergeDuplicateJobs } from '../lib/store.mjs';

const dry = process.argv.includes('--dry');
const reset = process.argv.includes('--reset');
const db = load();

if (reset) {
  let n = 0;
  for (const j of db.jobs) if (j.mergedInto) { delete j.mergedInto; n++; }
  console.log('已清除 ' + n + ' 条旧的重复标记');
}

const before = db.jobs.filter(j => !j.mergedInto).length;
const r = mergeDuplicateJobs(db);

if (!dry) save(db);

console.log(`去重前有效岗位 ${before} 条，本次标记重复 ${r.marked} 条，涉及 ${r.groups} 组`);
console.log(dry ? '（--dry 试运行，未写盘）' : '已写入 jobs.json');

if (!dry) {
  const byMerged = db.jobs.filter(j => j.mergedInto);
  const sample = byMerged.slice(0, 5);
  for (const j of sample) {
    const target = db.jobs.find(x => x.url === j.mergedInto);
    console.log(`  重复：${j.source} ${j.title.slice(0, 20)} → 归到 ${target ? target.source + ' ' + target.title.slice(0, 20) : j.mergedInto}`);
  }
}
