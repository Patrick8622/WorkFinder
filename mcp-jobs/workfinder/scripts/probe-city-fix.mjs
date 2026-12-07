// 验证城市参数修复：直接调 MCP 搜索，看各平台返回的城市分布
import { callTool, closeClient } from '../lib/mcp.mjs';

const city = process.argv[2];
const kw = process.argv[3];
if (!city || !kw) {
  console.error('用法：node workfinder/scripts/probe-city-fix.mjs <城市> <关键词>');
  process.exit(1);
}

const res = await callTool('mcp_search_job', { keyword: kw, city, maxPages: 1 });
const jobs = res.jobs || [];
const byCity = {};
for (const j of jobs) {
  const c = j.city || '未知';
  byCity[c] = (byCity[c] || 0) + 1;
}
const bySource = {};
for (const j of jobs) bySource[j.source || '?'] = (bySource[j.source || '?'] || 0) + 1;

console.log(`${city} / ${kw}`);
console.log('结果条数：', jobs.length);
console.log('城市分布：', byCity);
console.log('来源分布：', bySource);
console.log('metadata：', JSON.stringify(res.metadata || {}).slice(0, 600));
await closeClient();
