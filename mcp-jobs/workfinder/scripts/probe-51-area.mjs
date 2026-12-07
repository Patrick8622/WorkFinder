// 前程无忧 jobArea 编码试探：node probe-51-area.mjs <关键词> <码1,码2,...>
import { chromium } from 'playwright';
const kwRaw = process.argv[2];
const codesRaw = process.argv[3];
if (!kwRaw || !codesRaw) {
  console.error('用法：node workfinder/scripts/probe-51-area.mjs <关键词> <jobArea码,逗号分隔>');
  process.exit(1);
}
const codes = codesRaw.split(',');
const kw = encodeURIComponent(kwRaw);
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
for (const code of codes) {
  const page = await ctx.newPage();
  try {
    await page.goto(`https://we.51job.com/pc/search?keyword=${kw}&searchType=2&jobArea=${code}`, { waitUntil: 'domcontentloaded', timeout: 40000 });
    await page.waitForTimeout(4000);
    const r = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.joblist-item, .j-joblist-item')].slice(0, 12);
      const cities = cards.map(c => {
        const m = (c.innerText || '').match(/([\u4e00-\u9fa5]{2,4})·/);
        return m ? m[1] : '';
      });
      return { n: cards.length, cities: [...new Set(cities)] };
    });
    console.log(code, JSON.stringify(r));
  } catch (e) {
    console.log(code, 'ERR ' + e.message.slice(0, 60));
  } finally {
    await page.close();
  }
}
await browser.close();
