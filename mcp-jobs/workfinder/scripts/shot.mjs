// 本地页面自检：打开页面、捕获控制台错误、截图
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../lib/mcp.mjs';

const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));

const resp = await page.goto('http://127.0.0.1:8787/', { waitUntil: 'networkidle', timeout: 30000 });
await page.waitForTimeout(1200);

const info = await page.evaluate(() => ({
  cards: document.querySelectorAll('.card').length,
  count: document.getElementById('count')?.textContent || '',
  pill: document.getElementById('pill')?.textContent || ''
}));

const file = path.join(DATA_DIR, 'ui.png');
fs.mkdirSync(DATA_DIR, { recursive: true });
await page.screenshot({ path: file, fullPage: false });

console.log(`HTTP ${resp?.status()} | 卡片 ${info.cards} | ${info.count} | ${info.pill}`);
console.log(errors.length ? '控制台错误:\n  ' + errors.join('\n  ') : '控制台无错误');
console.log('截图: ' + file);

await page.close();
await browser.close();
