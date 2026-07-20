import { useAppStore } from "@/store/appStore";
import "animate.css";
import ElementPlus from "element-plus";
import { createPinia } from "pinia";
import { createApp } from "vue";
import App from "./App.vue";
import {
  IconifyIconOffline,
  IconifyIconOnline
} from "./components/IconifyIcon";
import i18n from "./lang";
import router from "./router";
import { useSystemUsageStore } from "./store/systemUsage";
import "./styles/index.scss";

const pinia = createPinia();

const app = createApp(App);
app.component("IconifyIconOffline", IconifyIconOffline);
app.component("IconifyIconOnline", IconifyIconOnline);

// 捕获渲染错误，避免未处理异常把主区直接打白
app.config.errorHandler = (err, instance, info) => {
  console.error("[Vue errorHandler]", info, err);
};
window.addEventListener("unhandledrejection", event => {
  console.error("[unhandledrejection]", event.reason);
});

app
  .use(pinia)
  .use(i18n)
  .use(router)
  .use(ElementPlus)
  .mount("#app")
  .$nextTick(() => {
    try {
      const appStoreStore = useAppStore();
      appStoreStore.onListenerTunnelProcessRunning();
      appStoreStore.onListenerDownloadedVersion();
      appStoreStore.onListenerAppGithubLastRelease();
      appStoreStore.refreshDownloadedVersion();
      // 版本检查失败不能影响主界面
      try {
        appStoreStore.checkNewVersion(false);
      } catch (e) {
        console.error("checkNewVersion failed", e);
      }
      appStoreStore.onListenerAppLanguage();
      appStoreStore.getLanguage();

      const systemUsageStore = useSystemUsageStore();
      systemUsageStore.onListenerSystemUsage();
    } catch (e) {
      console.error("app bootstrap failed", e);
    } finally {
      postMessage({ payload: "removeLoading" }, "*");
    }
  });
