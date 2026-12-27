<script setup lang="ts">
import {navigationGuard} from "../modules/navigation.ts";
import StudioMark from '../layout/StudioMark.vue'
import {onBeforeRouteLeave} from "vue-router";
import {appData} from "../modules/app_data.ts";
import tauri from "../static/img/tauri.png"
import guapi from "../static/img/guapi.png"
import {openLink} from "../modules/others.ts";
import {checkUpdate, chuckLoading} from "../modules/chuck_update.ts";
import { useI18n } from 'vue-i18n'
const { t } = useI18n()


onBeforeRouteLeave(navigationGuard)

</script>

<template>
  <div class="page-view">
    <section class="workspace-sheet about-panel">
      <header class="workspace-header">
        <h1>{{ t('about.title') }}</h1>
        <v-btn variant="outlined" prepend-icon="mdi-message-outline" to="/report">{{ t('report.title') }}</v-btn>
      </header>
      <div class="ui-reading about-inner">
      <div class="about-row product">
        <div class="identity"><StudioMark/><div><h2>McSTools</h2><span v-if="appData">{{ t('about.version', {version: appData.appVersion}) }}</span></div></div>
        <div class="workspace-actions">
          <v-btn variant="tonal" @click="openLink('https://github.com/guapi-exe/McSTools/commits/master/')">{{ t('about.actions.changelog') }}</v-btn>
          <v-btn variant="flat" color="primary" prepend-icon="mdi-update" :loading="chuckLoading" @click="checkUpdate(false)">{{ t('about.actions.checkUpdate') }}</v-btn>
        </div>
      </div>
      <div class="about-row links">
        <v-btn variant="text" prepend-icon="mdi-web" @click="openLink('https://www.mcschematic.top/')">{{ t('about.actions.website') }}</v-btn>
        <v-btn variant="text" prepend-icon="mdi-github" @click="openLink('https://github.com/guapi-exe/McSTools')">{{ t('about.actions.github') }}</v-btn>
        <v-btn variant="text" prepend-icon="mdi-heart-outline" @click="openLink('https://ifdian.net/a/guapi-exe')">{{ t('about.actions.sponsor') }}</v-btn>
      </div>
      <div class="about-row">
        <img :src="guapi" class="rounded-circle" alt="" width="36" height="36" />
        <div><strong>Guapi</strong><span>{{ t('about.developers.author') }}</span></div>
      </div>
      <div class="about-row">
        <img :src="tauri" alt="" width="36" height="36" />
        <div><strong>Tauri · Rust · Vue</strong><span v-if="appData?.tauriVersion && appData.tauriVersion !== 'unknown'">{{ t('about.tauri.currentVersion', {version: appData.tauriVersion}) }}</span></div>
      </div>
      <div class="about-row">
        <v-icon icon="mdi-scale-balance" size="36" />
        <div><strong>{{ t('about.license.title') }}</strong><span>{{ t('about.license.copyright') }}</span></div>
        <v-btn variant="text" append-icon="mdi-open-in-new" @click="openLink('https://www.gnu.org/licenses/agpl-3.0.en.html')">{{ t('about.license.viewLicense') }}</v-btn>
      </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.about-inner { max-width: 1040px; }
.about-row { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 16px; padding: 17px 12px; border-bottom: 1px solid var(--ui-line); }
.about-row:last-child { border: none; }
.product { justify-content: space-between; gap: 18px; padding: clamp(22px, 4.8vh, 48px) 12px; }
.identity { display: flex; align-items: center; gap: 16px; }
.identity .studio-mark { width: 52px; height: 55px; }
.identity h2 { font-size: 1.86rem; font-weight: 680; line-height: 1.25; letter-spacing: -.035em; }
.about-row:not(.product, .links) > :nth-child(2) { flex: 1 1 230px; }
.about-row span { display: block; color: var(--ui-muted); font-size: .9rem; margin-top: 3px; }
.about-row:not(.product) img { object-fit: contain; }
.about-row > .v-icon { color: var(--ui-muted); }
.links { gap: 8px; padding-inline: 0; }
@media (max-height: 690px) {
  .about-inner { padding-block: 18px; }
  .about-row:not(.product) { padding-block: 11px; }
}
</style>
