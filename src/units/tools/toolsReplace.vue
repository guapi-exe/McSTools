<script setup lang="ts">
import {computed, onMounted, ref, watch} from 'vue'
import {useI18n} from 'vue-i18n'
import {invoke} from '@tauri-apps/api/core'
import {toast} from '../../modules/others'
import {getIconUrl} from '../../modules/block_icons'
import {materialName} from '../../modules/materials/block_names'
import {jeBlocks, fetchJeBlocks} from '../../modules/je_blocks'
import type {RequirementStatistics} from '../../modules/requirements'
import type {BlockData} from '../../modules/replace_data'
import {schematic_id} from '../../modules/tools_data'
import {markLocalSchematicsDirty} from '../../modules/upload_schematic'
import {userData} from '../../modules/user_data'
import {nativeReplacementRules, replacementId, replacementProperties, type Replacement} from '../../modules/replacement_rules'

const props = defineProps<{data?: RequirementStatistics; blocks?: BlockData[]}>()
const {t, locale} = useI18n()
const mode = ref<0 | 1>(0)
const lookup = (id: string) => materialName(id, locale.value)
const format = (block: BlockData, sep = ', ') => Object.entries(block.properties).map(([k,v]) => `${k}=${v}`).join(sep)
const nameOf = (block: BlockData) => `${lookup(block.id)} · ${block.id}${mode.value ? ' ' + format(block) : ''}`
const scope = (rule: Replacement) => rule.global ? t('desktop.ruleScope') : t('desktop.ruleLimit', {n:rule.quantity})
const sources = computed(() => mode.value ? props.blocks ?? [] : (props.data?.items ?? []).map(({id}) => ({id,properties:{}})))
const targets = computed(() => {
  const ids = new Set<string>()
  for (const entry of jeBlocks.value ?? []) {
    const raw = entry?.block_name || (entry?.block_id?.includes(':') ? entry.block_id : '')
    const id = replacementId(raw)
    if (id) ids.add(id)
  }
  return Array.from(ids, id => ({id, label: `${lookup(id)} · ${id}`}))
})
const source = ref<BlockData | null>(null)
const target = ref<string | null>(null)
const propertyText = ref('')
const global = ref(true)
const amount = ref(1)
const rules = ref<Replacement[]>([])
const error = ref('')
const busy = ref(false)
const confirm = ref(false)
const targetId = computed(() => replacementId(target.value ?? ''))
const targetProps = computed(() => mode.value ? replacementProperties(propertyText.value) : {})
function resetDraft() {
  source.value = null
  target.value = null
  propertyText.value = error.value = ''
  amount.value = 1
}
watch(mode, resetDraft)
watch(source, block => {
  if (mode.value && block) {
    target.value = block.id
    propertyText.value = format(block,'\n')
  }
})
watch(schematic_id, () => { resetDraft(); rules.value = []; confirm.value = false })
onMounted(() => { void fetchJeBlocks().catch(() => { error.value = t('toolsReplace.loadBlockError') }) })

function add() {
  const from = source.value
  if (!from || !target.value) { error.value = t('toolsReplace.selectBlockAndTarget'); return }
  if (!targetId.value) { error.value = t('toolsReplace.invalidIdFormat'); return }
  const properties = targetProps.value
  if (!properties) { error.value = t('toolsReplace.propFormat'); return }
  if (!global.value && (!Number.isSafeInteger(amount.value) || amount.value <= 0)) {
    error.value = t('desktop.ruleCount'); return
  }
  if (from.id === targetId.value && (!mode.value || (Object.keys(properties).length === Object.keys(from.properties).length
    && Object.entries(properties).every(([key,value]) => from.properties[key] === value)))) {
    error.value = t('desktop.ruleSame'); return
  }
  rules.value.push({mode:mode.value, source:from, target:{id:targetId.value, properties},
    quantity:global.value ? 1 : amount.value, global:global.value})
  resetDraft()
}
async function execute() {
  const id = schematic_id.value
  if (!id || busy.value || !rules.value.length) return
  busy.value = true
  try {
    const saved = await invoke<boolean>('schematic_replacement', {rules: nativeReplacementRules(id, rules.value)})
    if (!saved) throw new Error(t('toolsReplace.replaceFailed'))
    if (userData.value) userData.value.schematics = (userData.value.schematics ?? 0) + 1
    markLocalSchematicsDirty()
    if (schematic_id.value === id) { rules.value = []; error.value = '' }
    toast.success(t('toolsReplace.replaceSuccess'))
  } catch (e) {
    if (schematic_id.value === id) error.value = t('toolsReplace.error', {error:String(e)})
  } finally {
    busy.value = confirm.value = false
  }
}
</script>

<template>
  <section class="replace-layout ui-reading">
    <div class="replace-controls">
      <v-btn-toggle v-model="mode" mandatory density="compact" color="primary" variant="text">
        <v-btn :value="0">{{ t('toolsReplace.briefMode') }}</v-btn>
        <v-btn :value="1">{{ t('toolsReplace.detailsMode') }}</v-btn>
      </v-btn-toggle>
      <v-autocomplete v-model="source" :items="sources" :item-title="nameOf" :item-value="nameOf" return-object
        :label="t('toolsReplace.searchBlock')" density="compact" variant="outlined" clearable hide-details>
        <template #item="{props: row, item}">
          <v-list-item v-bind="row" :title="lookup(item.raw.id)" :subtitle="[item.raw.id,format(item.raw)].filter(Boolean).join(' · ')">
            <template #prepend><img class="rule-icon" :src="getIconUrl(item.raw.id)" alt="" /></template>
          </v-list-item>
        </template>
      </v-autocomplete>
      <v-combobox v-if="mode === 0" v-model="target" :items="targets" item-title="label" item-value="id" :return-object="false"
        :label="t('toolsReplace.replaceTo')" :loading="!jeBlocks" density="compact" variant="outlined" clearable hide-details>
        <template #item="{props: row, item}">
          <v-list-item v-bind="row" :title="lookup(item.raw.id)" :subtitle="item.raw.id">
            <template #prepend><img class="rule-icon" :src="getIconUrl(item.raw.id)" alt="" /></template>
          </v-list-item>
        </template>
      </v-combobox>
      <template v-else>
        <v-text-field v-model="target" :label="t('toolsReplace.blockIdLabel')" variant="outlined" density="compact" hide-details/>
        <v-textarea v-model="propertyText" rows="3" :label="t('toolsReplace.blockPropsLabel')" :placeholder="t('toolsReplace.blockPropsPlaceholder')"
          variant="outlined" density="compact" hide-details :error="!targetProps"/>
      </template>
      <div class="scope-row">
        <v-switch v-model="global" color="primary" :label="t('toolsReplace.globalReplace')" hide-details density="compact" inset />
        <v-text-field v-if="!global" v-model.number="amount" :label="t('toolsReplace.replaceQuantity')" variant="outlined" density="compact"
          type="number" min="1" step="1" hide-details/>
      </div>
      <v-alert v-if="error" type="error" variant="tonal" density="compact" closable @click:close="error = ''">{{ error }}</v-alert>
      <v-btn variant="tonal" color="primary" prepend-icon="mdi-plus" :disabled="busy || rules.length >= 4096" @click="add">{{ t('toolsReplace.addToList') }}</v-btn>
    </div>
    <div class="rule-panel">
      <div class="rule-heading">
        <h2>{{ t('desktop.ruleList') }} · {{ rules.length }}</h2>
        <v-btn color="primary" variant="flat" prepend-icon="mdi-swap-horizontal" :disabled="!rules.length || busy" @click="confirm = true">
          {{ t('toolsReplace.executeReplace') }}
        </v-btn>
      </div>
      <div v-if="!rules.length" class="empty-rules"><v-icon icon="mdi-swap-horizontal" size="40"/>{{ t('toolsReplace.noRules') }}</div>
      <div v-else class="rule-list">
        <div v-for="(rule,index) in rules" :key="index" class="rule-line">
          <span class="rule-index">{{ index + 1 }}</span>
          <template v-for="(block,side) in [rule.source, rule.target]" :key="side">
            <v-icon v-if="side" icon="mdi-arrow-right" color="primary" size="small"/>
            <div class="rule-block" :title="block.id">
              <img class="rule-icon" :src="getIconUrl(block.id)" alt="" loading="lazy" decoding="async"/>
              <div>
                <strong>{{ lookup(block.id) }}</strong>
                <div class="rule-state">{{ rule.mode ? format(block) || block.id : block.id }}</div>
              </div>
            </div>
          </template>
          <div class="rule-scope">
            {{ scope(rule) }}
            <div class="rule-state">{{ t(rule.mode ? 'toolsReplace.detailsMode' : 'toolsReplace.briefMode') }}</div>
          </div>
          <v-btn icon="mdi-trash-can-outline" variant="text" size="small" :aria-label="t('toolsReplace.delete')"
            :disabled="busy" @click="rules.splice(index,1)"/>
        </div>
      </div>
    </div>
    <v-dialog v-model="confirm" max-width="540" :persistent="busy">
      <v-card :title="t('toolsReplace.confirmReplace')">
        <v-card-text>
          {{ t('toolsReplace.replaceExportHint') }}
          <p v-if="rules.length > 1" class="text-medium-emphasis">{{ t('desktop.rulesOrder') }}</p>
          <ol class="confirm-rules">
            <li v-for="(rule,index) in rules" :key="index">
              {{ lookup(rule.source.id) }} → {{ lookup(rule.target.id) }} · {{ scope(rule) }}
              <div v-if="rule.mode" class="rule-state">{{ format(rule.source) || '—' }} → {{ format(rule.target) || '—' }}</div>
            </li>
          </ol>
        </v-card-text>
        <v-card-actions>
          <v-btn :disabled="busy" @click="confirm = false">{{ t('toolsReplace.cancel') }}</v-btn>
          <v-btn color="primary" variant="flat" :loading="busy" @click="execute">{{ t('toolsReplace.confirmExecute') }}</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.replace-layout { max-width: 1320px; display: grid; grid-template-columns: clamp(290px, 27vw, 360px) minmax(0,1fr); gap: var(--ui-inset); }
.replace-controls { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
.replace-controls > * { flex: none; }
.replace-controls .v-btn-toggle { border-radius: 8px; background: var(--ui-soft); }
.replace-controls .v-btn-toggle .v-btn { flex: 1; }
.scope-row, .rule-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.scope-row .v-switch { flex: 0 0 auto; }
.rule-panel { border: 1px solid var(--ui-line); border-radius: 10px; min-width: 0; }
.rule-heading { border-bottom: 1px solid var(--ui-line); padding: 12px 16px; }
.rule-heading h2 { font-size: 1rem; font-weight: 600; }
.rule-list { overflow-y: auto; min-height: 0; }
.rule-line { display: grid; align-items: center; gap: 8px; grid-template-columns: auto 1fr auto 1fr auto auto; padding: 12px 10px; font-size: .925rem; }
.rule-line + .rule-line { border-top: 1px solid var(--ui-line); }
.rule-line:hover { background: var(--ui-tint); }
.rule-block { display: flex; align-items: center; min-width: 0; overflow-wrap: anywhere; }
.rule-icon { width: 28px; height: 28px; margin-right: 8px; image-rendering: pixelated; }
.rule-state, .rule-index { color: var(--ui-muted); font-size: .825rem; }
.empty-rules { display: grid; justify-items:center; gap: 10px; align-content: center; min-height: 210px; color: var(--ui-muted); }
.confirm-rules { padding: 12px 0 0 20px; max-height: 40vh; overflow: auto; overflow-wrap: anywhere; }
@media (min-width: 901px) {
  .replace-layout { height: 100%; grid-template-rows: minmax(0, 1fr); }
  .replace-controls { overflow: auto; padding: 2px 4px 12px; }
  .rule-panel { display: flex; flex-direction: column; }
  .empty-rules { flex: 1; min-height: 0; background-color: var(--ui-canvas); border-radius: 0 0 9px 9px; }
}
@media(max-width: 900px) { .replace-layout { grid-template-columns: minmax(0, 1fr); } }
</style>
