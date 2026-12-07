// 清点结构化字段：判断层不依赖正文时，还能拿到什么
import { load } from '../lib/store.mjs';

const CANDIDATES = [
  'jobExperience', 'jobDegree', 'brandIndustry', 'brandScaleName', 'brandStageName', 'welfareList', 'skills', 'jobLabels', 'labels',
  'requireEduLevel', 'requireWorkYears', 'workingExp', 'education', 'industryName', 'companySize', 'welfareLabel', 'jobSkillTags',
  'workYearString', 'degreeString', 'industryType1Str', 'companySizeString', 'jobTags', 'property'
];

const db = load();
const bySrc = {};
for (const j of db.jobs) (bySrc[j.source] ||= []).push(j);

for (const [src, list] of Object.entries(bySrc)) {
  const hit = CANDIDATES
    .map(k => [k, list.filter(j => j.raw && j.raw[k] !== undefined && j.raw[k] !== '').length])
    .filter(([, n]) => n > 0);
  console.log(`\n${src}（${list.length} 条）`);
  console.log(hit.length
    ? hit.map(([k, n]) => `${k} ${n}/${list.length}`).join(' | ')
    : '  无结构化要求字段');
  const sample = list.find(j => j.raw && (j.raw.jobExperience || j.raw.workingExp || j.raw.workYearString));
  if (sample) {
    const pick = {};
    for (const [k, v] of Object.entries(sample.raw)) {
      if (CANDIDATES.includes(k)) pick[k] = typeof v === 'object' ? JSON.stringify(v).slice(0, 50) : String(v).slice(0, 40);
    }
    console.log('  样例:', JSON.stringify(pick));
  }
}
