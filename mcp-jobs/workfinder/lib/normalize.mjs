// 字段归一化：把四个平台各自的原始字段压成同一套前端可用的形状
const parseArr = (v) => {
  if (Array.isArray(v)) return v.filter(Boolean).map(String);
  if (typeof v !== 'string' || !v.trim()) return [];
  try {
    const j = JSON.parse(v);
    if (Array.isArray(j)) {
      return j.map(x => (typeof x === 'object' && x ? (x.name ?? x.label ?? '') : x)).filter(Boolean).map(String);
    }
  } catch {}
  return v.split(/[,，、/]/).map(s => s.trim()).filter(Boolean);
};

export function normalize(job) {
  const r = job.raw || {};
  const exp = r.jobExperience || r.workYearString || r.workingExp || '';
  const edu = r.jobDegree || r.degreeString || r.education || r.requireEduLevel || '';
  const industry = r.brandIndustry || r.industryType1Str || r.industryName || '';
  const size = r.brandScaleName || r.companySizeString || r.companySize || '';
  const stage = r.brandStageName || '';

  const tags = [
    ...parseArr(r.skills),
    ...parseArr(r.jobLabels),
    ...parseArr(r.jobTags),
    ...parseArr(r.jobSkillTags),
    ...parseArr(r.labels)
  ];
  const expText = String(exp).replace(/\s+/g, '');
  const eduText = String(edu).replace(/\s+/g, '');
  const uniq = [...new Set(tags)]
    .filter(t => t.length <= 12)
    .filter(t => t !== expText && t !== eduText)
    // 平台标签里混着经验和学历文案，已经在独立字段展示，避免前后矛盾
    .filter(t => !/^(\d+-\d+年|\d+年以内|\d+年以上|\d+年及以上|经验不限|不限|应届|在校)$/.test(t))
    .filter(t => !/^(大专|本科|硕士|博士|中专|学历不限)$/.test(t))
    .slice(0, 8);

  return {
    url: job.url,
    title: job.title || '',
    company: job.company || '',
    salary: job.salary || '',
    salaryMin: job.salaryMin || 0,
    city: job.city || '',
    address: job.address || '',
    source: job.source || '',
    keyword: job.keyword || '',
    exp: expText,
    edu: eduText,
    industry,
    size,
    stage,
    tags: uniq,
    hasDetail: Boolean(job.detailText && job.detailText.length > 100),
    lastSeen: job.lastSeen || '',
    firstSeen: job.firstSeen || ''
  };
}

// 经验门槛分档：够得着（不限/1年内）、1-3年、3年以上
export function expBucket(exp) {
  const s = String(exp || '');
  if (/不限|应届|无经验|在校/.test(s)) return 'easy';

  // 区间取下限：1-3年 是「一年起」，不是「三年」
  const range = s.match(/(\d+(?:\.\d+)?)\s*[-~至到]\s*(\d+(?:\.\d+)?)\s*年/);
  if (range) {
    const low = parseFloat(range[1]);
    if (low < 1) return 'easy';
    return low < 3 ? 'mid' : 'hard';
  }

  const one = s.match(/(\d+(?:\.\d+)?)\s*年/);
  if (!one) return 'unknown';
  const n = parseFloat(one[1]);
  if (n <= 1) return 'easy';
  if (n < 3) return 'mid';
  return 'hard';
}
