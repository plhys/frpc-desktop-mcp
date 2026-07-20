<script lang="ts" setup>
import { computed, defineComponent, onErrorCaptured, ref } from "vue";
import router from "@/router";

defineComponent({
  name: "AppMain"
});

const currentRoute = computed(() => {
  return router.currentRoute.value;
});

const renderError = ref<string>("");

onErrorCaptured((err, _instance, info) => {
  console.error("[AppMain onErrorCaptured]", info, err);
  renderError.value = (err as Error)?.message || String(err);
  // 阻止继续向上冒泡把整页打白
  return false;
});

router.afterEach(() => {
  renderError.value = "";
});
</script>
<template>
  <div class="main-container">
    <div v-if="renderError" class="render-error-box">
      <div class="render-error-title">页面渲染出错</div>
      <div class="render-error-msg">{{ renderError }}</div>
      <button class="render-error-btn" @click="renderError = ''">重试</button>
    </div>
    <router-view v-else v-slot="{ Component }">
      <keep-alive v-if="currentRoute.meta['keepAlive']">
        <component :is="Component" />
      </keep-alive>
      <component :is="Component" v-else />
    </router-view>
  </div>
</template>

<style scoped>
.render-error-box {
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  color: #303133;
  background: #fff;
  border-radius: 8px;
}
.render-error-title {
  font-size: 18px;
  font-weight: 700;
  color: #f56c6c;
}
.render-error-msg {
  max-width: 640px;
  font-size: 13px;
  color: #606266;
  word-break: break-all;
  text-align: center;
}
.render-error-btn {
  padding: 8px 16px;
  border: 1px solid #1b6fe8;
  background: #1b6fe8;
  color: #fff;
  border-radius: 6px;
  cursor: pointer;
}
</style>
