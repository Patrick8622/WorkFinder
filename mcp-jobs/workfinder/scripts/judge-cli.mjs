// 判断层：预筛候选 → 批量调模型 → 落 data/analysis.json（按 URL 缓存，不重复计费）
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ROOT } from '../lib/mcp.mjs';
import { load } from '../lib/store.mjs';
import { prescreenAll } from '../lib/prescreen.mjs';
import { buildMessages, parseJudgement } from '../lib/prompt.mjs';
import { chat, llmConfig, preferredProvider, providerList } from '../lib/llm.mjs';
import { attachDetails } from '../lib/judge.mjs';
import { loadProfile } from '../lib/profile.mjs';

const args = process.argv.slice(2);
const val = (k, d) => {
  const i = args.indexOf('--' + k);
  return i >= 0 ? args[i + 1] : d;
};

const TOP = Number(val('top', 40));
const BATCH = Number(val('batch', 8));
const FORCE = args.includes('--force');
const OUT = path.join(DATA_DIR, 'analysis.json');

const profile = loadProfile({ 说明: '简历文件缺失，请按岗位字段判断，不要假设候选人背景' });

const db = load();
const { candidates } = prescreenAll(db.jobs);

let cache = { generatedAt: null, model: null, items: [] };
if (fs.existsSync(OUT)) {
  try { cache = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch {}
}
const judged = new Map(cache.items.map(i => [i.url, i]));

const queue = candidates
  .filter(c => FORCE || !judged.has(c.url))
  .slice(0, TOP);

const pref = preferredProvider();
const using = providerList().find(p => p.name === pref) || providerList()[0];
console.log(`候选 ${candidates.length} 条，待判断 ${queue.length} 条，模型 ${using ? using.name + ' / ' + using.model : '未配置'}`);

if (!queue.length) {
  console.log('没有需要新判断的岗位（已全部有缓存）。加 --force 可强制重判。');
  process.exit(0);
}

let done = 0;
for (let i = 0; i < queue.length; i += BATCH) {
  const batch = queue.slice(i, i + BATCH);
  process.stdout.write(`批次 ${Math.floor(i / BATCH) + 1}（${batch.length} 条）… `);
  try {
    const withDetail = await attachDetails(batch, { fetchDetail: !args.includes('--no-detail'), detailDelay: 400 });
    const withText = withDetail.filter(j => j.detailText).length;
    const res = await chat(buildMessages(profile, withDetail), { maxTokens: 3000 });
    const arr = parseJudgement(res.content);
    for (const item of arr) {
      if (!item.url) continue;
      const src = batch.find(b => b.url === item.url);
      judged.set(item.url, {
        url: item.url,
        title: src?.title ?? '',
        company: src?.company ?? '',
        salary: src?.salary ?? '',
        city: src?.city ?? '',
        source: src?.source ?? '',
        verdict: item.verdict,
        score: Number(item.score) || 0,
        reasons: item.reasons ?? [],
        gaps: item.gaps ?? [],
        note: item.note ?? '',
        model: res.model,
        at: new Date().toISOString()
      });
      done++;
    }
    console.log(`成功 ${arr.length} 条（正文 ${withText}/${batch.length}），用量 ${res.usage.total_tokens ?? '?'} tokens`);
  } catch (e) {
    console.log('失败：' + e.message);
    if (/DEEPSEEK_API_KEY/.test(e.message)) {
      console.log('\n先在 .env 里配置 key，然后重跑本命令。');
      break;
    }
  }

  fs.writeFileSync(OUT, JSON.stringify({
    generatedAt: new Date().toISOString(),
    model: llmConfig().model,
    items: [...judged.values()]
  }, null, 1), 'utf8');
}

const all = [...judged.values()];
const byVerdict = {};
for (const a of all) byVerdict[a.verdict] = (byVerdict[a.verdict] || 0) + 1;
console.log(`\n累计判断 ${all.length} 条，分布 ${JSON.stringify(byVerdict)}`);
console.log('已写入 ' + OUT);
