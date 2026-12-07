// 判断层提示词：把预筛结果和简历压成一次结构化判断
import { loadConfig } from './config.mjs';

const BASE = `你是求职顾问，为一位真实候选人判断岗位是否值得投。

判断原则：
1. 不给候选人预设赛道，能投哪些方向以候选人背景里写明的为准，由你判断岗位要求是否真的对得上。
2. 判断依据只能是岗位给出的信息（标题、技能标签、经验学历要求、薪资、行业、公司规模）和候选人背景。信息不足时明确写"信息不足"，不要编造岗位内容。
3. 结论必须区分三档：强推（方向对口且门槛够得着）、可试（方向沾边或门槛略高）、别投（明显不匹配或性价比低）。
4. reasons 写支持投的理由，最多三条，每条不超过 30 字，必须能对应到岗位字段。
5. gaps 写补齐成本或风险，最多两条；没有就留空数组。
6. note 一句话实话，可以说"这个岗位其实是销售"这种不适合公开投递的话。

只输出 JSON 数组，不要解释，不要 Markdown 代码块。每项结构：
{"url":"岗位链接","verdict":"强推|可试|别投","score":0到100整数,"reasons":["..."],"gaps":["..."],"note":"..."}`;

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
    source: j.source
  }));

  const user = `候选人背景：
${JSON.stringify(profile, null, 1)}

待判断岗位（共 ${jobs.length} 条，每条只需给出一次判断）：
${JSON.stringify(jobs, null, 1)}

请按 URL 一一对应，输出 ${jobs.length} 项的 JSON 数组。`;

  return [
    { role: 'system', content: systemPrompt(cfg) },
    { role: 'user', content: user }
  ];
}

// 从模型返回里抠出 JSON 数组，容忍代码块包裹
export function parseJudgement(text) {
  let s = String(text || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const start = s.indexOf('[');
  const end = s.lastIndexOf(']');
  if (start >= 0 && end > start) s = s.slice(start, end + 1);
  const parsed = JSON.parse(s);
  if (Array.isArray(parsed)) return parsed;
  // json_object 模式下可能被包一层，如 {"items": [...]}
  const firstArray = Object.values(parsed).find(v => Array.isArray(v));
  if (firstArray) return firstArray;
  throw new Error('返回里没有数组');
}
