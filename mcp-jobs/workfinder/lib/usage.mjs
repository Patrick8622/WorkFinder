// 模型用量统计：按天按供应商累计请求数与 token，只记在本机 data/usage.json
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './mcp.mjs';

const FILE = path.join(DATA_DIR, 'usage.json');
const KEEP_DAYS = 30;

function today() {
  const d = new Date();
  const p = n => (n < 10 ? '0' + n : '' + n);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function readUsage() {
  try {
    const j = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return j && j.days ? j : { days: {} };
  } catch {
    return { days: {} };
  }
}

export function recordUsage(provider, model, usage) {
  if (!provider) return;
  const data = readUsage();
  const day = today();
  const bucket = data.days[day] || (data.days[day] = {});
  const cur = bucket[provider] || (bucket[provider] = { requests: 0, prompt: 0, completion: 0, model });
  cur.requests += 1;
  cur.prompt += Number(usage?.prompt_tokens || 0);
  cur.completion += Number(usage?.completion_tokens || 0);
  cur.model = model || cur.model;
  cur.lastAt = new Date().toISOString();

  // 只保留最近 N 天
  const keys = Object.keys(data.days).sort();
  while (keys.length > KEEP_DAYS) delete data.days[keys.shift()];

  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(FILE, JSON.stringify(data, null, 2));
  } catch {}
  return cur;
}

/** 今天 + 累计，按供应商汇总 */
export function usageSummary() {
  const data = readUsage();
  const day = today();
  const out = {};
  const add = (src, target) => {
    for (const [name, u] of Object.entries(src || {})) {
      const t = target[name] || (target[name] = { requests: 0, prompt: 0, completion: 0 });
      t.requests += u.requests || 0;
      t.prompt += u.prompt || 0;
      t.completion += u.completion || 0;
      if (u.lastAt) t.lastAt = u.lastAt;
      if (u.model) t.model = u.model;
    }
  };
  add(data.days[day], out.today = {});
  add(Object.values(data.days).reduce((a, d) => {
    for (const [k, v] of Object.entries(d)) {
      const t = a[k] || (a[k] = { requests: 0, prompt: 0, completion: 0 });
      t.requests += v.requests || 0;
      t.prompt += v.prompt || 0;
      t.completion += v.completion || 0;
    }
    return a;
  }, {}), out.total = {});
  out.day = day;
  return out;
}
