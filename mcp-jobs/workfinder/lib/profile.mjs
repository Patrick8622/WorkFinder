// 求职者画像：优先 data/profile.json（个人数据不进仓库），兼容旧的根目录文件名
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ROOT } from './mcp.mjs';

const CANDIDATES = [
  path.join(DATA_DIR, 'profile.json'),
  path.join(ROOT, '我的简历_结构化.json'),
  path.join(DATA_DIR, '我的简历_结构化.json')
];

export function profilePath() {
  return CANDIDATES.find(p => fs.existsSync(p)) || CANDIDATES[0];
}

export function loadProfile(fallback = {}) {
  const file = profilePath();
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
