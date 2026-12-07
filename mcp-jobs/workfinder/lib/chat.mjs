// 对话：以库内真实岗位 + 已上传文件为上下文，支持多轮，并给出可一键采集的建议
import { chat } from './llm.mjs';

const SYSTEM = `你是 WorkFinder 的求职顾问，用户是你唯一服务的人。
规则：
- 只能引用给定材料里的岗位和简历事实。没有的岗位不要编，需要更多就说“库里暂时没有，建议去搜 XX 关键词”。
- 回答简洁，先说结论再说理由，控制在 350 字内，除非用户要求展开。
- 给具体到公司、薪资、岗位名的建议，不给“要努力”这类空话。
- 涉及判断岗位好坏时，提一句风险（如外包驻场、销售性质、地址不在目标城市）。
- 用中文口语，不用 markdown 表格。
- 如果这一轮讨论明确了“该搜什么岗位、在哪些城市找”，把它整理成可直接用于招聘网站检索的关键词和城市，并在正文最后用一句口语问用户要不要现在就按这组条件采一轮。
- 必须输出 JSON，结构固定：
{"answer":"给用户看的回答正文","cities":["城市名"],"keywords":["招聘网站搜索词"],"reason":"为什么建议这样搜，一句话"}`;

function compactJobs(jobs) {
  return jobs.slice(0, 28).map(j => {
    const r = (j.reasons || []).slice(0, 2).join('；');
    return `- ${j.title}｜${j.company || '匿名'}｜${j.salary || '面议'}｜${j.city}｜${j.source}｜${j.verdict || '未判'}${j.verdictScore != null ? ' ' + j.verdictScore : ''}${r ? '｜' + r : ''}`;
  }).join('\n');
}

function compactResume(resume, i) {
  const a = resume.analysis || {};
  const lines = [];
  lines.push(`【文件 ${i + 1}：${resume.file}】`);
  if (a['一句话定位']) lines.push('定位：' + a['一句话定位']);
  if (a['薪资定位'] && a['薪资定位'].区间) lines.push('建议薪资：' + a['薪资定位'].区间);
  const tracks = (a['赛道'] || []).map(t => `${t.方向}(${t.契合度})`).join('、');
  if (tracks) lines.push('可行方向：' + tracks);
  const hard = (a['硬伤'] || []).map(h => h.问题).join('；');
  if (hard) lines.push('已知硬伤：' + hard);
  const kw = (a['搜索关键词'] || []).join('、');
  if (kw) lines.push('简历诊断给出的搜索词：' + kw);
  lines.push('原文节选：' + String(resume.text || '').slice(0, 900));
  return lines.join('\n');
}

function contextBlock({ resumes, jobs, stats }) {
  const files = (resumes || []).length
    ? (resumes || []).map(compactResume).join('\n\n')
    : '（用户还没上传任何简历或文件，只能按问题本身回答）';
  return `【库内岗位：共 ${stats.total} 条，已判 ${stats.judged} 条，强推 ${stats.strong} 条；以下是按 AI 分排序的前 ${Math.min(jobs.length, 28)} 条】
${compactJobs(jobs) || '（空）'}

【用户上传的材料】
${files}`;
}

function parseAnswer(raw) {
  let s = String(raw || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) s = fence[1].trim();
  const i = s.indexOf('{');
  const j = s.lastIndexOf('}');
  if (i >= 0 && j > i) s = s.slice(i, j + 1);
  try {
    const o = JSON.parse(s);
    if (!o || typeof o !== 'object') throw new Error('not object');
    return {
      text: String(o.answer || o.回答 || '').trim(),
      scan: {
        cities: Array.isArray(o.cities) ? o.cities.filter(Boolean).slice(0, 4) : [],
        keywords: Array.isArray(o.keywords) ? o.keywords.filter(Boolean).slice(0, 8) : [],
        reason: String(o.reason || '').trim()
      }
    };
  } catch {
    return { text: String(raw || '').trim(), scan: { cities: [], keywords: [], reason: '' } };
  }
}

export async function answer({ question, resumes, jobs, stats, history = [] }) {
  const messages = [
    { role: 'system', content: SYSTEM },
    ...history.map(h => ({ role: h.role, content: h.content })),
    { role: 'user', content: contextBlock({ resumes, jobs, stats }) + '\n\n【用户问题】\n' + question }
  ];

  const res = await chat(messages, { maxTokens: 1400, temperature: 0.4 });
  const parsed = parseAnswer(res.content);
  if (!parsed.text) parsed.text = '模型没给出正文，换个问法试试。';
  return { ...parsed, model: res.model, provider: res.provider };
}
