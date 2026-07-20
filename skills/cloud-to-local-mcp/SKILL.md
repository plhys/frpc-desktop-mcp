---
name: cloud-to-local-mcp
description: 通过 Cloud2Local MCP（Streamable HTTP）连接远端 Windows 机器，执行文件读写、命令运行、脚本执行等操作。当需要操作远端 Windows 机器上的文件、运行命令、查看项目状态、执行 git/node/python 操作时触发。使用优化客户端缓存 session 状态，避免重复握手。
---

# Cloud2Local MCP

通过 MCP 协议连接远端 Windows 机器，受 fileRoot 和命令白名单约束。

> **注意：** 下面「连接信息」里的公网地址 / Token / fileRoot 是示例环境配置。
> 请以 Cloud2Local 客户端启动 MCP 后界面上显示的「云端地址 + Token」为准，并按实际 fileRoot 修改命令中的路径。

## 连接信息

- **mcporter 服务名:** `cloud-to-local-remote`（可按客户端配置自行命名）
- **公网地址:** `https://cloudtolocal.ideasir.com/mcp`（示例，以实际为准）
- **鉴权:** `Authorization: Bearer <token>`
- **远端 OS:** Windows (win32/x64)
- **fileRoot:** `E:\AIcode\tbox`（示例，以实际为准）

## 优化客户端

使用 `scripts/mcp-stream.mjs` 替代 `mcporter call`，避免每次重复握手（~1.5s vs ~5s）。

```bash
node scripts/mcp-stream.mjs <server-name> <tool-name> '<params-json>'
```

**使用示例：**

```bash
# 获取服务端信息
node scripts/mcp-stream.mjs cloud-to-local-remote get_server_info

# 执行命令
node scripts/mcp-stream.mjs cloud-to-local-remote run_command '{"command":"git status"}'
node scripts/mcp-stream.mjs cloud-to-local-remote run_command '{"command":"node -v"}'

# 列出目录
node scripts/mcp-stream.mjs cloud-to-local-remote list_directory '{"path":"E:\\AIcode\\tbox"}'
node scripts/mcp-stream.mjs cloud-to-local-remote list_directory '{"path":"E:\\AIcode\\tbox","depth":2}'

# 读取文件
node scripts/mcp-stream.mjs cloud-to-local-remote read_file '{"path":"E:\\AIcode\\tbox\\package.json"}'

# 运行脚本（避免 Windows 引号转义）
node scripts/mcp-stream.mjs cloud-to-local-remote run_script '{"language":"node","code":"const fs=require(\"fs\");console.log(fs.readdirSync(\".\").join(\"\\n\"))"}'
```

**状态缓存：** `~/.openclaw/workspace/.cache/mcp-stream/state.json`
- 初始化状态自动缓存，后续调用跳过握手
- session 过期后自动重新 init（无需手动清理）

## 可用工具

| 工具 | 用途 |
|------|------|
| `get_server_info` | 查看 fileRoot / allowedCommands / OS |
| `run_command` | 执行命令（受白名单限制） |
| `run_script` | 写临时文件执行脚本（推荐，避免转义） |
| `read_file` | 读取文件（受 fileRoot 限制） |
| `write_file` | 写入文件（受 fileRoot 限制） |
| `list_directory` | 列出目录，可选 depth |
| `screenshot` | 截取主屏幕（返回 base64 PNG） |

## 安全边界

- **fileRoot:** `E:\AIcode\tbox` — 超出此路径的文件操作会被拒绝
- **命令白名单:** python, node, pip, npm, git, powershell, cmd 等（详见 get_server_info）
- 路径要用 Windows 反斜杠转义: `E:\\AIcode\\tbox`

## 常见操作模板

```bash
# git 操作
node scripts/mcp-stream.mjs cloud-to-local-remote run_command '{"command":"cd E:\\AIcode\\tbox && git log --oneline -5"}'

# npm 操作
node scripts/mcp-stream.mjs cloud-to-local-remote run_command '{"command":"cd E:\\AIcode\\tbox\\project && npm install"}'

# 运行 Python 脚本
node scripts/mcp-stream.mjs cloud-to-local-remote run_script '{"language":"python","code":"import os; print(os.listdir(\".\"))"}'

# 读取 JSON 配置文件
node scripts/mcp-stream.mjs cloud-to-local-remote read_file '{"path":"E:\\AIcode\\tbox\\config.json"}'
```
