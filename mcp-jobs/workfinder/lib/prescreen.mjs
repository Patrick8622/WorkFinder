// 预筛层：规则只负责把池子压小并给出证据，判断交给模型
import { normalize, expBucket } from './normalize.mjs';
import { loadConfig, compiledDirections } from './config.mjs';

// 岗位族不合：这些标题的岗位基本靠简历迁不过去（通用规则，可由配置关闭）
const OFF_FAMILY = [
  /销售(经理|代表|顾问|总监)?$/, /客户经理/, /电话销售/, /大客户/,
  /(Java|前端|后端|全栈|算法|测试)(开发|工程师)/, /开发工程师/,
  /客服/, /行政/, /人事/, /招聘专员/, /主播/, /运营专员/, /设计师/
];

// 技能标签里体现的能力（通用能力词表，与个人方向无关）
const SKILL_HIT = [
  { tag: '系统类', re: /(ERP|金蝶|用友|SAP|Oracle|EBS|MES|WMS|CRM|OA)/i, w: 3 },
  { tag: '财务类', re: /(财务|会计|核算|税务|成本|预算|总账|报表)/, w: 3 },
  { tag: '数据类', re: /(SQL|Excel|数据分析|BI|Python|Power|Tableau)/i, w: 2 },
  { tag: '项目类', re: /(项目管理|需求|交付|实施)/, w: 2 },
  { tag: '行业类', re: /(制造|软件|IT服务|计算机|咨询|医疗|服务业|互联网)/, w: 1 }
];

const BAD_SIGNALS = [
  { re: /(兼职|临时|实习|日结)/, tag: '兼职或实习' },
  { re: /(外派|驻场海外|常驻|派往|出差海外)/, tag: '外派' },
  { re: /(保险|房产中介|贷款|理财顾问)/, tag: '销售性质' }
];

export function prescreen(job, opts = {}) {
  const cfg = opts.config || loadConfig();
  const directions = opts.directions || compiledDirections(cfg);
  const n = normalize(job);
  const bucket = expBucket(n.exp);
  const minPay = opts.minPay ?? cfg.minPay ?? 0;

  const text = n.title + ' ' + n.tags.join(' ');
  const evidence = [];
  const risks = [];
  let score = 0;

  // 方向：只按使用者自己配置的方向加权，没配置就不猜
  const dirs = directions.filter(d => d.re.test(n.title) || d.re.test(n.tags.join(' ')));
  if (dirs.length) {
    const best = Math.max(...dirs.map(d => d.w));
    score += Math.min(40, best * 7 + (dirs.length - 1) * 3);
    evidence.push('方向：' + dirs.map(d => d.tag).join('/'));
  }

  // 技能
  const skills = SKILL_HIT.filter(s => s.re.test(text));
  if (skills.length) {
    score += Math.min(25, skills.reduce((a, s) => a + s.w, 0) * 2);
    evidence.push('标签：' + skills.map(s => s.tag).join('/'));
  }

  // 经验
  const expScore = { easy: 20, mid: 12, hard: 2, unknown: 9 }[bucket] ?? 9;
  score += expScore;
  if (bucket === 'easy') evidence.push('经验：' + (n.exp || '不限'));
  if (bucket === 'hard') risks.push('经验门槛 ' + n.exp);

  // 薪资
  const payScore = n.salaryMin >= 20000 ? 15 : n.salaryMin >= 15000 ? 12 : n.salaryMin >= 10000 ? 8 : n.salaryMin > 0 ? 4 : 0;
  score += payScore;

  // 硬判定
  const off = cfg.dropOffFamily !== false && OFF_FAMILY.some(re => re.test(n.title));
  const bad = BAD_SIGNALS.filter(b => b.re.test(text));
  bad.forEach(b => risks.push(b.tag));

  // 阈值：配了方向说明用户在挑方向，门槛可以高一点；没配就用宽松门槛，避免新用户一条候选都出不来
  const minScore = directions.length ? 35 : 25;

  let status = 'candidate';
  if (off) status = 'drop:岗族不合';
  else if (bad.some(b => b.tag === '兼职或实习')) status = 'drop:兼职实习';
  else if (bad.some(b => b.tag === '外派')) status = 'drop:外派';
  else if (bad.some(b => b.tag === '销售性质')) status = 'drop:销售性质';
  else if (minPay > 0 && n.salaryMin && n.salaryMin < minPay) status = 'drop:薪资过低';
  else if (directions.length && !dirs.length) status = 'drop:方向不明';
  else if (score < minScore) status = 'drop:分数过低';

  return {
    url: n.url,
    title: n.title,
    company: n.company,
    salary: n.salary,
    salaryMin: n.salaryMin,
    city: n.city,
    address: n.address,
    source: n.source,
    exp: n.exp,
    edu: n.edu,
    industry: n.industry,
    size: n.size,
    tags: n.tags,
    expBucket: bucket,
    score,
    status,
    evidence,
    risks
  };
}

export function prescreenAll(jobs, opts = {}) {
  const all = jobs.map(j => prescreen(j, opts));
  const candidates = all
    .filter(r => r.status === 'candidate')
    .sort((a, b) => b.score - a.score);
  const dropped = all.filter(r => r.status !== 'candidate');
  const reasons = {};
  for (const d of dropped) reasons[d.status] = (reasons[d.status] || 0) + 1;
  return { all, candidates, dropped, reasons, total: jobs.length };
}
