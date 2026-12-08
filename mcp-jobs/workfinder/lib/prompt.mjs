// 判断层提示词：把预筛结果和简历压成一次结构化判断
import { loadConfig } from './config.mjs';

const BASE = `你是求职顾问，为一位真实候选人判断岗位是否值得投。

判断原则：
1. 不给候选人预设赛道，能投哪些方向以候选人背景里写明的为准，由你判断岗位要求是否真的对得上。
2. 判断依据只能是岗位给出的信息（标题、技能标签、经验学历要求、薪资、行业、公司规模，以及 detail 里的岗位正文）和候选人背景。信息不足时明确写"信息不足"，不要编造岗位内容。
2.1 有 detail 时以正文为准：正文里出现"电话销售/外包驻场/需自备客户/长期出差"这类信号，必须在 note 里点出来；正文与标题冲突时信正文。
3. 结论必须区分三档：强推（方向对口且门槛够得着）、可试（方向沾边或门槛略高）、别投（明显不匹配或性价比低）。
4. reasons 写支持投的理由，最多三条，每条不超过 30 字，必须能对应到岗位字段；若结论是"别投"，reasons 最多只写一条客观沾边的事实，否决原因写进 gaps 或 note，别让理由和结论打架。
5. gaps 写补齐成本或风险，最多两条；没有就留空数组。
6. note 一句话实话，可以说"这个岗位其实是销售"这种不适合公开投递的话。

只输出一个 JSON 对象，不要解释，不要 Markdown 代码块。结构固定：
{"items":[{"url":"岗位链接","verdict":"强推|可试|别投","score":0到100整数,"reasons":["..."],"gaps":["..."],"note":"..."}]}
items 里必须包含全部待判断岗位，一条都不能漏，顺序与输入一致。`;

// 方向清单来自使用者自己的 config.json，缺省时不注入任何方向暗示
export function systemPrompt(cfg = loadConfig()) {
  const tags = (cfg.targetDirections || []).map(d => d.tag).filter(Boolean);
  if (!tags.length) return BASE;
  return BASE.replace(
    '1. 不给候选人预设赛道',
    `1. 候选人自己列出了关注方向（${tags.join('、')}），但仍以简历实际能力为准判定，不要因为标题沾边就放行`
  );
}

export function buildMessages(profile, batch, cfg = loadConfig()) {
  const jobs = batch.map((j, i) => ({
    idx: i + 1,
    url: j.url,
    title: j.title,
    company: j.company,
    salary: j.salary,
    city: j.city,
    address: j.address,
    exp: j.exp,
    edu: j.edu,
    industry: j.industry,
    size: j.size,
    tags: j.tags,
    source: j.source,
    detail: j.detailText ? String(j.detailText).slice(0, 1400) : undefined
  }));

  const user = `候选人背景：
${JSON.stringify(profile, null, 1)}

待判断岗位（共 ${jobs.length} 条，每条只需给出一次判断）：
${JSON.stringify(jobs, null, 1)}

请按 URL 一一对应，输出 {"items":[...]} ，共 ${jobs.length} 项。`;

  return [
    { role: 'system', content: systemPrompt(cfg) },
    { role: 'user', content: user }
  ];
}

// 从模型返回里抠出判断结果：兼容数组、{"items":[...]} 包裹、单个对象、多个对象相连
export function parseJudgement(text) {
  let s = String(text || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();

  const pick = v => {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') {
      if (Array.isArray(v.items)) return v.items;
      if (Array.isArray(v.judgements)) return v.judgements;
      const arr = Object.values(v).find(Array.isArray);
      if (arr) return arr;
      if (v.url) return [v]; // 只判断了一条，返回的是单个对象
    }
    return null;
  };

  const tryParse = str => {
    try { return pick(JSON.parse(str)); } catch { return null; }
  };

  let out = tryParse(s);
  if (out) return out;

  // {"..."}{"..."} 这种多个对象首尾相连
  if (/\}\s*\{/.test(s)) {
    out = tryParse('[' + s.replace(/\}\s*\{/g, '},{') + ']');
    if (out) return out;
  }

  // 从第一个 [ 切到最后一个 ]
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start >= 0 && end > start) {
    out = tryParse(s.slice(start, end + 1));
    if (out) return out;
  }

  // 兜底：按花括号配平，把正文里每个完整的 JSON 对象都捞出来
  const objs = [];
  let depth = 0;
  let from = -1;
  let inStr = false;
  let esc = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') { if (depth === 0) from = i; depth++; }
    else if (ch === '}') {
      depth--;
      if (depth === 0 && from >= 0) {
        try { objs.push(JSON.parse(s.slice(from, i + 1))); } catch {}
        from = -1;
      }
    }
  }
  const valid = objs.filter(o => o && o.url);
  if (valid.length) return valid;
  throw new Error('返回里没有可用的判断结果');
}
