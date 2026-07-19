---
name: cloud-to-local
description: Connect cloud agents to cloud-to-Local (local MCP). Use when configuring remote MCP URL/headers/token, cloud-to-local access, auto public expose status, or troubleshooting cloud agent connectivity to a local MCP server.
agent_created: true
---

# cloud-to-Local 云端 MCP 接入

把本机 `cloud-to-Local` 的 MCP Server 暴露给云端智能体：云端填公网 URL + Token 即可操作本机（受 fileRoot / 命令白名单约束）。

## 职责边界（别写歪）

- **Skill 只负责「怎么连上」**：公网 URL、Token/headers、暴露状态、排障、安全边界。
- **Skill 不负责「能干嘛」的工具清单**：连上 MCP 后，客户端会走协议的 `list_tools` 自动发现工具与参数。
- **不要在 Skill 里维护长篇 tools 目录**（会过期、和协议重复）。最多一句话说明用途。
- **本机已在跑的 Agent 不需要再绕这个 MCP**；这套给云端/远程 Agent 用。

云端 Agent 连上后，直接按已发现的 tools 调用即可；约束以服务端实时返回为准（路径要在 `fileRoot` 内、命令要在白名单内、鉴权要对）。

## 何时使用

- 用户要让云端 Agent / WorkBuddy / Cursor 连本机 MCP（cloud-to-Local）
- 用户问云端 MCP URL、Token、headers 怎么填
- 用户说「MCP 本机能用，云端连不上」

## 前置条件

1. 本机 cloud-to-Local 外网通道已就绪（应用首页已连接，或等价公网入口可用）
2. MCP 页 Server **已启动**
3. MCP 页暴露状态显示 **已就绪**
4. 建议已设置 Token（云端强烈建议）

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
| localPort | MCP 监听端口（默认 8000） |
| remotePort | MCP 配置「远程端口」；`0` 表示等于 localPort |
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
      "url": "http://PUBLIC_HOST:REMOTE_PORT/mcp",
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
   - 远程端口：需要时改；`0` = 同本地
   - 公网主机：有域名就填；否则留空
   - Token：必填（云端）
   - fileRoot / 允许命令：尽量收紧
3. 保存配置 → 启动 Server
4. 确认状态：
   - Server 运行中
   - 公网暴露 = 已就绪
   - 云端地址出现
5. 点「复制云端客户端配置」给云端使用

## 联通性检查

1. 本机健康检查：

```bash
curl -s http://127.0.0.1:8000/health
```

期望：`{"ok":true,...}`

2. 本机 MCP 路径可达：

```bash
curl -s -o /dev/null -w "%{http_code}" http://127.0.0.1:8000/mcp
```

3. 公网路径可达（把主机/端口换成真实值）：

```bash
curl -s -o /dev/null -w "%{http_code}" http://PUBLIC_HOST:REMOTE_PORT/health
```

4. 带 Token 验证：

```bash
curl -s -H "Authorization: Bearer YOUR_TOKEN" http://PUBLIC_HOST:REMOTE_PORT/health
```

更完整排查见 [references/troubleshooting.md](references/troubleshooting.md)。

## 安全底线

- 云端暴露等于把本机文件读写/命令执行放上网，必须开 Token
- `fileRoot` 不要直接整盘，尽量只给工作目录
- `allowedCommands` 只留必要命令
- 优先 HTTPS 反代；裸 HTTP 会明文传 Token
- MCP 停止后，自动代理 `mcp-auto-expose` 会被禁用

## 常见失败对照

| 现象 | 原因 | 处理 |
|---|---|---|
| 只有本机地址，没有云端地址 | 未开自动公网暴露 / 未配外网入口 / 代理创建失败 | 开自动暴露；检查配置；看 MCP 日志 |
| 云端地址有，但连不上 | 外网通道未连接 / 远程端口未放行 | 首页连上外网通道；检查端口与防火墙 |
| 401 / Unauthorized | Token 不对或没带头 | 对齐 Bearer / X-MCP-Token |
| 工具读写被拒 | 路径不在 fileRoot | 收窄或改 fileRoot |
| run_command 失败 | 命令不在白名单 | 加 allowedCommands |

## 交付时怎么说

给用户时只给三样：

1. 云端 URL：`http://host:port/mcp`
2. Header：`Authorization: Bearer <token>`
3. 一句验证：本机 `/health` 通、公网 `/health` 通、带 Token 不 401

连上后工具能力由 MCP 自动发现，不必再贴 tools 列表。  
不要甩长篇原理。用户要配置文件时，直接给可粘贴 JSON。
