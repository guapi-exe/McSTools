<script setup lang="ts">
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {areaMaterials, guideArea, guideCell, TILE} from '../../modules/toolbox/map-guide'
import {mapTextureCanvas} from '../../modules/toolbox/map-art-preview'
import type {MapArtResult} from '../../modules/toolbox/types'
import {materialName} from '../../modules/materials/block_names'
import {toast} from '../../modules/others'
import {getBlockImg} from '../../modules/block_textures'

const props = defineProps<{result: MapArtResult; name: string}>()
const emit = defineEmits<{close: []}>()
const {t, locale} = useI18n()
const tiles = computed(() => {
  const cols = Math.ceil(props.result.width / TILE), rows = Math.ceil(props.result.height / TILE)
  return Array.from({length: cols * rows}, (_, value) => {
    const x = value % cols, y = Math.floor(value / cols)
    return {value, x, y, title: t('desktop.mapTile', {x: x+1, y: y+1})}
  })
})
const page = ref(0), scale = ref(1), mark = ref(0), col = ref(0), row = ref(0)
const tile = computed(() => tiles.value[page.value])
const area = computed(() => guideArea(props.result, tile.value.x, tile.value.y))
const materials = computed(() => areaMaterials(props.result, area.value))
const x = computed(() => area.value.left + col.value), y = computed(() => area.value.top + row.value)
const current = computed(() => guideCell(props.result, x.value, y.value))
const viewport = ref<HTMLElement>(), image = ref<HTMLElement>(), overlay = ref<HTMLCanvasElement>()
const cursor = ref<HTMLElement>(), texture = shallowRef<HTMLCanvasElement>()
const unit = ref(4), cellSize = computed(() => unit.value * scale.value)
const icon = (id: string) => getBlockImg(id.replace(/^minecraft:/,''))
const failed = ref(false), saving = ref(false), attempt = ref(0)
let disposed = false
onBeforeUnmount(() => {disposed = true})

watch([viewport, area], ([el, region], _, cleanup) => {
  if (!el) return
  const observer = new ResizeObserver(() => {
    unit.value = Math.max(1, Math.min(32, Math.floor(Math.min((el.clientWidth-24)/region.width, (el.clientHeight-24)/region.height))))
  })
  observer.observe(el)
  cleanup(() => observer.disconnect())
}, {flush: 'post'})
watch([image, area, attempt], async ([el, region], _, cleanup) => {
  if (!el) return
  const task = new AbortController()
  cleanup(() => {
    task.abort()
    if (texture.value) {
      texture.value.remove(); texture.value.width = texture.value.height = 0; texture.value = undefined
    }
  })
  failed.value = false
  row.value = col.value = mark.value = 0
  viewport.value?.scrollTo(0,0)
  try {
    const canvas = await mapTextureCanvas(props.result, task.signal, region)
    if (task.signal.aborted) { canvas.width = canvas.height = 0; return }
    el.replaceChildren(canvas)
    texture.value = canvas
  } catch { if (!task.signal.aborted) failed.value = true }
}, {flush: 'post'})

watch([overlay, mark, area], ([canvas, id, region]) => {
  if (!canvas) return
  canvas.width = region.width; canvas.height = region.height
  const ctx = canvas.getContext('2d')
  if (!id || !ctx) return
  ctx.fillStyle = 'rgba(7,16,13,.78)'
  for (let j=0; j<region.height; j++) {
    let p = (region.top + j) * props.result.width + region.left
    for (let i=0; i<region.width; i++) if (props.result.indices[p++] !== id) ctx.fillRect(i,j,1,1)
  }
}, {flush: 'post'})

function pick(event: MouseEvent) {
  const rect = (event.currentTarget as HTMLElement).getBoundingClientRect()
  col.value = Math.max(0, Math.min(area.value.width-1, Math.floor((event.clientX-rect.left)/cellSize.value)))
  row.value = Math.max(0, Math.min(area.value.height-1, Math.floor((event.clientY-rect.top)/cellSize.value)))
  viewport.value?.focus({preventScroll:true})
}
function move(event: KeyboardEvent) {
  if (!event.key.startsWith('Arrow')) return
  event.preventDefault()
  const dx = Number(event.key === 'ArrowRight') - Number(event.key === 'ArrowLeft')
  const dy = Number(event.key === 'ArrowDown') - Number(event.key === 'ArrowUp')
  col.value = Math.max(0, Math.min(area.value.width-1, col.value + dx))
  row.value = Math.max(0, Math.min(area.value.height-1, row.value + dy))
  nextTick(() => cursor.value?.scrollIntoView({inline:'nearest', block:'nearest'}))
}
async function zoom(n: number) {
  scale.value = n
  await nextTick()
  cursor.value?.scrollIntoView({inline:'center',block:'center'})
  viewport.value?.focus({preventScroll:true})
}
async function save() {
  const canvas = texture.value
  if (!canvas || saving.value) return
  saving.value = true
  try {
    const blob = await new Promise<Blob|null>(resolve => canvas.toBlob(resolve))
    if (disposed || texture.value !== canvas) return
    if (!blob) throw new Error(t('desktop.encodePng'))
    const link = document.createElement('a'), url = URL.createObjectURL(blob)
    link.download = `${props.name.replace(/[<>:"/\\|?*]/g, '_')}-${tile.value.x+1}-${tile.value.y+1}.png`
    link.href = url; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (error) {if (!disposed) toast.error(t('desktop.imageExportFailed', {error: String(error)}))}
  finally {saving.value = false}
}
</script>
<template>
  <v-dialog :model-value="true" width="1180" @update:model-value="emit('close')">
    <v-card class="map-guide">
      <header>
        <strong>{{ t('desktop.buildGuide') }}</strong>
        <v-select v-if="tiles.length > 1" v-model="page" :items="tiles" density="compact" hide-details :disabled="saving" class="tiles"/>
        <v-spacer/>
        <v-btn-toggle :model-value="scale" color="primary" variant="tonal" mandatory density="compact" @update:model-value="zoom">
          <v-btn v-for="n in [1,2,4,8]" :key="n" :value="n" size="small">{{ n }}×</v-btn>
        </v-btn-toggle>
        <v-btn icon="mdi-close" variant="text" :aria-label="t('desktop.close')" @click="emit('close')"/>
      </header>
      <div class="guide-content">
        <div ref="viewport" class="viewport" tabindex="0" role="group" :aria-label="t('desktop.buildGuide')" @keydown="move">
          <div class="board" :style="{width:area.width*cellSize+'px',height:area.height*cellSize+'px','--cell':cellSize+'px'}" @click="pick">
            <div ref="image" class="image"/>
            <canvas ref="overlay"/>
            <div v-if="cellSize >= 8" class="grid"/>
            <div ref="cursor" class="cursor" :style="{left:col*cellSize+'px',top:row*cellSize+'px'}"/>
          </div>
        </div>
        <div v-if="!texture" class="pending">
          <v-btn v-if="failed" @click="attempt++">{{ t('desktop.retry') }}</v-btn>
          <v-progress-circular v-else indeterminate color="primary"/>
        </div>
        <aside>
          <div class="location" aria-live="polite">
            <span>{{ t('desktop.mapCell',{row:y+1,col:x+1}) }}</span>
            <div class="choice" v-if="current">
              <img :src="icon(current.id)" alt=""/>
              <strong :title="current.id">{{ materialName(current.id, locale) }}</strong>
            </div>
            <strong v-else>{{ t('desktop.emptyCell') }}</strong>
            <code v-if="current">X {{ current.position[0] }}　Y {{ current.position[1] }}　Z {{ current.position[2] }}</code>
          </div>
          <b>{{ t('desktop.tileMaterials') }}</b>
          <div class="materials">
            <button v-for="[index,count] in materials" :key="index" type="button" :title="result.structure.palette[index]" :aria-pressed="mark === index" @click="mark = mark === index ? 0 : index">
              <img loading="lazy" :src="icon(result.structure.palette[index])" alt=""/>
              <span>{{ materialName(result.structure.palette[index], locale) }}</span>
              <b>{{ count.toLocaleString() }}</b>
            </button>
          </div>
          <v-btn :loading="saving" :disabled="!texture" color="primary" prepend-icon="mdi-download-outline" @click="save">{{ t('desktop.saveTile') }}</v-btn>
        </aside>
      </div>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.map-guide {height:min(900px,calc(100dvh - 48px));display:flex;flex-direction:column;overflow:hidden;border-radius:18px;}
header {display:flex;align-items:center;gap:12px;padding:12px 16px 12px 22px;border-bottom:1px solid rgba(var(--v-theme-on-surface),.1);}
header strong {font-size:18px;}
.tiles {max-width:170px;}
.guide-content {flex:1;min-height:0;display:grid;grid-template-columns:minmax(0,1fr) clamp(225px,24vw,300px);grid-template-rows:minmax(0,1fr);}
.viewport,.pending {grid-area:1/1;display:flex;position:relative;overflow:auto;overscroll-behavior:contain;background:rgba(var(--v-theme-on-surface),.055);}
.pending {place-items:center;justify-content:center;z-index:1;}
.board {position:relative;flex:none;margin:auto;cursor:crosshair;image-rendering:pixelated;background:repeating-conic-gradient(rgba(var(--v-theme-on-surface),.08) 0% 25%,transparent 0% 50%) 0 0 /16px 16px;}
.image,.board :deep(canvas),.grid {position:absolute;inset:0;width:100%;height:100%;pointer-events:none;}
.grid {background-image:linear-gradient(90deg,#0005 1px,transparent 1px),linear-gradient(#0005 1px,transparent 1px);background-size:var(--cell) var(--cell);}
.cursor {position:absolute;width:var(--cell);height:var(--cell);outline:2px solid white;box-shadow:0 0 0 4px #152823;scroll-margin:10px;}
aside {padding:16px;display:flex;min-height:0;gap:12px;flex-direction:column;font-size:14px;}
.location {display:grid;align-content:center;gap:6px;padding:12px;border-radius:12px;min-height:110px;background:rgba(var(--v-theme-primary),.09);}
.location strong {font-size:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
.location code {font-variant-numeric:tabular-nums;white-space:nowrap;}
.materials {flex:1;overflow:auto;min-height:0;}
.materials button,.choice {display:flex;align-items:center;gap:10px;text-align:left;min-width:0;}
.materials button {padding:7px 8px;border-radius:8px;width:100%;}
.materials button:hover,.materials button[aria-pressed=true] {background:rgba(var(--v-theme-primary),.13);}
.materials button[aria-pressed=true] {color:rgb(var(--v-theme-primary));}
.materials span {flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}
img {width:26px;height:26px;image-rendering:pixelated;}
@media (max-width:700px) {
  header {flex-wrap:wrap;gap:6px;padding:8px;}
  .guide-content {grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) 168px;}
  aside {display:grid;padding:8px;gap:6px;grid-template-columns:1fr 1fr;grid-template-rows:minmax(0,1fr) auto;}
  aside>b {display:none;}
  aside>.v-btn {grid-column:span 2;}
  .location {min-height:0;padding:6px;}
}
</style>
