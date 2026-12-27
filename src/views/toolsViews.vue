<script setup lang="ts">
import {defineAsyncComponent, onMounted, ref, watch} from 'vue'
import {onBeforeRouteLeave, useRouter} from "vue-router";
import {navigationGuard} from "../modules/navigation.ts";
import 'vue-json-pretty/lib/styles.css';
import toolsSchematic from '../units/tools/toolsSchematic.vue';
import BlueprintImporter from '../units/schematics/BlueprintImporter.vue'
import { useI18n } from 'vue-i18n';

// Keep the first (common) tool in the route chunk, and load expensive panels
// only when the user opens them.  In particular this keeps Three.js/ECharts
// parsing and component setup off the initial tools-page navigation path.
const toolsHistory = defineAsyncComponent(() => import('../units/tools/toolsHistory.vue'))
const toolsSplit = defineAsyncComponent(() => import('../units/tools/toolsSplit.vue'))
const toolsReplace = defineAsyncComponent(() => import('../units/tools/toolsReplace.vue'))
const toolsStats = defineAsyncComponent(() => import('../units/tools/toolsStats.vue'))
const toolsData = defineAsyncComponent(() => import('../units/tools/toolsData.vue'))
const toolsConvert = defineAsyncComponent(() => import('../units/tools/toolsConvert.vue'))
const ToolsThreeD = defineAsyncComponent(() => import('../units/tools/toolsThreeD.vue'))

import {
  schematic_id,
  fetch_data,
  schematicData,
  schematicLoadError,
  schematicRequirements,
  convertData,
  uniqueBlocks,
  historyRecordData, activeTools
} from "../modules/tools_data.ts"

const { t } = useI18n()
const router = useRouter()
const toolTabs = [
  ['schematic', 'mdi-text-box-outline'], ['history', 'mdi-history'],
  ['split', 'mdi-view-grid-plus-outline'], ['replace', 'mdi-swap-horizontal'],
  ['convert', 'mdi-file-sync-outline'], ['data', 'mdi-code-braces'],
  ['stats', 'mdi-chart-box-outline'], ['threeD', 'mdi-cube-scan'],
]
const goToLibrary = () => router.push({name: 'schematic', query: {source: 'local'}})

// VWindow uses v-show for inactive panels, so mounting every tool at once
// makes entering the tools page needlessly expensive.  Create a panel on its
// first visit and retain it afterwards so switching tabs does not lose form
// state. The 3D panel releases GPU resources on deactivation, but retains its
// bounded native edit session so navigation does not discard unsaved edits.
const loadedToolTabs = ref<Record<string, boolean>>({schematic: true})
watch(activeTools, (value) => {
    if (value && value !== 'threeD') {
        loadedToolTabs.value[value] = true
    }
}, {immediate: true})

// A newly selected blueprint must not inherit mounted panels or pending UI
// from the previous source. Cached navigation of the same source is retained.
watch(schematic_id, () => {
  loadedToolTabs.value = {schematic: true}
  activeTools.value = 'schematic'
}, {flush: 'sync'})

onBeforeRouteLeave(navigationGuard)
const reloadSchematic = async () => {
    if (schematic_id.value == undefined) return
    // The store exposes a retryable error state; service errors already toast.
    try { await fetch_data(schematic_id.value) } catch { /* shown below */ }
}
onMounted(async() => {
    // Selecting a blueprint already populated the shared tool store.  Avoid
    // refetching all requirements/history every time the left navigation
    // returns to this cached page.
    if (schematic_id.value != undefined && !schematicData.value){
        await reloadSchematic()
    }
})

</script>

<template>
  <div class="page-view editor-page" :class="{'preview-active': activeTools === 'threeD'}">
    <BlueprintImporter v-slot="{pick, pickFolder, busy}" class="workspace-sheet editor-panel" @imported="goToLibrary">
      <header class="workspace-header">
        <h1>{{ t('tools.title') }}</h1>
        <div v-if="schematic_id != null" class="editor-source">
          <v-icon icon="mdi-chevron-right" size="18" />
          <span class="ui-truncate" :title="schematicData?.name">{{ schematicData?.name }}</span>
          <span class="source-id" :title="t('tools.schematicId', {id: schematic_id})">#{{ schematic_id }}</span>
        </div>
        <div class="workspace-actions ml-auto">
          <v-btn prepend-icon="mdi-folder-open-outline" variant="outlined" @click="goToLibrary">{{ t('desktop.openLibrary') }}</v-btn>
          <v-btn prepend-icon="mdi-plus" variant="flat" color="primary" :loading="busy" @click="pick">{{ t('desktop.importBlueprint') }}</v-btn>
        </div>
      </header>
      <v-tabs v-if="schematic_id != null" v-model="activeTools" class="workspace-tabs" show-arrows :disabled="!schematicData">
        <v-tab v-for="[tab, icon] in toolTabs" :key="tab" :value="tab" :prepend-icon="icon">{{ t(`tools.tabs.${tab}`) }}</v-tab>
      </v-tabs>
        <!-- No transition on purpose: the tool panels are heavy (stats table,
             JSON editor) and the editor should switch tabs instantly. -->
        <v-window v-if="schematicData && schematic_id != undefined" :key="schematic_id" v-model="activeTools" :touch="false">
          <v-window-item value="schematic">
            <toolsSchematic v-if="loadedToolTabs.schematic" :data="schematicData"/>
          </v-window-item>
          <v-window-item value="history">
            <toolsHistory v-if="loadedToolTabs.history" :data="historyRecordData"/>
          </v-window-item>
          <v-window-item value="split">
            <toolsSplit v-if="loadedToolTabs.split" />
          </v-window-item>
          <v-window-item value="replace">
            <toolsReplace v-if="loadedToolTabs.replace"
                :data="schematicRequirements"
                :blocks="uniqueBlocks"
            />
          </v-window-item>
          <v-window-item value="convert">
            <toolsConvert v-if="loadedToolTabs.convert" :data="convertData"/>
          </v-window-item>
          <v-window-item value="data">
            <toolsData v-if="loadedToolTabs.data"/>
          </v-window-item>
          <v-window-item value="stats">
            <toolsStats v-if="loadedToolTabs.stats" :data="schematicRequirements"/>
          </v-window-item>
          <v-window-item value="threeD">
            <KeepAlive>
              <tools-three-d v-if="activeTools === 'threeD'" />
            </KeepAlive>
          </v-window-item>
        </v-window>
        <div v-else class="pa-6 text-medium-emphasis" role="status">
          <v-alert v-if="schematicLoadError" type="error" variant="tonal">
            {{ t('desktop.blueprintLoadFailed', {error: schematicLoadError}) }}
            <v-btn class="mt-3" variant="outlined" @click="reloadSchematic">{{ t('desktop.retry') }}</v-btn>
          </v-alert>
          <template v-else-if="schematic_id != undefined"><v-progress-linear indeterminate color="primary" class="mb-3"/>{{ t('toolsData.loading') }}</template>
          <div v-else class="editor-empty">
            <button type="button" class="empty-drop" :disabled="busy" @click="pick">
              <v-icon icon="mdi-cube-scan" size="48"/>
              <strong>{{ t('desktop.dropBlueprint') }}</strong>
            </button>
            <div class="workspace-actions">
              <v-btn color="primary" variant="flat" prepend-icon="mdi-folder-open-outline" @click="goToLibrary">{{ t('desktop.openBlueprint') }}</v-btn>
              <v-btn variant="outlined" prepend-icon="mdi-folder-plus-outline" :disabled="busy" @click="pickFolder">{{ t('desktop.importFolder') }}</v-btn>
            </div>
          </div>
        </div>
    </BlueprintImporter>
  </div>
</template>

<style scoped>
.editor-page { height: 100%; }
.editor-panel { height: 100%; overflow: hidden; }
.editor-source { display: flex; align-items: center; min-width: 0; flex: 1; gap: 10px; font-weight: 540; }
.editor-source > .v-icon { color: var(--ui-muted); margin-left: -7px; }
.source-id { font-size: .82rem; padding: 2px 7px; background: var(--ui-soft); color: var(--ui-muted); border-radius: 5px; }
.editor-empty { display: grid; place-items: center; align-content: center; min-height: 58vh; gap: 22px; color: var(--ui-muted); }
.empty-drop { display: grid; justify-items: center; gap: 16px; color: var(--ui-accent); padding: 54px clamp(30px,12vw,180px); border: 1px dashed var(--ui-edge); border-radius: 16px; background: var(--ui-canvas); }
.empty-drop:hover { background: var(--ui-tint); }
@media (max-width: 1280px) {
  .workspace-tabs .v-tab { padding-inline: 10px; }
  .workspace-tabs :deep(.v-btn__prepend) { display: none; }
}
@media (max-width: 720px) { .editor-source { flex: 1 0 100%; order: 3; } }
</style>
