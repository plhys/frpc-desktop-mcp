# Skills

本目录存放与 Cloud2Local 配套的 Agent Skills（技能包）。

## cloud-to-local-mcp

通过 Cloud2Local MCP（Streamable HTTP）连接本机/远端 Windows，执行文件读写、命令运行等操作。

- `SKILL.md`：技能说明与用法
- `scripts/mcp-stream.mjs`：带 session 缓存的 MCP 客户端（比每次完整握手更快）
- `cloud-to-local-mcp.skill`：打包好的技能包（可直接导入支持 `.skill` 的客户端）

使用前请在 Cloud2Local 中启动 MCP，并确认公网地址 / Token 与 `SKILL.md` 中的连接信息一致（或按实际环境修改）。
