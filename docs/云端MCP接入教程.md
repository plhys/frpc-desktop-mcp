# cloud-to-Local 云端接入教程

一句话：**本机启动 MCP → 拿到云端地址 → 云端填 URL + Token。**

## 1. 本机准备

1. 打开 **cloud-to-Local**
2. 确保外网可达通道已就绪（应用首页连接成功；或你已有等价公网入口）
3. 打开 **MCP Server** 页：
   - 自动公网暴露：开（默认）
   - 监听端口：如 `8000`
   - 远程端口：`0`（同本地）或自定义
   - 公网主机：有域名就填，没有可留空
   - 鉴权 Token：**必填**
   - 文件根目录 / 允许命令：尽量收紧
4. **保存配置** → **启动 Server**
5. 确认：
   - 状态 = 运行中
   - 公网暴露 = 已就绪
   - 出现「云端地址」

## 2. 云端填什么

```text
http://你的公网主机:远程端口/mcp
```

```http
Authorization: Bearer 你的token
```

页面可直接点 **复制云端客户端配置**。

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

旧客户端把 `/mcp` 改成 `/sse`。

## 3. 最快自检

```bash
# 本机
curl -s http://127.0.0.1:8000/health

# 公网（换成你的）
curl -s -H "Authorization: Bearer YOUR_TOKEN" \
  http://PUBLIC_HOST:REMOTE_PORT/health
```

两条都通，云端就能接。

## 4. 常见坑

| 现象 | 处理 |
|---|---|
| 只有本机地址 | 自动公网暴露是否开启；外网通道是否在线 |
| 公网连不上 | 远程端口、防火墙、服务端放行 |
| 401 | Token / Header 不一致 |
| 能连但读写失败 | 路径不在 fileRoot，或命令不在白名单 |

## 5. 工具能力要不要写进文档？

**不用写长清单。**

- 云端连上后会通过 `list_tools` 自动发现工具和参数
- 文档只写：怎么连、Token、排障、安全边界
- 真正限制行为的是服务端：`fileRoot`、`allowedCommands`、Token

## 6. 安全

- 云端暴露 = 本机能力上网，Token 别空
- fileRoot 别整盘
- 不用时停止 MCP（自动暴露会关闭）

## 7. Skill

仓库内：`docs/cloud-to-local/`  
本机 WorkBuddy 用户级路径：`~/.workbuddy/skills/cloud-to-local`

讨论「云端怎么接 cloud-to-Local」时用；**不是**给本机 Agent 再绕一层调本机。
