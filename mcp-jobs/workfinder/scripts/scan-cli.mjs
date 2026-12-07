// 采集命令行：node workfinder/scripts/scan-cli.mjs --city 深圳,东莞 --keyword Java开发,数据分析 --pages 1
// 不传 --city / --keyword 时读 workfinder/config.json 里的默认值
import { runScan } from '../lib/scan.mjs';
import { closeClient } from '../lib/mcp.mjs';
import { loadConfig } from '../lib/config.mjs';

const args = process.argv.slice(2);
const val = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : d;
};

const cfg = loadConfig();
const cities = String(val('city', cfg.cities.join(','))).split(',').filter(Boolean);
const kws = String(val('keyword', cfg.keywords.join(','))).split(',').filter(Boolean);
const maxPages = Number(val('pages', 1));
const delayMs = Number(val('delay', 2500));

if (!cities.length || !kws.length) {
  console.error('缺少采集范围：用 --city / --keyword 指定，或在 workfinder/config.json 里配置 cities / keywords。');
  process.exit(1);
}

console.log(`任务：${cities.length} 城市 × ${kws.length} 关键词，每城每词 ${maxPages} 页`);

const summary = await runScan({
  cities,
  keywords: kws.map(kw => ({ kw, track: '' })),
  maxPages,
  delayMs,
  resume: args.includes('--resume'),
  onEvent: (e) => {
    if (e.type === 'resume') console.log(`续跑：已完成 ${e.done}/${e.total}`);
    if (e.type === 'round') {
      const flag = e.error ? `失败 ${e.error}` : `命中 ${e.hits} 新增 ${e.added}`;
      console.log(`  ${e.city}/${e.keyword} → ${flag} | 库内 ${e.total} 条 | ${e.progress} | ${e.ms}ms`);
    }
    if (e.type === 'done') console.log(`完成：新增 ${e.added}，库内 ${e.total} 条，用时 ${Math.round(e.ms / 1000)}s`);
  }
});

await closeClient();
process.exit(summary ? 0 : 1);
