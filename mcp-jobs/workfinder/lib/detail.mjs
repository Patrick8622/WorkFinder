// 详情正文抓取：优先用本地已登录的 Chrome（CDP），拿不到再退回 mcp-jobs 的详情工具
// 各平台页面结构不同，这里按平台给选择器，并用页面提示判断是不是被风控/要登录
import { chromium } from 'playwright';
import { callTool } from './mcp.mjs';

const CDP = process.env.WF_CDP_URL || 'http://127.0.0.1:9223';

let browserRef = null;

async function getBrowser() {
  if (browserRef && browserRef.isConnected && browserRef.isConnected()) return browserRef;
  browserRef = await chromium.connectOverCDP(CDP, { timeout: 20000 });
  return browserRef;
}

export async function closeDetailBrowser() {
  if (browserRef) {
    try { await browserRef.close(); } catch {}
    browserRef = null;
  }
}

export function sourceOfUrl(url) {
  const s = String(url || '');
  if (s.includes('zhipin.com')) return 'BOSS';
  if (s.includes('51job.com')) return '前程无忧';
  if (s.includes('zhaopin.com')) return '智联';
  if (s.includes('liepin.com')) return '猎聘';
  return '';
}

// 页面里跑：按平台取正文，并把"被拦/已下线"这类状态一起报上来
function extractInPage(platform) {
  const clean = s => String(s || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
  const pick = sels => {
    for (const sel of sels) {
      const el = document.querySelector(sel);
      const t = el ? clean(el.innerText) : '';
      if (t.length > 60) return t;
    }
    return '';
  };

  let text = '';
  if (platform === 'BOSS') {
    text = pick(['.job-sec-text', '.job-detail-section .job-sec-text', '.job-detail .job-sec', '.job-sec']);
  } else if (platform === '智联') {
    text = pick(['.describtion-card', 'section.main-jobs__left-content', '.job-detail-content', '.describtion']);
    text = text.replace(/^职位描述\s*/, '');
  } else if (platform === '前程无忧') {
    text = pick(['.job_msg', '.tCompany_main', '.job-detail', '.job-item-main']);
  } else if (platform === '猎聘') {
    text = pick(['.job-intro-container', '.job-qualifications', '.job-description', '[class*="job-intro"]']);
  } else {
    text = pick(['article', 'main', '.job-detail']);
  }

  const pageText = clean(document.body ? document.body.innerText : '').slice(0, 600);
  const title = clean(document.title);
  let status = 'ok';
  if (text.length < 60) {
    if (/滑动验证|访问验证|安全验证|人机验证|别离开/.test(pageText + title)) status = 'blocked_verify';
    else if (/登录|扫码登录|请先登录/.test(pageText) && text.length < 60) status = 'blocked_login';
    else if (/职位已下线|该职位已失效|职位不存在|已停止招聘|已关闭/.test(pageText + title)) status = 'closed';
    else status = 'empty';
  }
  return { text, status, pageText: pageText.slice(0, 200), title };
}

/**
 * BOSS 详情接口：登录态下比 DOM 稳，需要列表里带的 securityId（存于 raw.securityId）
 */
async function fetchBossApi(securityId, opts = {}) {
  const t0 = Date.now();
  try {
    const browser = await getBrowser();
    const ctx = browser.contexts()[0] || await browser.newContext();
    const res = await ctx.request.get(
      'https://www.zhipin.com/wapi/zpgeek/job/detail.json?securityId=' + encodeURIComponent(securityId),
      { headers: { referer: 'https://www.zhipin.com/web/geek/job' }, timeout: opts.timeoutMs ?? 30000 }
    );
    if (!res.ok()) return { ok: false, status: 'http_' + res.status(), text: '', ms: Date.now() - t0 };
    const json = await res.json().catch(() => null);
    if (!json || json.code !== 0) {
      return { ok: false, status: 'api_' + (json?.code ?? 'bad'), text: '', ms: Date.now() - t0, error: String(json?.message || '').slice(0, 80) };
    }
    const info = json.zpData?.jobInfo || {};
    if (info.invalidStatus || /已关闭|已下线|已停止/.test(String(info.jobStatusDesc || ''))) {
      return { ok: false, status: 'closed', text: '', ms: Date.now() - t0 };
    }
    const text = String(info.postDescription || '').replace(/\r/g, '').replace(/[ \t]+/g, ' ').trim();
    return {
      ok: text.length >= 60,
      status: text.length >= 60 ? 'ok' : 'empty',
      text,
      ms: Date.now() - t0,
      title: String(info.jobName || '')
    };
  } catch (e) {
    return { ok: false, status: 'api_error', text: '', ms: Date.now() - t0, error: String(e.message || '').slice(0, 120) };
  }
}

/**
 * 用本地 Chrome 打开详情页取正文
 * @returns {{ok:boolean,status:string,text:string,ms:number,title?:string}}
 */
export async function fetchDetailDom(url, opts = {}) {
  const platform = opts.platform || sourceOfUrl(url);
  if (platform === 'BOSS' && opts.securityId) {
    const api = await fetchBossApi(opts.securityId, opts);
    if (api.ok) return api;
  }
  const t0 = Date.now();
  let page = null;
  let ctx = null;
  try {
    const browser = await getBrowser();
    ctx = browser.contexts()[0] || await browser.newContext();
    page = await ctx.newPage();
    // 图片/字体/视频不加载，省时间
    await page.route('**/*', route => {
      const t = route.request().resourceType();
      if (t === 'image' || t === 'media' || t === 'font') return route.abort().catch(() => {});
      return route.continue().catch(() => {});
    }).catch(() => {});
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: opts.timeoutMs ?? 45000 });
    if (res && res.status() >= 400) {
      return { ok: false, status: 'http_' + res.status(), text: '', ms: Date.now() - t0 };
    }
    await page.waitForTimeout(opts.settleMs ?? 1800);
    const got = await page.evaluate(extractInPage, platform);
    const text = String(got.text || '');
    return {
      ok: got.status === 'ok' && text.length >= 60,
      status: got.status,
      text,
      ms: Date.now() - t0,
      title: got.title || ''
    };
  } catch (e) {
    const msg = String(e.message || '');
    const status = /Timeout/i.test(msg) ? 'timeout' : /connect|ECONN|Target closed/i.test(msg) ? 'no_browser' : 'error';
    return { ok: false, status, text: '', ms: Date.now() - t0, error: msg.slice(0, 160) };
  } finally {
    if (page) await page.close().catch(() => {});
  }
}

// 旧的 MCP 通道，留作兜底（现在四平台基本都返回受限，命中率很低）
export async function fetchDetail(url, timeoutMs = 60000) {
  const t0 = Date.now();
  try {
    const res = await callTool('mcp_job_detail', { url }, timeoutMs);
    const job = res.jobDetail || null;
    if (!job) {
      return { ok: false, ms: Date.now() - t0, reason: res.metadata?.status || 'empty', detail: null, text: '' };
    }
    const text = String(job.jobDescription || job.description || job.jobDesc || '').trim();
    return { ok: true, ms: Date.now() - t0, text, detail: job, fields: Object.keys(job) };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, reason: e.message, detail: null, text: '' };
  }
}
