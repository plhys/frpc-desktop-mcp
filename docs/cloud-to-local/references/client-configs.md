# 云端客户端配置模板

## 通用（默认公网端口 18000）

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

## SSE 旧客户端

```json
{
  "mcpServers": {
    "cloud-to-local": {
      "url": "http://PUBLIC_HOST:18000/sse",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

## 说明

- **本机端口 8000 ≠ 公网端口 18000**
- `PUBLIC_HOST` / 公网端口以本机 MCP 页「云端地址」为准
- 无 Token 时不要把服务暴露到公网
- 不同客户端字段名可能是 `url` / `serverUrl` / `sseUrl`，核心仍是地址 + Header
