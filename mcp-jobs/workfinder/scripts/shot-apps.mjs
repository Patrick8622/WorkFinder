// 台账抽屉自检
import { chromium } from 'playwright';
import path from 'node:path';
import { DATA_DIR } from '../lib/mcp.mjs';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

await page.goto('http://127.0.0.1:8787/', { waitUntil: 'networkidle', timeout: 30000 });
await page.click('#appsToggle');
await page.waitForTimeout(1200);

const info = await page.evaluate(() => ({
  open: document.getElementById('appsDrawer').classList.contains('open'),
  count: document.getElementById('appsCount').textContent,
  rows: document.querySelectorAll('.approw').length,
  sum: document.getElementById('appSum').textContent
}));

await page.setViewportSize({ width: 1440, height: 900 });
await page.screenshot({ path: path.join(DATA_DIR, 'ui-apps.png') });
console.log(JSON.stringify(info));
console.log(errors.length ? '控制台错误:\n  ' + errors.join('\n  ') : '控制台无错误');
await page.close();
await browser.close();
