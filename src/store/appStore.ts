import i18n from "@/lang";
import { on, onListener, send } from "@/utils/ipcUtils";
import { ElMessage, ElMessageBox } from "element-plus";
import { defineStore } from "pinia";
import { ipcRouters, listeners } from "../../electron/core/IpcRouter";
import pkg from "../../package.json";

export const useAppStore = defineStore("appStore", {
  state: () => ({
    running: false,
    uptime: -1,
    versions: [],
    lastRelease: null,
    language: null,
    connectionError: null as string | null
  }),
  getters: {
    tunnelProcessRunning: state => state.running,
    tunnelProcessUptime: state => state.uptime,
    tunnelConnectionError: state => state.connectionError,
    downloadedVersions: state => state.versions,
    appStoreLastRelease: state => state.lastRelease,
    appStoreLanguage: state => state.language
  },
  actions: {
    onListenerTunnelProcessRunning() {
      onListener(listeners.watchTunnelProcess, data => {
        const { running, lastStartTime, connectionError } = data;
        this.running = running;
        this.connectionError = connectionError ?? null;
        if (running) {
          this.uptime = new Date().getTime() - lastStartTime;
        }
      });

      on(ipcRouters.LAUNCH.getStatus, data => {
        const { running, lastStartTime, connectionError } = data;
        this.running = running;
        this.connectionError = connectionError ?? null;
        if (running) {
          this.uptime = new Date().getTime() - lastStartTime;
        }
      });
    },

    onListenerDownloadedVersion() {
      on(ipcRouters.VERSION.getDownloadedVersions, data => {
        this.versions = data;
      });
    },
    refreshRunning() {
      send(ipcRouters.LAUNCH.getStatus);
    },
    refreshDownloadedVersion() {
      send(ipcRouters.VERSION.getDownloadedVersions);
    },
    onListenerAppGithubLastRelease(sd?: false) {
      on(ipcRouters.SYSTEM.getAppGithubLastRelease, data => {
        try {
          const { manual, version } = data || {};
          this.lastRelease = version || null;
          // 仓库无 release / 网络失败时 version 可能为空，不能直接读字段
          const tagName = version?.tag_name ? String(version.tag_name) : "";
          if (!tagName) {
            if (manual) {
              ElMessage({
                message: "暂时无法获取版本信息",
                type: "warning"
              });
            }
            return;
          }
          const lastVersion = tagName.replace(/^v/i, "");
          const currVersion = pkg.version;
          // 简单字符串比较仅作提示；失败也不要影响界面
          const isUpToDate = String(currVersion) >= String(lastVersion);
          if (!isUpToDate) {
            let content = String(version?.body || "有新版本可用");
            content = content.replaceAll("\n", "<br/>");
            ElMessageBox.alert(
              content,
              `发现新版本 ${version?.name || tagName}`,
              {
                showCancelButton: true,
                cancelButtonText: "关闭",
                dangerouslyUseHTMLString: true,
                confirmButtonText: "去下载"
              }
            ).then(() => {
              if (version?.html_url) {
                send(ipcRouters.SYSTEM.openUrl, {
                  url: version.html_url
                });
              }
            });
          } else if (manual) {
            ElMessage({
              message: "当前已是最新版本",
              type: "success"
            });
          }
        } catch (err) {
          console.error("checkNewVersion handler failed", err);
        }
      });
    },
    checkNewVersion(manual: boolean) {
      send(ipcRouters.SYSTEM.getAppGithubLastRelease, {
        manual: manual
      });
    },
    onListenerAppLanguage() {
      on(ipcRouters.SERVER.getLanguage, data => {
        this.applyLanguage(data);
      });
    },
    /** Composition API 模式下 locale 是 Ref，必须写 .value 才会真正切换界面文案 */
    applyLanguage(lang: string | null | undefined) {
      const next =
        lang === "zh-CN" || lang === "en-US"
          ? lang
          : lang
            ? String(lang)
            : "zh-CN";
      this.language = next;
      // vue-i18n v9+ legacy:false → locale 为 WritableComputedRef / Ref
      const localeRef = i18n.global.locale as unknown as { value: string } | string;
      if (localeRef && typeof localeRef === "object" && "value" in localeRef) {
        localeRef.value = next;
      } else {
        // 兜底：万一某版本仍是字符串
        // @ts-expect-error legacy mode 兼容
        i18n.global.locale = next;
      }
    },
    getLanguage() {
      send(ipcRouters.SERVER.getLanguage);
    }
  }
});
