// 详情页读取：拿 JD 正文，判断层的地基
import { callTool } from './mcp.mjs';

export async function fetchDetail(url, timeoutMs = 120000) {
  const t0 = Date.now();
  try {
    const res = await callTool('mcp_job_detail', { url }, timeoutMs);
    const job = res.jobDetail || null;
    if (!job) {
      return { ok: false, ms: Date.now() - t0, reason: res.metadata?.status || 'empty', detail: null, text: '' };
    }
    const text = String(job.jobDescription || job.description || job.jobDesc || '').trim();
    return { ok: true, ms: Date.now() - t0, text, detail: job, fields: Object.keys(job) };
  } catch (e) {
    return { ok: false, ms: Date.now() - t0, reason: e.message, detail: null, text: '' };
  }
}
