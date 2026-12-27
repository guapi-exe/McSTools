<script setup lang="ts">
import { computed, ref, watch, nextTick, onBeforeUnmount, onActivated, onDeactivated } from 'vue'
import type { RequirementStatistics } from "../../modules/requirements.ts";
import type {ECharts} from 'echarts/core'
import {useTheme} from 'vuetify'
import {useI18n} from 'vue-i18n'
import {materialName} from '../../modules/materials/block_names'
import {exportRequirementsStatsToCsv} from '../../modules/exportRequirements'
import {schematicData, activeTools} from '../../modules/tools_data'
import {getIconUrl} from '../../modules/block_icons'

const {t, locale} = useI18n()
const theme = useTheme()
const props = defineProps<{data: RequirementStatistics | undefined}>()
const viewMode = ref<'list' | 'chart'>('list')
const search = ref('')
const sortedItems = computed(() => (props.data?.items ?? [])
  .map(item => ({...item, zh_cn: materialName(item.id, locale.value)}))
  .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)))
const filtered = computed(() => {
  const term = search.value?.toLowerCase().trim()
  return !term ? sortedItems.value : sortedItems.value.filter(item =>
    item.id.toLowerCase().includes(term) || item.zh_cn.toLowerCase().includes(term))
})
const total = computed(() => filtered.value.reduce((sum, item) => sum + item.count, 0))
const share = (percent: number) => percent < .05 ? '<0.1%' : `${percent.toFixed(1)}%`
const list = ref<{scrollToIndex: (index: number) => void}>()
watch(filtered, () => list.value?.scrollToIndex(0), {flush: 'post'})
const exportRequirement = () => exportRequirementsStatsToCsv(schematicData.value?.name ?? 'blueprint',
  sortedItems.value, undefined, locale.value)

const breakdown = ref<HTMLDivElement>()
const histogram = ref<HTMLDivElement>()
let pie: ECharts | null = null
let bar: ECharts | null = null
let generation = 0
const error = ref('')
const loading = ref(false)
const active = ref(true)
const chartVisible = computed(() => active.value && activeTools.value === 'stats' && viewMode.value === 'chart')
let observer: ResizeObserver | undefined
function disposeCharts() {
  ++generation
  observer?.disconnect()
  pie?.dispose(); bar?.dispose()
  pie = bar = null
  loading.value = false
}
onActivated(() => { active.value = true })
onDeactivated(() => { active.value = false; disposeCharts() })
onBeforeUnmount(disposeCharts)
// Watch panel width, not only the OS window: expanding the rail also changes it.
async function drawCharts() {
  disposeCharts()
  error.value = ''
  if (!chartVisible.value || !filtered.value.length) return
  const request = generation
  loading.value = true
  try {
    const {init} = await import('../../modules/materials/charts')
    await nextTick()
    if (request !== generation || !breakdown.value || !histogram.value) return
    const colors = theme.current.value.colors
    const ink = colors['on-surface']
    const primary = getComputedStyle(breakdown.value).getPropertyValue('--ui-accent').trim()
    const dark = theme.current.value.dark
    const animation = !window.matchMedia('(prefers-reduced-motion: reduce)').matches && filtered.value.length < 150
    const common = { animation, animationDuration: 220, textStyle: {color: ink} }
    const items = filtered.value.map(item => ({name: item.zh_cn, value: item.count, percentage: item.percentage}))
    // Small slices become unreadable quickly. Keep their aggregate in view so
    // filtering never changes what a slice's proportion of the blueprint means.
    const slices = items.slice(0, 8)
    const original = props.data?.total ?? 0
    const rest = original - slices.reduce((sum, item) => sum + item.value, 0)
    if (rest > 0) slices.push({name: t('desktop.materialRest'), value: rest, percentage: rest / original * 100})
    const tooltip = {
      renderMode: 'richText', trigger: 'item', confine: true,
      formatter: ({data}: {data: typeof items[number]}) =>
        `${data.name}\n${t('toolsStats.count')}: ${data.value.toLocaleString()} (${share(data.percentage)})`,
    }
    pie = init(breakdown.value)
    pie.setOption({
      ...common, tooltip,
      color: [primary, '#4287af', '#cf9860', '#8c80b3', '#55aa99', '#d37e82', '#64829a', '#a7b868', dark ? '#586360' : '#ced7d2'],
      legend: {type: 'scroll', orient: 'vertical', right: '2%', top: 'middle', selectedMode: false,
        width: '44%', itemWidth: 12, itemHeight: 12, itemGap: 14,
        textStyle: {color: ink, width: 126, overflow: 'truncate'}},
      series: [{type: 'pie', radius: ['29%', '48%'], center: ['28%', '50%'],
        itemStyle: {borderRadius: 4, borderColor: colors.surface, borderWidth: 2},
        label: {show: false}, data: slices}],
    })
    bar = init(histogram.value)
    bar.setOption({
      ...common, tooltip, color: [primary],
      grid: {top: 24, right: 12, bottom: 8, left: 8, containLabel: true},
      dataZoom: [{type: 'inside', startValue: 0, endValue: Math.min(11, items.length - 1), zoomOnMouseWheel: 'ctrl'}],
      xAxis: {type: 'category', data: items.map(item => item.name), axisTick: {show: false},
        axisLabel: {color: ink, rotate: 30, width: 96, overflow: 'truncate'}},
      yAxis: {type: 'value', minInterval: 1, axisLabel: {color: ink}, splitLine: {lineStyle: {color: ink, opacity: .10}}},
      series: [{type: 'bar', data: items, barMaxWidth: 38, itemStyle: {borderRadius: [5,5,0,0]}}],
    })
    observer = new ResizeObserver(() => {
      if (request === generation) { pie?.resize(); bar?.resize() }
    })
    observer.observe(breakdown.value)
    observer.observe(histogram.value)
  } catch (reason) {
    if (request === generation) { disposeCharts(); error.value = String(reason) }
  } finally {
    if (request === generation) loading.value = false
  }
}
watch([chartVisible, filtered, theme.current], drawCharts, {flush: 'post'})
</script>

<template>
  <section class="materials-view">
    <div class="materials-toolbar">
      <v-text-field v-model="search" :placeholder="t('toolsThreeD.searchMaterials')" :aria-label="t('toolsThreeD.searchMaterials')"
        prepend-inner-icon="mdi-magnify" variant="outlined" density="compact" hide-details clearable />
      <span class="materials-total" aria-live="polite">{{ t('desktop.materialTotal', {types:filtered.length, blocks:total.toLocaleString()}) }}</span>
      <v-btn-toggle v-model="viewMode" mandatory density="compact" variant="text" class="view-toggle" color="primary">
        <v-btn value="list" prepend-icon="mdi-format-list-bulleted">{{ t('toolsStats.list') }}</v-btn>
        <v-btn value="chart" prepend-icon="mdi-chart-pie-outline">{{ t('toolsStats.chart') }}</v-btn>
      </v-btn-toggle>
      <v-btn prepend-icon="mdi-file-delimited-outline" variant="tonal" color="primary" :disabled="!sortedItems.length" @click="exportRequirement">
        {{ t('desktop.materialCsv') }}
      </v-btn>
    </div>
    <p v-if="!filtered.length" class="py-12 text-center text-medium-emphasis" role="status">
      <v-icon icon="mdi-package-variant" class="mr-1"/>
      {{ t(sortedItems.length ? 'toolsThreeD.noMaterials' : 'toolsStats.noMaterialData') }}
    </p>
    <div v-else-if="viewMode === 'list'" class="materials-table" role="table" :aria-rowcount="filtered.length + 1">
      <div class="material-line material-header" role="row">
        <span role="columnheader">{{ t('toolsStats.materialName') }}</span>
        <span role="columnheader" aria-sort="descending">{{ t('toolsStats.count') }}</span>
        <span role="columnheader">{{ t('desktop.materialStacks') }}</span>
        <span role="columnheader">{{ t('toolsStats.percentage') }}</span>
      </div>
      <v-virtual-scroll ref="list" :items="filtered" :item-height="56" item-key="id" class="material-rows" role="rowgroup">
        <template #default="{item, index}">
          <div class="material-line material-row" role="row" :aria-rowindex="index + 2">
            <div class="material-label" role="cell">
              <img :src="getIconUrl(item.id)" width="32" height="32" alt="" decoding="async" />
              <div :title="item.id">
                <div class="text-truncate">{{ item.zh_cn }}</div>
                <div v-if="item.id !== item.zh_cn" class="material-id text-truncate">{{ item.id }}</div>
              </div>
            </div>
            <strong role="cell">{{ item.count.toLocaleString() }}</strong>
            <span role="cell">{{ Math.floor(item.count / 64) }} + {{ item.count % 64 }}</span>
            <div class="material-proportion" role="cell">
              <v-progress-linear :model-value="item.percentage" height="6" color="primary" rounded aria-hidden="true" />
              <span>{{ share(item.percentage) }}</span>
            </div>
          </div>
        </template>
      </v-virtual-scroll>
    </div>
    <div v-else class="materials-charts" :aria-busy="loading">
      <v-progress-linear v-if="loading" class="chart-progress" indeterminate color="primary"/>
      <v-alert v-if="error" type="error" variant="tonal">{{ error }}</v-alert>
      <div v-show="!error" ref="breakdown" class="material-chart"/>
      <div v-show="!error" ref="histogram" class="material-chart"/>
    </div>
  </section>
</template>

<style scoped>
.materials-view { padding: 16px var(--ui-gap) var(--ui-gap); height: 100%; display: flex; flex-direction: column; font-variant-numeric: tabular-nums; }
.materials-toolbar { display: flex; gap: 12px; align-items: center; flex-wrap: wrap; margin-bottom: 16px; }
.materials-toolbar .v-text-field { flex: 1 1 185px; max-width: 360px; }
.materials-total { color: var(--ui-muted); font-size: .925rem; margin-right: auto; }
.view-toggle { background: var(--ui-soft); border-radius: 8px; }
.view-toggle .v-btn { font-size: .9rem; }
.view-toggle .v-btn--active { color: var(--ui-accent) !important; }
.materials-table { display: flex; flex-direction: column; min-height: 0; border: 1px solid var(--ui-line); border-radius: 10px; overflow: hidden; }
.material-header, .material-rows { overflow-y: auto; scrollbar-gutter: stable; }
.material-header { flex: none; }
.material-rows { flex: 0 1 auto; min-height: 0; overscroll-behavior: contain; }
.material-line {
  display: grid; grid-template-columns: minmax(0, 1fr) 16% 18% 25%;
  align-items: center; padding: 0 16px; text-align: right; font-size: .925rem;
}
.material-line > :first-child { text-align: left; }
.material-header { background: var(--ui-soft); height: 40px; color: var(--ui-muted); font-weight: 550; }
.material-row { height: 56px; border-top: 1px solid var(--ui-line); user-select: text; }
.material-row:hover { background: var(--ui-tint); }
.material-label { display: flex; gap: 12px; align-items: center; font-weight: 550; }
.material-label img { image-rendering: pixelated; }
.material-label > div { min-width: 0; }
.material-id { font-size: .8rem; font-weight: 400; color: var(--ui-muted); }
.material-proportion { display: grid; grid-template-columns: 1fr 64px; align-items: center; padding-left: 18px; }
.materials-charts { position: relative; display: grid; gap: var(--ui-gap); grid-template-columns: repeat(auto-fit, minmax(min(100%, 390px), 1fr)); }
.materials-charts { flex: 1; }
.material-chart { min-height: 320px; max-height: 620px; border-radius: 10px; border: 1px solid var(--ui-line); overflow: hidden; min-width: 0; }
.chart-progress { position: absolute; inset: 0 0 auto; }
@media (max-width: 760px) {
  .material-line { grid-template-columns: minmax(0, 1fr) 20% 22% 17%; padding-inline: 8px; font-size: .85rem; }
  .material-proportion { display: block; padding-left: 0; }
  .material-proportion .v-progress-linear { display: none; }
}
</style>
