import { app, desktopCapturer, screen } from "electron";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  isInitializeRequest
} from "@modelcontextprotocol/sdk/types.js";
import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import Logger from "../core/Logger";
import BeanFactory from "../core/BeanFactory";
import { spawn } from "child_process";
import type { Server as HttpServer } from "http";
import ProxyService from "./ProxyService";
import ProxyRepository from "../repository/ProxyRepository";
import ServerService from "./ServerService";
import TunnelProcessService from "./TunnelProcessService";

/** 自动创建的公网暴露代理固定名，避免和用户手动代理冲突 */
const MCP_AUTO_PROXY_NAME = "mcp-auto-expose";

/** MCP 传输模式：默认仅新版 Streamable HTTP，可按需开旧 SSE 或双开 */
type McpTransportMode = "streamable" | "sse" | "both";

interface McpConfig {
  enabled: boolean;
  port: number;
  token: string;
  fileRoot: string;
  scriptTimeout: number;
  allowedCommands: string[];
  /** 启动 MCP 时自动创建/启用公网暴露代理 */
  autoPublicExpose: boolean;
  /** 配置 schema 版本，用于一次性升级迁移 */
  schemaVersion?: number;
  /**
   * 公网映射端口（云端访问用）。
   * 0 表示跟随本地 MCP 端口；默认 18000，避免很多服务端不允许 8000。
   */
  remotePort: number;
  /** 公网主机覆盖；空则用配置页服务器地址 */
  publicHost: string;
  /**
   * 传输模式：
   * - streamable：仅新版 /mcp（默认）
   * - sse：仅旧版 /sse + /messages
   * - both：新旧都开
   */
  transportMode: McpTransportMode;
}

/** 默认公网映射端口（与本机 MCP 端口解耦） */
const DEFAULT_REMOTE_PORT = 18000;

interface McpEndpoints {
  streamableHttp: string;
  sse: string;
  messages: string;
}

interface McpExposeStatus {
  autoExpose: boolean;
  proxyName: string;
  proxyId: string | null;
  remotePort: number | null;
  publicHost: string | null;
  tunnelRunning: boolean;
  ready: boolean;
  message: string;
  endpoints: McpEndpoints | null;
}

interface McpStatus {
  running: boolean;
  port: number;
  connections: number;
  totalRequests: number;
  startTime: number | null;
  logs: LogEntry[];
  endpoints: McpEndpoints | null;
  expose: McpExposeStatus;
}

interface LogEntry {
  time: string;
  level: "INFO" | "SUCCESS" | "ERROR" | "WARNING";
  message: string;
}

type AnyTransport = SSEServerTransport | StreamableHTTPServerTransport;

class McpService {
  private _app: express.Express | null = null;
  private _httpServer: HttpServer | null = null;
  private _transports: Map<string, AnyTransport> = new Map();
  private _status: McpStatus = {
    running: false,
    port: 8000,
    connections: 0,
    totalRequests: 0,
    startTime: null,
    logs: [],
    endpoints: null,
    expose: {
      autoExpose: true,
      proxyName: MCP_AUTO_PROXY_NAME,
      proxyId: null,
      remotePort: null,
      publicHost: null,
      tunnelRunning: false,
      ready: false,
      message: "未启动",
      endpoints: null
    }
  };
  private _config: McpConfig = {
    enabled: false,
    port: 8000,
    token: "",
    // 默认收窄到用户文档目录，避免整盘裸奔
    fileRoot: "",
    scriptTimeout: 30,
    // 编程运行时 + 只读系统命令（已移除 cmd/powershell，避免 Token 泄露后拿到任意 shell）
    allowedCommands: [
      "python",
      "node",
      "pip",
      "npm",
      "where",
      "echo",
      "findstr",
      "tasklist",
      "systeminfo",
      "timeout"
    ],
    // 默认自动公网暴露，启动 MCP 即给出云端可连地址（便利优先）
    autoPublicExpose: true,
    // 配置 schema 版本（>=2 表示已迁移到自动暴露默认开）
    schemaVersion: 2,
    remotePort: DEFAULT_REMOTE_PORT,
    publicHost: "",
    // 默认只开新版 Streamable HTTP，旧 SSE 需用户显式开启
    transportMode: "streamable"
  };
  private _configPath: string;
  private _managedProxyId: string | null = null;

  constructor() {
    const userDataPath = app.getPath("userData");
    this._configPath = path.join(userDataPath, "mcp-config.json");
    try {
      this._config.fileRoot = app.getPath("documents");
    } catch {
      this._config.fileRoot = app.getPath("home");
    }
    this._loadConfig();
    if (!this._config.fileRoot || !String(this._config.fileRoot).trim()) {
      try {
        this._config.fileRoot = app.getPath("documents");
      } catch {
        this._config.fileRoot = app.getPath("home");
      }
    }
    this._status.expose.autoExpose = this._config.autoPublicExpose;
  }

  private _getProxyService(): ProxyService {
    return BeanFactory.getBean("proxyService");
  }

  private _getProxyRepo(): ProxyRepository {
    return BeanFactory.getBean("proxyRepository");
  }

  private _getServerService(): ServerService {
    return BeanFactory.getBean("serverService");
  }

  private _getTunnelProcessService(): TunnelProcessService {
    return BeanFactory.getBean("tunnelProcessService");
  }

  private _effectiveRemotePort(): number {
    const rp = Number(this._config.remotePort);
    if (Number.isFinite(rp) && rp >= 1 && rp <= 65535) {
      return Math.floor(rp);
    }
    return this._config.port;
  }

  /**
   * 公网访问展示名：
   * - https://domain 直接用 origin（不再拼 :18000）
   * - 裸 IP/主机 仍显示 host:remotePort
   */
  private _publicAccessLabel(host: string, port: number): string {
    const raw = (host || "").trim();
    if (!raw) return `:${port}`;
    if (/^https?:\/\//i.test(raw)) {
      try {
        return new URL(raw).origin;
      } catch {
        return raw.replace(/\/+$/, "");
      }
    }
    return `${raw}:${port}`;
  }

  /**
   * 生成 MCP 端点。
   * publicHost 支持：
   * - `https://cloudtolocal.ideasir.com`（域名 HTTPS，推荐）
   * - `http://ip:18000`（完整 URL）
   * - `193.x.x.x` / `host`（自动拼 http://host:remotePort）
   */
  private _buildEndpoints(host: string, port: number): McpEndpoints {
    const raw = (host || "").trim();
    let base: string;

    if (/^https?:\/\//i.test(raw)) {
      try {
        // 只用 origin，避免用户误带 /mcp 路径
        base = new URL(raw).origin;
      } catch {
        base = raw.replace(/\/+$/, "");
      }
    } else if (raw) {
      // host 或 [ipv6] 或 host:port
      const cleaned = raw.replace(/\/+$/, "");
      const hasExplicitPort =
        (/^\[[^\]]+\]:\d+$/.test(cleaned) || // [ipv6]:port
          (/^[^[\]]+:\d+$/.test(cleaned) && cleaned.indexOf(":") === cleaned.lastIndexOf(":")));
      base = hasExplicitPort ? `http://${cleaned}` : `http://${cleaned}:${port}`;
    } else {
      base = `http://127.0.0.1:${port}`;
    }

    return {
      streamableHttp: `${base}/mcp`,
      sse: `${base}/sse`,
      messages: `${base}/messages`
    };
  }

  private _setExposeStatus(partial: Partial<McpExposeStatus>) {
    this._status.expose = {
      ...this._status.expose,
      ...partial,
      autoExpose: this._config.autoPublicExpose,
      proxyName: MCP_AUTO_PROXY_NAME
    };
  }

  private _createDefaultProxy(localPort: number, remotePort: number): ProxyRule {
    return {
      _id: "",
      name: MCP_AUTO_PROXY_NAME,
      type: "tcp",
      localIP: "127.0.0.1",
      localPort: String(localPort),
      remotePort: String(remotePort),
      customDomains: [""],
      locations: [""],
      hostHeaderRewrite: "",
      visitorsModel: "visitors",
      serverUser: "",
      serverName: "",
      secretKey: "",
      bindAddr: "",
      bindPort: null as any,
      subdomain: "",
      basicAuth: false,
      httpUser: "",
      httpPassword: "",
      fallbackTo: "",
      fallbackTimeoutMs: 500,
      https2http: false,
      https2httpCaFile: "",
      https2httpKeyFile: "",
      keepTunnelOpen: false,
      status: 1,
      transport: {
        useEncryption: false,
        useCompression: false,
        proxyProtocolVersion: ""
      }
    };
  }

  /**
   * 启动/配置变更后：确保 MCP 对应的公网暴露规则存在且启用，并刷新公网地址。
   * 失败不阻断 MCP 本地启动，只写入暴露状态与日志。
   */
  private async _ensurePublicExposure(): Promise<void> {
    if (!this._config.autoPublicExpose) {
      this._setExposeStatus({
        ready: false,
        tunnelRunning: false,
        remotePort: null,
        publicHost: null,
        endpoints: null,
        message: "已关闭自动公网暴露（仅本机可访问）"
      });
      return;
    }

    try {
      const serverService = this._getServerService();
      const proxyRepo = this._getProxyRepo();
      const proxyService = this._getProxyService();
      const tunnelClient = this._getTunnelProcessService();

      const hasServer = await serverService.hasServerConfig();
      if (!hasServer) {
        this._setExposeStatus({
          ready: false,
          tunnelRunning: false,
          remotePort: this._effectiveRemotePort(),
          publicHost: null,
          endpoints: null,
          message: "未配置公网服务器，请先在「配置」页填写服务器地址"
        });
        this._addLog("WARNING", "自动暴露跳过：未配置公网服务器");
        return;
      }

      const serverConfig = await serverService.getServerConfig();
      const localPort = this._config.port;
      const remotePort = this._effectiveRemotePort();
      const publicHost = (this._config.publicHost || "").trim() || serverConfig.serverAddr;

      const all = await proxyRepo.findAll();
      let proxy =
        all.find(p => p.name === MCP_AUTO_PROXY_NAME) ||
        (this._managedProxyId
          ? all.find(p => p._id === this._managedProxyId)
          : undefined);

      if (!proxy) {
        const created = await proxyService.insertProxy(
          this._createDefaultProxy(localPort, remotePort)
        );
        proxy = created;
        this._managedProxyId = created._id;
        this._addLog(
          "SUCCESS",
          `已自动创建公网暴露规则 ${MCP_AUTO_PROXY_NAME}: 127.0.0.1:${localPort} -> ${remotePort}`
        );
      } else {
        const needUpdate =
          proxy.type !== "tcp" ||
          String(proxy.localIP) !== "127.0.0.1" ||
          String(proxy.localPort) !== String(localPort) ||
          String(proxy.remotePort) !== String(remotePort) ||
          proxy.status !== 1 ||
          proxy.name !== MCP_AUTO_PROXY_NAME;

        if (needUpdate) {
          const next: ProxyRule = {
            ...proxy,
            name: MCP_AUTO_PROXY_NAME,
            type: "tcp",
            localIP: "127.0.0.1",
            localPort: String(localPort),
            remotePort: String(remotePort),
            status: 1
          };
          await proxyService.updateProxy(next);
          proxy = next;
          this._addLog(
            "INFO",
            `已更新公网暴露规则 ${MCP_AUTO_PROXY_NAME}: 127.0.0.1:${localPort} -> ${remotePort}`
          );
        } else {
          // 确保配置热更新路径也刷新一次（用户可能刚连上外网通道）
          await tunnelClient.reloadTunnelProcess();
        }
        this._managedProxyId = proxy._id;
      }

      const tunnelRunning = tunnelClient.isRunning();
      const publicEndpoints = this._buildEndpoints(publicHost, remotePort);
      const accessLabel = this._publicAccessLabel(publicHost, remotePort);

      this._setExposeStatus({
        proxyId: proxy._id,
        remotePort,
        publicHost,
        tunnelRunning,
        ready: tunnelRunning,
        endpoints: publicEndpoints,
        message: tunnelRunning
          ? `公网已暴露: ${accessLabel}`
          : `规则已就绪，但外网通道未连接。请在首页启动连接后使用 ${accessLabel}`
      });

      if (tunnelRunning) {
        this._addLog(
          "SUCCESS",
          `云端接入: ${publicEndpoints.streamableHttp}`
        );
      } else {
        this._addLog(
          "WARNING",
          `公网规则已配置，但外网通道未连接。首页连接后即可: ${accessLabel}`
        );
      }
    } catch (err) {
      const msg = (err as Error).message || String(err);
      this._setExposeStatus({
        ready: false,
        endpoints: null,
        message: `自动暴露失败: ${msg}`
      });
      this._addLog("ERROR", `自动暴露失败: ${msg}`);
      Logger.error("McpService._ensurePublicExposure", err as Error);
    }
  }

  /** 停止 MCP 时禁用自动代理，避免误暴露 */
  private async _disablePublicExposure(): Promise<void> {
    if (!this._config.autoPublicExpose) {
      this._setExposeStatus({
        ready: false,
        tunnelRunning: false,
        endpoints: null,
        message: "已关闭自动公网暴露"
      });
      return;
    }

    try {
      const proxyRepo = this._getProxyRepo();
      const proxyService = this._getProxyService();
      const tunnelClient = this._getTunnelProcessService();
      const all = await proxyRepo.findAll();
      const proxy =
        all.find(p => p.name === MCP_AUTO_PROXY_NAME) ||
        (this._managedProxyId
          ? all.find(p => p._id === this._managedProxyId)
          : undefined);

      if (proxy && proxy.status === 1) {
        await proxyService.updateProxyStatus(proxy._id, 0);
        this._addLog("INFO", `已禁用公网暴露规则 ${MCP_AUTO_PROXY_NAME}`);
      }

      this._setExposeStatus({
        ready: false,
        tunnelRunning: tunnelClient.isRunning(),
        endpoints: null,
        message: "MCP 已停止，自动公网暴露已关闭"
      });
    } catch (err) {
      this._addLog(
        "WARNING",
        `关闭自动公网暴露失败: ${(err as Error).message || String(err)}`
      );
      Logger.error("McpService._disablePublicExposure", err as Error);
    }
  }

  private _loadConfig(): void {
    try {
      if (fs.existsSync(this._configPath)) {
        // 兼容 PowerShell/编辑器写出的 UTF-8 BOM
        const data = fs
          .readFileSync(this._configPath, "utf-8")
          .replace(/^\uFEFF/, "");
        const parsed = JSON.parse(data) || {};
        // 兼容旧配置字段名
        const legacyAuto = parsed["autoPublicExposeLegacy"];
        if (parsed.autoPublicExpose === undefined && legacyAuto !== undefined) {
          parsed.autoPublicExpose = !!legacyAuto;
          delete parsed["autoPublicExposeLegacy"];
        }
        // 旧默认 remotePort=0 会把公网也映射成 8000，很多服务端不允许。
        // 缺失或 0 时迁移到默认公网口 18000；显式填 0 仍表示“跟随本地”。
        let migratedRemotePort = false;
        if (parsed.remotePort === undefined || parsed.remotePort === null) {
          parsed.remotePort = DEFAULT_REMOTE_PORT;
          migratedRemotePort = true;
        }
        this._config = { ...this._config, ...parsed };
        // 便利优先：从加固默认(false)升级时，自动恢复公网自动暴露为开（仅一次）
        if (parsed.schemaVersion === undefined) {
          this._config.autoPublicExpose = true;
          this._config.schemaVersion = 2;
          this._saveConfig();
        }
        // 旧配置无 transportMode 时默认仅新版；非法值归一化
        this._config.transportMode = this._normalizeTransportMode(
          this._config.transportMode
        );
        if (migratedRemotePort) {
          this._saveConfig();
        }
      }
    } catch (e) {
      Logger.error("McpService._loadConfig", e as Error);
    }
  }

  private _saveConfig(): void {
    try {
      fs.writeFileSync(this._configPath, JSON.stringify(this._config, null, 2));
    } catch (e) {
      Logger.error("McpService._saveConfig", e as Error);
    }
  }

  private _addLog(level: LogEntry["level"], message: string): void {
    const entry: LogEntry = {
      time: new Date().toLocaleTimeString(),
      level,
      message
    };
    this._status.logs.push(entry);
    if (this._status.logs.length > 500) {
      this._status.logs.shift();
    }
    Logger.info("McpService", `[${level}] ${message}`);
  }

  private _refreshConnectionCount(): void {
    this._status.connections = this._transports.size;
  }

  private _normalizeTransportMode(value: unknown): McpTransportMode {
    const v = String(value || "")
      .trim()
      .toLowerCase();
    if (v === "sse" || v === "legacy" || v === "old") return "sse";
    if (v === "both" || v === "all") return "both";
    // streamable / modern / new / 空 / 未知 → 默认新版
    return "streamable";
  }

  private _isStreamableEnabled(mode = this._config.transportMode): boolean {
    return mode === "streamable" || mode === "both";
  }

  private _isLegacySseEnabled(mode = this._config.transportMode): boolean {
    return mode === "sse" || mode === "both";
  }

  private _transportModeLabel(mode = this._config.transportMode): string {
    if (mode === "sse") return "仅旧版 SSE (/sse)";
    if (mode === "both") return "新旧双开 (/mcp + /sse)";
    return "仅新版 Streamable HTTP (/mcp)";
  }

  private _rejectTransportDisabled(
    res: Response,
    kind: "streamable" | "sse"
  ): void {
    const want =
      kind === "streamable"
        ? "Streamable HTTP (/mcp)"
        : "Legacy SSE (/sse)";
    res.status(404).json({
      jsonrpc: "2.0",
      error: {
        code: -32004,
        message: `${want} 已禁用。当前传输模式: ${this._transportModeLabel()}。请在 MCP 配置中切换后重启 Server。`
      },
      id: null
    });
  }

  private _validatePath(filePath: string): string {
    if (!filePath || typeof filePath !== "string") {
      throw new Error("路径不能为空");
    }

    const absPath = path.resolve(filePath);
    const root = path.resolve(this._config.fileRoot);

    // Windows: normalize case for drive letter / path comparison
    const absNorm = process.platform === "win32" ? absPath.toLowerCase() : absPath;
    const rootNorm = process.platform === "win32" ? root.toLowerCase() : root;

    const rootWithSep = rootNorm.endsWith(path.sep)
      ? rootNorm
      : rootNorm + path.sep;

    if (absNorm !== rootNorm && !absNorm.startsWith(rootWithSep)) {
      throw new Error(`访问被拒绝: ${filePath} 不在允许的目录下`);
    }
    return absPath;
  }

  private _checkAuth(req: Request, res: Response): boolean {
    const token = (this._config.token || "").trim();
    if (!token) {
      return true;
    }

    const authHeader = req.headers.authorization || "";
    const headerToken = (req.headers["x-mcp-token"] as string) || "";
    let provided = headerToken;

    if (authHeader.toLowerCase().startsWith("bearer ")) {
      provided = authHeader.slice(7).trim();
    } else if (!provided && typeof req.query.token === "string") {
      provided = req.query.token;
    }

    if (provided !== token) {
      res.status(401).json({
        jsonrpc: "2.0",
        error: {
          code: -32001,
          message: "Unauthorized: invalid or missing token"
        },
        id: null
      });
      this._addLog("WARNING", `鉴权失败: ${req.method} ${req.path}`);
      return false;
    }
    return true;
  }

  private _normalizeCommandName(token: string): string {
    const base = path.basename(token.trim()).toLowerCase();
    // windows: python.exe / powershell.exe / foo.cmd -> bare name
    return base
      .replace(/\.exe$/i, "")
      .replace(/\.cmd$/i, "")
      .replace(/\.bat$/i, "")
      .replace(/\.ps1$/i, "");
  }

  private _isCommandAllowed(command: string): boolean {
    const raw = command.trim();
    if (!raw) return false;

    // strip surrounding quotes from first token
    const first = raw.split(/\s+/)[0].replace(/^["']|["']$/g, "");
    const name = this._normalizeCommandName(first);

    return this._config.allowedCommands.some(
      c => this._normalizeCommandName(String(c)) === name
    );
  }

  private _createMcpServer(): Server {
    const server = new Server(
      { name: "cloud2local", version: "1.0.0" },
      { capabilities: { tools: {} } }
    );

    server.setRequestHandler(ListToolsRequestSchema, async () => {
      return {
        tools: [
          {
            name: "read_file",
            description: "读取文件内容（受 fileRoot 限制）",
            inputSchema: {
              type: "object",
              properties: {
                path: { type: "string", description: "文件路径" }
              },
              required: ["path"]
            }
          },
          {
            name: "write_file",
            description: "写入文件内容（受 fileRoot 限制）",
            inputSchema: {
              type: "object",
              properties: {
                path: { type: "string", description: "文件路径" },
                content: { type: "string", description: "文件内容" }
              },
              required: ["path", "content"]
            }
          },
          {
            name: "list_directory",
            description: "列出目录内容（受 fileRoot 限制）",
            inputSchema: {
              type: "object",
              properties: {
                path: { type: "string", description: "目录路径" }
              },
              required: ["path"]
            }
          },
          {
            name: "run_command",
            description:
              "执行白名单内的系统命令。默认白名单：where/echo/findstr/tasklist/systeminfo/timeout + python/node/pip/npm（cmd/powershell 已默认移除以降低风险，可手动加回）。",
            inputSchema: {
              type: "object",
              properties: {
                command: {
                  type: "string",
                  description:
                    "要执行的命令（首个可执行名必须在 allowedCommands 白名单内）"
                }
              },
              required: ["command"]
            }
          },
          {
            name: "screenshot",
            description: "截取主屏幕，返回 base64 PNG",
            inputSchema: {
              type: "object",
              properties: {
                maxWidth: {
                  type: "number",
                  description: "最大宽度（可选，默认 1280）"
                }
              }
            }
          }
        ]
      };
    });

    server.setRequestHandler(CallToolRequestSchema, async request => {
      const { name, arguments: args = {} } = request.params;
      const start = Date.now();
      this._status.totalRequests++;

      try {
        let result: any;

        switch (name) {
          case "read_file": {
            const filePath = this._validatePath(String(args.path ?? ""));
            if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
              throw new Error(`文件不存在: ${args.path}`);
            }
            result = fs.readFileSync(filePath, "utf-8");
            break;
          }
          case "write_file": {
            const filePath = this._validatePath(String(args.path ?? ""));
            const dir = path.dirname(filePath);
            if (!fs.existsSync(dir)) {
              fs.mkdirSync(dir, { recursive: true });
            }
            fs.writeFileSync(filePath, String(args.content ?? ""), "utf-8");
            result = `成功写入: ${args.path}`;
            break;
          }
          case "list_directory": {
            const dirPath = this._validatePath(String(args.path ?? ""));
            if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
              throw new Error(`目录不存在: ${args.path}`);
            }
            const items = fs.readdirSync(dirPath).map(item => {
              const itemPath = path.join(dirPath, item);
              try {
                const stat = fs.statSync(itemPath);
                return {
                  name: item,
                  type: stat.isDirectory() ? "directory" : "file",
                  size: stat.size
                };
              } catch {
                return { name: item, type: "unknown", size: 0 };
              }
            });
            result = JSON.stringify(items, null, 2);
            break;
          }
          case "run_command": {
            const command = String(args.command ?? "");
            if (!this._isCommandAllowed(command)) {
              throw new Error(
                `命令不在白名单中: ${command.split(/\s+/)[0] || "(empty)"}`
              );
            }

            result = await new Promise<string>((resolve, reject) => {
              const timeoutMs = this._config.scriptTimeout * 1000;
              const proc = spawn(command, {
                shell: true,
                windowsHide: true
              });
              let stdout = "";
              let stderr = "";
              let settled = false;

              const timer = setTimeout(() => {
                if (settled) return;
                settled = true;
                try {
                  proc.kill();
                } catch {
                  /* ignore */
                }
                reject(new Error(`命令超时 (${this._config.scriptTimeout}s)`));
              }, timeoutMs);

              proc.stdout?.on("data", data => {
                stdout += data.toString();
                if (stdout.length > 1024 * 1024) {
                  stdout = stdout.slice(0, 1024 * 1024) + "\n...[truncated]";
                }
              });
              proc.stderr?.on("data", data => {
                stderr += data.toString();
                if (stderr.length > 1024 * 1024) {
                  stderr = stderr.slice(0, 1024 * 1024) + "\n...[truncated]";
                }
              });
              proc.on("close", code => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(`退出码: ${code}\n输出:\n${stdout}\n错误:\n${stderr}`);
              });
              proc.on("error", err => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                reject(err);
              });
            });
            break;
          }
          case "get_server_info": {
            result = JSON.stringify({
              fileRoot: this._config.fileRoot,
              allowedCommands: this._config.allowedCommands,
              os: process.platform,
              osVersion: process.arch,
              port: this._config.port,
              tokenEnabled: !!this._config.token,
              scriptTimeout: this._config.scriptTimeout,
              autoPublicExpose: this._config.autoPublicExpose
            }, null, 2);
            break;
          }
          case "screenshot": {
            const maxWidth = Number(args.maxWidth) || 1280;
            const primary = screen.getPrimaryDisplay();
            const { width, height } = primary.size;
            const scale = Math.min(1, maxWidth / width);
            const thumbWidth = Math.max(1, Math.floor(width * scale));
            const thumbHeight = Math.max(1, Math.floor(height * scale));

            const sources = await desktopCapturer.getSources({
              types: ["screen"],
              thumbnailSize: { width: thumbWidth, height: thumbHeight }
            });

            if (!sources.length) {
              throw new Error("无法获取屏幕源");
            }

            // Prefer primary display source when possible
            const source =
              sources.find(s => s.display_id === String(primary.id)) ||
              sources[0];
            const png = source.thumbnail.toPNG();
            const b64 = png.toString("base64");
            result = {
              format: "png",
              width: thumbWidth,
              height: thumbHeight,
              base64: b64
            };
            // Return as text JSON for broad client compatibility
            result = JSON.stringify(result);
            break;
          }
          default:
            throw new Error(`未知工具: ${name}`);
        }

        const latency = Date.now() - start;
        this._addLog("SUCCESS", `${name} 完成 (${latency}ms)`);

        return {
          content: [{ type: "text", text: String(result) }]
        };
      } catch (error) {
        const latency = Date.now() - start;
        this._addLog(
          "ERROR",
          `${name} 失败 (${latency}ms): ${(error as Error).message}`
        );
        return {
          content: [
            { type: "text", text: `错误: ${(error as Error).message}` }
          ],
          isError: true
        };
      }
    });

    return server;
  }

  private _authMiddleware = (
    req: Request,
    res: Response,
    next: NextFunction
  ) => {
    if (!this._checkAuth(req, res)) {
      return;
    }
    next();
  };

  async start(): Promise<void> {
    if (this._status.running) {
      this._addLog("WARNING", "MCP Server 已在运行中");
      return;
    }

    // 强制 Token：空 Token 时鉴权中间件会放行全部请求，等于裸奔
    const token = String(this._config.token || "").trim();
    if (!token) {
      const msg =
        "未设置鉴权 Token，已拒绝启动。请先生成/填写 Token 并保存后再启动";
      this._addLog("ERROR", msg);
      throw new Error(msg);
    }

    try {
      this._app = express();
      this._app.use(cors());
      this._app.use(express.json({ limit: "4mb" }));
      this._app.use(this._authMiddleware);

      // Health check
      this._app.get("/health", (_req, res) => {
        res.json({
          ok: true,
          running: this._status.running,
          connections: this._status.connections,
          totalRequests: this._status.totalRequests
        });
      });

      const enableStreamable = this._isStreamableEnabled();
      const enableLegacySse = this._isLegacySseEnabled();
      this._addLog(
        "INFO",
        `传输模式: ${this._transportModeLabel()}（streamable=${
          enableStreamable ? "开" : "关"
        }, sse=${enableLegacySse ? "开" : "关"}）`
      );

      // =====================================================================
      // Streamable HTTP (modern MCP clients) — /mcp
      // =====================================================================
      this._app.all("/mcp", async (req, res) => {
        if (!this._isStreamableEnabled()) {
          this._rejectTransportDisabled(res, "streamable");
          return;
        }
        try {
          const sessionId = req.headers["mcp-session-id"] as string | undefined;
          let transport: StreamableHTTPServerTransport | undefined;

          if (sessionId && this._transports.has(sessionId)) {
            const existing = this._transports.get(sessionId);
            if (existing instanceof StreamableHTTPServerTransport) {
              transport = existing;
            } else {
              res.status(400).json({
                jsonrpc: "2.0",
                error: {
                  code: -32000,
                  message:
                    "Bad Request: Session exists but uses a different transport protocol"
                },
                id: null
              });
              return;
            }
          } else if (
            !sessionId &&
            req.method === "POST" &&
            isInitializeRequest(req.body)
          ) {
            transport = new StreamableHTTPServerTransport({
              sessionIdGenerator: () => randomUUID(),
              onsessioninitialized: sid => {
                this._transports.set(sid, transport!);
                this._refreshConnectionCount();
                this._addLog("INFO", `StreamableHTTP 会话建立: ${sid}`);
              }
            });

            transport.onclose = () => {
              const sid = transport!.sessionId;
              if (sid && this._transports.has(sid)) {
                this._transports.delete(sid);
                this._refreshConnectionCount();
                this._addLog("INFO", `StreamableHTTP 会话关闭: ${sid}`);
              }
            };

            const server = this._createMcpServer();
            await server.connect(transport);
          } else {
            res.status(400).json({
              jsonrpc: "2.0",
              error: {
                code: -32000,
                message: "Bad Request: No valid session ID provided"
              },
              id: null
            });
            return;
          }

          await transport.handleRequest(req, res, req.body);
        } catch (error) {
          this._addLog(
            "ERROR",
            `StreamableHTTP 错误: ${(error as Error).message}`
          );
          if (!res.headersSent) {
            res.status(500).json({
              jsonrpc: "2.0",
              error: { code: -32603, message: "Internal server error" },
              id: null
            });
          }
        }
      });

      // =====================================================================
      // Legacy HTTP+SSE — /sse + /messages（默认关闭，transportMode 控制）
      // =====================================================================
      this._app.get("/sse", async (req, res) => {
        if (!this._isLegacySseEnabled()) {
          this._rejectTransportDisabled(res, "sse");
          return;
        }
        try {
          const transport = new SSEServerTransport("/messages", res);
          this._transports.set(transport.sessionId, transport);
          this._refreshConnectionCount();
          this._addLog("INFO", `SSE 客户端连接: ${transport.sessionId}`);

          transport.onclose = () => {
            this._transports.delete(transport.sessionId);
            this._refreshConnectionCount();
            this._addLog("INFO", `SSE 客户端断开: ${transport.sessionId}`);
          };

          const server = this._createMcpServer();
          await server.connect(transport);
        } catch (error) {
          this._addLog("ERROR", `SSE 连接失败: ${(error as Error).message}`);
          if (!res.headersSent) {
            res.status(500).end("SSE connection failed");
          }
        }
      });

      this._app.post("/messages", async (req, res) => {
        if (!this._isLegacySseEnabled()) {
          this._rejectTransportDisabled(res, "sse");
          return;
        }
        const sessionId = req.query.sessionId as string;
        const existing = this._transports.get(sessionId);

        if (!existing) {
          res.status(400).json({ error: "Invalid session" });
          return;
        }

        if (!(existing instanceof SSEServerTransport)) {
          res.status(400).json({
            jsonrpc: "2.0",
            error: {
              code: -32000,
              message:
                "Bad Request: Session exists but uses a different transport protocol"
            },
            id: null
          });
          return;
        }

        try {
          // Pass parsed body so SDK doesn't re-read the stream
          await existing.handlePostMessage(req, res, req.body);
        } catch (error) {
          this._addLog(
            "ERROR",
            `POST /messages 失败: ${(error as Error).message}`
          );
          if (!res.headersSent) {
            res.status(500).json({ error: (error as Error).message });
          }
        }
      });

      await new Promise<void>((resolve, reject) => {
        // 仅监听本机回环：外网走自动穿透，避免局域网未鉴权直连
        this._httpServer = this._app!.listen(
          this._config.port,
          "127.0.0.1",
          () => {
            this._status.running = true;
            this._status.startTime = Date.now();
            this._status.port = this._config.port;
            this._status.endpoints = this._buildEndpoints(
              "127.0.0.1",
              this._config.port
            );
            this._addLog(
              "SUCCESS",
              `MCP Server 启动在 127.0.0.1:${this._config.port}，${this._transportModeLabel()}`
            );
            resolve();
          }
        );

        this._httpServer!.on("error", (err: NodeJS.ErrnoException) => {
          this._status.running = false;
          this._httpServer = null;
          this._app = null;
          if (err.code === "EADDRINUSE") {
            const msg = `端口 ${this._config.port} 已被占用`;
            this._addLog("ERROR", msg);
            reject(new Error(msg));
          } else {
            this._addLog("ERROR", `启动失败: ${err.message}`);
            reject(err);
          }
        });
      });

      // 本地起来后，自动挂公网暴露规则（失败不阻断 MCP）
      await this._ensurePublicExposure();
    } catch (error) {
      this._addLog("ERROR", `启动失败: ${(error as Error).message}`);
      await this._cleanup();
      throw error;
    }
  }

  private async _cleanup(): Promise<void> {
    for (const [sid, transport] of this._transports.entries()) {
      try {
        await transport.close();
      } catch {
        /* ignore */
      }
      this._transports.delete(sid);
    }
    this._refreshConnectionCount();

    if (this._httpServer) {
      await new Promise<void>(resolve => {
        this._httpServer!.close(() => resolve());
        // force close if stuck
        setTimeout(() => resolve(), 2000);
      });
      this._httpServer = null;
    }
    this._app = null;
    this._status.running = false;
    this._status.startTime = null;
    this._status.endpoints = null;
  }

  async stop(): Promise<void> {
    if (!this._status.running && !this._httpServer) {
      return;
    }

    try {
      await this._disablePublicExposure();
      await this._cleanup();
      this._addLog("INFO", "MCP Server 已停止");
    } catch (error) {
      this._addLog("ERROR", `停止失败: ${(error as Error).message}`);
      throw error;
    }
  }

  getConfig(): McpConfig {
    return {
      ...this._config,
      allowedCommands: [...this._config.allowedCommands]
    };
  }

  updateConfig(config: Partial<McpConfig>): void {
    const incoming = config && typeof config === "object" ? config : {};
    const next: McpConfig = {
      ...this._config,
      ...incoming,
      token:
        incoming.token === undefined || incoming.token === null
          ? this._config.token
          : String(incoming.token),
      allowedCommands: Array.isArray(incoming.allowedCommands)
        ? incoming.allowedCommands.map(c => String(c).trim()).filter(Boolean)
        : [...this._config.allowedCommands],
      autoPublicExpose:
        incoming.autoPublicExpose === undefined
          ? this._config.autoPublicExpose
          : !!incoming.autoPublicExpose,
      publicHost:
        incoming.publicHost === undefined || incoming.publicHost === null
          ? this._config.publicHost
          : String(incoming.publicHost).trim(),
      transportMode: this._normalizeTransportMode(
        incoming.transportMode === undefined
          ? this._config.transportMode
          : incoming.transportMode
      )
    };

    const portNum = Number(next.port);
    if (!Number.isFinite(portNum)) {
      throw new Error("端口必须是数字");
    }
    next.port = Math.min(65535, Math.max(1024, Math.floor(portNum)));

    const timeoutNum = Number(next.scriptTimeout);
    if (!Number.isFinite(timeoutNum)) {
      throw new Error("脚本超时必须是数字");
    }
    next.scriptTimeout = Math.min(300, Math.max(1, Math.floor(timeoutNum)));

    if (typeof next.fileRoot !== "string" || !next.fileRoot.trim()) {
      throw new Error("文件根目录不能为空");
    }
    next.fileRoot = path.resolve(next.fileRoot.trim());

    // remotePort: 0=跟随本地端口；默认推荐 18000（公网口，不等于本机 MCP 口）
    const remotePortNum = Number(
      incoming.remotePort !== undefined
        ? incoming.remotePort
        : next.remotePort
    );
    if (!Number.isFinite(remotePortNum)) {
      throw new Error("远程端口必须是数字");
    }
    const rp = Math.floor(remotePortNum);
    if (rp !== 0 && (rp < 1 || rp > 65535)) {
      throw new Error(
        "远程端口范围 0 或 1-65535（0=与本地端口相同；推荐 18000）"
      );
    }
    next.remotePort = rp;

    const prev = { ...this._config };
    this._config = next;
    this._status.expose.autoExpose = next.autoPublicExpose;
    if (!this._status.running) {
      this._status.port = next.port;
    }
    this._saveConfig();
    this._addLog(
      "INFO",
      `配置已更新 (port=${next.port}, remotePort=${
        next.remotePort || next.port
      }, autoExpose=${next.autoPublicExpose ? "开" : "关"}, transport=${
        next.transportMode
      }, token=${next.token ? "已设置" : "未设置"})`
    );
    if (
      this._status.running &&
      prev.transportMode !== next.transportMode
    ) {
      this._addLog(
        "WARNING",
        `传输模式已改为「${this._transportModeLabel(
          next.transportMode
        )}」，需停止并重新启动 MCP Server 后生效`
      );
    }

    // 运行中改穿透相关配置：异步同步代理
    const exposeChanged =
      prev.autoPublicExpose !== next.autoPublicExpose ||
      prev.port !== next.port ||
      prev.remotePort !== next.remotePort ||
      prev.publicHost !== next.publicHost;

    if (this._status.running && exposeChanged) {
      void this._syncExposureAfterConfigChange();
    }
  }

  private async _syncExposureAfterConfigChange(): Promise<void> {
    try {
      if (this._config.autoPublicExpose) {
        await this._ensurePublicExposure();
      } else {
        await this._disablePublicExposure();
      }
    } catch (err) {
      Logger.error("McpService._syncExposureAfterConfigChange", err as Error);
    }
  }

  getStatus(): McpStatus {
    // 刷新外网通道运行态（可能用户在首页刚连上）
    try {
      const tunnelClient = this._getTunnelProcessService();
      const tunnelRunning = tunnelClient.isRunning();
      if (this._status.expose.tunnelRunning !== tunnelRunning) {
        const remotePort =
          this._status.expose.remotePort || this._effectiveRemotePort();
        const publicHost = this._status.expose.publicHost;
        if (
          this._status.running &&
          this._config.autoPublicExpose &&
          tunnelRunning &&
          publicHost
        ) {
          const endpoints = this._buildEndpoints(publicHost, remotePort);
          const accessLabel = this._publicAccessLabel(
            publicHost,
            remotePort
          );
          this._setExposeStatus({
            tunnelRunning: true,
            ready: true,
            endpoints,
            message: `公网已暴露: ${accessLabel}`
          });
        } else if (!tunnelRunning) {
          const accessLabel = publicHost
            ? ` (${this._publicAccessLabel(publicHost, remotePort)})`
            : "";
          this._setExposeStatus({
            tunnelRunning: false,
            ready: false,
            message: this._status.running
              ? this._config.autoPublicExpose
                ? `规则已配置，等待外网通道连接${accessLabel}`
                : "已关闭自动公网暴露"
              : "未启动"
          });
        }
      }
    } catch {
      /* bean 未就绪时忽略 */
    }

    return {
      ...this._status,
      logs: [...this._status.logs],
      endpoints: this._status.endpoints
        ? { ...this._status.endpoints }
        : null,
      expose: {
        ...this._status.expose,
        endpoints: this._status.expose.endpoints
          ? { ...this._status.expose.endpoints }
          : null
      }
    };
  }
}

export default McpService;
