<script setup lang="ts">
import {computed} from 'vue'
import {useI18n} from 'vue-i18n'
import {onBeforeRouteLeave} from 'vue-router'
import {navigationGuard} from '../modules/navigation'
import {openLink, toast} from '../modules/others'
import {appData} from '../modules/app_data'

const {t} = useI18n()
const versionLabel = computed(() => {
  const info = appData.value
  if (!info?.appVersion || info.appVersion === '0.0.0') return ''
  const runtime = info.tauriVersion && info.tauriVersion !== 'unknown' ? ` · Tauri ${info.tauriVersion}` : ''
  return `McSTools ${info.appVersion}${runtime}`
})
async function copyVersion() {
  if (!versionLabel.value) return
  try {
    await navigator.clipboard.writeText(versionLabel.value)
    toast.success(t('desktop.versionCopied'))
  } catch { toast.error(t('desktop.versionCopyError')) }
}
const channels = [
  {icon: 'mdi-github', title: 'report.channels.github.title', subtitle: 'desktop.feedbackApp', url: 'https://github.com/guapi-exe/McSTools/issues'},
  {icon: 'mdi-cube-outline', title: 'desktop.site', subtitle: 'desktop.feedbackSite', url: 'https://www.mcschematic.top/account/feedback'},
  {icon: 'mdi-qqchat', title: 'report.channels.qqGroup.title', subtitle: 'desktop.feedbackChat', url: 'https://qm.qq.com/q/JhUloMNoCQ'},
]
onBeforeRouteLeave(navigationGuard)
</script>

<template>
  <div class="page-view">
    <section class="workspace-sheet feedback-panel">
      <header class="workspace-header">
        <h1>{{ t('report.title') }}</h1>
        <v-btn variant="outlined" prepend-icon="mdi-information-outline" to="/about">{{ t('about.title') }}</v-btn>
      </header>
      <div class="ui-reading feedback-inner">
      <h2 class="ui-heading">{{ t('report.subtitle') }}</h2>
      <button v-for="channel in channels" :key="channel.url" class="channel" type="button" @click="openLink(channel.url)">
        <span class="channel-icon"><v-icon :icon="channel.icon" size="26" /></span>
        <span><strong>{{ t(channel.title) }}</strong><span>{{ t(channel.subtitle) }}</span></span>
        <v-icon icon="mdi-open-in-new" size="18" />
      </button>
      <div v-if="versionLabel" class="version-box">
        <span class="version-number">{{ versionLabel }}</span>
        <v-btn variant="text" prepend-icon="mdi-content-copy" @click="copyVersion">{{ t('desktop.copyVersion') }}</v-btn>
      </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.feedback-inner { max-width: 970px; padding-top: clamp(28px,6vh,74px); }
.feedback-inner h2 { margin-bottom: 18px; }
.channel-icon { display: grid; place-items: center; }
.channel:first-of-type .channel-icon { color: var(--ui-ink); background: var(--ui-soft); }
.channel:last-of-type .channel-icon { color: rgb(var(--v-theme-info)); background: rgba(var(--v-theme-info),.1); }
.channel > .v-icon { color: var(--ui-muted); }
.version-box { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; background: var(--ui-soft); padding: 12px 18px; margin-top: 24px; border-radius: 12px; font-size: .9rem; }
.version-number { color: var(--ui-muted); user-select: text; }
.workspace-header span, .channel span span { color: var(--ui-muted); font-size: .92rem; }
.channel { display: grid; grid-template-columns: auto 1fr auto; align-items: center; text-align: left; gap: 16px; width: 100%; padding: 22px var(--ui-gap); border-top: 1px solid var(--ui-line); transition: background-color var(--motion-fast); }
.channel:hover { background-color: var(--ui-soft); }
.channel strong { display: block; font-size: 1.03rem; font-weight: 620; margin-bottom: 4px; }
.channel-icon { width: 48px; height: 48px; border-radius: 12px; color: var(--ui-accent); background: var(--ui-tint); }
</style>
