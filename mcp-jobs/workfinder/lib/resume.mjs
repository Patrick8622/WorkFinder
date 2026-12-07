// 简历/附件：文本抽取 + 结构化分析 + 多文档存储
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './mcp.mjs';
import { chat } from './llm.mjs';

const OUT = path.join(DATA_DIR, 'resume.json');
export const MAX_DOCS = 8;

function makeId(seed) {
  let h = 0;
  const s = String(seed);
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 0xffffff;
  return 'd' + h.toString(16).padStart(6, '0');
}

// v1（单份简历）自动迁移成 v2 的 documents 数组，旧文件不丢
function loadStore() {
  if (!fs.existsSync(OUT)) return { version: 2, documents: [], updatedAt: null };
  let raw;
  try { raw = JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return { version: 2, documents: [], updatedAt: null }; }
  if (Array.isArray(raw.documents)) return raw;
  if (raw.file || raw.analysis) {
    const doc = {
      id: makeId(raw.file + (raw.uploadedAt || '')),
      file: raw.file || 'resume',
      uploadedAt: raw.uploadedAt || new Date().toISOString(),
      chars: raw.chars || (raw.text || '').length,
      text: raw.text || '',
      analysis: raw.analysis || {},
      model: raw.model || ''
    };
    return { version: 2, documents: [doc], updatedAt: doc.uploadedAt };
  }
  return { version: 2, documents: [], updatedAt: null };
}

function saveStore(store) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  store.updatedAt = new Date().toISOString();
  fs.writeFileSync(OUT, JSON.stringify(store, null, 1), 'utf8');
  return store;
}

function kindOf(file) {
  const ext = path.extname(String(file || '')).toLowerCase();
  if (ext === '.pdf') return 'PDF';
  if (ext === '.docx' || ext === '.doc') return 'Word';
  return '文本';
}

export function listDocuments() {
  const store = loadStore();
  return store.documents.map(d => ({
    id: d.id,
    file: d.file,
    kind: kindOf(d.file),
    uploadedAt: d.uploadedAt,
    chars: d.chars,
    model: d.model,
    analysis: d.analysis || {},
    hasText: Boolean(d.text)
  }));
}

// 兼容旧调用：返回最近一份带分析的文档
export function readResume() {
  const docs = loadStore().documents;
  const list = [...docs].reverse();
  return list.find(d => d.analysis && Object.keys(d.analysis).length) || list[0] || null;
}

export function readAllResumes() {
  return loadStore().documents;
}

export function addDocument({ file, text, analysis, model }) {
  const store = loadStore();
  const now = new Date().toISOString();
  const doc = {
    id: makeId(file + now),
    file,
    kind: kindOf(file),
    uploadedAt: now,
    chars: text.length,
    text: text.slice(0, 15000),
    analysis,
    model
  };
  store.documents.push(doc);
  while (store.documents.length > MAX_DOCS) store.documents.shift();
  saveStore(store);
  return doc;
}

export function removeDocument(id) {
  const store = loadStore();
  const before = store.documents.length;
  store.documents = store.documents.filter(d => d.id !== id);
  if (store.documents.length === before) throw new Error('没有这个文件');
  saveStore(store);
  return store.documents.length;
}

export async function extractText(buffer, filename) {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.pdf') {
    const { PDFParse } = await import('pdf-parse');
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const r = await parser.getText();
      return String(r.text || '').trim();
    } finally {
      try { await parser.destroy(); } catch {}
    }
  }
  if (ext === '.docx') {
    const mod = await import('mammoth');
    const mammoth = mod.default || mod;
    const r = await mammoth.extractRawText({ buffer });
    return String(r.value || '').trim();
  }
  if (ext === '.txt' || ext === '.md') return buffer.toString('utf8').trim();
  if (ext === '.doc') {
    throw new Error('老版 .doc 解析不了，请在 Word 里另存为 .docx 或导出 PDF 再上传');
  }
  throw new Error(`暂不支持 ${ext || '该'} 格式，请上传 PDF / DOCX / TXT`);
}

const SYSTEM = `你是一位在中国大陆求职市场的资深简历顾问，服务对象多为应届生与 1-3 年经验的职场新人。
判断原则：
- 只依据简历里写出来的事实，不脑补经历；信息不足就写“信息不足”，并说明缺什么。
- 不预设赛道。给出 2-3 个真实可行的方向，并说明为什么契合、还差什么。
- 指出“自降身价”的地方：薪资写太低、把强经历埋在后面、求职意向与经历不匹配、只写职责不写结果。
- 语气直接、务实，像朋友帮你改简历，不写套话。
- 输出必须是 JSON，不要 markdown 代码块包裹，不要多余解释。`;

function userPrompt(text, filename) {
  return `文件：${filename}
正文：
"""
${text.slice(0, 12000)}
"""

请输出这个 JSON 结构（键名保持中文，不要增删顶层键）：
{
 "一句话定位": "用一句话概括这个人最值钱的卖点，含学历/经历/技能",
 "匹配度判断": "适合什么类型的公司、什么岗位层级，2 句话以内",
 "赛道": [{"方向": "岗位方向名", "契合度": "高|中|低", "理由": "为什么契合，差什么"}],
 "硬伤": [{"问题": "具体问题", "改法": "具体怎么改，给出可直接抄的写法"}],
 "缺失信息": ["简历里没写但招聘方一定会问的点"],
 "薪资定位": {"区间": "给出区间，如 15-20K", "依据": "依据什么判断，一句话"},
 "搜索关键词": ["在招聘平台上应该搜的 5-8 个关键词"],
 "下一步": ["按优先级排序的 3-5 条行动"]
}`;
}

export function parseJsonLoose(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim();
  const i = s.indexOf('{');
  const j = s.lastIndexOf('}');
  if (i >= 0 && j > i) s = s.slice(i, j + 1);
  return JSON.parse(s);
}

export async function analyzeResume(text, filename) {
  const res = await chat([
    { role: 'system', content: SYSTEM },
    { role: 'user', content: userPrompt(text, filename) }
  ], { maxTokens: 3000, temperature: 0.3 });

  let analysis;
  try {
    analysis = parseJsonLoose(res.content);
  } catch {
    analysis = { 一句话定位: '', 匹配度判断: res.content.slice(0, 800), 赛道: [], 硬伤: [], 缺失信息: [], 薪资定位: {}, 搜索关键词: [], 下一步: [] };
  }
  return { analysis, model: res.model };
}
