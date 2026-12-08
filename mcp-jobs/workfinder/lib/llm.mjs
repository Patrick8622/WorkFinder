// 模型适配：多供应商按顺序尝试，前一个失败自动切下一个
// 大部分走 OpenAI 兼容接口，Claude 走 Anthropic 原生协议，由这里统一抹平
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, DATA_DIR } from './mcp.mjs';
import { recordUsage } from './usage.mjs';

const PREF_FILE = path.join(DATA_DIR, 'model.json');

function readPref() {
  try {
    const j = JSON.parse(fs.readFileSync(PREF_FILE, 'utf8'));
    return j && j.preferred ? String(j.preferred) : '';
  } catch {
    return '';
  }
}

/** 手动切换的模型（空字符串 = 按顺序自动） */
export function preferredProvider() {
  return readPref();
}

export function setPreferred(name) {
  const want = resolveName(name || '');
  if (!want) {
    try { fs.writeFileSync(PREF_FILE, JSON.stringify({ preferred: '' }, null, 2)); } catch {}
    return '';
  }
  const hit = providerList().find(p => p.name === want);
  if (!hit) {
    const err = new Error(`没接入 ${want}：先在 mcp-jobs/.env 里填对应 key 并重启服务`);
    err.code = 'NO_KEY';
    throw err;
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(PREF_FILE, JSON.stringify({ preferred: want, at: new Date().toISOString() }, null, 2));
  return want;
}

export function loadEnv() {
  const file = path.join(ROOT, 'mcp-jobs', '.env');
  const out = { ...process.env };
  if (fs.existsSync(file)) {
    for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
      if (m && !out[m[1]]) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
  return out;
}

// 预置供应商：base / model 都能用环境变量覆盖，没配 key 的自动跳过
const PRESETS = {
  deepseek: {
    label: 'DeepSeek',
    base: 'https://api.deepseek.com',
    model: 'deepseek-chat',
    keyEnv: 'DEEPSEEK_API_KEY',
    baseEnv: 'DEEPSEEK_BASE_URL',
    modelEnv: 'DEEPSEEK_MODEL'
  },
  zhipu: {
    label: '智谱 GLM',
    base: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4.7-flash',
    keyEnv: 'ZHIPU_API_KEY',
    baseEnv: 'ZHIPU_BASE_URL',
    modelEnv: 'ZHIPU_MODEL'
  },
  doubao: {
    label: '豆包·火山方舟',
    base: 'https://ark.cn-beijing.volces.com/api/v3',
    model: 'doubao-seed-2-1-pro-260915',
    keyEnv: 'ARK_API_KEY',
    baseEnv: 'ARK_BASE_URL',
    modelEnv: 'ARK_MODEL'
  },
  dashscope: {
    label: '通义千问·百炼',
    base: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-turbo',
    keyEnv: 'DASHSCOPE_API_KEY',
    baseEnv: 'DASHSCOPE_BASE_URL',
    modelEnv: 'DASHSCOPE_MODEL'
  },
  siliconflow: {
    label: '硅基流动',
    base: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen3-8B',
    keyEnv: 'SILICONFLOW_API_KEY',
    baseEnv: 'SILICONFLOW_BASE_URL',
    modelEnv: 'SILICONFLOW_MODEL'
  },
  openai: {
    label: 'OpenAI',
    base: 'https://api.openai.com/v1',
    model: 'gpt-5.4-mini',
    keyEnv: 'OPENAI_API_KEY',
    baseEnv: 'OPENAI_BASE_URL',
    modelEnv: 'OPENAI_MODEL'
  },
  gemini: {
    label: 'Gemini',
    base: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    keyEnv: 'GEMINI_API_KEY',
    baseEnv: 'GEMINI_BASE_URL',
    modelEnv: 'GEMINI_MODEL'
  },
  // Claude 不是 OpenAI 协议，走 /v1/messages + x-api-key
  anthropic: {
    label: 'Claude',
    protocol: 'anthropic',
    base: 'https://api.anthropic.com/v1',
    model: 'claude-sonnet-4-6',
    keyEnv: 'ANTHROPIC_API_KEY',
    baseEnv: 'ANTHROPIC_BASE_URL',
    modelEnv: 'ANTHROPIC_MODEL'
  },
  ollama: {
    label: '本地 Ollama',
    base: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5:7b',
    keyEnv: 'OLLAMA_KEY',
    baseEnv: 'OLLAMA_BASE_URL',
    modelEnv: 'OLLAMA_MODEL'
  },
  custom: {
    label: '自定义接口',
    base: '',
    model: '',
    keyEnv: 'CUSTOM_API_KEY',
    baseEnv: 'CUSTOM_BASE_URL',
    modelEnv: 'CUSTOM_MODEL'
  }
};

// 常见别名，写顺序时怎么叫都认
const ALIAS = {
  glm: 'zhipu',
  bigmodel: 'zhipu',
  ark: 'doubao',
  volc: 'doubao',
  volcengine: 'doubao',
  qwen: 'dashscope',
  tongyi: 'dashscope',
  aliyun: 'dashscope',
  gpt: 'openai',
  chatgpt: 'openai',
  claude: 'anthropic',
  google: 'gemini',
  sf: 'siliconflow',
  local: 'ollama'
};

const DEFAULT_ORDER = 'deepseek,zhipu,doubao,dashscope,siliconflow,openai,gemini,anthropic';

// 供应商失败后的冷却，避免每次都先撞一遍死掉的接口
const downUntil = new Map();
// 记住最近一次失败的原因，面板上直接告诉用户是欠费、key 错还是模型没开通
const downReason = new Map();
const COOL_LONG = 10 * 60 * 1000;
const COOL_SHORT = 60 * 1000;

let lastUsed = null;

function resolveName(name) {
  const n = String(name || '').trim().toLowerCase();
  return ALIAS[n] || n;
}

function build(name, env) {
  const key = resolveName(name);
  const p = PRESETS[key];
  if (!p) return null;
  const authKey = env[p.keyEnv] || (key === 'ollama' ? 'ollama' : '');
  const base = String(env[p.baseEnv] || p.base || '').replace(/\/+$/, '');
  const model = env[p.modelEnv] || p.model;
  if (!authKey || !base || !model) return null;
  const protocol = p.protocol || 'openai';
  return {
    name: key,
    label: p.label,
    protocol,
    key: authKey,
    base,
    model,
    url: protocol === 'anthropic' ? base + '/messages' : base + '/chat/completions'
  };
}

/** 按配置顺序返回可用供应商（只含已配 key 的） */
export function providerList() {
  const env = loadEnv();
  const order = String(env.WF_LLM_ORDER || DEFAULT_ORDER)
    .split(/[,\s]+/)
    .map(s => s.trim())
    .filter(Boolean);
  const out = [];
  const seen = new Set();
  for (const name of order) {
    const key = resolveName(name);
    if (key === 'ollama' && String(env.WF_OLLAMA || '') !== '1') continue;
    if (seen.has(key)) continue;
    const p = build(key, env);
    if (p) { out.push(p); seen.add(key); }
  }
  return out;
}

/** 兼容旧调用：返回当前首选供应商的配置 */
export function llmConfig() {
  const first = providerList()[0];
  if (first) return { ...first };
  return { name: 'none', label: '未配置', key: '', base: '', model: 'deepseek-chat', url: '' };
}

/** 全部预置供应商（含没配 key 的），给切换面板用 */
export function providerCatalog() {
  const env = loadEnv();
  return Object.entries(PRESETS)
    .filter(([name]) => name !== 'custom')
    .map(([name, p]) => {
      const ready = name === 'ollama'
        ? String(env.WF_OLLAMA || '') === '1'
        : !!env[p.keyEnv];
      return {
        name,
        label: p.label,
        model: env[p.modelEnv] || p.model,
        keyEnv: p.keyEnv,
        baseEnv: p.baseEnv,
        protocol: p.protocol || 'openai',
        ready
      };
    });
}

/** 给页面看的模型状态 */
export function modelStatus() {
  const now = Date.now();
  const env = loadEnv();
  return {
    order: String(env.WF_LLM_ORDER || DEFAULT_ORDER),
    preferred: preferredProvider(),
    providers: providerList().map(p => ({
      name: p.name,
      label: p.label,
      model: p.model,
      protocol: p.protocol,
      cooling: (downUntil.get(p.name) || 0) > now,
      retryAt: (downUntil.get(p.name) || 0) > now ? new Date(downUntil.get(p.name)).toISOString() : '',
      error: downReason.get(p.name) || ''
    })),
    lastUsed
  };
}

function cool(name, ms) { downUntil.set(name, Date.now() + ms); }

// 把各家五花八门的错误压成一句人话
function shortError(e) {
  if (e.name === 'AbortError') return '超时没响应';
  if (/fetch failed|ENOTFOUND|ECONN|ETIMEDOUT/i.test(e.message || '')) return '网络连不上（可能要代理）';
  const body = String(e.body || '');
  let msg = '';
  try {
    const j = JSON.parse(body);
    msg = j?.error?.message || j?.message || j?.error?.code || '';
  } catch {
    msg = body;
  }
  msg = String(msg || '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const st = e.status ? e.status + ' ' : '';
  if (/Insufficient Balance|insufficient_balance/i.test(body || '')) return `${st}余额不足`;
  if (/令牌已过期|invalid.*api.?key|Unauthorized|authentication/i.test(msg)) return `${st}key 无效或已过期`;
  if (/ModelNotOpen|not activated/i.test(body || '')) return `${st}模型没在控制台开通`;
  return (st + (msg || '调用失败')).slice(0, 110);
}

function httpError(p, status, body) {
  const err = new Error(`${p.label} ${status}: ${String(body || '').slice(0, 200)}`);
  err.status = status;
  err.body = String(body || '');
  return err;
}

// —— OpenAI 兼容协议 ——
// 通义/硅基流动上的 Qwen3 默认带"思考"，一句话也要 10 秒；这类模型关掉思考快 10 倍
function wantsNoThinking(p) {
  if (p.protocol !== 'openai') return false;
  if (!/^(siliconflow|dashscope|custom)$/.test(p.name)) return false;
  return /qwen3|qwen-3|qwq/i.test(String(p.model || ''));
}

async function callOpenAI(p, messages, opts, useJson) {
  const body = {
    model: p.model,
    messages,
    temperature: Math.min(opts.temperature ?? 0.2, 1),
    max_tokens: opts.maxTokens ?? 4096,
    stream: false
  };
  if (wantsNoThinking(p)) body.enable_thinking = false;
  if (useJson) body.response_format = { type: 'json_object' };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 120000);
  let res, text;
  try {
    res = await fetch(p.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + p.key },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    text = await res.text();
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw httpError(p, res.status, text);
  const json = JSON.parse(text);
  return {
    content: json.choices?.[0]?.message?.content ?? '',
    usage: json.usage ?? {},
    model: json.model || p.model
  };
}

// —— Anthropic 协议：system 单独拎出来，消息必须 user/assistant 交替 ——
function toAnthropic(messages) {
  const sys = messages.filter(m => m.role === 'system').map(m => m.content).join('\n\n');
  const list = [];
  for (const m of messages) {
    if (m.role === 'system') continue;
    const role = m.role === 'assistant' ? 'assistant' : 'user';
    const content = String(m.content || '');
    if (list.length && list[list.length - 1].role === role) {
      list[list.length - 1].content += '\n\n' + content;
    } else {
      list.push({ role, content });
    }
  }
  if (!list.length || list[0].role !== 'user') list.unshift({ role: 'user', content: '（继续上面的对话）' });
  return { system: sys, messages: list };
}

async function callAnthropic(p, messages, opts) {
  const conv = toAnthropic(messages);
  const body = {
    model: p.model,
    max_tokens: opts.maxTokens ?? 4096,
    temperature: Math.min(opts.temperature ?? 0.2, 1),
    messages: conv.messages
  };
  if (conv.system) body.system = conv.system;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 120000);
  let res, text;
  try {
    res = await fetch(p.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': p.key,
        'anthropic-version': '2023-06-01'
      },
      body: JSON.stringify(body),
      signal: controller.signal
    });
    text = await res.text();
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw httpError(p, res.status, text);
  const json = JSON.parse(text);
  const content = (json.content || [])
    .filter(c => c && (c.type === 'text' || typeof c.text === 'string'))
    .map(c => c.text || '')
    .join('');
  return { content, usage: json.usage ?? {}, model: json.model || p.model };
}

/**
 * 逐条尝试供应商；401/402/403/404 冷却 10 分钟，429/5xx/超时冷却 60 秒后切下一家。
 * 返回 { content, usage, model, provider }
 */
export async function chat(messages, opts = {}) {
  const pref = preferredProvider();
  const list = providerList();
  if (!list.length) {
    throw new Error(
      '没有可用模型。复制 .env.example 为 mcp-jobs/.env，至少填一个 key（DEEPSEEK / ZHIPU / ARK / DASHSCOPE / OPENAI / GEMINI / ANTHROPIC 任选），然后重启服务。'
    );
  }
  // 手动选过的排最前，其余按配置顺序兜底
  const ordered = pref && list.some(p => p.name === pref)
    ? [...list.filter(p => p.name === pref), ...list.filter(p => p.name !== pref)]
    : list;
  const now = Date.now();
  const live = ordered.filter(p => (downUntil.get(p.name) || 0) <= now);
  const cooling = ordered.filter(p => (downUntil.get(p.name) || 0) > now);
  const attempts = [...live, ...cooling];

  const errors = [];
  for (const p of attempts) {
    try {
      let out;
      try {
        out = p.protocol === 'anthropic'
          ? await callAnthropic(p, messages, opts)
          : await callOpenAI(p, messages, opts, opts.json !== false);
      } catch (e) {
        // 有些免费模型不认 response_format，去掉再试一次
        if (p.protocol === 'openai' && e.status === 400 && opts.json !== false && /response_format|json/i.test(e.body || '')) {
          out = await callOpenAI(p, messages, opts, false);
        } else {
          throw e;
        }
      }
      downUntil.delete(p.name);
      downReason.delete(p.name);
      lastUsed = { provider: p.name, model: out.model, at: new Date().toISOString() };
      recordUsage(p.name, out.model, out.usage);
      return { ...out, provider: p.name };
    } catch (e) {
      const st = e.status;
      if (st === 401 || st === 402 || st === 403 || st === 404) cool(p.name, COOL_LONG);
      else if (st === 429 || (st >= 500 && st < 600) || e.name === 'AbortError' || /fetch failed|ENOTFOUND|ECONN/i.test(e.message || '')) cool(p.name, COOL_SHORT);
      const why = shortError(e);
      downReason.set(p.name, why);
      console.log(`[llm] ${p.name} 失败：${why}`);
      errors.push(`${p.label}(${why})`);
    }
  }
  throw new Error('所有模型都调用失败：' + errors.join(' / ') + '。检查 .env 里的 key 与余额，或调 WF_LLM_ORDER 顺序。');
}
