---
name: cloud-to-local
description: Connect cloud agents to cloud-to-Local (local MCP). Use when configuring remote MCP URL/headers/token, cloud-to-local access, auto public expose status, or troubleshooting cloud agent connectivity to a local MCP server.
agent_created: true
---

# cloud-to-Local 云端 MCP 接入

把本机 `cloud-to-Local` 的 MCP Server 暴露给云端智能体：云端填**公网 URL + Token** 即可操作本机（受 fileRoot / 命令白名单约束）。

## 职责边界（别写歪）

- **Skill 只负责「怎么连上」**：公网 URL、Token/headers、端口、暴露状态、排障、安全边界。
- **Skill 不负责「能干嘛」的工具清单**：连上 MCP 后，客户端会走协议的 `list_tools` 自动发现工具与参数。
- **不要在 Skill 里维护长篇 tools 目录**（会过期、和协议重复）。最多一句话说明用途。
- **本机已在跑的 Agent 不需要再绕这个 MCP**；这套给云端/远程 Agent 用。

## 关键：两个端口别混

| 名称 | 默认 | 谁用 | 说明 |
|---|---|---|---|
| 本机端口 `localPort` | `8000` | 本机 MCP | 本机监听；云端**不要**直连 |
| 公网端口 `remotePort` | `18000` | 云端智能体 | 公网入口；服务器必须放行 |

映射：

```text
云端 http://PUBLIC_HOST:18000/mcp  -->  本机 127.0.0.1:8000/mcp
```

## 何时使用

- 用户要让云端 Agent / WorkBuddy / Cursor 连本机 MCP（cloud-to-Local）
- 用户问云端 MCP URL、Token、headers 怎么填
- 用户说「MCP 本机能用，云端连不上」
- 用户问该用 8000 还是 18000

## 前置条件

1. 本机 cloud-to-Local 外网通道已就绪（应用首页已连接）
2. MCP 页 Server **已启动**（本机 8000 有服务）
3. MCP 页暴露状态显示 **已就绪**
4. 云端地址端口是 **公网端口（默认 18000）**，不是本机 8000
5. 已设置 Token（云端强烈建议）

## 接入地址规则

本机：

```text
http://127.0.0.1:<localPort>/mcp
```

云端（优先）：

```text
http://<publicHost>:<remotePort>/mcp
```

旧客户端：

```text
http://<publicHost>:<remotePort>/sse
```

字段来源：

| 字段 | 来源 |
|---|---|
| localPort | MCP「本机端口」，默认 8000 |
| remotePort | MCP「公网端口」，默认 **18000**；`0` 才表示等于 localPort |
| publicHost | MCP「公网主机」；空则用应用配置页的服务器地址 |
| proxy name | 自动代理固定名 `mcp-auto-expose` |

## Token / Header

有 Token 时，请求必须带头之一：

```http
Authorization: Bearer <token>
```

或：

```http
X-MCP-Token: <token>
```

也兼容 query：`?token=<token>`（不推荐，易泄露）。

## 云端客户端配置模板

```json
{
  "mcpServers": {
    "cloud-to-local": {
      "url": "http://PUBLIC_HOST:18000/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

WorkBuddy 自定义 MCP（`~/.workbuddy/mcp.json`）常见形态同上（key 名可自定，核心是 `url` + `headers`）。

若客户端只认 SSE，把路径改成 `/sse` 即可。

详细模板见 [references/client-configs.md](references/client-configs.md)。

## 本机侧标准操作

1. 打开 cloud-to-Local，确认外网通道在线
2. MCP 页设置：
   - 自动公网暴露：开
   - 本机端口：8000（本机用）
   - **公网端口：18000**（云端用）
   - 公网主机：有域名就填；否则留空
   - Token：必填（云端）
   - fileRoot / 允许命令：尽量收紧
3. 保存配置 → 启动 Server
4. 确认状态：
   - Server 运行中
   - 公网暴露 = 已就绪
   - 云端地址端口是 18000（不是 8000）
5. 点「复制云端客户端配置」给云端使用

## 服务器放行

| 端口 | 用途 |
|---|---|
| 7000/tcp | 控制通道（客户端连服务器） |
| 18000/tcp（或你设的公网端口） | 云端访问 MCP |

本机一般**不用**为云端访问放行 8000。

## 联通性检查

1. 本机健康检查：

```bash
curl -s http://127.0.0.1:8000/health
```

2. 公网健康检查（注意端口是 18000）：

```bash
curl -s -H "Authorization: Bearer YOUR_TOKEN" \
  http://PUBLIC_HOST:18000/health
```

## 排障速查

| 现象 | 处理 |
|---|---|
| 云端还在连 `:8000` | 改成 `:18000`（公网端口） |
| `port not allowed` | 服务端不允许该公网口，换允许范围（如 18000） |
| `Connection refused` | MCP 没启动，或映射口错了 |
| `No route to host` | 服务器防火墙/安全组未放行公网口 |
| 401 | Token/Header 不一致 |
| 只有本机地址 | 自动暴露未开 / 外网通道未连 |

更细排查见 [references/troubleshooting.md](references/troubleshooting.md)。
