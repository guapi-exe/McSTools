<script setup lang="ts">
import {blueprintFormats, localFormat} from '../../modules/blueprint_formats'
import FormatIcon from '../schematics/FormatIcon.vue'
import DimensionDrawing from './DimensionDrawing.vue'
import type {SchematicType} from '../../modules/convert_data'
import {computed, defineAsyncComponent, onDeactivated, ref, watch} from 'vue'
import {type ConvertData, fetchConvertData} from '../../modules/convert_data'
import {convertData, schematic_id, schematicData, activeTools} from '../../modules/tools_data'
import {type ExportSource, type ExportResult} from '../../modules/blueprint_export'
import {useI18n} from 'vue-i18n'

const BlueprintExportPanel = defineAsyncComponent(() => import('./BlueprintExportPanel.vue'))
const props = defineProps<{data: ConvertData | undefined}>()
const {t: $t} = useI18n()
const sourceFormat = computed(() => localFormat(props.data?.schematic_type_id ?? 0))
const dimensions = computed(() => schematicData.value?.sizes?.split(',').map(Number) ?? [])
const cacheKeys: Record<number, SchematicType> = {1: 'Create', 2: 'Litematic', 3: 'We', 4: 'Bg', 5: 'Be', 6: 'McEdit', 7: 'Axiom'}
function cachedSubtype(format: number) {
  const records = props.data?.schematics?.[cacheKeys[format]] ?? {}
  const cached = Object.entries(records).find(([sub, entry]) => entry.has && !(props.data?.schematic_type_id === format && props.data?.sub_type === Number(sub)))
  return cached ? Number(cached[0]) : undefined
}
const conversionDialog = ref(false)
const isLoading = ref(false)
const selectedFormat = ref(2)
const selectedSubtype = ref(6)
// Capture the version when opening: a later library selection must not redirect
// an in-flight save to another blueprint.
const source = ref<ExportSource | null>(null)
const inactive = ref(false)
function openConversionDialog(format: number, subtype = -1) {
  if (isLoading.value || schematic_id.value == null || !schematicData.value) return
  source.value = {kind: 'library', id: schematic_id.value, version: schematicData.value.version}
  selectedFormat.value = format
  selectedSubtype.value = format === 2 ? 6 : format === 3 ? (subtype < 0 ? 1 : subtype) : format === 4 ? Math.max(0, subtype) : -1
  inactive.value = false
  conversionDialog.value = true
}
async function saved(result: ExportResult) {
  const captured = source.value
  if (result.destination !== 'converted' || captured?.kind !== 'library') return
  try {
    const next = await fetchConvertData(captured.id)
    if (schematic_id.value === captured.id && schematicData.value?.version === captured.version) {
      convertData.value = next
    }
  } catch { /* fetchConvertData already reports the refresh error. */ }
}
function closeDialog() {
  if (!isLoading.value) conversionDialog.value = false
}
watch([schematic_id, () => schematicData.value?.version], () => {
  inactive.value = true
  conversionDialog.value = false
})
onDeactivated(() => {
  inactive.value = true
  conversionDialog.value = false
})
watch(activeTools, tab => {
  if (tab !== 'convert') { inactive.value = true; conversionDialog.value = false }
})
</script>

<template>
  <section class="converter ui-reading">
    <div class="origin">
      <h2 class="ui-heading">{{ $t('desktop.sourceFile') }}</h2>
      <div class="source-file">
        <div class="ui-board"><DimensionDrawing :dimensions="dimensions" /></div>
        <div class="origin-name">
          <FormatIcon v-if="sourceFormat" :type="sourceFormat.id" />
          <div class="ui-truncate">
            <strong class="ui-truncate" :title="schematicData?.name">{{ schematicData?.name }}</strong>
            <span v-if="sourceFormat">{{ sourceFormat.title }} · .{{ sourceFormat.extension }}</span>
          </div>
        </div>
        <dl>
          <div><dt>{{ $t('toolsSchematic.size') }}</dt><dd>{{ dimensions.join(' × ') || '—' }}</dd></div>
          <div><dt>{{ $t('toolsSchematic.gameVersion') }}</dt><dd>{{ schematicData?.game_version || '—' }}</dd></div>
          <div><dt>{{ $t('toolsConvert.originSize') }}</dt><dd>{{ (Number(props.data?.size ?? 0) / 1024).toFixed(1) }} KiB</dd></div>
        </dl>
      </div>
    </div>
    <v-icon class="convert-direction" icon="mdi-arrow-right" size="24" />
    <div class="format-grid">
      <h2 class="ui-heading">{{ $t('desktop.outputFormat') }}</h2>
      <button v-for="target in blueprintFormats" :key="target.id" type="button" class="format-card" :data-format="target.id"
              :disabled="isLoading || !schematicData" @click="openConversionDialog(target.id, cachedSubtype(target.id))">
        <FormatIcon :type="target.id" :size="36" />
        <strong>{{ target.title }}</strong><span>.{{ target.extension }}</span>
        <v-icon v-if="cachedSubtype(target.id) != null" icon="mdi-check-circle-outline" size="18" color="success" :title="$t('toolsConvert.exist')" />
        <v-icon class="arrow" icon="mdi-chevron-right" size="20" />
      </button>
    </div>
  </section>
  <v-dialog v-model="conversionDialog" max-width="760" scrollable :persistent="isLoading">
    <v-card class="conversion-dialog">
      <v-card-title class="d-flex align-center">
        <v-icon icon="mdi-autorenew" class="mr-2"/>
        {{ $t('toolsConvert.convertToTargetVersion') }}
        <v-spacer/>
        <v-btn icon="mdi-close" variant="text" size="small" :disabled="isLoading" :aria-label="$t('desktop.closeConversion')" @click="closeDialog"/>
      </v-card-title>
      <v-card-text>
        <BlueprintExportPanel v-if="conversionDialog && source" :source="source"
          :initial-format="selectedFormat" :initial-subtype="selectedSubtype" fixed-format show-cache
          :inactive="inactive" @busy="isLoading = $event" @saved="saved"/>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.converter { display: grid; grid-template-columns: minmax(0, 38fr) 24px minmax(0, 62fr); gap: var(--ui-stack); }
.converter h2 { margin-bottom: 16px; }
.converter strong { display: block; font-size: .97rem; color: var(--ui-ink); font-weight: 610; }
.source-file { border-radius: 12px; border: 1px solid var(--ui-line); overflow: hidden; }
.ui-board { height: clamp(142px, 26vh, 240px); display: grid; place-items: center; padding: 12px; }
.ui-board > svg { height: 100%; width: 100%; min-height: 0; }
.origin-name, .format-card { display: flex; align-items: center; gap: 14px; color: var(--ui-muted); font-size: .9rem; }
.origin-name { margin: 0 18px; padding: 17px 0; border-bottom: 1px solid var(--ui-line); }
dl { display: grid; gap: 10px; padding: 16px 18px; font-size: .9rem; }
dl div { display: flex; gap: 10px; justify-content: space-between; }
dt, .convert-direction { color: var(--ui-muted); }
.convert-direction { align-self: center; }
.format-card { width: 100%; min-height: clamp(56px, 8.8vh, 76px); padding: 8px 14px; text-align: start; border-bottom: 1px solid var(--ui-line); transition: background-color var(--motion-fast); }
.format-card strong { flex: 1; }
.format-card span:not(:first-child) { min-width: 26%; }
.format-card:hover { background: var(--ui-tint); color: var(--ui-accent); border-radius: 8px; }
.format-card .arrow { transition: transform var(--motion-fast); }
.format-card:hover .arrow { transform: translateX(3px); }
@media (max-width: 860px) {
  .converter { grid-template-columns: minmax(0, 1fr); }
  .convert-direction, .ui-board { display: none; }
}
</style>
