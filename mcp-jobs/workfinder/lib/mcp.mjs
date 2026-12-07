// MCP 客户端封装：复用 mcp-jobs 的 stdio 服务，进程内单例
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const REPO = path.resolve(here, '..', '..');        // mcp-jobs
export const ROOT = path.resolve(REPO, '..');              // F:\WorkFinder
export const DATA_DIR = path.join(ROOT, 'data');

let clientPromise = null;

export async function getClient() {
  if (!clientPromise) {
    clientPromise = (async () => {
      const client = new Client({ name: 'workfinder', version: '1' });
      const transport = new StdioClientTransport({
        command: process.execPath,
        args: [path.join(REPO, 'dist', 'mcp.js')],
        cwd: REPO,
        env: { ...process.env, MCP_JOBS_PROFILE_POLL_MS: '0' },
        stderr: 'pipe'
      });
      await client.connect(transport);
      return client;
    })();
  }
  return clientPromise;
}

export async function callTool(name, args, timeoutMs = 240000) {
  const client = await getClient();
  const res = await client.callTool({ name, arguments: args }, undefined, { timeout: timeoutMs });
  const text = res?.content?.[0]?.text ?? '';
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

export async function closeClient() {
  if (!clientPromise) return;
  const c = await clientPromise.catch(() => null);
  if (c) await c.close().catch(() => {});
  clientPromise = null;
}

// 把详情页 URL 归一成平台名
export function sourceOf(url) {
  try {
    const h = new URL(url).hostname.replace(/^www\./, '');
    if (h.includes('zhipin')) return 'BOSS';
    if (h.includes('51job')) return '前程无忧';
    if (h.includes('zhaopin')) return '智联';
    if (h.includes('liepin')) return '猎聘';
    return h;
  } catch {
    return '未知';
  }
}
