// 一次性迁移：把旧的岗位池 JSON（历史产物）导入 data/jobs.json
// 用法：node workfinder/scripts/import-legacy.mjs <旧岗位池.json>
import { importLegacy } from '../lib/scan.mjs';

const file = process.argv[2];
if (!file) {
  console.error('用法：node workfinder/scripts/import-legacy.mjs <旧岗位池.json>');
  process.exit(1);
}
const r = importLegacy(file);
console.log(`导入完成：新增 ${r.added}，已存在 ${r.updated}，库内共 ${r.total} 条`);
