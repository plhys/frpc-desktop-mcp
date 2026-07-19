# cloud-to-Local

**让云端智能体安全地操作你的本机。**

云端 Agent 本来访问不到你的电脑。`cloud-to-Local` 在本机运行 **MCP Server**，把文件读写、目录浏览、白名单命令、截屏等能力以标准 MCP 接口提供出去；云端只需 URL + Token。

仓库：https://github.com/plhys/cloud-to-Local

---

## 项目特色

| 特色 | 说明 |
|---|---|
| **标准 MCP** | Streamable HTTP（`/mcp`）+ 兼容旧客户端 SSE（`/sse`） |
| **云端即连** | 启动后直接给云端地址，支持一键复制客户端配置 |
| **自动公网暴露** | 启动 MCP 时自动挂载本机暴露规则，免手搓 |
| **鉴权边界** | Token、`fileRoot` 沙箱、命令白名单、超时控制 |
| **本机工具** | 读/写文件、列目录、跑白名单命令、截屏 |
| **可视化** | 状态、配置、日志、启停全在桌面端完成 |
| **跨平台** | Windows / macOS / Linux |

> 本机 Agent **不需要**再套一层 MCP 调自己。  
> 这是给 **云端 / 远程智能体** 用的。连上后工具由 `list_tools` 自动发现。

---

## 快速开始

**先分清端口：** 本机 MCP 默认 `8000`；云端访问默认公网口 **`18000`**。云端不要填 8000。

1. 打开应用 → 首页先连上外网通道  
2. 打开 **MCP Server**  
3. 设 Token、收窄文件根目录、确认允许命令  
4. 本机端口 `8000`，**公网端口 `18000`**，自动公网暴露开启 → 保存 → 启动  
5. 看到「运行中」和 **云端地址**（端口应是 18000）  
6. 云端粘贴：

```json
{
  "mcpServers": {
    "cloud-to-local": {
      "url": "http://公网主机:18000/mcp",
      "headers": {
        "Authorization": "Bearer 你的Token"
      }
    }
  }
}
```

服务器至少放行：控制口 `7000` + 公网业务口 `18000`。

详细教程：[docs/云端MCP接入教程.md](docs/云端MCP接入教程.md)  
Skill 包：`docs/cloud-to-local/`

---

## 安全

1. 公网场景 **Token 必填**  
2. `fileRoot` 不要整盘  
3. 命令白名单尽量短  
4. 不用就停掉 Server  
5. 尽量 HTTPS，避免 Token 明文  

---

## 开发

```bash
npm install
env -u ELECTRON_RUN_AS_NODE npm run dev
npm run build
```

---

## License

[MIT](LICENSE)
