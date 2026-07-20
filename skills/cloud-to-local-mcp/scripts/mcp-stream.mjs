#!/usr/bin/env node
/**
 * MCP Streamable HTTP 客户端
 * 
 * 缓存初始化状态，避免每次 call 重复握手。
 * 
 * 用法:
 *   node mcp-stream.mjs <server-name> <tool-name> [params-json]
 *   node mcp-stream.mjs cloud-to-local-remote run_command '{"command":"echo hi"}'
 *   node mcp-stream.mjs cloud-to-local-remote get_server_info
 *   node mcp-stream.mjs cloud-to-local-remote list_directory '{"path":"E:\\AIcode\\tbox"}'
 */

import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';

const CONFIG_PATH = join(homedir(), '.openclaw', 'workspace', 'config', 'mcporter.json');
const STATE_DIR = join(homedir(), '.openclaw', 'workspace', '.cache', 'mcp-stream');
const STATE_FILE = join(STATE_DIR, 'state.json');

// ---- 读取配置 ----
function loadConfig() {
  const raw = readFileSync(CONFIG_PATH, 'utf-8');
  return JSON.parse(raw).mcpServers || {};
}

// ---- 读取/写入状态缓存 ----
function loadState(serverKey) {
  if (!existsSync(STATE_FILE)) return null;
  try {
    const state = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
    return state[serverKey] || null;
  } catch { return null; }
}

function saveState(serverKey, state) {
  if (!existsSync(STATE_DIR)) mkdirSync(STATE_DIR, { recursive: true });
  let all = {};
  if (existsSync(STATE_FILE)) {
    try { all = JSON.parse(readFileSync(STATE_FILE, 'utf-8')); } catch {}
  }
  all[serverKey] = state;
  writeFileSync(STATE_FILE, JSON.stringify(all, null, 2));
}

// ---- 解码（兼容 Windows GBK） ----
function decodeResponse(buffer) {
  // 先试 UTF-8
  let decoder = new TextDecoder('utf-8');
  let text = decoder.decode(buffer);
  // 如果含替换字符或高位字节，试 GBK
  if (text.includes('\uFFFD') || /[\x80-\x9F]/.test(text)) {
    try {
      decoder = new TextDecoder('gbk');
      text = decoder.decode(buffer);
    } catch {}
  }
  return text;
}

// ---- MCP JSON-RPC 调用 ----
async function mcpRequest(url, headers, body, sessionId) {
  const reqHeaders = {
    'Content-Type': 'application/json',
    'Accept': 'application/json, text/event-stream',
    ...headers,
  };
  if (sessionId) {
    reqHeaders['Mcp-Session-Id'] = sessionId;
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: reqHeaders,
    body: JSON.stringify(body),
  });

  const buffer = await res.arrayBuffer();
  const text = decodeResponse(buffer);

  const lines = text.split('\n').filter(l => l.startsWith('data: '));
  for (const line of lines) {
    try {
      const parsed = JSON.parse(line.slice(6));
      if (parsed.error) {
        throw new Error(parsed.error.message || JSON.stringify(parsed.error));
      }
      const newSessionId = res.headers.get('mcp-session-id') || res.headers.get('Mcp-Session-Id');
      return { result: parsed.result, sessionId: newSessionId };
    } catch (e) {
      if (e instanceof SyntaxError) continue;
      throw e;
    }
  }

  // 尝试直接解析整个响应
  try {
    const parsed = JSON.parse(text);
    if (parsed.error) throw new Error(parsed.error.message || JSON.stringify(parsed.error));
    const newSessionId = res.headers.get('mcp-session-id') || res.headers.get('Mcp-Session-Id');
    return { result: parsed.result, sessionId: newSessionId };
  } catch (e) {
    if (e instanceof SyntaxError) throw new Error(`无法解析响应: ${text.slice(0, 200)}`);
    throw e;
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length < 2) {
    console.error('用法: node mcp-stream.mjs <server-name> <tool-name> [params-json]');
    process.exit(1);
  }

  const [serverKey, toolName, paramsJson] = args;
  const params = paramsJson ? JSON.parse(paramsJson) : {};

  // 加载配置
  const servers = loadConfig();
  const server = servers[serverKey];
  if (!server) {
    console.error(`未找到服务器 "${serverKey}"，可用: ${Object.keys(servers).join(', ')}`);
    process.exit(1);
  }

  const { baseUrl, headers = {} } = server;

  // 读取缓存状态
  let state = loadState(serverKey);
  let sessionId = state?.sessionId || null;
  let initialized = state?.initialized || false;

  // 如果未初始化，先做 initialize
  if (!initialized) {
    const initResult = await mcpRequest(baseUrl, headers, {
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: '2024-11-05',
        capabilities: {},
        clientInfo: { name: 'mcp-stream-client', version: '1.0' },
      },
    }, null);

    if (initResult.sessionId) sessionId = initResult.sessionId;

    // 发 initialized 通知（不需要响应）
    await mcpRequest(baseUrl, headers, {
      jsonrpc: '2.0',
      id: 2,
      method: 'notifications/initialized',
      params: {},
    }, sessionId).catch(() => {});

    initialized = true;
    saveState(serverKey, { initialized: true, sessionId });
  }

  // 调用工具
  const callResult = await mcpRequest(baseUrl, headers, {
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: { name: toolName, arguments: params },
  }, sessionId);

  // 更新 sessionId（如果变了）
  if (callResult.sessionId && callResult.sessionId !== sessionId) {
    saveState(serverKey, { initialized: true, sessionId: callResult.sessionId });
  }

  // 输出结果
  const output = callResult.result?.content || callResult.result;
  if (Array.isArray(output)) {
    for (const item of output) {
      if (item.type === 'text') {
        process.stdout.write(item.text);
      } else {
        console.log(JSON.stringify(item, null, 2));
      }
    }
  } else if (output) {
    const str = typeof output === 'string' ? output : JSON.stringify(output, null, 2);
    process.stdout.write(str);
  }
}

main().catch(err => {
  console.error('错误:', err.message);
  process.exit(1);
});
