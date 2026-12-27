<script setup lang="ts">
import {computed, ref, shallowRef, watch} from 'vue'
import {schematic_id, schematicData} from '../../modules/tools_data'
import {splitSchematicParts, type SchematicPartFile} from '../../modules/split_data'
import {partitionPlan} from '../../modules/blueprint_inspection'
import {toast} from '../../modules/others'
import {useI18n} from 'vue-i18n'
import JSZip from 'jszip'
import {saveAs} from 'file-saver'

const {t: $t} = useI18n()
const method = ref(1)
const splitNumber = ref(2)
const airFrame = ref(false)
const loading = ref(false)
const zipping = ref(false)
const splitFiles = shallowRef<SchematicPartFile[]>([])
const focusPart = ref(0)
const canvas = ref<HTMLElement>()
const fileList = ref<HTMLElement>()
// Keep selection in sync without scrolling the surrounding editor or moving focus.
function reveal(container: HTMLElement | undefined, selector: string) {
  if (!container || container.scrollHeight <= container.clientHeight) return
  const target = container.querySelector<HTMLElement>(selector)
  if (!target) return
  const top = target.offsetTop
  const bottom = top + target.offsetHeight
  if (top < container.scrollTop) container.scrollTop = top
  else if (bottom > container.scrollTop + container.clientHeight) container.scrollTop = bottom - container.clientHeight
}
watch([focusPart, splitFiles], () => {
  reveal(canvas.value, 'button[aria-pressed="true"]')
  reveal(fileList.value, '.selected')
}, {flush: 'post'})
const choices = computed(() => method.value === 3 ? [4, 9, 16, 25] : [2, 4, 8, 16])
const sizes = computed(() => schematicData.value?.sizes ?? '')
const plan = (count: number) => partitionPlan(sizes.value, method.value, count)
const parts = computed(() => plan(splitNumber.value))
const showSize = (s: SchematicPartFile['size']) => [s.width, s.height, s.length].join(' × ')
const grid = computed(() => ({
  gridTemplateColumns: parts.value.filter(p => !p.row).map(p => `${p.width}fr`).join(' '),
  gridTemplateRows: parts.value.filter(p => !p.column).map(p => `${method.value === 2 ? p.height : p.length}fr`).join(' '),
}))
watch([method, sizes], () => {
  if (!choices.value.includes(splitNumber.value) || !plan(splitNumber.value).length) splitNumber.value = choices.value[0]
})
const revision = computed(() => [schematic_id.value, schematicData.value?.version, sizes.value, method.value, splitNumber.value, airFrame.value].join(':'))
watch(revision, () => { focusPart.value = 0; splitFiles.value = [] })
async function split() {
  if (!schematicData.value || schematic_id.value == null || loading.value || !parts.value.length) return
  const request = revision.value
  try {
    loading.value = true
    const files = await splitSchematicParts({
      schematicId: schematic_id.value, splitType: method.value, splitNumber: splitNumber.value,
      airFrame: airFrame.value, vType: schematicData.value.schematic_type,
    })
    if (request === revision.value) splitFiles.value = files
  } catch (error) {
    toast.error($t('toolsSplit.error', {error: String(error)}))
  } finally { loading.value = false }
}

async function downloadAll() {
  if (!splitFiles.value.length || zipping.value) return
  try {
    zipping.value = true
    const zip = new JSZip()
    for (const {file} of splitFiles.value) zip.file(file.name, file)
    saveAs(await zip.generateAsync({type: 'blob'}), `schematic_parts_${Date.now()}.zip`)
  } catch (error) {
    toast.error($t('toolsSplit.error', {error: String(error)}))
  } finally { zipping.value = false }
}
</script>

<template>
  <div class="split-layout ui-reading">
    <section class="split-settings">
      <h2 class="ui-heading">{{ $t('toolsSplit.splitMethod') }}</h2>
      <div class="split-methods">
        <button v-for="(name, i) in ['verticalSplit', 'horizontalSplit', 'gridSplit']" :key="name" type="button"
                :aria-pressed="method === i+1" :disabled="loading" @click="method = i + 1">
          <span class="sample" :class="`sample-${i}`" aria-hidden="true"><i v-for="n in (i === 2 ? 4 : 3)" :key="n"/></span>
          <span>{{ $t(`toolsSplit.${name}`) }}</span><span class="axis">{{ ['X','Y','X × Z'][i] }}</span>
        </button>
      </div>
      <h2 class="ui-heading">{{ $t('toolsSplit.splitCount') }}</h2>
      <v-btn-toggle v-model="splitNumber" mandatory :disabled="loading" :aria-label="$t('toolsSplit.splitCount')">
        <v-btn v-for="n in choices" :key="n" :value="n" :disabled="!plan(n).length">{{ n }}</v-btn>
      </v-btn-toggle>
      <div class="workspace-actions">
        <v-switch v-model="airFrame" density="compact" hide-details :label="$t('toolsSplit.airFrame')" :disabled="loading" />
        <v-tooltip :text="$t('toolsSplit.airFrameTooltip')" max-width="300">
          <template #activator="{props}"><v-icon v-bind="props" tabindex="0" icon="mdi-information-outline" size="19" :aria-label="$t('toolsSplit.airFrameTooltip')" /></template>
        </v-tooltip>
      </div>
      <v-btn block color="primary" variant="flat" prepend-icon="mdi-content-cut" :loading="loading" :disabled="!parts.length || zipping" @click="split">{{ $t('toolsSplit.executeSplit') }}</v-btn>
    </section>
    <section class="split-preview">
      <div class="section-heading">
        <h2>{{ $t('desktop.splitPreview') }}</h2>
        <span class="ui-muted">{{ $t('toolsSplit.originalSize') }} · {{ sizes.split(',').join(' × ') }}</span>
      </div>
      <div ref="canvas" class="split-canvas ui-board">
        <div v-if="parts.length" class="plan" :style="grid">
          <button v-for="part in parts" :key="part.index" type="button" :aria-pressed="focusPart === part.index"
                  :style="{gridColumn:part.column + 1, gridRow:part.row + 1}" :title="showSize(part)"
                  @click="focusPart = part.index">{{ part.index + 1 }}</button>
        </div>
        <p v-else class="ui-muted">{{ $t('desktop.splitInvalid') }}</p>
      </div>
      <div v-if="parts[focusPart]" class="section-heading">
        <span>{{ $t('toolsSplit.splitSize') }} · #{{ focusPart + 1 }}</span>
        <strong>{{ showSize(parts[focusPart]) }}</strong>
      </div>
      <v-alert v-if="loading" variant="tonal" color="info" density="compact">{{ $t('toolsSplit.splitAlert') }}</v-alert>
      <div v-if="splitFiles.length" class="results">
        <div class="section-heading">
          <h2>{{ $t('toolsSplit.splitResult') }} · {{ splitFiles.length }}</h2>
          <v-btn variant="tonal" color="primary" prepend-icon="mdi-archive-arrow-down-outline" :loading="zipping" @click="downloadAll">{{ $t('toolsSplit.downloadAll') }}</v-btn>
        </div>
        <div ref="fileList" class="result-files" role="region" tabindex="0" :aria-label="$t('toolsSplit.splitResult')">
        <div v-for="part in splitFiles" :key="part.index" class="result-file" :class="{selected: focusPart === part.index}">
          <button class="ui-truncate" type="button" @click="focusPart = part.index">{{ part.index + 1 }} · {{ part.file.name }}</button>
          <span>{{ showSize(part.size) }}</span>
          <v-btn icon="mdi-download-outline" variant="text" size="small" :aria-label="`${$t('toolsSplit.download')} ${part.file.name}`" @click="saveAs(part.file, part.file.name)" />
        </div>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.split-layout { display: grid; grid-template-columns: clamp(270px, 26vw, 340px) minmax(0, 1fr); gap: var(--ui-inset); align-items: start; max-width: 1200px; }
.split-settings, .split-preview { display: grid; gap: 15px; min-width: 0; }
.split-settings { border-right: 1px solid var(--ui-line); padding-right: var(--ui-gap); }
.split-settings .v-btn-toggle .v-btn { flex: 1; min-width: 0; }
.split-methods { display: grid; gap: 8px; margin-bottom: 8px; }
.split-methods button, .result-file { display: flex; align-items: center; padding: 10px 14px; gap: 12px; border-radius: 9px; text-align: start; }
.split-methods button { border: 1px solid var(--ui-line); font-size: .9rem; }
.split-methods button:hover { background: var(--ui-soft); }
.split-methods [aria-pressed="true"] { background: var(--ui-tint); border-color: var(--ui-accent); color: var(--ui-accent); font-weight: 600; }
.sample { width: 25px; height: 22px; display: grid; gap: 2px; opacity: .82; }
.sample i { display: block; background: currentColor; border-radius: 1px; }
.sample-0 { grid-template-columns: repeat(3, 1fr); }
.sample-2 { grid-template-columns: 1fr 1fr; }
.axis, .result-file span { margin-left: auto; color: var(--ui-muted); font-size: .86rem; white-space: nowrap; }
.split-canvas { min-height: clamp(224px, 37vh, 418px); border-radius: 12px; border: 1px solid var(--ui-line); display: grid; align-items: safe center; justify-items: center; padding: 25px 8%; }
.split-canvas, .result-files { position: relative; overflow: auto; overscroll-behavior: contain; }
.plan { width: 100%; min-height: clamp(168px, 29vh, 326px); display: grid; gap: 3px; }
.plan button { min-width: 0; min-height: 19px; font-size: .84rem; border: 1px solid color-mix(in srgb,var(--ui-accent) 36%,transparent); border-radius: 4px; color: var(--ui-accent); background: var(--ui-tint); transition: background-color var(--motion-fast); }
.plan button:hover { border-color: var(--ui-accent); }
.plan button[aria-pressed="true"] { background: rgb(var(--v-theme-primary)); color: rgb(var(--v-theme-on-primary)); }
.results { border-top: 1px solid var(--ui-line); padding-top: 16px; }
.results .section-heading { margin-bottom: 10px; }
.result-file { padding: 4px 10px; font-size: .875rem; }
.result-file button:first-child { text-align: left; padding: 8px 0; }
.result-file.selected { background: var(--ui-tint); color: var(--ui-accent); }
@media (min-width: 821px) {
  .split-layout { height: 100%; }
  .split-settings, .split-preview { max-height: 100%; overflow: auto; }
  .split-layout { grid-template-rows: minmax(0, 1fr); }
  .split-canvas { max-height: calc(100dvh - 248px); }
  .split-preview:has(.results) { height: 100%; grid-template-rows: auto auto auto minmax(138px, 1fr); }
  .split-preview:has(.results) .split-canvas { height: clamp(160px, 27dvh, 310px); min-height: 0; padding: 12px 6%; }
  .split-preview:has(.results) .plan { min-height: clamp(120px, 22vh, 254px); }
  .results { min-height: 0; display: flex; flex-direction: column; }
  .result-files { min-height: 0; }
}
@media (max-width: 820px) { .split-layout { grid-template-columns: 1fr; } .split-settings { border: 0; padding: 0; } }
@media (max-height: 670px) { .split-layout { padding-block: 18px; } .split-settings { gap: 11px; } }
</style>
