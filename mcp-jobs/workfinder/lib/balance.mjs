// 余额查询：只有部分供应商开放了余额接口，查不到的返回 null，不假装有数据
import { providerList } from './llm.mjs';

const cache = new Map();
const TTL = 5 * 60 * 1000;

async function getJson(url, headers, timeoutMs = 8000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { headers, signal: controller.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(res.status + ' ' + text.slice(0, 120));
    return JSON.parse(text);
  } finally {
    clearTimeout(timer);
  }
}

// 各家的余额接口与字段各不相同，这里逐个抹平成 {currency, total, note}
const FETCHERS = {
  async deepseek(p) {
    const j = await getJson(p.base.replace(/\/$/, '') + '/user/balance', { authorization: 'Bearer ' + p.key });
    const info = (j.balance_infos || [])[0] || {};
    return {
      currency: info.currency || 'CNY',
      total: Number(info.total_balance ?? NaN),
      note: j.is_available === false ? '余额不足，已停用' : ''
    };
  },
  async siliconflow(p) {
    const j = await getJson(p.base.replace(/\/$/, '') + '/user/info', { authorization: 'Bearer ' + p.key });
    const d = j.data || j;
    return { currency: 'CNY', total: Number(d.totalBalance ?? d.balance ?? NaN), note: d.status || '' };
  },
  async moonshot(p) {
    const j = await getJson(p.base.replace(/\/$/, '') + '/users/me/balance', { authorization: 'Bearer ' + p.key });
    const d = j.data || j;
    return { currency: 'CNY', total: Number(d.available_balance ?? NaN), note: '' };
  }
};

/** 返回 { providerName: {currency,total,note,error,checkedAt} | null } */
export async function balances() {
  const out = {};
  const now = Date.now();
  await Promise.all(providerList().map(async p => {
    const fn = FETCHERS[p.name];
    if (!fn) { out[p.name] = null; return; }
    const hit = cache.get(p.name);
    if (hit && now - hit.at < TTL) { out[p.name] = hit.value; return; }
    try {
      const v = { ...(await fn(p)), checkedAt: new Date().toISOString() };
      cache.set(p.name, { at: now, value: v });
      out[p.name] = v;
    } catch (e) {
      const v = { error: String(e.message || e).slice(0, 120), checkedAt: new Date().toISOString() };
      cache.set(p.name, { at: now, value: v });
      out[p.name] = v;
    }
  }));
  return out;
}
