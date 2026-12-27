<script setup lang="ts">
import {useI18n} from 'vue-i18n'
import {computed, defineAsyncComponent, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowRef, watch} from 'vue'
import {materialName} from '../../modules/materials/block_names'
import {ensureMapArtData, mapArtData} from '../../modules/map_art/map_art_data'
import {loadLocalModel, disposeModel} from '../../modules/toolbox/model-loader'
import {runVoxelModel} from '../../modules/toolbox/model-client'
import {defaultColorSettings, type GeneratedStructure, type RGB, type ToolBlock, type VoxelSettings} from '../../modules/toolbox/types'
const ToolModelPreview = defineAsyncComponent(() => import('./ToolModelPreview.vue'))

const {t: $t, locale} = useI18n()

const ToolPalettePicker = defineAsyncComponent(() => import('./ToolPalettePicker.vue'))
const GeneratedBlueprintExport = defineAsyncComponent(() => import('./GeneratedBlueprintExport.vue'))
const name = ref('model'), selectedBlocks = ref<string[]>([])
const modelInput = ref<HTMLInputElement>()
const controlPanel = ref<'base' | 'rotation' | 'color'>('base')
function chooseFiles(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const selected = Array.from(input.files ?? [])
  input.value = ''
  if (selected.length) void loadFiles(selected)
}
const model = shallowRef<Awaited<ReturnType<typeof loadLocalModel>>>()
const result = shallowRef<GeneratedStructure>()
const settings = reactive<VoxelSettings>({...defaultColorSettings, resolution: 64, solid: false, useColors: true, blockId: 'minecraft:stone', rotateX: 0, rotateY: 0, rotateZ: 0})
const rotation = computed(() => [settings.rotateX, settings.rotateY, settings.rotateZ])
const mode = ref<'source' | 'blocks'>('source'), error = ref(''), loading = ref(false), generating = ref(false), progress = ref(0)
const stale = ref(false), showExport = ref(false), ready = ref(false), dragging = ref(false)
const allBlocks = computed<ToolBlock[]>(() => (mapArtData.value ?? []).flatMap(category => category.items.map(block => ({
  id: block.id.includes(':') ? block.id : 'minecraft:' + block.id, label: materialName(block.id, locale.value), group: category.name,
  color: block.average_rgb as unknown as RGB, normal: block.normal_rgb as unknown as RGB,
  low: block.low_rgb as unknown as RGB, high: block.high_rgb as unknown as RGB,
}))))
const labels = computed(() => new Map(allBlocks.value.map(block => [block.id,block.label])))
const materials = computed(() => Object.entries(result.value?.counts ?? {}).sort((a,b) => b[1]-a[1]).slice(0,8))
let active = true, disposed = false, epoch = 0, loadEpoch = 0
let controller: AbortController | undefined, loadController: AbortController | undefined
function cancelGeneration() {
  ++epoch; controller?.abort(); controller = undefined; generating.value = false
}
function cancelLoad() {
  ++loadEpoch; loadController?.abort(); loadController = undefined; loading.value = false
}
function dirty() { cancelGeneration(); if (model.value) stale.value = true }
watch(settings, dirty, {flush:'sync'})
watch(selectedBlocks, dirty, {flush:'sync'})
async function loadFiles(input: File[] | File | null | undefined) {
  const next = Array.isArray(input) ? input : input ? [input] : []
  cancelLoad(); cancelGeneration(); error.value = ''
  if (!next.length) {
    disposeModel(model.value?.object); model.value = undefined; result.value = undefined; stale.value = false; mode.value = 'source'
    return
  }
  const run = loadEpoch, task = new AbortController(); loadController = task; loading.value = true
  try {
    // Paint the loading state before the format loader starts allocating geometry.
    await new Promise<void>(resolve => requestAnimationFrame(() => setTimeout(resolve,0)))
    task.signal.throwIfAborted()
    const loaded = await loadLocalModel(next,task.signal)
    if (run !== loadEpoch || !active || disposed) { disposeModel(loaded.object); return }
    const previous = model.value
    model.value = loaded; name.value = loaded.name; result.value = undefined; mode.value = 'source'; stale.value = true
    disposeModel(previous?.object)
  } catch (reason) {
    if (run === loadEpoch && active && !task.signal.aborted) error.value = String(reason)
  } finally { if (run === loadEpoch) { loading.value = false; loadController = undefined } }
}
async function generate() {
  if (!model.value || !active || !ready.value || loading.value) return
  cancelGeneration(); error.value = ''; stale.value = true
  const run = epoch, source = model.value, chosen = new Set(selectedBlocks.value)
  const options = {...settings, fillColor: allBlocks.value.find(block => block.id === settings.blockId)?.color}
  const palette = allBlocks.value.filter(block => options.useColors ? chosen.has(block.id.replace(/^minecraft:/,'')) || chosen.has(block.id) : block.id === options.blockId)
  const task = new AbortController(); controller = task; generating.value = true; progress.value = 0
  try {
    if (options.useColors && !palette.length) throw new Error($t('desktop.modelChooseBlocks'))
    const generated = await runVoxelModel(source.triangles, options, palette, task.signal, n => { if (run === epoch) progress.value = n })
    if (run !== epoch || !active || disposed) return
    result.value = generated; stale.value = false; mode.value = 'blocks'
  } catch (reason) {
    if (run === epoch && active && !task.signal.aborted) error.value = String(reason)
  } finally { if (run === epoch) { generating.value = false; controller = undefined } }
}
async function prepareExport() {
  if (!result.value || stale.value) await generate()
  if (!result.value || stale.value || !active || loading.value) throw new Error(error.value || $t('desktop.modelExpired'))
  return {structure: result.value, name: name.value.trim() || 'model'}
}
function closeExport() { showExport.value = false; cancelGeneration() }
function drop(event: DragEvent) {
  dragging.value = false
  if (showExport.value) return
  if (event.dataTransfer?.files.length) void loadFiles(Array.from(event.dataTransfer.files))
}
onMounted(async () => {
  try {
    const data = await ensureMapArtData()
    if (disposed) return
    selectedBlocks.value = data.filter(category => ['stone','wool','concrete'].includes(category.name)).flatMap(category => category.items.map(block => block.id))
    ready.value = true
  } catch (reason) { if (!disposed) error.value = String(reason) }
})
onActivated(() => { active = true })
onDeactivated(() => { active = false; cancelLoad(); cancelGeneration(); showExport.value = false; dragging.value = false })
onBeforeUnmount(() => {
  disposed = true; active = false; cancelLoad(); cancelGeneration()
  disposeModel(model.value?.object); model.value = undefined; result.value = undefined
})
</script>

<template>
  <div class="model-editor-row generator-layout" data-testid="model-tool" :class="{'is-dragging':dragging}"
       @dragover.prevent="dragging = true" @dragleave.self="dragging = false" @drop.prevent="drop">
    <input ref="modelInput" type="file" multiple hidden accept=".obj,.mtl,.stl,.gltf,.glb,.bin,.png,.jpg,.jpeg,.webp" @change="chooseFiles" />
    <aside class="config-column generator-inspector">
      <v-btn-toggle v-model="controlPanel" mandatory class="config-tabs">
        <v-btn value="base">{{ $t('desktop.mapSetup') }}</v-btn>
        <v-btn value="rotation">{{ $t('desktop.imageRotation') }}</v-btn>
        <v-btn value="color" :disabled="!settings.useColors">{{ $t('desktop.imageTune') }}</v-btn>
      </v-btn-toggle>
      <div class="model-config inspector-body" :key="controlPanel">
        <template v-if="controlPanel === 'base'">
          <div v-if="model" class="loaded-model">
            <button type="button" data-testid="model-loaded" :title="`${model.name} · ${$t('desktop.modelFiles')}`" @click="modelInput?.click()">
              <v-icon icon="mdi-cube-outline" size="22" /><span class="ui-truncate">{{ $t('desktop.modelLoaded', {name: model.name, count: model.triangleCount.toLocaleString()}) }}</span>
            </button>
            <v-btn size="small" variant="text" icon="mdi-close" :aria-label="$t('desktop.close')" @click="loadFiles([])" />
          </div>
          <v-text-field v-model="name" :label="$t('desktop.outputName')" density="compact" hide-details :disabled="showExport"/>
          <v-number-input v-model="settings.resolution" :label="$t('desktop.resolution')" :title="$t('desktop.resolutionNote')" :min="8" :max="128" :step="8" density="compact" :disabled="showExport" control-variant="split" hide-details/>
          <div class="model-switches">
            <v-switch v-model="settings.solid" :label="$t('desktop.fillSolid')" :title="$t('desktop.fillNote')" density="compact" hide-details :disabled="showExport"/>
            <v-switch v-model="settings.useColors" :label="$t('desktop.modelMatch')" density="compact" hide-details :disabled="showExport"/>
          </div>
          <v-autocomplete v-if="settings.solid || !settings.useColors" v-model="settings.blockId" :items="allBlocks" item-title="label" item-value="id" :label="settings.useColors ? $t('desktop.fillBlock') : $t('desktop.uniformBlock')" density="compact" hide-details :disabled="showExport"/>
          <ToolPalettePicker v-if="settings.useColors" v-model="selectedBlocks" :disabled="!ready || showExport"/>
        </template>
        <template v-else-if="controlPanel === 'rotation'">
          <div v-for="axis in (['X','Y','Z'] as const)" :key="axis" class="rotate-axis">
            <v-text-field v-model.number="settings[`rotate${axis}`]" type="number" :label="$t('desktop.axisRotation', {axis})" density="compact" hide-details :disabled="showExport"/>
            <v-btn-toggle v-model="settings[`rotate${axis}`]" mandatory>
              <v-btn v-for="angle in [0,90,180,270]" :key="angle" :value="angle" :disabled="showExport">{{ angle }}°</v-btn>
            </v-btn-toggle>
          </div>
        </template>
        <template v-else>
          <v-select v-model="settings.match" :items="[{title:$t('desktop.oklab'),value:'oklab'},{title:$t('desktop.rgb'),value:'rgb'},{title:$t('desktop.weighted'),value:'weighted'},{title:'Redmean',value:'redmean'}]" :label="$t('desktop.matchMode')" hide-details :disabled="showExport"/>
          <v-slider v-for="key in (['brightness','contrast','saturation','gamma'] as const)" :key="key" v-model="settings[key]" :label="key === 'gamma' ? 'Gamma' : $t(`desktop.${key}`)" :min="key === 'saturation' ? 0 : .5" :max="key === 'brightness' || key === 'contrast' ? 1.5 : 2" :step=".05" hide-details color="primary" :disabled="showExport">
            <template #append>{{ settings[key].toFixed(2) }}</template>
          </v-slider>
        </template>
      </div>
      <div class="model-actions inspector-footer">
        <v-btn variant="outlined" :disabled="!model || !ready || loading || generating || showExport" @click="generate">{{ $t('desktop.generatePreview') }}</v-btn>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-export" :title="$t('desktop.exportVersion')" :disabled="!model || !ready || loading || generating || showExport" @click="showExport = true">{{ $t('mapImage2d.exportSchematic') }}</v-btn>
      </div>
    </aside>
    <section class="preview-column generator-stage">
      <v-alert v-if="error" type="error" variant="tonal" closable class="ma-3 flex-grow-0" role="alert" @click:close="error = ''">{{ error }}</v-alert>
      <div v-if="loading || generating" class="generator-bar">
        <v-progress-linear :indeterminate="loading" :model-value="progress" color="primary" height="4"/>
        <span v-if="generating">{{ $t('desktop.generating', {progress}) }}</span>
        <v-spacer/>
        <v-btn variant="text" @click="loading ? cancelLoad() : cancelGeneration()">{{ $t(loading ? 'desktop.cancelRead' : 'desktop.cancelGeneration') }}</v-btn>
      </div>
      <div v-if="!model" class="model-drop ui-board">
        <button type="button" class="generator-upload" :disabled="loading" @click="modelInput?.click()">
          <v-icon icon="mdi-cube-scan" size="40" />
          <strong>{{ $t('desktop.modelFiles') }}</strong>
          <span>OBJ · STL · GLTF · GLB</span>
        </button>
        <p class="ui-muted">{{ $t('desktop.modelFilesNote') }}</p>
      </div>
      <ToolModelPreview v-else :model="model.object" :structure="result" :mode="mode" :rotation="rotation">
        <template #mode>
          <v-btn-toggle v-model="mode" mandatory :title="$t('desktop.modelPreviewNote')">
            <v-btn value="source">{{ $t('desktop.sourceModel') }}</v-btn>
            <v-btn value="blocks" :disabled="!result">{{ $t('desktop.blockPreview') }}</v-btn>
          </v-btn-toggle>
        </template>
      </ToolModelPreview>
      <div v-if="result" class="generator-status" data-testid="model-result">
        <div class="workspace-actions">
          <strong>{{ $t('desktop.blockCount', {count: result.blockCount.toLocaleString()}) }}</strong>
          <span>{{ result.size.join(' × ') }}</span>
          <span v-if="stale" class="text-warning">{{ $t('desktop.modelStale') }}</span>
        </div>
        <v-menu location="top end" :close-on-content-click="false">
          <template #activator="{props}"><v-btn v-bind="props" variant="tonal" color="primary" append-icon="mdi-chevron-up">{{ $t('desktop.materialCount', {count: Object.keys(result.counts).length}) }}</v-btn></template>
          <v-card max-width="350" class="pa-4">
            <div v-for="[id,count] in materials" :key="id" class="section-heading py-1"><span :title="id">{{ labels.get(id) || id.replace('minecraft:','') }}</span><strong>{{ count.toLocaleString() }}</strong></div>
            <p class="ui-muted mt-2">{{ $t('desktop.modelMaterialsNote') }}</p>
          </v-card>
        </v-menu>
      </div>
    </section>
    <GeneratedBlueprintExport v-if="showExport" :prepare="prepareExport" @close="closeExport"/>
  </div>
</template>

<style scoped>
.model-editor-row.is-dragging { outline: 2px solid var(--ui-accent); outline-offset: -3px; }
.model-drop { flex: 1; display: grid; align-content: center; justify-items: center; gap: 18px; }
.model-drop p { width: min(76%, 414px); font-size: .88rem; }
.loaded-model, .loaded-model button:first-child { display: flex; align-items: center; gap: 10px; }
.loaded-model button:first-child { flex: 1; min-width: 0; font-size: .88rem; text-align: start; }
.rotate-axis { display: grid; gap: 8px; }
.generator-stage { overflow-y: auto; }
@media (max-height: 680px) {
  .generator-inspector .model-config { gap: 10px; padding-block: 10px; }
  .model-switches :deep(.v-selection-control) { min-height: 35px; }
}
</style>

