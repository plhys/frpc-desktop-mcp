<template>
  <div class="main">
    <breadcrumb />
    <div class="app-container-breadcrumb">
      <div class="mcp-stack">
        <!-- 状态和控制 -->
        <div class="panel">
          <div class="panel-header">
            <span class="panel-title">MCP Server</span>
            <el-tag :type="status.running ? 'success' : 'danger'" size="large">
              {{ status.running ? "运行中" : "已停止" }}
            </el-tag>
          </div>

          <div class="status-row">
            <el-descriptions :column="2" border size="small" class="status-desc">
              <el-descriptions-item label="本机端口">{{ status.port }}</el-descriptions-item>
              <el-descriptions-item label="连接数">{{ status.connections }}</el-descriptions-item>
              <el-descriptions-item label="请求数">{{ status.totalRequests }}</el-descriptions-item>
              <el-descriptions-item label="运行时间">{{ uptime }}</el-descriptions-item>
              <el-descriptions-item label="公网暴露">
                <el-tag
                  size="small"
                  :type="status.expose.ready ? 'success' : status.running && config.autoPublicExpose ? 'warning' : 'info'"
                >
                  {{ exposeStateText }}
                </el-tag>
              </el-descriptions-item>
              <el-descriptions-item label="公网端口">
                {{
                  status.expose.remotePort ||
                  (config.remotePort > 0 ? config.remotePort : config.port) ||
                  "-"
                }}
              </el-descriptions-item>
            </el-descriptions>

            <div class="action-col">
              <el-button
                type="primary"
                size="large"
                :disabled="status.running"
                :loading="starting"
                @click="startServer"
              >
                启动 Server
              </el-button>
              <el-button
                type="danger"
                size="large"
                :disabled="!status.running"
                :loading="stopping"
                @click="stopServer"
              >
                停止 Server
              </el-button>
            </div>
          </div>

          <div v-if="status.running" class="endpoints">
            <div class="copy-share-row">
              <el-button type="primary" size="small" @click="copyMcpAddressAndToken">
                复制地址 + Token
              </el-button>
              <el-button
                v-if="status.expose.endpoints"
                size="small"
                @click="copyCloudClientConfig"
              >
                复制云端客户端配置
              </el-button>
            </div>

            <div class="ep-title">
              本机地址
              <el-tag size="small" type="info" class="mode-tag">{{ transportModeText }}</el-tag>
            </div>
            <div
              v-if="status.endpoints && isStreamableOn"
              class="ep-item"
            >
              <span class="ep-label">Streamable HTTP</span>
              <code class="ep-code">{{ status.endpoints.streamableHttp }}</code>
              <el-button link type="primary" @click="copyText(status.endpoints.streamableHttp)">
                复制
              </el-button>
            </div>
            <div
              v-if="status.endpoints && isLegacySseOn"
              class="ep-item"
            >
              <span class="ep-label">Legacy SSE</span>
              <code class="ep-code">{{ status.endpoints.sse }}</code>
              <el-button link type="primary" @click="copyText(status.endpoints.sse)">
                复制
              </el-button>
            </div>
            <div
              v-if="status.endpoints && !isStreamableOn && !isLegacySseOn"
              class="expose-msg"
            >
              当前未启用任何传输模式
            </div>

            <div class="ep-title ep-title-gap">云端地址</div>
            <div class="expose-msg">{{ status.expose.message || "等待状态..." }}</div>
            <template v-if="status.expose.endpoints">
              <div v-if="isStreamableOn" class="ep-item">
                <span class="ep-label">云端 /mcp</span>
                <code class="ep-code">{{ status.expose.endpoints.streamableHttp }}</code>
                <el-button
                  link
                  type="primary"
                  @click="copyText(status.expose.endpoints.streamableHttp)"
                >
                  复制
                </el-button>
              </div>
              <div v-if="isLegacySseOn" class="ep-item">
                <span class="ep-label">云端 /sse</span>
                <code class="ep-code">{{ status.expose.endpoints.sse }}</code>
                <el-button link type="primary" @click="copyText(status.expose.endpoints.sse)">
                  复制
                </el-button>
              </div>
            </template>
            <div class="ep-hint">
              本机端口只给本机用。有域名时云端填
              <code>https://域名/mcp</code>；
              无域名时用
              <code>http://IP:公网端口/mcp</code>。
              启动 MCP 会自动创建
              <code>mcp-auto-expose</code>
              （本机 8000 → 服务器 18000，再由 Nginx 反代到域名 443）。
              Header：<code>Authorization: Bearer &lt;token&gt;</code>
              。默认仅新版 /mcp；旧客户端再开 SSE。
            </div>
          </div>
        </div>

        <!-- 工具列表 -->
        <div class="panel">
          <div class="panel-header">
            <span class="panel-title">可用工具</span>
            <el-tag type="info">{{ tools.length }} 个</el-tag>
          </div>
          <div class="tools-grid">
            <div v-for="tool in tools" :key="tool.name" class="tool-item">
              <div class="tool-name">{{ tool.name }}</div>
              <div class="tool-desc">{{ tool.description }}</div>
            </div>
          </div>
        </div>

        <!-- 配置 -->
        <div class="panel">
          <div class="panel-header">
            <span class="panel-title">MCP 配置</span>
          </div>

          <el-form
            ref="formRef"
            :model="config"
            :rules="rules"
            label-width="110px"
            label-position="right"
            class="mcp-form"
            @submit.prevent
          >
            <el-form-item label="本机端口" prop="port">
              <div class="field-line">
                <el-input-number
                  v-model="config.port"
                  :min="1024"
                  :max="65535"
                  controls-position="right"
                  class="field-number"
                />
                <span class="form-tip">本机 MCP 监听口，默认 8000；云端不直连这个口</span>
              </div>
            </el-form-item>

            <el-form-item label="传输模式">
              <div class="field-stack">
                <el-radio-group v-model="config.transportMode" class="field-transport">
                  <el-radio-button value="streamable">仅新版 /mcp</el-radio-button>
                  <el-radio-button value="sse">仅旧版 /sse</el-radio-button>
                  <el-radio-button value="both">新旧双开</el-radio-button>
                </el-radio-group>
                <span class="form-tip">
                  默认只开新版 Streamable HTTP（推荐）。旧客户端才需要 SSE；改完保存后建议重启 MCP Server。
                </span>
              </div>
            </el-form-item>

            <el-form-item label="自动公网暴露">
              <div class="field-line">
                <el-switch v-model="config.autoPublicExpose" />
                <span class="form-tip">开：启动 MCP 时自动映射公网口</span>
              </div>
            </el-form-item>

            <el-form-item label="公网端口" prop="remotePort">
              <div class="field-line">
                <el-input-number
                  v-model="config.remotePort"
                  :min="0"
                  :max="65535"
                  controls-position="right"
                  class="field-number"
                />
                <span class="form-tip">
                  云端访问口，默认 18000；0=跟本机端口相同。服务端要放行这个口
                </span>
              </div>
            </el-form-item>

            <el-form-item label="公网主机">
              <div class="field-stack">
                <el-input
                  v-model="config.publicHost"
                  class="field-full"
                  placeholder="推荐：https://你的域名  或留空用服务器 IP"
                  clearable
                />
                <span class="form-tip">
                  有域名 HTTPS 时填完整地址，例如
                  <code>https://cloudtolocal.ideasir.com</code>
                  （不要只填域名再拼 18000）。映射端口仍用上面的「公网端口」。
                </span>
              </div>
            </el-form-item>

            <el-form-item label="鉴权 Token" prop="token">
              <el-input
                v-model="config.token"
                class="field-full"
                placeholder="云端接入强烈建议设置 Token"
                show-password
                clearable
              >
                <template #append>
                  <el-button @click="generateToken">生成随机</el-button>
                </template>
              </el-input>
              <span style="font-size: 12px; color: #909399; margin-top: 4px; display: block">
                使用加密安全随机源生成 32 字节 Token；生成后请点「保存」才会轮换生效，旧 Token 立即作废
              </span>
            </el-form-item>

            <el-form-item label="文件根目录" prop="fileRoot">
              <div class="field-line field-root">
                <el-input
                  v-model="config.fileRoot"
                  class="field-full"
                  placeholder="限制文件读写范围，例如工作目录路径，不要整盘"
                  clearable
                />
                <el-button @click="selectFileRoot">选择文件夹</el-button>
              </div>
            </el-form-item>

            <el-form-item label="脚本超时" prop="scriptTimeout">
              <div class="field-line">
                <el-input-number
                  v-model="config.scriptTimeout"
                  :min="1"
                  :max="300"
                  controls-position="right"
                  class="field-number"
                />
                <span class="form-tip">秒（run_command 超时时间）</span>
              </div>
            </el-form-item>

            <el-form-item label="允许命令" prop="allowedCommands">
              <el-select
                v-model="config.allowedCommands"
                class="field-full"
                multiple
                filterable
                allow-create
                default-first-option
                collapse-tags
                collapse-tags-tooltip
                placeholder="选择或输入允许的命令名（首个可执行名）"
              >
                <el-option label="python" value="python" />
                <el-option label="node" value="node" />
                <el-option label="pip" value="pip" />
                <el-option label="npm" value="npm" />
                <el-option label="git" value="git" />
                <el-option label="pnpm" value="pnpm" />
                <el-option label="yarn" value="yarn" />
                <el-option label="cmd" value="cmd" />
                <el-option label="powershell" value="powershell" />
                <el-option label="where" value="where" />
                <el-option label="echo" value="echo" />
                <el-option label="findstr" value="findstr" />
                <el-option label="tasklist" value="tasklist" />
                <el-option label="systeminfo" value="systeminfo" />
                <el-option label="timeout" value="timeout" />
              </el-select>
            </el-form-item>

            <el-form-item>
              <el-button type="primary" :loading="saving" @click="saveConfig">
                保存配置
              </el-button>
              <el-button :disabled="saving" @click="loadConfig">重新加载</el-button>
            </el-form-item>
          </el-form>
        </div>

        <!-- 运行日志 -->
        <div class="panel">
          <div class="panel-header">
            <span class="panel-title">运行日志</span>
            <el-tag type="info" size="small">{{ (status.logs || []).length }} 条</el-tag>
          </div>
          <div class="log-box">
            <div
              v-for="(log, idx) in displayLogs"
              :key="idx"
              class="log-line"
              :class="'lv-' + log.level"
            >
              <span class="log-time">{{ log.time }}</span>
              <span class="log-level">{{ log.level }}</span>
              <span class="log-msg">{{ log.message }}</span>
            </div>
            <div v-if="displayLogs.length === 0" class="log-empty">暂无日志</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
import Breadcrumb from "@/layout/compoenets/Breadcrumb.vue";
import { on, removeRouterListeners, send } from "@/utils/ipcUtils";
import { useDebounceFn } from "@vueuse/core";
import type { FormInstance, FormRules } from "element-plus";
import { ElMessage } from "element-plus";
import {
  computed,
  defineComponent,
  onMounted,
  onUnmounted,
  reactive,
  ref
} from "vue";
import { ipcRouters } from "../../../electron/core/IpcRouter";

defineComponent({
  name: "Mcp"
});

type McpEndpoints = {
  streamableHttp: string;
  sse: string;
  messages: string;
};

type McpTransportMode = "streamable" | "sse" | "both";

type McpConfigForm = {
  enabled: boolean;
  port: number;
  token: string;
  fileRoot: string;
  scriptTimeout: number;
  allowedCommands: string[];
  autoPublicExpose: boolean;
  remotePort: number;
  publicHost: string;
  transportMode: McpTransportMode;
};

type McpExposeView = {
  autoExpose: boolean;
  proxyName: string;
  proxyId: string | null;
  remotePort: number | null;
  publicHost: string | null;
  tunnelRunning: boolean;
  ready: boolean;
  message: string;
  endpoints: McpEndpoints | null;
};

type McpStatusView = {
  running: boolean;
  port: number;
  connections: number;
  totalRequests: number;
  startTime: number | null;
  logs: Array<{ time: string; level: string; message: string }>;
  endpoints: McpEndpoints | null;
  expose: McpExposeView;
};

const formRef = ref<FormInstance>();

const emptyExpose = (): McpExposeView => ({
  autoExpose: true,
  proxyName: "mcp-auto-expose",
  proxyId: null,
  remotePort: null,
  publicHost: null,
  tunnelRunning: false,
  ready: false,
  message: "未启动",
  endpoints: null
});

const status = ref<McpStatusView>({
  running: false,
  port: 8000,
  connections: 0,
  totalRequests: 0,
  startTime: null,
  logs: [],
  endpoints: null,
  expose: emptyExpose()
});

const config = reactive<McpConfigForm>({
  enabled: false,
  port: 8000,
  token: "",
  fileRoot: "",
  scriptTimeout: 30,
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
  autoPublicExpose: false,
  remotePort: 18000,
  publicHost: "",
  transportMode: "streamable"
});

const tools = ref([
  { name: "read_file", description: "读取文件内容" },
  { name: "write_file", description: "写入文件内容" },
  { name: "list_directory", description: "列出目录内容" },
  {
    name: "run_command",
    description: "执行白名单命令（含 cmd/powershell 等）"
  },
  { name: "screenshot", description: "截取主屏幕" }
]);

const starting = ref(false);
const stopping = ref(false);
const saving = ref(false);

const rules = reactive<FormRules<McpConfigForm>>({
  port: [
    {
      required: true,
      message: "请填写端口",
      trigger: "change"
    }
  ],
  fileRoot: [
    {
      required: true,
      message: "请填写文件根目录",
      trigger: "blur"
    }
  ],
  scriptTimeout: [
    {
      required: true,
      message: "请填写超时时间",
      trigger: "change"
    }
  ],
  allowedCommands: [
    {
      type: "array",
      required: true,
      message: "至少保留一个允许命令",
      trigger: "change"
    }
  ]
});

const uptime = computed(() => {
  if (!status.value.startTime) return "-";
  const diff = (Date.now() - status.value.startTime) / 1000;
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = Math.floor(diff % 60);
  return `${h}h ${m}m ${s}s`;
});

const displayLogs = computed(() => {
  const logs = status.value.logs || [];
  return logs.slice().reverse().slice(0, 80);
});

const exposeStateText = computed(() => {
  if (!config.autoPublicExpose) return "已关闭";
  if (!status.value.running) return "未启动";
  if (status.value.expose.ready) return "已就绪";
  if (status.value.expose.tunnelRunning) return "同步中";
  return "等待外网通道";
});

function normalizeTransportMode(value: unknown): McpTransportMode {
  const v = String(value || "")
    .trim()
    .toLowerCase();
  if (v === "sse" || v === "legacy" || v === "old") return "sse";
  if (v === "both" || v === "all") return "both";
  return "streamable";
}

const isStreamableOn = computed(
  () => config.transportMode === "streamable" || config.transportMode === "both"
);
const isLegacySseOn = computed(
  () => config.transportMode === "sse" || config.transportMode === "both"
);
const transportModeText = computed(() => {
  if (config.transportMode === "sse") return "仅旧版 SSE";
  if (config.transportMode === "both") return "新旧双开";
  return "仅新版 /mcp";
});

let statusInterval: number | undefined;
let saveTimer: number | undefined;

function plainConfigPayload(): McpConfigForm {
  // 必须是纯对象，不能直接塞 Vue Proxy 进 IPC
  return {
    enabled: !!config.enabled,
    port: Number(config.port) || 8000,
    token: String(config.token ?? ""),
    fileRoot: String(config.fileRoot ?? ""),
    scriptTimeout: Number(config.scriptTimeout) || 30,
    allowedCommands: Array.isArray(config.allowedCommands)
      ? config.allowedCommands.map(c => String(c)).filter(Boolean)
      : [],
    autoPublicExpose: !!config.autoPublicExpose,
    remotePort: Number(config.remotePort) || 0,
    publicHost: String(config.publicHost ?? "").trim(),
    transportMode: normalizeTransportMode(config.transportMode)
  };
}

function applyConfig(data: Partial<McpConfigForm> | null | undefined) {
  if (!data || typeof data !== "object") return;
  config.enabled = !!data.enabled;
  config.port = Number(data.port) || 8000;
  config.token = data.token == null ? "" : String(data.token);
  config.fileRoot = data.fileRoot ? String(data.fileRoot) : "";
  config.scriptTimeout = Number(data.scriptTimeout) || 30;
  config.allowedCommands = Array.isArray(data.allowedCommands)
    ? data.allowedCommands.map(c => String(c))
    : [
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
      ];
  config.autoPublicExpose =
    data.autoPublicExpose === undefined ? false : !!data.autoPublicExpose;
  if (data.remotePort === undefined || data.remotePort === null) {
    config.remotePort = 18000;
  } else {
    const rp = Number(data.remotePort);
    config.remotePort = Number.isFinite(rp) ? Math.floor(rp) : 18000;
  }
  config.publicHost =
    data.publicHost == null ? "" : String(data.publicHost);
  config.transportMode = normalizeTransportMode(
    data.transportMode === undefined ? "streamable" : data.transportMode
  );
}

function clearSaveTimer() {
  if (saveTimer) {
    window.clearTimeout(saveTimer);
    saveTimer = undefined;
  }
}

function copyText(text: string) {
  navigator.clipboard
    .writeText(text)
    .then(() => ElMessage.success("已复制"))
    .catch(() => ElMessage.error("复制失败"));
}

function generateToken() {
  // 必须用 Web Crypto 的安全随机源，绝不用 Math.random（可预测）
  const bytes = new Uint8Array(32);
  window.crypto.getRandomValues(bytes);
  config.token = Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  ElMessage.success("已生成随机 Token，点保存后生效");
}

function selectFileRoot() {
  send(ipcRouters.SYSTEM.selectLocalDirectory, {
    defaultPath: String(config.fileRoot || "").trim() || undefined
  });
}

function preferredMcpUrl(endpoints?: McpEndpoints | null): string {
  if (!endpoints) return "";
  if (isStreamableOn.value && endpoints.streamableHttp) {
    return endpoints.streamableHttp;
  }
  if (isLegacySseOn.value && endpoints.sse) {
    return endpoints.sse;
  }
  return endpoints.streamableHttp || endpoints.sse || "";
}

function copyMcpAddressAndToken() {
  const localUrl = preferredMcpUrl(status.value.endpoints);
  const cloudUrl = preferredMcpUrl(status.value.expose.endpoints);
  const token = String(config.token || "").trim();

  if (!localUrl && !cloudUrl) {
    ElMessage.warning("还没有可用的 MCP 地址");
    return;
  }
  if (!token) {
    ElMessage.warning("当前没有 Token，请先生成并保存");
    return;
  }

  // 优先给可转发的云端地址；没有公网就用本机地址
  const preferredUrl = cloudUrl || localUrl;
  const lines = [
    "Cloud2Local MCP",
    `地址: ${preferredUrl}`,
    `Token: ${token}`,
    `Authorization: Bearer ${token}`
  ];
  if (localUrl && cloudUrl && localUrl !== cloudUrl) {
    lines.push(`本机地址: ${localUrl}`);
    lines.push(`云端地址: ${cloudUrl}`);
  }
  copyText(lines.join("\n"));
}

function copyCloudClientConfig() {
  const url = preferredMcpUrl(status.value.expose.endpoints);
  if (!url) {
    ElMessage.warning("还没有公网地址，或当前传输模式未启用对应入口");
    return;
  }
  const token = String(config.token || "").trim();
  const payload: Record<string, any> = {
    mcpServers: {
      "cloud-to-local": {
        url,
        ...(token
          ? {
              headers: {
                Authorization: `Bearer ${token}`
              }
            }
          : {})
      }
    }
  };
  copyText(JSON.stringify(payload, null, 2));
}

function loadStatus() {
  send(ipcRouters.MCP.getStatus);
}

function loadConfig() {
  send(ipcRouters.MCP.getConfig);
}

function startServer() {
  if (!String(config.token || "").trim()) {
    ElMessage.warning("请先生成/填写鉴权 Token 并保存，再启动 MCP Server");
    return;
  }
  starting.value = true;
  send(ipcRouters.MCP.start);
}

function stopServer() {
  stopping.value = true;
  send(ipcRouters.MCP.stop);
}

const saveConfig = useDebounceFn(() => {
  if (!formRef.value) {
    doSave();
    return;
  }
  formRef.value.validate(valid => {
    if (!valid) {
      ElMessage.warning("请先完善配置项");
      return;
    }
    doSave();
  });
}, 200);

function doSave() {
  if (saving.value) return;
  saving.value = true;
  clearSaveTimer();
  saveTimer = window.setTimeout(() => {
    if (saving.value) {
      saving.value = false;
      ElMessage.error("保存超时，请重试");
    }
  }, 8000);

  try {
    send(ipcRouters.MCP.updateConfig, plainConfigPayload());
  } catch (err) {
    clearSaveTimer();
    saving.value = false;
    ElMessage.error(`保存失败: ${(err as Error).message || "IPC 发送异常"}`);
  }
}

onMounted(() => {
  on(ipcRouters.MCP.getStatus, (data: McpStatusView) => {
    if (data) {
      status.value = {
        running: !!data.running,
        port: Number(data.port) || 8000,
        connections: Number(data.connections) || 0,
        totalRequests: Number(data.totalRequests) || 0,
        startTime: data.startTime ?? null,
        logs: Array.isArray(data.logs) ? data.logs : [],
        endpoints: data.endpoints || null,
        expose: {
          ...emptyExpose(),
          ...(data.expose || {}),
          endpoints: data.expose?.endpoints || null
        }
      };
    }
  });

  on(ipcRouters.MCP.getConfig, (data: Partial<McpConfigForm>) => {
    applyConfig(data);
  });

  on(
    ipcRouters.MCP.start,
    () => {
      starting.value = false;
      ElMessage.success(
        config.autoPublicExpose
          ? "MCP Server 已启动（已尝试自动公网暴露）"
          : "MCP Server 已启动（仅本机可访问，未开自动公网暴露）"
      );
      loadStatus();
    },
    (_biz, message) => {
      starting.value = false;
      ElMessage.error(message || "启动失败");
      loadStatus();
    }
  );

  on(
    ipcRouters.MCP.stop,
    () => {
      stopping.value = false;
      ElMessage.success("MCP Server 已停止");
      loadStatus();
    },
    (_biz, message) => {
      stopping.value = false;
      ElMessage.error(message || "停止失败");
      loadStatus();
    }
  );

  on(
    ipcRouters.MCP.updateConfig,
    () => {
      clearSaveTimer();
      saving.value = false;
      ElMessage.success("配置已保存");
      loadConfig();
      loadStatus();
    },
    (_biz, message) => {
      clearSaveTimer();
      saving.value = false;
      ElMessage.error(message || "保存失败");
    }
  );

  on(
    ipcRouters.SYSTEM.selectLocalDirectory,
    (data: { canceled?: boolean; path?: string }) => {
      if (!data || data.canceled || !data.path) return;
      config.fileRoot = String(data.path);
      ElMessage.success("已选择文件夹，点保存后生效");
    },
    (_biz, message) => {
      ElMessage.error(message || "选择文件夹失败");
    }
  );

  loadStatus();
  loadConfig();
  statusInterval = window.setInterval(loadStatus, 2000);
});

onUnmounted(() => {
  if (statusInterval) clearInterval(statusInterval);
  clearSaveTimer();
  removeRouterListeners(ipcRouters.MCP.getStatus);
  removeRouterListeners(ipcRouters.MCP.getConfig);
  removeRouterListeners(ipcRouters.MCP.start);
  removeRouterListeners(ipcRouters.MCP.stop);
  removeRouterListeners(ipcRouters.MCP.updateConfig);
  removeRouterListeners(ipcRouters.SYSTEM.selectLocalDirectory);
});
</script>

<style scoped>
.mcp-stack {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding-right: 4px;
  padding-bottom: 24px;
}

.panel {
  width: 100%;
  background: #fff;
  border-radius: 8px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.06);
  padding: 16px 18px;
}

.panel-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 14px;
}

.panel-title {
  font-size: 16px;
  font-weight: 700;
  color: #303133;
}

.status-row {
  display: flex;
  align-items: stretch;
  gap: 20px;
}

.status-desc {
  flex: 1;
  min-width: 0;
}

.action-col {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 10px;
  min-width: 140px;
}

.action-col :deep(.el-button) {
  margin: 0;
  width: 100%;
}

.endpoints {
  margin-top: 16px;
  padding-top: 14px;
  border-top: 1px solid #ebeef5;
}

.copy-share-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 14px;
}

.ep-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  margin-bottom: 10px;
  color: #303133;
}

.mode-tag {
  font-weight: 500;
}

.field-transport {
  flex-wrap: wrap;
}

.ep-title-gap {
  margin-top: 14px;
}

.expose-msg {
  font-size: 12px;
  color: #606266;
  margin-bottom: 8px;
  line-height: 1.5;
}

.ep-item {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr) auto;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 13px;
}

.ep-label {
  color: #909399;
}

.ep-code {
  display: block;
  min-width: 0;
  background: #f5f7fa;
  color: #303133;
  border: 1px solid #e4e7ed;
  padding: 4px 8px;
  border-radius: 4px;
  font-size: 12px;
  word-break: break-all;
}

.ep-hint {
  margin-top: 8px;
  font-size: 12px;
  color: #909399;
  line-height: 1.6;
}

.ep-hint code {
  background: #f0f2f5;
  color: #1B6FE8;
  padding: 0 4px;
  border-radius: 3px;
}

.tools-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 12px;
}

.tool-item {
  background: #f8f9fb;
  border: 1px solid #ebeef5;
  border-radius: 8px;
  padding: 14px 12px;
  text-align: center;
}

.tool-name {
  font-weight: 700;
  color: #1B6FE8;
  font-size: 13px;
  margin-bottom: 6px;
}

.tool-desc {
  color: #909399;
  font-size: 12px;
  line-height: 1.4;
}

.mcp-form {
  max-width: 720px;
}

.field-full {
  width: 100%;
}

.field-line {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  flex-wrap: wrap;
}

.field-root {
  flex-wrap: nowrap;
}

.field-root .field-full {
  flex: 1;
  min-width: 0;
}

.field-root .el-button {
  flex-shrink: 0;
}

.field-stack {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 100%;
}

.field-number {
  width: 180px;
}

.form-tip {
  color: #909399;
  font-size: 12px;
  line-height: 1.4;
}

.form-tip code {
  font-size: 12px;
}

.log-box {
  max-height: 260px;
  overflow-y: auto;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 12px;
  background: #1f1f1f;
  border-radius: 8px;
  padding: 10px 12px;
}

.log-line {
  display: grid;
  grid-template-columns: 72px 72px minmax(0, 1fr);
  gap: 8px;
  padding: 2px 0;
  line-height: 1.55;
  color: #c0c4cc;
}

.log-time {
  color: #6b7280;
}

.log-level {
  font-weight: 700;
}

.lv-INFO .log-level {
  color: #79bbff;
}
.lv-SUCCESS .log-level {
  color: #67c23a;
}
.lv-WARNING .log-level {
  color: #e6a23c;
}
.lv-ERROR .log-level {
  color: #f56c6c;
}

.log-msg {
  word-break: break-all;
}

.log-empty {
  color: #6b7280;
  text-align: center;
  padding: 20px 0;
}

@media (max-width: 900px) {
  .status-row {
    flex-direction: column;
  }

  .action-col {
    flex-direction: row;
    width: 100%;
  }

  .action-col :deep(.el-button) {
    flex: 1;
  }

  .ep-item {
    grid-template-columns: 1fr;
  }
}
</style>
