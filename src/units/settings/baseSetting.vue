<script setup lang="ts">
import {navigationGuard} from "../../modules/navigation.ts";
import {onBeforeRouteLeave} from "vue-router";
import {onMounted, ref} from "vue";
import {appStore} from "../../modules/store.ts";
import {openDev} from "../../modules/dev_mode.ts";
import {autoTheme, detectTheme, toast, openLink} from "../../modules/others.ts";
import {releasePage} from '../../modules/chuck_update';
import {useTheme} from "vuetify/framework";
import {invoke} from "@tauri-apps/api/core";
import {openData} from "../../modules/copy_file.ts";
import {relaunch} from "@tauri-apps/plugin-process";
import {useI18n} from "vue-i18n";
import {normalizeAppLocale} from '../../i18n/locale';
const theme = useTheme()
const dialog = ref(false)
const autoUpdateEnabled = ref(true);
const devMode = ref(false);
const { locale, t: $t } = useI18n()
const languageTypes = ref([
  {
    value: 'zh',
    label: '简体中文'
  },
  {
    value: 'zh_tw',
    label: '繁體中文'
  },
  {
    value: 'en',
    label: 'English'
  },
  {
    value: 'ja',
    label: '日本語'
  }
]);
const clearing = ref(false)
onBeforeRouteLeave(navigationGuard)
onMounted(async () => {
  autoUpdateEnabled.value = await appStore.get('autoUpdate', true)
  devMode.value = await appStore.get('devMode', false)
  locale.value = normalizeAppLocale(await appStore.get('locale', 'zh'))
})
const followSystem = async () => {
  await appStore.set('autoTheme', autoTheme.value)
  await detectTheme(theme)
}

const clearData = async () => {
  if (clearing.value) return
  clearing.value = true
  try {
    await invoke(
        'clear_app_data'
    )
    toast.info($t('messages.clearSuccess'), {
      timeout: 3000
    });
    await new Promise(resolve => setTimeout(resolve, 5000));
    await relaunch();
  } catch (error) {
    toast.error($t('messages.error', { error }), {
      timeout: 3000
    });
    clearing.value = false
    dialog.value = false
  }
}

</script>

<template>
  <div class="preferences ui-reading">
    <section>
    <h2 class="ui-heading">{{ $t('desktop.interfacePrefs') }}</h2>
    <div class="preference">
      <v-icon icon="mdi-translate" />{{ $t('settings.language.title') }}
      <v-select v-model="locale" :aria-label="$t('settings.language.select')" :items="languageTypes" item-title="label" item-value="value"
                class="language" hide-details density="compact" variant="outlined" @update:model-value="appStore.set('locale', locale)" />
    </div>
    <div class="preference">
      <v-icon icon="mdi-theme-light-dark" />{{ $t('settings.theme.autoTheme') }}
      <v-switch v-model="autoTheme" :aria-label="$t('settings.theme.autoTheme')" hide-details inset color="primary" density="compact" @update:model-value="followSystem" />
    </div>
    </section>
    <section>
    <h2 class="ui-heading">{{ $t('settings.update.title') }}</h2>
    <div class="preference">
      <v-icon icon="mdi-update" />{{ $t('settings.update.autoUpdate') }}
      <v-switch v-model="autoUpdateEnabled" :aria-label="$t('settings.update.autoUpdate')" hide-details inset color="primary" density="compact" @update:model-value="appStore.set('autoUpdate', autoUpdateEnabled)" />
    </div>
    <div class="preference">
      <v-icon icon="mdi-cloud-download-outline" />{{ $t('settings.update.source') }}
      <div class="workspace-actions"><span class="source">GitHub · ghcr.mcschematic.top</span>
        <v-btn size="small" variant="tonal" append-icon="mdi-open-in-new" @click="openLink(releasePage)">{{ $t('desktop.manualDownload') }}</v-btn>
      </div>
    </div>
    </section>
    <section>
    <h2 class="ui-heading">{{ $t('desktop.advancedPrefs') }}</h2>
    <div class="preference">
      <v-icon icon="mdi-bug-outline" />{{ $t('settings.debug.enable') }}
      <div class="workspace-actions">
        <v-btn v-if="devMode" variant="tonal" size="small" @click="openDev">{{ $t('settings.debug.openDev') }}</v-btn>
        <v-switch v-model="devMode" :aria-label="$t('settings.debug.enable')" hide-details inset color="primary" density="compact" @update:model-value="appStore.set('devMode', devMode)" />
      </div>
    </div>
    <div class="preference">
      <v-icon icon="mdi-folder-outline" />{{ $t('settings.resources.openFolder') }}
      <v-btn variant="tonal" @click="openData()">{{ $t('settings.resources.openFolderBtn') }}</v-btn>
    </div>
    <div class="preference danger">
      <v-icon icon="mdi-delete-outline" color="error" />{{ $t('settings.resources.clear') }}
      <v-btn variant="tonal" color="error" @click="dialog = true">{{ $t('settings.resources.clearConfirm') }}</v-btn>
    </div>
    </section>
  </div>
  <v-dialog v-model="dialog" max-width="460" :persistent="clearing">
    <v-card>
      <v-card-title>{{ $t('settings.resources.clear') }}</v-card-title>
      <v-card-text>{{ $t('settings.resources.clearWarning') }}</v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn :disabled="clearing" @click="dialog = false">{{ $t('common.cancel') }}</v-btn>
        <v-btn color="error" variant="flat" :loading="clearing" @click="clearData">{{ $t('settings.resources.clearConfirm') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.preferences { display: grid; gap: var(--ui-gap); max-width: 1090px; }
.preferences h2 { padding-bottom: 8px; border-bottom: 1px solid var(--ui-line); }
.preference { display: grid; grid-template-columns: 22px minmax(0,1fr) auto; align-items: center; gap: 14px; min-height: 56px; padding: 8px 4px; font-size: .94rem; }
.preference + .preference:not(.danger) { border-top: 1px solid var(--ui-rule); }
.preference .workspace-actions { justify-content: flex-end; }
.danger { margin-top: 10px; padding: 10px 14px; border-radius: 10px; border: 1px solid rgba(var(--v-theme-error),.15); background: rgba(var(--v-theme-error),.04); }
.source { font-size: .88rem; }
.preference > .v-icon, .source { color: var(--ui-muted); }
.preference > .v-icon { font-size: 21px; }
.language { width: clamp(144px, 23vw, 240px); }
@media (max-width: 680px) {
  .preference { grid-template-columns: 1fr auto; }
  .preference > .v-icon { display: none; }
  .source { max-width: 160px; overflow-wrap: anywhere; text-align: right; }
}
</style>
