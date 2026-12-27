<script setup lang="ts">
import {useI18n} from 'vue-i18n'
import {computed, ref, watch} from 'vue'
import {materialName} from '../../modules/materials/block_names'
import {mapArtData} from '../../modules/map_art/map_art_data'
import {getBlockImg} from '../../modules/block_textures'
import {blockColourFamilies} from '../../modules/toolbox/block-families'

const {t: $t, locale} = useI18n()
const props = defineProps<{active: boolean; modelValue: string[]}>()
const emit = defineEmits<{apply: [value: string[]]; cancel: []}>()
const query = ref('')
const groupBy = ref<'material' | 'colour'>('material')
const expanded = ref(new Set<string>())
const draft = ref<string[]>([])
const chosen = computed(() => new Set(draft.value))
const viewport = ref<{scrollToIndex(index: number): void}>()
const families = ['white','grey','black','brown','red','orange','yellow','lime','green','cyan','blue','purple','magenta','pink']
const canonical = (id: string) => id.includes(':') ? id : 'minecraft:' + id

const blocks = computed(() => (mapArtData.value ?? []).flatMap(group => group.items.map(block => {
  const id = canonical(block.id)
  const label = materialName(block.id, locale.value)
  return {
    id: block.id, label, color: block.average_rgb_hex, material: group.name,
    family: blockColourFamilies[id] ?? 'grey',
    search: `${block.id} ${block.zh_cn} ${label}`.toLowerCase(),
  }
})))
type PaletteBlock = typeof blocks.value[number]
type Section = {key: string; title: string; blocks: PaletteBlock[]}
type PaletteRow = {kind: 'section'; key: string; section: Section} | {kind: 'block'; key: string; block: PaletteBlock}

const matched = computed(() => {
  const needle = query.value?.trim().toLowerCase()
  if (!needle) return blocks.value
  return needle.includes(':')
    ? blocks.value.filter(block => canonical(block.id).includes(needle))
    : blocks.value.filter(block => block.search.includes(needle))
})
const sections = computed(() => {
  const buckets = new Map<string, Section>()
  const material = groupBy.value === 'material'
  for (const block of matched.value) {
    const key = material ? block.material : block.family
    let section = buckets.get(key)
    if (!section) {
      section = {key, title: $t(material ? `desktop.group_${key}` : `desktop.color_${key}`), blocks: []}
      buckets.set(key, section)
    }
    section.blocks.push(block)
  }
  const result = [...buckets.values()]
  if (!material) result.sort((a, b) => families.indexOf(a.key) - families.indexOf(b.key))
  return result
})
const selectedCounts = computed(() => new Map(sections.value.map(section => [
  section.key, section.blocks.reduce((total, block) => total + Number(chosen.value.has(block.id)), 0),
])))
const rows = computed(() => {
  const visible: PaletteRow[] = []
  for (const section of sections.value) {
    visible.push({kind: 'section', key: section.key, section})
    if (expanded.value.has(section.key)) {
      for (const block of section.blocks) visible.push({kind: 'block', key: section.key + '/' + block.id, block})
    }
  }
  return visible
})
const imageUrls = new Map<string, string>()
function icon(id: string) {
  if (!imageUrls.has(id)) imageUrls.set(id, getBlockImg(id))
  return imageUrls.get(id)
}
watch(() => props.active, active => {
  if (active) {
    draft.value = [...props.modelValue]
    expanded.value.clear()
    query.value = ''
    viewport.value?.scrollToIndex(0)
  }
}, {immediate: true})
function toggleGroup(key: string) {
  if (!expanded.value.delete(key)) expanded.value.add(key)
}
function toggle(id: string) {
  const next = new Set(draft.value)
  if (!next.delete(id)) next.add(id)
  draft.value = [...next]
}
function toggleSection(section: Section) {
  const next = new Set(draft.value)
  const remove = selectedCounts.value.get(section.key) === section.blocks.length
  for (const block of section.blocks) {
    if (remove) next.delete(block.id)
    else next.add(block.id)
  }
  draft.value = [...next]
}
function selectVisible() { draft.value = [...new Set([...draft.value, ...matched.value.map(block => block.id)])] }
function save() {
  if (!draft.value.length) return
  emit('apply', [...draft.value])
}
watch([query, groupBy], () => {
  expanded.value = new Set(query.value?.trim() ? sections.value.map(section => section.key) : [])
  viewport.value?.scrollToIndex(0)
})
</script>
<template>
  <v-card>
    <v-card-title class="d-flex align-center">{{ $t('desktop.paletteTitle') }}<v-spacer/><v-btn icon="mdi-close" :aria-label="$t('desktop.paletteCancel')" variant="text" @click="emit('cancel')"/></v-card-title>
    <div class="palette-filters">
      <v-text-field v-model="query" :label="$t('desktop.paletteSearch')" prepend-inner-icon="mdi-magnify" clearable hide-details density="compact"/>
      <v-btn-toggle v-model="groupBy" mandatory density="compact"><v-btn value="material">{{ $t('desktop.byMaterial') }}</v-btn><v-btn value="colour">{{ $t('desktop.byColor') }}</v-btn></v-btn-toggle>
      <div class="palette-actions">{{ $t('desktop.selectedTypes', {count: draft.length}) }}<v-spacer/><v-btn size="small" variant="text" :disabled="!matched.length" @click="selectVisible">{{ $t('desktop.selectResults') }}</v-btn><v-btn size="small" variant="text" :disabled="!draft.length" @click="draft = []">{{ $t('desktop.clearSelection') }}</v-btn></div>
    </div>
    <v-card-text class="palette-scroll">
      <v-virtual-scroll v-if="rows.length" ref="viewport" class="palette-viewport" :items="rows" :item-height="64" item-key="key">
        <template #default="{item}">
          <v-list-item v-if="item.kind === 'section'" :key="item.key" class="category-header"
              :title="item.section.title" :subtitle="$t('desktop.groupCount', {selected: selectedCounts.get(item.key), count: item.section.blocks.length})"
              :aria-expanded="expanded.has(item.key)" :append-icon="expanded.has(item.key) ? 'mdi-chevron-up' : 'mdi-chevron-down'"
              @click="toggleGroup(item.key)">
            <template #prepend>
              <v-checkbox-btn :model-value="selectedCounts.get(item.key) === item.section.blocks.length"
                  :indeterminate="!!selectedCounts.get(item.key) && selectedCounts.get(item.key) !== item.section.blocks.length"
                  :aria-label="$t('desktop.selectGroup', {name: item.section.title})" @click.stop="toggleSection(item.section)"/>
            </template>
          </v-list-item>
          <v-list-item v-else :key="item.key" class="block-item" :title="item.block.label" :subtitle="item.block.id"
              :aria-pressed="chosen.has(item.block.id)" @click="toggle(item.block.id)">
            <template #prepend>
              <v-checkbox-btn :model-value="chosen.has(item.block.id)" :aria-label="item.block.label" @click.stop="toggle(item.block.id)"/>
              <img :src="icon(item.block.id)" alt="" width="32" height="32" loading="lazy" decoding="async" class="mr-3"/>
            </template>
            <template #append><span class="palette-swatch" :style="{background: item.block.color}" :title="item.block.color"/></template>
          </v-list-item>
        </template>
      </v-virtual-scroll>
      <p v-else class="ui-muted palette-empty">{{ $t('desktop.noBlocks') }}</p>
    </v-card-text>
    <v-card-actions><v-spacer/><v-btn @click="emit('cancel')">{{ $t('desktop.cancel') }}</v-btn><v-btn color="primary" variant="flat" :disabled="!draft.length" @click="save">{{ $t('desktop.applyPalette', {count: draft.length}) }}</v-btn></v-card-actions>
  </v-card>
</template>
<style scoped>
.palette-filters { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 9px 16px; align-items: center; padding: 4px 22px 9px; border-bottom: 1px solid var(--ui-line); }
.palette-actions { grid-column: 1 / -1; display: flex; flex-wrap: wrap; align-items: center; color: var(--ui-muted); font-size: .87rem; }
.v-card .palette-scroll { display: flex; min-height: 0; height: min(510px,54dvh); overflow: hidden; padding: 0 !important; border-bottom: 1px solid var(--ui-line); }
.palette-empty { margin: auto; }
.palette-viewport { flex: 1; min-height: 0; overscroll-behavior: contain; }
.category-header, .block-item { height: 64px; border-bottom: 1px solid var(--ui-rule); }
.category-header { background: var(--ui-canvas); }
.block-item[aria-pressed="true"] { background: var(--ui-tint); }
.palette-viewport :deep(.v-selection-control--dirty) { color: var(--ui-accent); }
.palette-swatch { width: 20px; height: 20px; border-radius: 4px; border: 1px solid #8885; }
.block-item { min-height: 64px; contain: layout paint; padding-inline: 36px 25px !important; }
.block-item img { object-fit: contain; image-rendering: pixelated; }
@media (max-width: 610px) { .palette-filters { grid-template-columns: minmax(0,1fr); padding-inline: 12px; } .block-item { padding-inline: 10px !important; } }
</style>
