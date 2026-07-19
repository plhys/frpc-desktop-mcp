# cloud-to-Local

**让云端智能体安全地操作你的本机。**

云端 Agent 本来够不着你的电脑。`cloud-to-Local` 在本机开一个 **MCP Server**，把文件读写、目录浏览、白名单命令、截屏等能力暴露成标准 MCP 接口；云端填 URL + Token 即可接入。

仓库：https://github.com/plhys/cloud-to-Local

---

## 项目特色

| 特色 | 说明 |
|---|---|
| **标准 MCP 协议** | 支持 Streamable HTTP（`/mcp`）与兼容旧客户端的 SSE（`/sse`） |
| **云端即连** | 启动后直接给出云端接入地址，可一键复制客户端配置 |
| **自动公网暴露** | 启动 MCP 时自动挂载本机暴露规则，不用手搓 |
| **鉴权与边界** | Token 鉴权、`fileRoot` 路径沙箱、命令白名单、脚本超时 |
| **本机工具箱** | `read_file` / `write_file` / `list_directory` / `run_command` / `screenshot` |
| **桌面可视化** | 状态、配置、运行日志、启停都在 GUI 里完成 |
| **跨平台** | Windows / macOS / Linux（Electron） |

> 本机已经在跑的 Agent **不必**再绕一层 MCP 调本机；这套主要给 **云端 / 远程智能体** 用。  
> 连上后工具列表由协议 `list_tools` 自动发现，不需要客户端手写工具目录。

---

## 30 秒上手

1. 启动应用，打开 **MCP Server** 页  
2. 设置 **Token**、收窄 **文件根目录**、确认允许命令  
3. 打开 **自动公网暴露**（默认开）→ **保存配置** → **启动 Server**  
4. 确认状态为「运行中」，并出现 **云端地址**  
5. 云端客户端填：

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

更细的接入步骤见 [docs/云端MCP接入教程.md](docs/云端MCP接入教程.md)。  
Skill 包：`docs/cloud-to-local.zip`（可装到 WorkBuddy 等客户端）。

---

## 安全（必读）

这是把本机能力放到网上，请当生产接口对待：

1. **Token 必开**，不要空着给公网  
2. **fileRoot 收窄**到工作目录，不要整盘  
3. **allowedCommands 只留必要命令**  
4. 不用时 **停止 Server**（自动暴露会一并关掉）  
5. 有条件上 HTTPS / 反代；裸 HTTP 会明文传 Token  

---

## 开发

```bash
npm install
# Windows / 部分环境需清除 ELECTRON_RUN_AS_NODE
env -u ELECTRON_RUN_AS_NODE npm run dev

npm run build
npm run build:electron
```

技术栈：Electron + Vue3 + Vite + Element Plus + MCP SDK。

---

## License

[MIT](LICENSE)
