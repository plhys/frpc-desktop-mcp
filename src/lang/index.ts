import { createI18n } from "vue-i18n";
import enUS from "./en-US";
import zhCN from "./zh-CN";

const messages = {
  "zh-CN": zhCN,
  "en-US": enUS
};

const i18n = createI18n({
  legacy: false,
  // 默认中文；启动后会再被 store 从配置覆盖
  locale: "zh-CN",
  fallbackLocale: "en-US",
  messages
});

export default i18n;
