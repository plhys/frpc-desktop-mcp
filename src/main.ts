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

app
  .use(i18n)
  .use(router)
  .use(ElementPlus)
  .use(pinia)
  .mount("#app")
  .$nextTick(() => {
    const appStoreStore = useAppStore();
    appStoreStore.onListenerTunnelProcessRunning();
    appStoreStore.onListenerDownloadedVersion();
    appStoreStore.onListenerAppGithubLastRelease();
    appStoreStore.refreshDownloadedVersion();
    appStoreStore.checkNewVersion(false);
    appStoreStore.onListenerAppLanguage();
    appStoreStore.getLanguage();

    const systemUsageStore = useSystemUsageStore();
    systemUsageStore.onListenerSystemUsage();

    postMessage({ payload: "removeLoading" }, "*");
  })
  .then(r => {});
