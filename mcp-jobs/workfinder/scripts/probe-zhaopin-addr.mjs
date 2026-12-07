// 按城市码抓首条职位的地址，用来判定该码对应哪个城市
// 用法：node probe-zhaopin-addr.mjs <关键词> <jl码,逗号分隔>
import { chromium } from 'playwright';
const kwRaw = process.argv[2];
const codesRaw = process.argv[3];
if (!kwRaw || !codesRaw) {
  console.error('用法：node workfinder/scripts/probe-zhaopin-addr.mjs <关键词> <jl码,逗号分隔>');
  process.exit(1);
}
const codes = codesRaw.split(',');
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const kw = encodeURIComponent(kwRaw);

for (const code of codes) {
  const page = await ctx.newPage();
  try {
    await page.goto(`https://www.zhaopin.com/jobs?kw=${kw}&jl=${code}`, { waitUntil: 'domcontentloaded', timeout: 35000 });
    await page.waitForTimeout(2800);
    const r = await page.evaluate(() => {
      const s = window.__INITIAL_STATE__;
      const list = s?.positionList;
      const items = Array.isArray(list) ? list : (list?.list || []);
      const addr = items.slice(0, 3).map(i => {
        try { return JSON.parse(i.cardCustomJson || '{}').address || ''; } catch { return ''; }
      });
      return { n: items.length, addr };
    });
    console.log(code, JSON.stringify(r));
  } catch (e) {
    console.log(code, 'ERR ' + e.message.slice(0, 60));
  } finally {
    await page.close();
  }
}
await browser.close();
