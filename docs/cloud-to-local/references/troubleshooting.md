# 云端连不上排查

按顺序查，别跳。

## 0. 先确认端口有没有填错

- 本机 MCP：`127.0.0.1:8000`
- 云端入口：`PUBLIC_HOST:18000`（默认公网端口）
- **云端不要填 8000**，除非你明确把公网端口也设成了 8000 且服务端允许

## A. 本机 MCP 是否真在跑

```bash
curl -s http://127.0.0.1:8000/health
```

不通：先在 MCP 页启动 Server，检查端口占用。

## B. 公网是否真的打通

1. cloud-to-Local 首页：外网通道已连接
2. MCP 页：公网暴露 = 已就绪
3. 云端地址端口应是 **18000**（或你配置的公网端口）

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://PUBLIC_HOST:18000/health
```

| 现象 | 含义 | 处理 |
|---|---|---|
| 本机通、公网 `No route to host` | 网络/安全组 | 服务器放行公网端口 |
| 本机通、公网 `Connection refused` | 到了但没监听/映射 | 启动 MCP；确认公网端口映射 |
| 隧道日志 `port not allowed` | 服务端不允许该口 | 换允许端口（如 18000） |
| 公网也通 | 网络 OK | 再查 Token |

## C. Token

```bash
curl -s -H "Authorization: Bearer YOUR_TOKEN" \
  http://PUBLIC_HOST:18000/health
```

401：Token 不一致，或客户端没带头。

## D. 只有本机地址

看 MCP 日志是否出现：

- `已自动创建公网暴露规则 mcp-auto-expose`
- `未配置公网服务器` / `自动暴露跳过`

处理：

1. 配置页补全服务器地址
2. 打开「自动公网暴露」
3. 首页先连上外网通道，再启 MCP
4. 公网端口填服务器允许的口（默认 18000）

## E. 后连上外网但状态还显示等待

MCP 状态会轮询刷新运行态。停留在 MCP 页几秒，或停一下再启 Server。

## F. 能连但工具失败

| 报错 | 处理 |
|---|---|
| 访问被拒绝 / 不在允许目录 | 改 fileRoot 或换路径 |
| 命令不在白名单 | 加 allowedCommands |
| 超时 | 调高脚本超时 |

## G. 交付检查清单

- [ ] 本机 `/health` 通（`:8000`）
- [ ] 公网 `/health` 通（`:18000`）
- [ ] 云端配置 URL 用的是公网端口，不是 8000
- [ ] 带 Token 不 401
- [ ] 云端 `list_tools` 有结果
