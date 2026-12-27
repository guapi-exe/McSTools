<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, ref, shallowRef} from 'vue'
import {invoke} from '@tauri-apps/api/core'
import {useI18n} from 'vue-i18n'
import {schematic_id, schematicData, fetchSchematicStr} from '../../modules/tools_data'
import {change_data, showSaveDialog} from '../../modules/snbt_to_json'
import {toast} from '../../modules/others'
import {SourceClient} from '../../modules/nbt/source_client'
import type {SourceNode, SourcePage, SourcePath} from '../../modules/nbt/source_document'

const {t} = useI18n()
const loading = ref(false), error = ref(''), saving = ref(false)
const sureLoading = ref(false), filter = ref('')
const pages = shallowRef(new Map<string, SourcePage>())
const expanded = ref(new Set<string>(['[]']))
const pending = ref(new Set<string>())
const root = shallowRef<SourceNode>()
const editor = shallowRef<SourceNode>(), editText = ref(''), editError = ref(''), editing = ref(false)
let client: SourceClient | undefined, disposed = false, epoch = 0
const keyOf = (path: SourcePath) => JSON.stringify(path)
const message = (cause: unknown) => cause instanceof Error ? cause.message : String(cause)
const readonly = computed(() => schematicData.value?.schematic_type === 4)
type Row = {key: string; node: SourceNode; depth: number; more?: number}
const nodeLabel = (node: SourceNode) => node.path.length ? node.name : t('desktop.fieldRoot')
const nodeValue = (node: SourceNode) => node.size ? t('desktop.fieldCount', {n: node.size.toLocaleString()}) : node.preview
const rows = computed(() => {
  const result: Row[] = []
  const visit = (node: SourceNode, depth: number) => {
    const key = keyOf(node.path)
    result.push({key, node, depth})
    if (!expanded.value.has(key)) return
    const page = pages.value.get(key)
    page?.items.forEach(child => visit(child, depth + 1))
    if (page?.next != null) result.push({key: key + ':more', node, depth: depth + 1, more: page.next})
  }
  if (root.value) visit(root.value, 0)
  const query = filter.value?.trim().toLowerCase()
  return query ? result.filter(row => row.more == null && `${nodeLabel(row.node)} ${row.node.type} ${nodeValue(row.node)}`.toLowerCase().includes(query)) : result
})

async function load() {
  const id = schematic_id.value
  if (id == null || loading.value || disposed) return
  const request = ++epoch
  loading.value = true; error.value = ''; sureLoading.value = false
  try {
    // Paint the tab/loading shell before fetching a potentially large string.
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    if (disposed || request !== epoch) return
    client?.dispose(); client = new SourceClient()
    const text = await fetchSchematicStr(id)
    if (disposed || request !== epoch || schematic_id.value !== id) return
    if (!text.length) throw new Error('此蓝图超出源数据查看大小限制，仍可使用预览和转换功能。')
    const page = await client.request<SourcePage>('load', {text})
    if (disposed || request !== epoch || schematic_id.value !== id) return
    root.value = page.node
    pages.value = new Map([['[]', page]])
    expanded.value = new Set(['[]'])
  } catch (cause) { if (!disposed && request === epoch) error.value = message(cause) }
  finally { if (!disposed && request === epoch) loading.value = false }
}
async function loadPage(node: SourceNode, offset = 0) {
  const key = keyOf(node.path), request = epoch
  if (!client || pending.value.has(key)) return
  pending.value.add(key)
  try {
    const page = await client.request<SourcePage>('page', {path: node.path, offset})
    if (disposed || request !== epoch) return
    const old = pages.value.get(key)
    pages.value = new Map(pages.value).set(key, {...page, items: offset && old ? [...old.items, ...page.items] : page.items})
  } catch (cause) { if (!disposed && request === epoch) error.value = message(cause) }
  finally { pending.value.delete(key) }
}
function toggle(node: SourceNode) {
  if (!node.size) return
  const key = keyOf(node.path)
  if (expanded.value.has(key)) expanded.value.delete(key)
  else { expanded.value.add(key); if (!pages.value.has(key)) void loadPage(node) }
}
async function openEditor(node: SourceNode) {
  if (!client || readonly.value || editing.value) return
  editing.value = true; editError.value = ''; error.value = ''
  try { editText.value = await client.request<string>('edit', {path: node.path}); if (!disposed) editor.value = node }
  catch (cause) { if (!disposed) error.value = message(cause) }
  finally { editing.value = false }
}
async function applyEdit() {
  if (!client || !editor.value || editing.value) return
  editing.value = true; editError.value = ''
  try {
    await client.request('update', {path: editor.value.path, text: editText.value})
    if (disposed) return
    change_data.value = true
    const page = await client.request<SourcePage>('page')
    if (disposed) return
    root.value = page.node; pages.value = new Map([['[]', page]]); expanded.value = new Set(['[]'])
    editor.value = undefined
  } catch (cause) { if (!disposed) editError.value = message(cause) }
  finally { editing.value = false }
}
async function saveChange() {
  const id = schematic_id.value
  if (!client || id == null || readonly.value || saving.value) return
  saving.value = true
  try {
    const snbt = await client.request<string>('save')
    if (disposed || schematic_id.value !== id) return
    await invoke('save_snbt', {id, snbt})
    if (disposed || schematic_id.value !== id) return
    change_data.value = false; showSaveDialog.value = false
    toast.success(t('toolsData.saveSuccess'))
  } catch (cause) { if (!disposed) toast.error(t('toolsData.saveError', {error: message(cause)})) }
  finally { saving.value = false }
}
onMounted(() => {
  const size = schematicData.value?.sizes?.split(',').map(Number) ?? []
  if (size.length === 3 && size.reduce((a, b) => a * b, 1) >= 1_000_000) sureLoading.value = true
  else void load()
})
onBeforeUnmount(() => {
  disposed = true; ++epoch; client?.dispose()
  change_data.value = false; showSaveDialog.value = false
})
</script>

<template>
  <section class="data-container" :aria-label="t('tools.tabs.data')">
    <div class="source-toolbar">
      <v-text-field v-model="filter" :label="t('desktop.fieldFilter')" prepend-inner-icon="mdi-magnify" density="compact" variant="outlined" hide-details clearable class="source-filter" />
      <v-spacer />
      <v-btn prepend-icon="mdi-collapse-all-outline" variant="outlined" :disabled="!root" @click="expanded = new Set(['[]']); filter = ''">{{ t('desktop.fieldCollapse') }}</v-btn>
      <v-btn v-if="change_data" prepend-icon="mdi-content-save-outline" variant="flat" color="primary" @click="showSaveDialog = true">{{ t('desktop.fieldSave') }}</v-btn>
    </div>
    <v-alert v-if="error" type="warning" variant="tonal" density="compact" class="source-error ma-3" closable @click:close="error = ''">
      {{ error }} <v-btn v-if="!root" variant="text" size="small" @click="load">{{ t('desktop.retry') }}</v-btn>
    </v-alert>
    <div v-if="loading" class="source-placeholder" role="status"><v-progress-circular indeterminate color="info" /><span>{{ t('toolsData.loading') }}</span></div>
    <div v-else-if="sureLoading" class="source-placeholder">
      <v-alert variant="tonal" color="warning">{{ t('toolsData.tooLarge', {size: schematicData?.sizes ?? ''}) }}</v-alert>
      <v-btn color="info" @click="load">{{ t('toolsData.confirmLoad') }}</v-btn>
    </div>
    <template v-else-if="root">
      <div class="source-row source-head">
        <span>{{ t('desktop.fieldName') }}</span><span>{{ t('desktop.fieldType') }}</span><span>{{ t('desktop.fieldValue') }}</span>
      </div>
      <div v-if="!rows.length" class="ui-empty">{{ t('desktop.fieldEmpty') }}</div>
      <v-virtual-scroll v-else :items="rows" :item-height="42" class="source-tree" role="tree" :aria-label="t('tools.tabs.data')" :aria-busy="pending.size > 0">
        <template #default="{item}">
          <div v-if="item.more != null" class="source-more">
            <v-btn variant="text" color="primary" size="small" :loading="pending.has(keyOf(item.node.path))" @click="loadPage(item.node, item.more)">{{ t('desktop.fieldMore') }} ({{ item.more }} / {{ item.node.size }})</v-btn>
          </div>
          <div v-else class="source-row" role="treeitem" :aria-level="item.depth + 1" :aria-expanded="item.node.size ? expanded.has(item.key) : undefined" tabindex="0"
               @dblclick="openEditor(item.node)" @keydown.enter.self.prevent="item.node.size ? toggle(item.node) : openEditor(item.node)" @keydown.space.self.prevent="toggle(item.node)">
            <div class="source-key" :style="{paddingLeft: `min(${item.depth * 18}px, 60%)`}">
              <button type="button" class="source-expand" tabindex="-1" :disabled="!item.node.size" :aria-label="nodeLabel(item.node)" @dblclick.stop @click="toggle(item.node)">
                <v-icon size="18" :icon="item.node.size ? (expanded.has(item.key) ? 'mdi-chevron-down' : 'mdi-chevron-right') : 'mdi-circle-small'" />
              </button>
              <span class="source-name ui-truncate" :title="nodeLabel(item.node)">{{ nodeLabel(item.node) }}</span>
            </div>
            <span class="source-type ui-truncate">{{ item.node.type }}</span>
            <span class="source-value ui-truncate" :class="{'ui-muted': item.node.size}" :title="nodeValue(item.node)">{{ nodeValue(item.node) }}</span>
            <v-btn v-if="!readonly" icon="mdi-pencil-outline" variant="text" size="small" :aria-label="`${t('desktop.edit')} ${nodeLabel(item.node)}`" :disabled="editing" @click.stop="openEditor(item.node)" />
          </div>
        </template>
      </v-virtual-scroll>
    </template>
    <v-dialog :model-value="!!editor" max-width="800" :persistent="editing" @update:model-value="value => { if (!value) editor = undefined }">
      <v-card :title="`${t('desktop.edit')} · ${editor ? nodeLabel(editor) : ''}`">
        <v-card-text>
          <v-textarea v-model="editText" :label="`SNBT · ${editor?.type ?? ''}`" variant="outlined" rows="12" spellcheck="false" class="source-code" hide-details :disabled="editing" />
          <p class="ui-muted mt-3">{{ t('desktop.fieldSyntax') }}</p>
          <v-alert v-if="editError" type="error" variant="tonal">{{ editError }}</v-alert>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn :disabled="editing" @click="editor = undefined">{{ t('toolsData.cancel') }}</v-btn><v-btn variant="flat" color="primary" :loading="editing" @click="applyEdit">{{ t('desktop.fieldEdit') }}</v-btn></v-card-actions>
      </v-card>
    </v-dialog>
    <v-dialog v-model="showSaveDialog" max-width="600" :persistent="saving">
      <v-card :title="t('toolsData.confirmSave')">
        <v-card-text>{{ readonly ? t('toolsData.noEditForType4') : t('toolsData.saveWarning') }}</v-card-text>
        <v-card-actions><v-spacer /><v-btn :disabled="saving" @click="showSaveDialog = false">{{ t('toolsData.cancel') }}</v-btn><v-btn color="info" :disabled="readonly" :loading="saving" @click="saveChange">{{ t('toolsData.confirmSaveChange') }}</v-btn></v-card-actions>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.data-container { height: 100%; display: flex; flex-direction: column; overflow: hidden; }
.source-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding: 16px var(--ui-gap); }
.source-filter { max-width: 360px; min-width: 180px; }
.source-error { flex: 0 0 auto; }
.source-placeholder { flex: 1; display: flex; align-items: center; justify-content: center; gap: 16px; padding: 24px; }
.source-tree { flex: 1; min-height: 0; }
.source-tree, .source-head { overflow-y: auto; scrollbar-gutter: stable; }
.source-row, .source-more { height: 42px; flex-shrink: 0; padding: 0 var(--ui-gap); border-bottom: 1px solid var(--ui-rule); }
.source-row { display: grid; align-items: center; gap: 16px; grid-template-columns: minmax(0, 1.16fr) clamp(110px, 14vw, 210px) minmax(0, 1fr) 36px; font-size: .9rem; }
.source-head { background: var(--ui-soft); border-top: 1px solid var(--ui-line); font-size: .84rem; color: var(--ui-muted); font-weight: 600; }
.source-tree .source-row:is(:hover,:focus-within) { background: var(--ui-tint); }
.source-row .v-btn { color: var(--ui-muted); }
.source-row .v-btn:hover, .source-expand:hover { color: var(--ui-accent); }
.source-key { min-width: 0; display: flex; gap: 6px; align-items: center; }
.source-expand { flex: 0 0 26px; height: 34px; }
.source-more { display: flex; align-items: center; }
.source-type { color: var(--ui-muted); font-size: .85rem; }
.source-value:not(.ui-muted) { color: var(--ui-accent); }
.source-name, .source-value, .source-code :deep(textarea) { font-family: Consolas, 'SFMono-Regular', monospace !important; user-select: text; }
</style>
