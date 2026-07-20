<script lang="ts" setup>
import Breadcrumb from "@/layout/compoenets/Breadcrumb.vue";
import { useAppStore } from "@/store/appStore";
import { computed, defineComponent, onMounted, onUnmounted } from "vue";
import { useI18n } from "vue-i18n";
import pkg from "../../../package.json";

const appStoreStore = useAppStore();
const { t } = useI18n();

/**
 * 最后一个版本号
 */
const isLastVersion = computed(() => {
  if (!appStoreStore.appStoreLastRelease) {
    return true;
  }
  // tagName相对固定
  const tagName = appStoreStore.appStoreLastRelease["tag_name"];
  if (!tagName) {
    return true;
  }
  // 最后版本号
  const lastVersion = tagName.replace("v", "").toString();
  const currVersion = pkg.version;
  return currVersion >= lastVersion;
});

/**
 * 获取最后一个版本
 */
const handleGetLastVersion = () => {
  appStoreStore.checkNewVersion(true);
};

const handleOpenNewVersion = () => {
  // 尚未配置自有发布仓库，暂不跳转
};

onMounted(() => {
  // handleGetLastVersion();
});

onUnmounted(() => {
  // removeRouterListeners(ipcRouters.SYSTEM.getAppGithubLastRelease);
});

defineComponent({
  name: "About"
});
</script>

<template>
  <div class="main">
    <breadcrumb />
    <div class="app-container-breadcrumb">
      <div
        class="flex overflow-y-auto flex-col justify-center items-center p-4 w-full h-full bg-white rounded drop-shadow-lg"
      >
        <img
          src="/logo/pack/1024x1024.png"
          class="w-[95px] h-[95px] mt-[-50px] animate__animated animate__flip"
          alt="Logo"
        />
        <div class="mt-[8px] text-2xl">Cloud2Local</div>
        <div class="mt-[8px] text-neutral-400 flex items-center">
          <el-link
            :class="!isLastVersion ? 'line-through' : ''"
            class="ml-2 font-bold"
            >v{{ pkg.version }}
          </el-link>
          <el-link
            v-if="!isLastVersion && appStoreStore.appStoreLastRelease"
            class="ml-2 text-[#67C23A] font-bold"
            type="success"
            @click="handleOpenNewVersion"
            >v{{ appStoreStore.appStoreLastRelease.name }}
          </el-link>
          <IconifyIconOffline
            class="ml-1.5 cursor-pointer check-update"
            icon="refresh-rounded"
            @click="handleGetLastVersion"
          />
        </div>
        <div class="mt-[8px] text-sm text-center">
          <p>🎉 {{ t("about.description") }}</p>
          <p>
            {{ t("about.features.autoStart") }} /
            {{ t("about.features.visualConfig") }} /
            {{ t("about.features.freeAndOpen") }}
          </p>
        </div>
        <div class="mt-[16px] text-xs text-neutral-400 text-center">
          <p>作者：李不是狼</p>
        </div>
      </div>
    </div>
  </div>
</template>

<style lang="scss" scoped>
.check-update:hover {
  color: #1B6FE8;
}
</style>
