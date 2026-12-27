<script setup lang="ts">
import {defineAsyncComponent, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowReactive, watch} from 'vue'
import type {Component} from 'vue'
import {onBeforeRouteLeave, useRoute} from 'vue-router'
import {useI18n} from 'vue-i18n'
import {navigationGuard} from '../modules/navigation'
import {ensureMapArtData} from '../modules/map_art/map_art_data'

const mapPanelLoaders = {
  img: () => import('../units/others/mapImage2d.vue'),
  model: () => import('../units/others/modelToSchem.vue'),
}
type MapPanel = keyof typeof mapPanelLoaders
const mapPanels = shallowReactive<Partial<Record<MapPanel, Component>>>({})
const panelErrors = reactive({img: false, model: false})
const pending = new Set<MapPanel>()
const redStoneMusic = defineAsyncComponent(() => import('../units/others/redStoneMusic.vue'))
const BlueprintBatchConverter = defineAsyncComponent(() => import('../units/others/BlueprintBatchConverter.vue'))

const {t} = useI18n()
const active = ref<MapPanel | 'music' | 'batch'>('img')
const route = useRoute()
watch(() => route.name === 'others' && route.query.tool, tool => {
  if (tool === 'img' || tool === 'model' || tool === 'music' || tool === 'batch') active.value = tool
}, {immediate: true})
let visible = false
let frame: number | undefined

async function loadActivePanel() {
  const panel = active.value
  if (!visible || (panel !== 'img' && panel !== 'model') || mapPanels[panel] || pending.has(panel)) return
  pending.add(panel)
  panelErrors[panel] = false
  try {
    const [module] = await Promise.all([mapPanelLoaders[panel](), ensureMapArtData()])
    if (visible) mapPanels[panel] = module.default
  } catch {
    panelErrors[panel] = true
  } finally {
    pending.delete(panel)
  }
}

function schedulePanel() {
  if (!visible || frame !== undefined) return
  frame = requestAnimationFrame(() => {
    frame = undefined
    void loadActivePanel()
  })
}
function activate() {
  visible = true
  schedulePanel()
}
function deactivate() {
  visible = false
  if (frame !== undefined) cancelAnimationFrame(frame)
  frame = undefined
}
watch(active, schedulePanel)
onMounted(activate)
onActivated(activate)
onDeactivated(deactivate)
onBeforeUnmount(deactivate)
onBeforeRouteLeave(navigationGuard)
</script>

<template>
  <div class="page-view toolbox-page">
    <section class="workspace-sheet toolbox-panel">
        <header class="workspace-header">
          <h1>{{ t('others.title') }}</h1>
        </header>
          <v-tabs v-model="active" class="workspace-tabs" show-arrows>
            <v-tab value="img" prepend-icon="mdi-image-outline">{{ t('others.tabs.mapArt') }}</v-tab>
            <v-tab value="model" prepend-icon="mdi-cube-outline">{{ t('others.tabs.ModelToSchem') }}</v-tab>
            <v-tab value="batch" prepend-icon="mdi-swap-horizontal">{{ t('others.tabs.batchConvert') }}</v-tab>
            <v-tab value="music" prepend-icon="mdi-music-note-outline">{{ t('others.tabs.redstoneMusic') }}</v-tab>
          </v-tabs>
        <v-window v-model="active" :touch="false">
          <v-window-item v-for="(_, panel) in mapPanelLoaders" :key="panel" :value="panel" :eager="panel === 'img'">
            <div v-if="!mapPanels[panel]" class="tool-panel-loading">
              <v-alert v-if="panelErrors[panel]" variant="tonal" color="error" density="compact">
                {{ t('desktop.blockLoadFailed') }}
                <template #append><v-btn size="small" variant="text" @click="loadActivePanel">{{ t('desktop.retry') }}</v-btn></template>
              </v-alert>
              <v-progress-circular v-else indeterminate color="info" size="32"/>
            </div>
            <KeepAlive include="mapImage2d">
              <component :is="mapPanels[panel]" v-if="mapPanels[panel] && active === panel"/>
            </KeepAlive>
          </v-window-item>
        <v-window-item value="music">
            <redStoneMusic v-if="active === 'music'" />
          </v-window-item>
        <v-window-item value="batch">
            <KeepAlive><BlueprintBatchConverter v-if="active === 'batch'"/></KeepAlive>
          </v-window-item>
        </v-window>
    </section>
  </div>
</template>

<style scoped>

.toolbox-page, .toolbox-panel, .tool-panel-loading { height: 100%; }
.tool-panel-loading {
  min-height: 220px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

</style>
