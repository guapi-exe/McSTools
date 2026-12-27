<template >
  <v-app :style="backgroundStyle" :class="{ 'has-custom-bg': !!backgroundUrl }" id="custom-font-style">
    <v-theme-provider>
      <div class="layout-container">
        <app-layout class="app-layout" />
        <v-main>
          <div class="scroll-container">
            <router-view v-slot="{ Component, route }">
              <Transition :css="false" @enter="enterPage" @leave="leavePage">
                <KeepAlive :max="8" :include="keepAliveNames">
                  <component
                      :is="Component"
                      :key="String(route.name)"
                  />
                </KeepAlive>
              </Transition>
            </router-view>
          </div>
        </v-main>
      </div>
    </v-theme-provider>
    <ScrollRail target=".scroll-container" position="right" offset="2px" />
    <McsConnection />
    <v-dialog :model-value="!!duplicateImport" max-width="460" persistent>
      <v-card v-if="duplicateImport" class="duplicate-import">
        <v-card-title>{{ $t('desktop.duplicateFound') }}</v-card-title>
        <v-card-text class="text-break">
          {{ $t('desktop.duplicateOf', {name: duplicateImport.name, id: duplicateImport.id}) }}
          <v-checkbox v-if="duplicateImport.remaining" v-model="applyToDuplicates" density="compact" class="mt-3" hide-details :label="$t('desktop.applyDuplicates')" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn @click="resolveDuplicate(true)">{{ $t('desktop.keepDuplicate') }}</v-btn>
          <v-btn color="primary" variant="flat" @click="resolveDuplicate(false)">{{ $t('desktop.skipDuplicate') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <v-dialog v-model="updateDialog" max-width="548" scrollable :persistent="updateState === UpdateState.Installing">
      <v-card class="app-update">
        <v-card-title>
          <v-icon color="primary" icon="mdi-tray-arrow-down" class="mr-2"/>
          {{ $t('updater.dialog.title', {version: updateInfo?.version ?? '—'}) }}
        </v-card-title>
        <v-card-text>
          <template v-if="updateState === UpdateState.Pending">
            <p v-if="updateInfo?.date" class="ui-muted">{{ $t('updater.dialog.releaseDate', {date: updateInfo.date}) }}</p>
            <div v-if="updateInfo?.body" class="release-notes">{{ updateInfo.body }}</div>
          </template>
          <section v-else-if="updateState === UpdateState.Downloading" class="update-download">
            <div class="section-heading"><span>{{ updateStatusText }}</span><strong>{{ updateTotalBytes === null ? $t('updater.dialog.downloading') : `${updateProgress}%` }}</strong></div>
            <v-progress-linear :model-value="updateProgress" :indeterminate="updateTotalBytes === null" color="primary" height="7" rounded :aria-label="$t('updater.dialog.downloading')"/>
            <dl>
              <div><dt>{{ $t('updater.dialog.downloaded') }}</dt><dd>{{ formatBytes(updateDownloadedBytes) }}<span v-if="updateTotalBytes !== null"> / {{ formatBytes(updateTotalBytes) }}</span></dd></div>
              <div><dt>{{ $t('updater.dialog.speed') }}</dt><dd>{{ formatSpeed(updateDownloadSpeed) }}</dd></div>
              <div><dt>{{ $t('updater.dialog.eta') }}</dt><dd>{{ formatRemainingTime(updateRemainingSeconds, updateTotalBytes) }}</dd></div>
            </dl>
          </section>
          <section v-else-if="updateState === UpdateState.Installing" class="installing-state" role="status">
            <v-progress-circular indeterminate color="primary" size="36" width="3"/>
            <strong>{{ updateStatusText }}</strong>
            <span class="ui-muted">{{ $t('updater.dialog.installingHint') }}</span>
          </section>
        </v-card-text>
        <v-card-actions v-if="updateState !== UpdateState.Installing" class="flex-wrap">
          <v-btn v-if="updateState === UpdateState.Pending" variant="text" prepend-icon="mdi-github" @click="openLink(releasePage)">{{ $t('desktop.manualDownload') }}</v-btn>
          <v-spacer/>
          <v-btn variant="text" @click="updateDialog = false">{{ $t(updateState === UpdateState.Pending ? 'updater.dialog.remindLater' : 'updater.dialog.backgroundDownload') }}</v-btn>
          <v-btn v-if="updateState === UpdateState.Pending" color="primary" variant="flat" @click="confirmUpdate">{{ $t('updater.dialog.updateNow') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <v-dialog v-model="restartDialog" max-width="438" :persistent="restarting">
      <v-card>
        <v-card-title><v-icon color="success" icon="mdi-check-circle-outline" class="mr-2"/>{{ $t('updater.restart.title') }}</v-card-title>
        <v-card-text>
          <p>{{ $t('updater.restart.installedComplete') }}</p>
          <p class="ui-muted mt-2" v-if="restartCountdownSeconds">{{ $t('updater.restart.autoRestart', {seconds: restartCountdownSeconds}) }}</p>
        </v-card-text>
        <v-card-actions>
          <v-spacer/>
          <v-btn :disabled="restarting" @click="restartDialog = false">{{ $t('updater.restart.restartLater') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="restarting" @click="restartNow">{{ $t('updater.restart.restartNow') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
    <v-fab-transition>
      <v-fab
          v-show="showBackToTop"
          color="info"
          :absolute="true"
          size="large"
          location="right bottom"
          class="back-to-top"
          @click="scrollToTop"
      >
        <v-icon icon="mdi-arrow-up" />
      </v-fab>
    </v-fab-transition>
    <v-fab v-if="change_data && ($route.name !== 'tools' || activeTools !== 'data')"
           :aria-label="$t('desktop.fieldSave')"
           icon="mdi-content-save-all-outline"
           location="right bottom"
           size="default"
           :app="true"
           color="primary"
           @click="showSaveDialog = true"
    ></v-fab>
  </v-app>
</template>

<script setup lang="ts">
import AppLayout from "./layout/AppLayout.vue";
import ScrollRail from "./layout/ScrollRail.vue";
import McsConnection from './units/account/McsConnection.vue';
import {restoreMcsConnection} from './modules/web_schematic/mcs_api';
import {nextTick, onMounted, onUnmounted, ref, watchEffect} from "vue";
import {useRouter} from "vue-router";
import {appStore} from "./modules/store.ts";
import {useTheme} from "vuetify/framework";
import {useI18n} from 'vue-i18n'
import {normalizeAppLocale} from './i18n/locale'
import {backgroundOpacity, backgroundUrl, initTheme, layoutMode, opacity, resolveBackgroundLayout} from "./modules/theme.ts";
import {enterPage, leavePage, onPageChange} from "./modules/page_transition.ts";
import {invoke} from "@tauri-apps/api/core";
import {fetchJeBlocks, jeBlocks} from "./modules/je_blocks.ts";
import {fetchUserData} from "./modules/user_data.ts";
import {appData, getAppVersion} from "./modules/app_data.ts";
import {duplicateImport, applyToDuplicates, resolveDuplicate} from './modules/upload_schematic'
import {
  checkUpdate,
  releasePage,
  confirmUpdate,
  restartDialog,
  restarting,
  restartNow,
  restartCountdownSeconds,
  updateDialog,
  updateDownloadedBytes,
  updateDownloadSpeed,
  updateInfo,
  updateProgress,
  updateRemainingSeconds,
  updateStatusText,
  updateState,
  updateTotalBytes,
  UpdateState
} from "./modules/chuck_update.ts";
import {clearThemeListeners, detectTheme, openLink} from "./modules/others.ts";
import {change_data, showSaveDialog} from "./modules/snbt_to_json.ts";
import {activeTools} from './modules/tools_data';

type IdleCapableWindow = Window & {
  requestIdleCallback?: (callback: IdleRequestCallback, options?: IdleRequestOptions) => number
}

const theme = useTheme()
const router = useRouter()
const selectedTheme = ref('grey')
const autoUpdateEnabled = ref(true);

// Component names kept alive across navigations. Must match the SFC file
// names; /empty (EmptyViews) is deliberately excluded so it re-mounts.
const keepAliveNames = [
  'homeViews', 'toolsViews', 'schematicsViews', 'individuationViews',
  'reportViews', 'aboutViews', 'othersViews', 'settingViews',
]
const removePageHook = router.afterEach((to, from, failure) => {
  if (!failure) onPageChange(to, from)
})
onUnmounted(removePageHook)
onUnmounted(clearThemeListeners)

const backgroundStyle = ref({
  backgroundColor: '',
  backgroundImage: '',
  backgroundSize: 'cover',
  backgroundRepeat: 'no-repeat',
  backgroundPosition: 'center',
  '--gradient-opacity': `${1 - backgroundOpacity.value}`,
  '--surface-alpha': `${opacity.value}`,
  '--surface-alpha-raised': `${Math.min(1, opacity.value + 0.2)}`,
})

const showBackToTop = ref(false)
const { locale, t: $t } = useI18n()
watchEffect(() => {
  document.documentElement.lang = locale.value === 'zh_tw' ? 'zh-TW' : locale.value === 'zh' ? 'zh-CN' : locale.value
})

const formatBytes = (bytes: number | null) => {
  if (bytes === null || Number.isNaN(bytes)) {
    return $t('updater.units.unknown')
  }

  if (bytes < 1024) {
    return `${bytes} B`
  }

  const units = ['KB', 'MB', 'GB']
  let value = bytes / 1024
  let unitIndex = 0

  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }

  return `${value.toFixed(2)} ${units[unitIndex]}`
}

const formatSpeed = (bytesPerSecond: number) => {
  if (!bytesPerSecond || bytesPerSecond <= 0) {
    return $t('updater.dialog.calculating')
  }

  return `${formatBytes(bytesPerSecond)}/s`
}

const formatRemainingTime = (seconds: number | null, totalBytes: number | null) => {
  if (totalBytes === null) {
    return $t('updater.dialog.unknownTotal')
  }

  if (seconds === null) {
    return $t('updater.dialog.calculating')
  }

  if (seconds <= 0) {
    return $t('updater.dialog.almostDone')
  }

  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60

  if (hours > 0) {
    return $t('updater.time.hoursMinutesSeconds', { hours, minutes, seconds: secs })
  }

  if (minutes > 0) {
    return $t('updater.time.minutesSeconds', { minutes, seconds: secs })
  }

  return $t('updater.time.seconds', { seconds: secs })
}

const checkScroll = () => {
  const mainContent = document.querySelector('.scroll-container') as HTMLElement | null
  const scrollY = mainContent?.scrollTop || 0
  showBackToTop.value = scrollY > 300
}

const runWhenBrowserIdle = (task: () => void | Promise<void>, timeout = 1200) => {
  const idleWindow = window as IdleCapableWindow

  if (typeof idleWindow.requestIdleCallback === 'function') {
    idleWindow.requestIdleCallback(() => {
      void task()
    }, { timeout })
    return
  }

  window.setTimeout(() => {
    void task()
  }, 32)
}

const preloadNonCriticalResources = async () => {
  // Keep large map-art and 3D resource trees out of the global idle task.
  // They are loaded by the tool that actually needs them, otherwise a route
  // switch can compete with JSON parsing, atlas creation and image decoding.
  const [appVersionResult, jeBlocksResult, updateResult] = await Promise.allSettled([
    getAppVersion(),
    fetchJeBlocks(),
    autoUpdateEnabled.value ? checkUpdate(true) : Promise.resolve(null),
  ])

  if (appVersionResult.status === 'fulfilled') {
    appData.value = appVersionResult.value
  }

  if (jeBlocksResult.status === 'fulfilled') {
    jeBlocks.value = jeBlocksResult.value
  }

  if (updateResult.status === 'rejected') {
    console.error('检查更新失败:', updateResult.reason)
  }
}

const scrollToTop = () => {
  const mainContent = document.querySelector('.scroll-container') as HTMLElement | null
  if (!mainContent) return

  mainContent.scrollTo({
    top: 0,
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
  })
}
onUnmounted(() => {
  const mainContent = document.querySelector('.scroll-container')
  if (mainContent) {
    mainContent.removeEventListener('scroll', checkScroll)
  }
})


watchEffect(() => {
  // Card and toolbar translucency are driven from the app root so every page
  // inherits them; individual pages no longer need to inline the variables.
  backgroundStyle.value['--surface-alpha'] = `${opacity.value}`
  backgroundStyle.value['--surface-alpha-raised'] = `${Math.min(1, opacity.value + 0.2)}`
  if (backgroundUrl.value) {
    const layout = resolveBackgroundLayout(layoutMode.value)
    backgroundStyle.value.backgroundImage = `
      linear-gradient(
        rgba(var(--v-theme-background), var(--gradient-opacity)),
        rgba(var(--v-theme-background), var(--gradient-opacity))
      ),
      url(${backgroundUrl.value})
    `;
    backgroundStyle.value.backgroundSize = layout.backgroundSize;
    backgroundStyle.value.backgroundRepeat = layout.backgroundRepeat;
    backgroundStyle.value["--gradient-opacity"] = (1 - backgroundOpacity.value).toString()
  } else {
    backgroundStyle.value.backgroundImage = '';
  }
})

onMounted(async () => {
  // Restoring the saved connection and checking the site must not block shell paint.
  void restoreMcsConnection()
  await nextTick(() => {
    const mainContent = document.querySelector('.scroll-container')
    if (mainContent) {
      mainContent.addEventListener('scroll', checkScroll)
    }
  })
  const [storedLocaleValue, storedThemeValue, storedAutoUpdate] = await Promise.all([
    appStore.get('locale', 'zh-CN'),
    appStore.get('selectedTheme', 'mcs'),
    appStore.get('autoUpdate', true),
  ])

  locale.value = normalizeAppLocale(storedLocaleValue)
  selectedTheme.value = storedThemeValue
  autoUpdateEnabled.value = storedAutoUpdate
  theme.global.name.value = selectedTheme.value
  await Promise.all([
    initTheme(),
    fetchUserData(),
  ])
  await detectTheme(theme);
  await invoke("close_splashscreen")

  runWhenBrowserIdle(preloadNonCriticalResources)
})

</script>

<style lang="scss">
.app-update .release-notes { margin-top: 15px; padding: 16px 18px; line-height: 1.7; background: var(--ui-soft); white-space: pre-wrap; overflow-wrap: anywhere; border-radius: 10px; }
.update-download { display: grid; gap: 16px; }
.update-download dl > div { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 4px; padding-block: 6px; font-size: .9rem; }
.update-download dt { color: var(--ui-muted); }
.installing-state { display: grid; justify-items: center; text-align: center; gap: 10px; padding: 16px 0; }
</style>
<style lang="css" src="./assets/css/app.css"></style>
<style lang="scss" src="./assets/css/main.scss"></style>
<style lang="css" src="./assets/css/motion.css"></style>
<style lang="css" src="./assets/css/card.css"></style>
<style lang="css" src="./assets/css/views.css"></style>
<style lang="css" src="./assets/css/loading.css"></style>
<style lang="css" src="./assets/css/fonts.css"></style>
<style lang="css" src="./assets/css/workspace.css"></style>
