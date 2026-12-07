import { load } from '../lib/store.mjs';
const db = load();
const bySrc = {};
for (const j of db.jobs) (bySrc[j.source] ||= []).push(j);
for (const [src, list] of Object.entries(bySrc)) {
  const keys = {};
  for (const j of list) for (const k of Object.keys(j.raw || {})) keys[k] = (keys[k] || 0) + 1;
  const top = Object.entries(keys).sort((a,b)=>b[1]-a[1]).slice(0, 14).map(([k,v])=>`${k}(${v})`).join(' ');
  console.log(`\n${src} 共 ${list.length} 条`);
  console.log('  字段覆盖:', top);
  const withText = list.filter(j => Object.entries(j.raw||{}).some(([k,v]) => typeof v === 'string' && v.length > 60 && /desc|requir|duty|intro|标签|label|skill/i.test(k)));
  console.log('  含描述性字段:', withText.length, '条');
  const sample = list[0]?.raw || {};
  const txt = Object.entries(sample).filter(([k,v]) => typeof v === 'string' && v.length > 20).slice(0,6).map(([k,v])=>`${k}=${String(v).slice(0,40)}`);
  console.log('  样例:', txt.join(' | '));
}

