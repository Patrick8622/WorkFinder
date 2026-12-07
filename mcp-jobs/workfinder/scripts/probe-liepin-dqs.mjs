// 验证猎聘 dqs 参数：node probe-liepin-dqs.mjs <关键词> <六位码,逗号分隔>
import { chromium } from 'playwright';
const kwRaw = process.argv[2];
const dqsRaw = process.argv[3];
if (!kwRaw || !dqsRaw) {
  console.error('用法：node workfinder/scripts/probe-liepin-dqs.mjs <关键词> <dqs码,逗号分隔>');
  process.exit(1);
}
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const kw = encodeURIComponent(kwRaw);
for (const v of dqsRaw.split(',')) {
  const page = await ctx.newPage();
  let body = null, count = 0, cities = [];
  page.on('request', r => {
    if (/pc-search-job(\?|$)/.test(r.url()) && !/cond-init/.test(r.url())) {
      try { const b = JSON.parse(r.postData() || '{}'); body = b?.data?.mainSearchPcConditionForm; } catch {}
    }
  });
  page.on('response', async (resp) => {
    if (/pc-search-job(\?|$)/.test(resp.url()) && !/cond-init/.test(resp.url())) {
      try {
        const j = await resp.json();
        const list = j?.data?.data?.jobCardList || [];
        count = list.length;
        cities = [...new Set(list.map(x => {
          if (x.dqName) return x.dqName;
          try { return JSON.parse(decodeURIComponent(x.dataInfo || '')).dqName || ''; } catch { return ''; }
        }).filter(Boolean))];
      } catch {}
    }
  });
  await page.goto(`https://www.liepin.com/zhaopin/?key=${kw}&dqs=${v}`, { waitUntil: 'domcontentloaded', timeout: 40000 }).catch(() => {});
  await page.waitForTimeout(6500);
  console.log(v, '| 请求体 city=' + (body?.city ?? '?') + ' dq=' + (body?.dq ?? '?') + ' | 结果 ' + count + ' | 城市 ' + JSON.stringify(cities));
  await page.close();
}
await browser.close();
