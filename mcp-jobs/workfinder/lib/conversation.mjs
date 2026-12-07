// 对话历史：落 data/chat.json，保证多轮上下文连贯
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './mcp.mjs';

const OUT = path.join(DATA_DIR, 'chat.json');
const MAX_MESSAGES = 60;

export function readHistory() {
  if (!fs.existsSync(OUT)) return { messages: [], updatedAt: null };
  try {
    const raw = JSON.parse(fs.readFileSync(OUT, 'utf8'));
    return { messages: Array.isArray(raw.messages) ? raw.messages : [], updatedAt: raw.updatedAt || null };
  } catch {
    return { messages: [], updatedAt: null };
  }
}

function save(messages) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const trimmed = messages.slice(-MAX_MESSAGES);
  fs.writeFileSync(OUT, JSON.stringify({ messages: trimmed, updatedAt: new Date().toISOString() }, null, 1), 'utf8');
  return trimmed;
}

export function appendTurn({ question, answer, scan }) {
  const { messages } = readHistory();
  const now = new Date().toISOString();
  messages.push({ role: 'user', content: question, at: now });
  messages.push({ role: 'assistant', content: answer, at: now, scan: scan || null });
  return save(messages);
}

export function clearHistory() {
  return save([]);
}

// 给模型的历史：只取最近的对话，且丢掉 scan 之类的附加字段
export function historyForModel(limit = 8) {
  const { messages } = readHistory();
  return messages
    .slice(-limit * 2)
    .map(m => ({ role: m.role, content: m.content }));
}
