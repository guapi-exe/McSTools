<script setup lang="ts">
import {computed, defineAsyncComponent, nextTick, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowRef, watch} from 'vue'
import {ensureMapArtData, mapArtData} from '../../modules/map_art/map_art_data'
import {toast} from '../../modules/others'
import {encode_image, image_data, releaseProcessedImage} from '../../modules/map_art/encode_image'
import {runMapArt} from '../../modules/toolbox/map-art-client'
import {fitAspect} from '../../modules/toolbox/map-art'
import {mapColorCanvas, mapTextureCanvas} from '../../modules/toolbox/map-art-preview'
import type {MapArtResult, RGB, ToolBlock} from '../../modules/toolbox/types'
import {useI18n} from 'vue-i18n'
const ToolPalettePicker = defineAsyncComponent(() => import('./ToolPalettePicker.vue'))
const GeneratedBlueprintExport = defineAsyncComponent(() => import('./GeneratedBlueprintExport.vue'))
const MapBuildGuide = defineAsyncComponent(() => import('./MapBuildGuide.vue'))
const guideOpen = ref(false)
const {t: $t, locale} = useI18n()
const exportSettings = reactive({
  width: 128, height: 128, maxResolution: 2048,
  axios: 'y' as 'x' | 'y' | 'z', targetRotation: 0,
  ditherMode: 'floyd' as 'floyd' | 'atkinson' | 'ordered' | 'none',
  adaptiveThreshold: .35, matchMode: 'oklab' as 'rgb' | 'weighted' | 'redmean' | 'oklab',
  brightness: 1, contrast: 1, saturation: 1, gamma: 1,
  alphaThreshold: 127, backing: false, support: false, supportBlock: 'minecraft:stone',
})
const previewCanvas = ref<HTMLCanvasElement | null>(null)
const resize = ref<number | null>(1), isProcessing = ref(false), progress = ref(0)
const ratioLocked = ref(true)
const controlPanel = ref<'base' | 'color' | 'output'>('base')
const exportImageLoading = ref(false), dialog = ref(false), fullscreenDialog = ref(false)
const selectedBlocks = ref<string[]>([])
const imageInput = ref<HTMLInputElement>(), finallyImage = shallowRef<HTMLCanvasElement>()
const showOriginal = ref(false), decoding = ref(false)
const sliders = [
  {field: 'brightness', min: .2, max: 2}, {field: 'contrast', min: .2, max: 2},
  {field: 'saturation', min: 0, max: 2}, {field: 'gamma', min: .2, max: 3},
] as const
function chooseImage(event: Event) {
  const input = event.currentTarget as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) void uploadImage(file)
}
const threeD = ref(false), maxZ = ref(60), blocksLoaded = ref(false)
const result = shallowRef<MapArtResult>()
const hasImage = computed(() => !!result.value)
const stale = ref(false)
let controller: AbortController | undefined, imageController: AbortController | undefined
let epoch = 0, uploadEpoch = 0, active = true, disposed = false
const fullscreenCanvas = ref<HTMLCanvasElement | null>(null)
const fsScale = ref(1)
const fsOffset = reactive({ x: 0, y: 0 })
const fsDragging = ref(false)
const fsDragStart = reactive({ x: 0, y: 0 })
const fsCanvasStyle = computed(() => ({
  transform: `translate(${fsOffset.x}px, ${fsOffset.y}px) scale(${fsScale.value})`,
  transformOrigin: 'center center',
  cursor: fsDragging.value ? 'grabbing' : 'grab'
}))

const resetFullscreenView = () => {
  fsScale.value = 1
  fsOffset.x = 0
  fsOffset.y = 0
}

const openFullscreen = async () => {
  if (!finallyImage.value) return
  fullscreenDialog.value = true
  await nextTick()
  const canvas = fullscreenCanvas.value
  if (!canvas) return
  canvas.width = finallyImage.value.width
  canvas.height = finallyImage.value.height
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(finallyImage.value, 0, 0)
  resetFullscreenView()
}

const onFullscreenWheel = (event: WheelEvent) => {
  event.preventDefault()
  const nextScale = Math.min(8, Math.max(0.2, fsScale.value * (event.deltaY > 0 ? 0.9 : 1.1)))
  fsScale.value = nextScale
}

const onFullscreenMouseDown = (event: MouseEvent) => {
  fsDragging.value = true
  fsDragStart.x = event.clientX - fsOffset.x
  fsDragStart.y = event.clientY - fsOffset.y
}

const onFullscreenMouseMove = (event: MouseEvent) => {
  if (!fsDragging.value) return
  fsOffset.x = event.clientX - fsDragStart.x
  fsOffset.y = event.clientY - fsDragStart.y
}

const onFullscreenMouseUp = () => {
  fsDragging.value = false
}

function cancelWork() {
  ++epoch; controller?.abort(); imageController?.abort()
  controller = undefined; imageController = undefined
  isProcessing.value = false; exportImageLoading.value = false
}
watch([exportSettings, selectedBlocks, threeD, maxZ], () => {
  cancelWork(); stale.value = !!result.value
}, {deep: true, flush: 'sync'})

async function refreshImage() {
  if (!image_data.value || !blocksLoaded.value || !active) return
  cancelWork()
  const run = epoch, source = image_data.value, options = {...exportSettings}
  const relief = threeD.value, maxHeight = maxZ.value
  const task = new AbortController(); controller = task
  isProcessing.value = true; progress.value = 0
  try {
    const {materialName} = await import('../../modules/materials/block_names')
    if (task.signal.aborted) return
    const selected = new Set(selectedBlocks.value)
    const palette: ToolBlock[] = (mapArtData.value ?? []).flatMap(category => category.items
      .filter(block => selected.has(block.id)).map(block => ({
        id: block.id.includes(':') ? block.id : 'minecraft:' + block.id, label: materialName(block.id, locale.value), group: category.name,
        color: block.average_rgb as unknown as RGB, normal: block.normal_rgb as unknown as RGB,
        low: block.low_rgb as unknown as RGB, high: block.high_rgb as unknown as RGB,
      })))
    const {width, height} = options
    if (![width, height].every(n => Number.isInteger(n) && n >= 1 && n <= 2048) || width * height > 1024 * 1024) throw new Error($t('desktop.pixelLimit'))
    if (!palette.length) throw new Error($t('desktop.chooseBlocks'))
    const bitmap = await createImageBitmap(source.file, {resizeWidth: width, resizeHeight: height, resizeQuality: 'high'})
    let rgba: Uint8ClampedArray, w: number, h: number
    try {
      if (task.signal.aborted) return
      const swapped = options.targetRotation === 90 || options.targetRotation === 270
      w = swapped ? height : width; h = swapped ? width : height
      const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h
      const ctx = canvas.getContext('2d', {willReadFrequently: true})
      if (!ctx) throw new Error($t('desktop.readImage'))
      ctx.translate(w / 2, h / 2); ctx.rotate(options.targetRotation * Math.PI / 180)
      ctx.drawImage(bitmap, -width / 2, -height / 2, width, height)
      rgba = ctx.getImageData(0, 0, w, h).data
      canvas.width = canvas.height = 0
    } finally { bitmap.close() }
    const next = await runMapArt({width: w, height: h, rgba, palette, settings: {
      match: options.matchMode, brightness: options.brightness, contrast: options.contrast,
      saturation: options.saturation, gamma: options.gamma, dither: options.ditherMode,
      adaptive: options.adaptiveThreshold, relief, maxHeight, axis: options.axios,
      alphaThreshold: options.alphaThreshold, backing: options.backing, support: options.support,
      supportBlock: options.supportBlock,
    }}, task.signal, value => { if (run === epoch) progress.value = value })
    if (run !== epoch || !active || disposed) return
    const canvas = mapColorCanvas(next)
    if (finallyImage.value) finallyImage.value.width = finallyImage.value.height = 0
    finallyImage.value = canvas; result.value = next; stale.value = false; showOriginal.value = false
    await nextTick()
    if (run !== epoch || !previewCanvas.value) return
    previewCanvas.value.width = canvas.width; previewCanvas.value.height = canvas.height
    previewCanvas.value.getContext('2d')?.drawImage(canvas, 0, 0)
  } catch (error) {
    if (run === epoch && active && !task.signal.aborted) toast.error($t('desktop.mapFailed', {error: String(error)}), {timeout: 5000})
  } finally { if (run === epoch) { isProcessing.value = false; controller = undefined } }
}
async function uploadImage(file?: File) {
  if (!file) { cleanImage(); return }
  cancelWork(); const run = ++uploadEpoch
  decoding.value = true
  try {
    if (file.size > 64 * 1024 * 1024) throw new Error($t('desktop.imageLimit'))
    const data = await encode_image(file)
    if (run !== uploadEpoch || !active || disposed) { releaseProcessedImage(data); return }
    if (data.width * data.height > 64 * 1024 * 1024) { releaseProcessedImage(data); throw new Error($t('desktop.sourcePixelLimit')) }
    releaseProcessedImage(image_data.value)
    image_data.value = data; result.value = undefined; resize.value = 1; stale.value = false; showOriginal.value = false
    decoding.value = false
    updateSize()
    await refreshImage()
  } catch (error) { if (run === uploadEpoch && active) toast.error($t('desktop.imageFailed', {error: String(error)}), {timeout: 4000}) }
  finally { if (run === uploadEpoch) decoding.value = false }
}
function updateSize(scale = resize.value) {
  if (!image_data.value || !scale) return
  resize.value = scale
  Object.assign(exportSettings, fitAspect(image_data.value.width, image_data.value.height, Math.max(1, image_data.value.width * scale), 'width'))
}
function setDimension(axis: 'width' | 'height', raw: string | number) {
  resize.value = null
  const value = Number(raw)
  if (!ratioLocked.value || !image_data.value || value <= 0 || !Number.isFinite(value)) {
    exportSettings[axis] = value
    return
  }
  Object.assign(exportSettings, fitAspect(image_data.value.width, image_data.value.height, value, axis))
}
function toggleRatio() {
  ratioLocked.value = !ratioLocked.value
  if (ratioLocked.value) setDimension('width', exportSettings.width)
}
async function prepareExport() {
  if (!result.value || stale.value) await refreshImage()
  if (!result.value || stale.value || !active) throw new Error($t('desktop.mapExpired'))
  return {structure: result.value.structure, name: image_data.value?.name || 'map-art'}
}
async function exportImage() {
  if (exportImageLoading.value) return
  let task: AbortController | undefined
  try {
    await prepareExport()
    task = new AbortController(); imageController = task
    const current = result.value, name = image_data.value?.name || 'map-art'
    exportImageLoading.value = true
    const canvas = await mapTextureCanvas(current, task.signal)
    try {
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      if (task.signal.aborted || !active) return
      if (!blob) throw new Error($t('desktop.encodePng'))
      const url = URL.createObjectURL(blob), link = document.createElement('a')
      link.download = name.replace(/[<>:"/\\|?*]/g, '_') + '-block-texture.png'; link.href = url; link.click()
      setTimeout(() => URL.revokeObjectURL(url), 0)
    } finally { canvas.width = canvas.height = 0 }
  } catch (error) { if (active && (error as Error).name !== 'AbortError') toast.error($t('desktop.imageExportFailed', {error: String(error)})) }
  finally { if (task && imageController === task) { imageController = undefined; exportImageLoading.value = false } }
}
function cleanImage() {
  ++uploadEpoch; cancelWork(); decoding.value = false; showOriginal.value = false
  releaseProcessedImage(image_data.value); image_data.value = undefined
  result.value = undefined; stale.value = false
  if (finallyImage.value) finallyImage.value.width = finallyImage.value.height = 0
  finallyImage.value = undefined
  if (previewCanvas.value) previewCanvas.value.width = previewCanvas.value.height = 0
}
onMounted(async () => {
  try {
    const data = await ensureMapArtData()
    if (disposed) return
    if (!selectedBlocks.value.length) selectedBlocks.value = (data.find(category => category.name === 'wool') ?? data[0])?.items.map(item => item.id) ?? []
    blocksLoaded.value = true
  } catch (error) { if (!disposed) toast.error($t('desktop.blocksFailed', {error: String(error)})) }
})
onActivated(() => { active = true })
onDeactivated(() => {
  guideOpen.value = false; decoding.value = false
  active = false; ++uploadEpoch; cancelWork(); dialog.value = false; fullscreenDialog.value = false
})
onBeforeUnmount(() => { disposed = true; active = false; cleanImage() })
</script>

<template>
  <div class="map-editor-row generator-layout">
    <input ref="imageInput" type="file" hidden accept="image/png,image/jpeg,image/bmp,image/webp" @change="chooseImage" />
    <aside class="config-column generator-inspector">
      <v-btn-toggle v-model="controlPanel" mandatory class="config-tabs">
        <v-btn value="base">{{ $t('desktop.mapSetup') }}</v-btn>
        <v-btn value="color">{{ $t('desktop.imageTune') }}</v-btn>
        <v-btn value="output">{{ $t('desktop.mapStructure') }}</v-btn>
      </v-btn-toggle>
      <div class="config-scroll inspector-body" :key="controlPanel">
        <template v-if="controlPanel === 'base'">
          <div v-if="image_data" class="source-thumb">
            <button type="button" :title="$t('mapImage2d.selectImageFile')" @click="imageInput?.click()">
              <img :src="image_data.objectUrl" alt="" />
              <span class="ui-truncate"><strong>{{ image_data.file.name }}</strong><br/>{{ image_data.width }} × {{ image_data.height }}</span>
            </button>
            <v-btn icon="mdi-close" variant="text" size="small" :aria-label="$t('desktop.close')" @click="cleanImage" />
          </div>
          <div class="dimension-inputs">
            <v-text-field :model-value="exportSettings.width" :label="$t('mapImage2d.exportWidth')" type="number" min="1" :max="exportSettings.maxResolution" hide-details @update:model-value="setDimension('width',$event)"/>
            <v-btn variant="text" :icon="ratioLocked ? 'mdi-link-variant' : 'mdi-link-variant-off'" size="small" :aria-pressed="ratioLocked" :title="$t('desktop.imageRatio')" :aria-label="$t('desktop.imageRatio')" :disabled="!image_data" :color="ratioLocked ? 'primary' : undefined" @click="toggleRatio"/>
            <v-text-field :model-value="exportSettings.height" :label="$t('mapImage2d.exportHeight')" type="number" min="1" :max="exportSettings.maxResolution" hide-details @update:model-value="setDimension('height',$event)"/>
          </div>
          <div class="transform-row" v-if="image_data">
            <v-icon icon="mdi-arrow-expand" :title="$t('desktop.imageScale')" />
            <v-btn-toggle :model-value="resize" :aria-label="$t('desktop.imageScale')" mandatory @update:model-value="updateSize">
              <v-btn v-for="n in [1,2,4,8]" :key="n" :value="1/n">{{ n === 1 ? '1' : `1/${n}` }}</v-btn>
            </v-btn-toggle>
          </div>
          <div class="transform-row">
            <v-icon icon="mdi-rotate-right" :title="$t('desktop.imageRotation')"/>
            <v-btn-toggle v-model="exportSettings.targetRotation" :aria-label="$t('desktop.imageRotation')" mandatory>
              <v-btn v-for="n in [0,90,180,270]" :value="n" :key="n">{{ n }}°</v-btn>
            </v-btn-toggle>
          </div>
          <ToolPalettePicker v-if="blocksLoaded" v-model="selectedBlocks"/>
        </template>
        <template v-else-if="controlPanel === 'color'">
          <v-select v-model="exportSettings.matchMode" hide-details :items="[{title:$t('desktop.rgb'),value:'rgb'},{title:$t('desktop.weighted'),value:'weighted'},{title:'Redmean',value:'redmean'},{title:$t('desktop.oklab'),value:'oklab'}]" :label="$t('desktop.matchMode')"/>
          <v-select v-model="exportSettings.ditherMode" hide-details :items="[{title:'Floyd-Steinberg',value:'floyd'},{title:'Atkinson',value:'atkinson'},{title:$t('desktop.ordered'),value:'ordered'},{title:$t('desktop.noDither'),value:'none'}]" :label="$t('desktop.ditherMode')"/>
          <v-slider v-for="s in sliders" :key="s.field" v-model="exportSettings[s.field]" :min="s.min" :max="s.max" :step=".05" :label="s.field==='gamma' ? 'Gamma' : $t(`desktop.${s.field}`)" hide-details color="primary">
            <template #append>{{ exportSettings[s.field].toFixed(2) }}</template>
          </v-slider>
          <v-divider/>
          <v-slider v-model="exportSettings.adaptiveThreshold" :min="0" :max="1" :step=".05" :label="$t('desktop.adaptive')" hide-details color="primary"><template #append>{{ exportSettings.adaptiveThreshold.toFixed(2) }}</template></v-slider>
          <v-slider v-model="exportSettings.alphaThreshold" :min="0" :max="255" :step="1" :label="$t('desktop.alphaThreshold')" hide-details color="primary"><template #append>{{ exportSettings.alphaThreshold }}</template></v-slider>
        </template>
        <template v-else>
          <v-select v-model="exportSettings.axios" hide-details :items="[{title:$t('desktop.horizontal'),value:'y'},{title:$t('desktop.verticalXY'),value:'z'},{title:$t('desktop.verticalZY'),value:'x'}]" :label="$t('desktop.orientation')"/>
          <v-switch v-model="threeD" :label="$t('desktop.relief')" hide-details/>
          <v-number-input v-if="threeD" v-model="maxZ" :min="1" :max="256" :label="$t('desktop.maxHeight')" :precision="0" hide-details/>
          <v-divider/>
          <v-switch v-model="exportSettings.backing" :label="$t('desktop.backing')" hide-details/>
          <v-select v-model="exportSettings.supportBlock" hide-details :items="[{title:$t('desktop.stone'),value:'minecraft:stone'},{title:$t('desktop.glass'),value:'minecraft:glass'},{title:$t('desktop.scaffolding'),value:'minecraft:scaffolding'}]" :label="$t('desktop.supportMaterial')"/>
          <v-switch v-if="exportSettings.supportBlock === 'minecraft:scaffolding' && exportSettings.axios === 'y'" v-model="exportSettings.support" :label="$t('desktop.supportGround')" hide-details/>
          <p class="ui-muted">{{ $t('desktop.mapNote') }}</p>
        </template>
      </div>
      <div class="inspector-footer">
        <v-btn variant="outlined" prepend-icon="mdi-refresh" :disabled="!image_data || decoding || isProcessing" @click="refreshImage">{{ $t('mapImage2d.refresh') }}</v-btn>
        <v-btn variant="flat" color="primary" prepend-icon="mdi-download-outline" :disabled="!image_data || decoding || isProcessing" @click="dialog = true">{{ $t('mapImage2d.exportSchematic') }}</v-btn>
      </div>
    </aside>
    <section class="preview-column generator-stage">
      <div class="generator-bar" v-if="image_data">
        <v-btn-toggle v-model="showOriginal" mandatory>
          <v-btn :value="true">{{ $t('desktop.imageOriginal') }}</v-btn>
          <v-btn :value="false" :disabled="!result">{{ $t('desktop.mapResult') }}</v-btn>
        </v-btn-toggle>
        <v-spacer />
        <v-btn :disabled="isProcessing || decoding" variant="text" prepend-icon="mdi-image-edit-outline" @click="imageInput?.click()">{{ $t('mapImage2d.selectImageFile') }}</v-btn>
        <v-btn :disabled="isProcessing || decoding" :loading="exportImageLoading" variant="outlined" prepend-icon="mdi-image-multiple-outline" @click="exportImage">{{ $t('mapImage2d.exportImage') }}</v-btn>
      </div>
      <div class="preview-container ui-board">
        <div v-if="isProcessing || decoding" class="processing-overlay" role="status">
          <v-progress-circular indeterminate size="38" color="primary"/>
          <span>{{ $t('mapImage2d.processingImage') }} {{ isProcessing ? `${progress}%` : '' }}</span>
          <v-btn v-if="isProcessing" variant="outlined" @click="cancelWork">{{ $t('desktop.cancelGeneration') }}</v-btn>
        </div>
        <button v-if="!image_data" class="generator-upload" type="button" @click="imageInput?.click()">
          <v-icon icon="mdi-image-plus-outline" size="40" />
          <strong>{{ $t('mapImage2d.selectImageFile') }}</strong>
          <span>PNG · JPEG · BMP · WebP</span>
        </button>
        <img v-if="image_data && (showOriginal || !hasImage)" :src="image_data.objectUrl" :alt="image_data.file.name" class="source-image" decoding="async" />
        <canvas v-show="hasImage && !showOriginal" ref="previewCanvas" class="pixel-canvas" :aria-label="$t('desktop.mapResult')"/>
        <v-btn v-if="hasImage && !showOriginal" icon="mdi-fullscreen" size="small" variant="flat" class="fullscreen-btn" :title="$t('desktop.fullscreen')" :aria-label="$t('desktop.fullscreen')" @click="openFullscreen"/>
      </div>
      <div v-if="result" class="generator-status">
        <span v-if="stale" role="status" class="text-warning">{{ $t('desktop.mapStale') }}</span>
        <span v-else>{{ $t('desktop.mapSummary', {size: [result.width, result.height].join(' × '), count: result.structure.blockCount.toLocaleString(), dimensions: result.structure.size.join(' × ')}) }}</span>
        <v-btn class="build-guide-btn" color="primary" variant="tonal" prepend-icon="mdi-grid" :disabled="stale || isProcessing || decoding" @click="guideOpen = true">{{ $t('desktop.buildGuide') }}</v-btn>
      </div>
    </section>
  </div>
  <v-dialog v-model="fullscreenDialog" fullscreen>
    <v-card class="fullscreen-card">
      <v-toolbar density="compact">
        
        <v-spacer></v-spacer>
        <v-btn variant="text" @click="resetFullscreenView">{{ $t('desktop.reset') }}</v-btn>
        <v-btn variant="text" @click="fullscreenDialog = false">{{ $t('desktop.close') }}</v-btn>
      </v-toolbar>
      <div
          class="fullscreen-stage"
          @wheel="onFullscreenWheel"
          @mousedown="onFullscreenMouseDown"
          @mousemove="onFullscreenMouseMove"
          @mouseup="onFullscreenMouseUp"
          @mouseleave="onFullscreenMouseUp"
      >
        <canvas
            ref="fullscreenCanvas"
            class="fullscreen-canvas"
            :style="fsCanvasStyle"
        ></canvas>
      </div>
    </v-card>
  </v-dialog>
  <GeneratedBlueprintExport v-if="dialog" :prepare="prepareExport" @close="cancelWork(); dialog = false"/>
  <MapBuildGuide v-if="guideOpen && result && !stale" :result="result" :name="image_data?.name || 'map-art'" @close="guideOpen = false"/>
</template>
<style scoped>
.config-scroll .v-slider { margin: 0; }
.config-scroll .v-slider :deep(.v-input__append) { min-width: 33px; font-size: .85rem; }
.dimension-inputs { display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: 4px; align-items: center; }
.transform-row, .source-thumb, .source-thumb button { display: flex; gap: 12px; align-items: center; min-width: 0; }
.transform-row .v-icon { color: var(--ui-muted); font-size: 19px; }
@media (max-height: 680px) {
  .generator-inspector .config-scroll { gap: 12px; padding-block: 14px; }
  .config-scroll :deep(.v-slider .v-input__control) { min-height: 29px; }
}
.transform-row .v-btn-toggle, .source-thumb button:first-child { flex: 1; }
.source-thumb button { text-align: start; font-size: .86rem; color: var(--ui-muted); }
.source-thumb strong { color: var(--ui-ink); }
.source-thumb img { width: 48px; height: 48px; object-fit: contain; background: var(--ui-soft); border-radius: 8px; }
.preview-container { position: relative; flex: 1; min-height: 0; display: grid; place-items: center; overflow: hidden; }
.source-image, .pixel-canvas { position: absolute; width: 100%; height: 100%; object-fit: contain; padding: var(--ui-gap); }
.pixel-canvas { image-rendering: pixelated; }
.fullscreen-btn { position: absolute; right: 16px; top: 16px; border: 1px solid var(--ui-line); }
.processing-overlay { position: absolute; z-index: 2; inset: 0; display: grid; place-content: center; justify-items: center; gap: 14px; background: rgba(var(--v-theme-surface), .86); }

.fullscreen-card {
  height: 100%;
}

.fullscreen-stage {
  height: calc(100% - 48px);
  background: #111;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
}

.fullscreen-canvas {
  max-width: none;
  max-height: none;
  image-rendering: pixelated;
  image-rendering: crisp-edges;
  will-change: transform;
  user-select: none;
}
</style>
