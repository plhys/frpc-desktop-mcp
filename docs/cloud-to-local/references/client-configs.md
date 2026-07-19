# 云端客户端配置模板

## 通用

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

## SSE 旧客户端

```json
{
  "mcpServers": {
    "cloud-to-local": {
      "url": "http://PUBLIC_HOST:REMOTE_PORT/sse",
      "headers": {
        "Authorization": "Bearer YOUR_TOKEN"
      }
    }
  }
}
```

## 说明

- `PUBLIC_HOST` / `REMOTE_PORT` 以本机 MCP 页「云端地址」为准
- 无 Token 时不要把服务暴露到公网
- 不同客户端字段名可能是 `url` / `serverUrl` / `sseUrl`，核心仍是地址 + Header
