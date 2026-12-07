// 投递台账：记录投了谁、到哪一步
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DATA_DIR } from './mcp.mjs';

const OUT = path.join(DATA_DIR, 'applications.json');

export const STATUSES = ['已投', '面试中', '已通过', '已拒', '放弃'];

function empty() {
  return { version: 1, updatedAt: null, items: [] };
}

export function readApps() {
  if (!fs.existsSync(OUT)) return empty();
  try {
    const d = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    return { version: d.version ?? 1, updatedAt: d.updatedAt ?? null, items: Array.isArray(d.items) ? d.items : [] };
  } catch {
    return empty();
  }
}

function writeApps(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  data.updatedAt = new Date().toISOString();
  fs.writeFileSync(OUT, JSON.stringify(data, null, 1), 'utf8');
  return data;
}

export function stats(items) {
  const byStatus = {};
  for (const s of STATUSES) byStatus[s] = 0;
  for (const i of items) byStatus[i.status] = (byStatus[i.status] || 0) + 1;
  return { total: items.length, byStatus };
}

// 同一岗位重复点只更新，不新增
export function addApp(job) {
  const data = readApps();
  const url = String(job.url || '').trim();
  if (!url) throw new Error('缺少岗位链接，无法入账');
  const exist = data.items.find(i => i.url === url);
  if (exist) return { item: exist, duplicated: true, data };

  const now = new Date().toISOString();
  const item = {
    id: crypto.randomUUID().slice(0, 8),
    url,
    title: job.title || '',
    company: job.company || '',
    salary: job.salary || '',
    city: job.city || '',
    source: job.source || '',
    status: '已投',
    note: job.note || '',
    createdAt: now,
    updatedAt: now,
    timeline: [{ at: now, status: '已投', note: '' }]
  };
  data.items.unshift(item);
  return { item, duplicated: false, data: writeApps(data) };
}

export function updateApp(id, patch) {
  const data = readApps();
  const item = data.items.find(i => i.id === id);
  if (!item) throw new Error('台账里没有这条记录');
  const now = new Date().toISOString();
  let changed = false;

  if (patch.status && STATUSES.includes(patch.status) && patch.status !== item.status) {
    item.status = patch.status;
    item.timeline.push({ at: now, status: patch.status, note: patch.note || '' });
    changed = true;
  } else if (patch.note !== undefined) {
    const last = item.timeline[item.timeline.length - 1];
    if (last) last.note = patch.note;
  }
  if (patch.note !== undefined) {
    item.note = patch.note;
    changed = true;
  }
  if (changed) {
    item.updatedAt = now;
    writeApps(data);
  }
  return item;
}

export function removeApp(id) {
  const data = readApps();
  const idx = data.items.findIndex(i => i.id === id);
  if (idx < 0) throw new Error('台账里没有这条记录');
  const [removed] = data.items.splice(idx, 1);
  writeApps(data);
  return removed;
}

export function appsByUrl() {
  const map = new Map();
  for (const i of readApps().items) map.set(i.url, i);
  return map;
}
