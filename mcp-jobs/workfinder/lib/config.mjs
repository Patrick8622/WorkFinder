// 用户配置：workfinder/config.json（不入库，随个人使用生成）
// 缺失时读取 config.example.json 的通用默认值，保证仓库开箱即用不偏向任何个人
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const APP_DIR = path.resolve(here, '..');
export const CONFIG_PATH = path.join(APP_DIR, 'config.json');
const EXAMPLE_PATH = path.join(APP_DIR, 'config.example.json');

export const DEFAULTS = {
  // 采集：留空则要求页面/命令行显式传入
  cities: [],
  keywords: [],
  // 判断层：目标方向由使用者自己定义，空数组表示不做方向加权
  targetDirections: [],
  // 预筛：薪资下限，0 表示不按薪资丢
  minPay: 0,
  // 预筛：是否剔除销售/客服/行政/开发等硬岗族（通用规则，非个人偏好）
  dropOffFamily: true
};

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function loadConfig() {
  const example = readJson(EXAMPLE_PATH) || {};
  const user = readJson(CONFIG_PATH) || {};
  const merged = { ...DEFAULTS, ...example, ...user };
  merged.cities = Array.isArray(merged.cities) ? merged.cities.filter(Boolean) : [];
  merged.keywords = Array.isArray(merged.keywords) ? merged.keywords.filter(Boolean) : [];
  merged.targetDirections = Array.isArray(merged.targetDirections)
    ? merged.targetDirections.filter(d => d && d.tag && d.pattern)
    : [];
  merged.minPay = Number(merged.minPay) || 0;
  return merged;
}

// 只写回使用者自己的采集偏好，其余字段保持原样
export function saveScanPrefs({ cities, keywords }) {
  const current = readJson(CONFIG_PATH) || {};
  if (Array.isArray(cities)) current.cities = cities.filter(Boolean);
  if (Array.isArray(keywords)) current.keywords = keywords.filter(Boolean);
  fs.mkdirSync(APP_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(current, null, 2), 'utf8');
  return loadConfig();
}

// 把配置里的方向规则编译成 { tag, re, w }
export function compiledDirections(cfg = loadConfig()) {
  return cfg.targetDirections.map(d => ({
    tag: d.tag,
    re: new RegExp(d.pattern, d.flags || 'i'),
    w: Number(d.weight) || 3
  }));
}
