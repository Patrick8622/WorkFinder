// AI 抽屉自检：材料诊断 → 多轮对话 → 一键填入采集框
// 用法：WF_TEST_PORT=8790 node workfinder/scripts/shot-ai.mjs
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from '../lib/mcp.mjs';

const PORT = process.env.WF_TEST_PORT || 8787;
const browser = await chromium.connectOverCDP('http://127.0.0.1:9223');
const ctx = browser.contexts()[0];
const page = await ctx.newPage();
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', e => errors.push('pageerror: ' + e.message));
page.on('dialog', d => d.accept());

await page.goto(`http://127.0.0.1:${PORT}/`, { waitUntil: 'networkidle', timeout: 30000 });
await page.click('#aiToggle');
await page.waitForTimeout(1000);

// 点材料名 → 诊断气泡
const chip = await page.$('#fchips .fchip .n');
if (chip) { await chip.click(); await page.waitForTimeout(500); }

// 问一句，验证多轮与建议采集卡
await page.fill('#chatInput', '按我的材料，该搜什么关键词、去哪些城市？');
await page.click('#chatSend');
await page.waitForTimeout(2500);

const state = await page.evaluate(() => ({
  open: document.getElementById('drawer').classList.contains('open'),
  files: document.querySelectorAll('#fchips .fchip').length,
  fileCount: document.getElementById('fileCount').textContent,
  msgs: document.querySelectorAll('#aiChat .mrow').length,
  plans: document.querySelectorAll('.plan').length,
  heroHidden: document.getElementById('aiHero') ? document.getElementById('aiHero').style.display === 'none' : null,
  before: { cities: document.getElementById('cities').value, keywords: document.getElementById('keywords').value }
}));

fs.mkdirSync(DATA_DIR, { recursive: true });
await page.screenshot({ path: path.join(DATA_DIR, 'ui-ai.png') });
// 只截抽屉，给 README 用（不暴露主界面的筛选条件）
const drawerShot = process.env.WF_DRAWER_SHOT;
if (drawerShot) await page.locator('#drawer').screenshot({ path: drawerShot });

// 「只填入」应替换采集框，点撤销要能还原
const btns = await page.$$('.plan [data-act="fill"]');
if (btns.length) { await btns[btns.length - 1].click(); await page.waitForTimeout(500); }
const box = await page.evaluate(() => ({
  cities: document.getElementById('cities').value,
  keywords: document.getElementById('keywords').value
}));
const undo = await page.$('.toast-act');
if (undo) { await undo.click(); await page.waitForTimeout(400); }
const boxBack = await page.evaluate(() => ({
  cities: document.getElementById('cities').value,
  keywords: document.getElementById('keywords').value
}));

console.log(JSON.stringify({ ...state, after: box, undoBack: boxBack }, null, 1));
console.log(errors.length ? '控制台错误:\n  ' + errors.join('\n  ') : '控制台无错误');
await page.close();
await browser.close();
