// 每日巡检：拉起采集会话 → 跑一轮采集 → 判断新岗位 → 出日报
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn } from 'node:child_process';
import { DATA_DIR, ROOT } from '../lib/mcp.mjs';
import { load } from '../lib/store.mjs';
import { runScan } from '../lib/scan.mjs';
import { prescreenAll } from '../lib/prescreen.mjs';
import { judgeBatch, readAnalysis } from '../lib/judge.mjs';
import { llmConfig } from '../lib/llm.mjs';
import { closeClient } from '../lib/mcp.mjs';
import { loadProfile } from '../lib/profile.mjs';
import { loadConfig } from '../lib/config.mjs';

const args = process.argv.slice(2);
const val = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : d;
};

const cfg = loadConfig();
const CITIES = String(val('cities', process.env.WF_CITIES || cfg.cities.join(','))).split(',').filter(Boolean);
const KEYWORDS = String(val('keywords', process.env.WF_KEYWORDS || cfg.keywords.join(','))).split(',').filter(Boolean);
if (!CITIES.length || !KEYWORDS.length) {
  console.error('未配置采集范围：在 workfinder/config.json 里填 cities / keywords，或用 --cities / --keywords 指定。');
  process.exit(1);
}
const MAX_PAGES = Number(val('pages', 1));
const JUDGE_LIMIT = Number(val('judge', 40));
const SKIP_SCAN = args.includes('--no-scan');
const SKIP_JUDGE = args.includes('--no-judge');

const CDP_PORT = Number(process.env.MCP_JOBS_CDP_PORT || 9223);
const CHROME_CANDIDATES = [
  process.env.MCP_JOBS_CHROME_PATH,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium'
].filter(Boolean);
const CHROME = CHROME_CANDIDATES.find(p => fs.existsSync(p)) || CHROME_CANDIDATES[0];
const PROFILE = process.env.MCP_JOBS_PROFILE_DIR || path.join(ROOT, 'profile');

const t0 = Date.now();
// 机器时钟是 UTC，统一按东八区算“今天”
const CN_OFFSET = 8 * 3600 * 1000;
const cnNow = () => new Date(Date.now() + CN_OFFSET);
const log = (...a) => console.log(`[${cnNow().toISOString().slice(11, 19)}]`, ...a);

function portOpen(port) {
  return new Promise(resolve => {
    const s = net.connect({ host: '127.0.0.1', port }, () => { s.destroy(); resolve(true); });
    s.on('error', () => resolve(false));
    s.setTimeout(1200, () => { s.destroy(); resolve(false); });
  });
}

async function ensureChrome() {
  if (await portOpen(CDP_PORT)) { log(`调试端口 ${CDP_PORT} 已在监听`); return true; }
  log('调试端口未监听，拉起 Chrome 会话');
  const child = spawn(CHROME, [
    `--user-data-dir=${PROFILE}`,
    `--remote-debugging-port=${CDP_PORT}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--restore-last-session',
    'about:blank'
  ], { detached: true, stdio: 'ignore', windowsHide: false });
  child.unref();
  for (let i = 0; i < 20; i++) {
    await new Promise(r => setTimeout(r, 1000));
    if (await portOpen(CDP_PORT)) { log('Chrome 会话已就绪'); return true; }
  }
  log('Chrome 拉起失败，采集会因无登录态返回空结果');
  return false;
}

// 1. 采集
let scanSummary = null;
if (!SKIP_SCAN) {
  await ensureChrome();
  log(`开始采集：${CITIES.join('/')} × ${KEYWORDS.length} 个关键词`);
  scanSummary = await runScan({
    cities: CITIES,
    keywords: KEYWORDS.map(kw => ({ kw, track: '' })),
    maxPages: MAX_PAGES,
    delayMs: 2500,
    resume: true,
    onEvent: (e) => {
      if (e.type === 'round') log(`  ${e.city}/${e.keyword} 命中${e.hits} 新增${e.added}${e.error ? ' 失败' : ''}`);
    }
  });
  log(`采集完成：新增 ${scanSummary.added}，库内 ${scanSummary.total}`);
  await closeClient();
}

// 2. 判断新岗位
const db = load();
const { candidates } = prescreenAll(db.jobs);
const judged = new Set(readAnalysis().items.map(i => i.url));
const todo = candidates.filter(c => !judged.has(c.url)).slice(0, JUDGE_LIMIT);

let judgeResult = { judged: [], failed: [] };
if (!SKIP_JUDGE && todo.length) {
  const profile = loadProfile({ 说明: '简历文件缺失' });
  log(`待判断 ${todo.length} 条，模型 ${llmConfig().model}`);
  judgeResult = await judgeBatch(profile, todo, { batchSize: 8 });
  log(`判断完成：成功 ${judgeResult.judged.length}，失败批次 ${judgeResult.failed.length}`);
} else {
  log('没有待判断岗位（或已跳过）');
}

// 3. 出日报
const today = cnNow().toISOString().slice(0, 10);
const c = cnNow();
const todayStart = new Date(Date.UTC(c.getUTCFullYear(), c.getUTCMonth(), c.getUTCDate()) - CN_OFFSET);
const isToday = (iso) => iso && new Date(iso) >= todayStart;

const after = readAnalysis().items;
const byUrl = new Map(after.map(i => [i.url, i]));
const newJobs = db.jobs.filter(j => isToday(j.firstSeen));
const strong = after.filter(i => i.verdict === '强推').sort((a, b) => b.score - a.score);
const todayStrong = strong.filter(i => isToday(i.at));

const lines = [];
lines.push(`# WorkFinder 日报 ${today}`);
lines.push('');
lines.push(`- 库内岗位 ${db.jobs.length} 条，今日新增 ${newJobs.length} 条`);
lines.push(`- 已判断 ${after.length} 条，其中强推 ${strong.length} 条；今日新判出强推 ${todayStrong.length} 条`);
lines.push(`- 采集轮次 ${scanSummary ? scanSummary.rounds : 0}，用时 ${Math.round((Date.now() - t0) / 1000)} 秒`);
lines.push('');
lines.push('## 强推榜');
for (const s of strong.slice(0, 10)) {
  lines.push('');
  lines.push(`### ${s.score} · ${s.title}${s.company ? ' @ ' + s.company : ''}`);
  lines.push(`- ${s.salary || '面议'} · ${s.city || ''} · ${s.source || ''}`);
  if (s.reasons?.length) lines.push(`- 理由：${s.reasons.join('；')}`);
  if (s.gaps?.length) lines.push(`- 缺口：${s.gaps.join('；')}`);
  if (s.note) lines.push(`- 实话：${s.note}`);
  lines.push(`- 链接：${s.url}`);
}

if (judgeResult.failed.length) {
  lines.push('');
  lines.push('## 判断失败');
  for (const f of judgeResult.failed) lines.push(`- ${f.error}（${f.urls.length} 条）`);
}

const dir = path.join(DATA_DIR, 'digest');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `${today}.md`);
fs.writeFileSync(file, lines.join('\n'), 'utf8');

log(`日报已写入 ${file}`);
console.log('\n' + lines.slice(0, 14).join('\n'));
process.exit(0);
