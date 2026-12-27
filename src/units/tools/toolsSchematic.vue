<script setup lang="ts">
import {computed, reactive, ref, watch} from 'vue'
import {
  fetchSchematicGameVersions,
  GameVersionOption,
  SchematicsData,
  schematicTypeName,
} from "../../modules/schematics_data.ts";
import dayjs from "dayjs";
import {files, handleUpload, blueprintAccept, markLocalSchematicsDirty, uploadStatus} from '../../modules/upload_schematic'
import FormatIcon from '../schematics/FormatIcon.vue'
import {
  update_schematic_game_version,
  update_schematic_name,
} from "../../modules/update_schematic.ts";
import {fetch_data, schematic_id, schematicRequirements, activeTools} from "../../modules/tools_data.ts";
import DimensionDrawing from './DimensionDrawing.vue'
import {toast} from "../../modules/others.ts";
import {userData} from "../../modules/user_data.ts";
import { useI18n } from 'vue-i18n';
const { t: $t, locale } = useI18n();
import {invoke} from "@tauri-apps/api/core";

const props = defineProps<{
  data: SchematicsData | undefined,
}>()
const tags = computed(() => userData.value?.classification?.split(',').map(tag => tag.trim()).filter(Boolean) ?? [])
function updateFile(selection: File | File[] | null) {
  const file = Array.isArray(selection) ? selection[0] : selection
  if (!file || !props.data || props.data.id !== schematic_id.value || uploadStatus.value === 'uploading') return
  files.value = [file]
  void handleUpload(props.data.id)
}
const showLmVersionDialog = ref(false)
const showGameVersionDialog = ref(false)
const showBeClearAirDialog = ref(false)
const editing = ref(false)
const lmVersion = ref<number | string | null>(6)
const targetLmVersion = computed(() => {
  const value = String(lmVersion.value ?? '').trim()
  return /^\d+$/.test(value) && Number(value) <= 0x7fffffff ? Number(value) : 0
})
const gameVersionOptions = ref<GameVersionOption[]>([])
const selectedGameVersion = ref<GameVersionOption | null>(null)
const gameVersionLoading = ref(false)
const editLoading = ref(false)
const checkingBeAir = ref(false)
const beAirActionLoading = ref(false)
const hasBeAirBlocks = ref(false)
const dimensions = computed(() => props.data?.sizes?.split(',').map(Number) ?? [])
const supportsGameVersion = (schematicType: number) => [1, 2, 3, 6, 7].includes(schematicType)
const schematicEdit = reactive({
  name: '',
  schematic_tags: [] as string[],
  description: ''
})
const formatTime = (time: any) => {
  return time && dayjs(time).isValid() ? dayjs(time).format('YYYY/MM/DD HH:mm') : '—'
}
function resetDraft() {
  const data = props.data
  if (!data) return
  editing.value = false
  schematicEdit.name = data.name
  schematicEdit.description = data.description ?? ''
  schematicEdit.schematic_tags = data.schematic_tags && data.schematic_tags !== '{}'
    ? data.schematic_tags.split(',').map(tag => tag.trim()).filter(Boolean) : []
  lmVersion.value = data.lm_version
}

async function saveEdit() {
  const data = props.data
  const name = schematicEdit.name.trim()
  if (!data || !name || editLoading.value || data.id !== schematic_id.value) return
  const description = schematicEdit.description ?? ''
  const uniqueTags = [...new Set(schematicEdit.schematic_tags.flatMap(value => value.split(',')).map(tag => tag.trim()).filter(Boolean))]
  const tagString = uniqueTags.join(',')
  editLoading.value = true
  try {
    if (!await update_schematic_name(data.id, name, tagString, description)) return
    Object.assign(data, {name, schematic_tags: tagString, description})
    resetDraft()
    markLocalSchematicsDirty()
    toast.success($t('desktop.saved'), {timeout: 1800})
  } catch {
    // The service reports the error. Keep the draft available for a retry.
  } finally { editLoading.value = false }
}

async function setLmVersion() {
  const data = props.data
  const target = targetLmVersion.value
  if (!data || !target || data.id !== schematic_id.value || editLoading.value || target === data.lm_version) return
  editLoading.value = true
  try {
    if (await invoke<boolean>('convert_lm', {id: data.id, lmVersion: target})) {
      data.lm_version = target
      markLocalSchematicsDirty()
      toast.success($t('desktop.saved'), {timeout: 1800})
      showLmVersionDialog.value = false
    }
  } catch (error) { toast.error(String(error)) }
  finally { editLoading.value = false }
}

const loadGameVersionOptions = async () => {
  const data = props.data
  gameVersionOptions.value = []
  selectedGameVersion.value = null
  gameVersionLoading.value = false
  if (!data || !supportsGameVersion(data.schematic_type)) return

  try {
    gameVersionLoading.value = true
    const options = await fetchSchematicGameVersions(data.schematic_type, data.sub_type)
    if (data !== props.data) return
    gameVersionOptions.value = options
    selectedGameVersion.value =
      gameVersionOptions.value.find(option => option.name === props.data?.game_version) ??
      gameVersionOptions.value[gameVersionOptions.value.length - 1] ??
      null
  } catch (error) {
    console.warn('Unable to load game version options', error)
  } finally {
    if (data === props.data) gameVersionLoading.value = false
  }
}

const setGameVersion = async () => {
  const data = props.data
  const version = selectedGameVersion.value
  if (!data || data.id !== schematic_id.value || !version || gameVersionLoading.value || version.name === data.game_version) return

  try {
    gameVersionLoading.value = true
    const result = await update_schematic_game_version(data.id, version.name)
    if (result) {
      data.game_version = version.name
      markLocalSchematicsDirty()
      if (props.data !== data) return
      showGameVersionDialog.value = false
      toast.success($t('toolsSchematic.gameVersionUpdated'), {
        timeout: 3000,
      })
    }
  } catch (error) {
    toast.error(`发生了一个错误:${error}`, { timeout: 3000 })
  } finally {
    if (data === props.data) gameVersionLoading.value = false
  }
}

const loadBeAirState = async () => {
  const data = props.data
  hasBeAirBlocks.value = false
  checkingBeAir.value = false
  if (!data || data.schematic_type !== 5) return

  try {
    checkingBeAir.value = true
    const hasAir = await invoke<boolean>('be_has_air', {id: data.id})
    if (data === props.data) hasBeAirBlocks.value = hasAir
  } catch (error) {
    if (data === props.data) toast.error(String(error), { timeout: 3000 })
  } finally {
    if (data === props.data) checkingBeAir.value = false
  }
}

const clearBeAirBlocks = async () => {
  const data = props.data
  if (!data || data.schematic_type !== 5 || data.id !== schematic_id.value || beAirActionLoading.value) return

  try {
    beAirActionLoading.value = true
    const result = await invoke<boolean>('be_clear_air', {id: data.id})
    if (result) {
      markLocalSchematicsDirty()
      if (data !== props.data) return
      hasBeAirBlocks.value = false
      showBeClearAirDialog.value = false
      if (schematic_id.value === data.id) await fetch_data(data.id)
      toast.success($t('toolsSchematic.clearAirBlocksSuccess'), {
        timeout: 3000,
      })
    }
  } catch (error) {
    toast.error(`发生了一个错误:${error}`, { timeout: 3000 })
  } finally {
    beAirActionLoading.value = false
  }
}

watch(() => props.data, () => {
  showGameVersionDialog.value = false
  showBeClearAirDialog.value = false
  showLmVersionDialog.value = false
  resetDraft()
  void loadGameVersionOptions()
  void loadBeAirState()
}, {immediate: true})
</script>

<template>
  <div v-if="props.data" class="detail-layout">
    <section class="metadata-form">
      <div class="section-heading">
        <h2>{{ $t('toolsSchematic.basicInfo') }}</h2>
        <div v-if="editing" class="workspace-actions">
          <v-btn variant="text" :disabled="editLoading" @click="resetDraft">{{ $t('common.cancel') }}</v-btn>
          <v-btn variant="flat" color="primary" :loading="editLoading" :disabled="!schematicEdit.name?.trim()" @click="saveEdit">{{ $t('common.save') }}</v-btn>
        </div>
        <v-btn v-else variant="tonal" color="primary" prepend-icon="mdi-pencil-outline" @click="editing = true">{{ $t('common.edit') }}</v-btn>
      </div>
      <template v-if="editing">
        <v-text-field v-model="schematicEdit.name" :label="$t('toolsSchematic.name')" density="comfortable" hide-details
                      :readonly="editLoading" @keydown.enter.prevent="saveEdit" autofocus/>
        <v-combobox v-model="schematicEdit.schematic_tags" :label="$t('toolsSchematic.tags')" density="comfortable" hide-details
                    multiple chips closable-chips :items="tags" :readonly="editLoading" hide-no-data/>
        <v-textarea v-model="schematicEdit.description" :label="$t('toolsSchematic.description')" density="comfortable" hide-details
                    rows="4" auto-grow max-rows="9" :readonly="editLoading" @keydown.ctrl.enter.prevent="saveEdit"/>
      </template>
      <div v-else class="read-metadata">
        <h3>{{ data?.name }}</h3>
        <div v-if="schematicEdit.schematic_tags.length" class="tags"><span v-for="tag in schematicEdit.schematic_tags" :key="tag">#{{ tag }}</span></div>
        <p :class="{'ui-muted': !data?.description}">{{ data?.description || $t('desktop.noDescription') }}</p>
      </div>
      <button v-if="!editing" type="button" class="dimension-link ui-board" :aria-label="$t('tools.tabs.threeD')" @click="activeTools = 'threeD'">
        <DimensionDrawing :dimensions="dimensions" />
        <span><v-icon icon="mdi-cube-scan" size="18" />{{ $t('tools.tabs.threeD') }}</span>
      </button>
      <div class="detail-actions">
        <v-btn v-if="!editing" variant="outlined" prepend-icon="mdi-chart-box-outline" @click="activeTools = 'stats'">{{ $t('tools.tabs.stats') }}</v-btn>
        <v-btn v-if="!editing" variant="outlined" prepend-icon="mdi-file-sync-outline" @click="activeTools = 'convert'">{{ $t('tools.tabs.convert') }}</v-btn>
        <v-file-input :label="$t('toolsSchematic.updateFile')" :accept="blueprintAccept" variant="outlined" density="compact"
                    prepend-icon="" prepend-inner-icon="mdi-file-replace-outline" hide-details="auto"
                    :loading="uploadStatus === 'uploading'" :disabled="editing || uploadStatus === 'uploading'"
                    :model-value="[]" @update:model-value="updateFile"/>
      </div>
    </section>
    <section class="metadata-summary">
      <div class="format-name">
        <FormatIcon :type="props.data.schematic_type"/>
        <strong>{{ schematicTypeName(props.data.schematic_type, locale) ?? $t('localData.unparsed') }}</strong>
        <span class="ml-auto">v{{ props.data.version }}</span>
      </div>
      <dl>
        <div><dt>{{ $t('toolsSchematic.size') }}</dt><dd>{{ dimensions.join(' × ') || '—' }}</dd></div>
        <div v-if="schematicRequirements"><dt>{{ $t('tools.tabs.stats') }}</dt><dd>{{ $t('desktop.materialTotal',{types: schematicRequirements.items.length.toLocaleString(), blocks: schematicRequirements.total.toLocaleString()}) }}</dd></div>
        <div><dt>{{ $t('toolsSchematic.gameVersion') }}</dt><dd>{{ props.data.game_version || $t('toolsSchematic.unknown') }}
          <v-btn v-if="supportsGameVersion(props.data.schematic_type)" variant="text" size="x-small" icon="mdi-pencil-outline"
                 :title="$t('toolsSchematic.editGameVersion')" :loading="gameVersionLoading" :disabled="!gameVersionOptions.length" @click="showGameVersionDialog = true"/></dd></div>
        <div v-if="props.data.schematic_type === 2"><dt>{{ $t('toolsSchematic.lmVersion') }}</dt><dd>{{ props.data.lm_version }}
          <v-btn variant="text" size="x-small" icon="mdi-pencil-outline" :title="$t('toolsSchematic.editLmVersion')"
                 @click="lmVersion = props.data.lm_version; showLmVersionDialog = true"/></dd></div>
        <div><dt>{{ $t('toolsSchematic.creator') }}</dt><dd>{{ props.data.user || $t('toolsSchematic.unknown') }}</dd></div>
        <div><dt>{{ $t('toolsSchematic.status') }}</dt><dd :class="props.data.is_deleted ? 'text-error' : 'text-success'"><v-icon icon="mdi-circle" size="8"/>{{ $t(props.data.is_deleted ? 'toolsSchematic.deleted' : 'toolsSchematic.normal') }}</dd></div>
        <div><dt>{{ $t('toolsSchematic.updatedAt') }}</dt><dd>{{ formatTime(props.data.updated_at) }}</dd></div>
      </dl>
      <v-btn v-if="props.data.schematic_type === 5 && hasBeAirBlocks" variant="tonal" prepend-icon="mdi-air-filter"
             :loading="beAirActionLoading || checkingBeAir" @click="showBeClearAirDialog = true">{{ $t('toolsSchematic.clearAirBlocks') }}</v-btn>
    </section>
  </div>
  <v-dialog v-model="showLmVersionDialog" max-width="470" :persistent="editLoading">
    <v-card>
      <v-card-title>{{ $t('toolsSchematic.editLmVersion') }}</v-card-title>
      <v-card-text class="version-form">
        <div class="version-current"><FormatIcon :type="2" :size="34"/>{{ $t('toolsSchematic.lmVersion') }}<strong>v{{ props.data?.lm_version }}</strong></div>
        <v-combobox v-model="lmVersion" :items="[3, 4, 5, 6, 7]" inputmode="numeric" :disabled="editLoading" hide-details
                    :label="$t('toolsSchematic.targetVersion')" :error="!targetLmVersion" />
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn :disabled="editLoading" @click="showLmVersionDialog = false">{{ $t('toolsSchematic.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="editLoading" :disabled="!targetLmVersion || targetLmVersion === props.data?.lm_version" @click="setLmVersion">{{ $t('toolsSchematic.confirmEdit') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog v-model="showGameVersionDialog" max-width="500" :persistent="gameVersionLoading">
    <v-card>
      <v-card-title>{{ $t('toolsSchematic.editGameVersion') }}</v-card-title>
      <v-card-text class="version-form">
        <div class="version-current"><FormatIcon :type="props.data?.schematic_type ?? 0" :size="34"/>{{ $t('toolsSchematic.gameVersion') }}<strong>{{ props.data?.game_version || $t('desktop.unknown') }}</strong></div>
        <v-select v-model="selectedGameVersion" :items="gameVersionOptions" item-title="name" item-value="id" return-object hide-details
                  :label="$t('toolsSchematic.targetVersion')" :disabled="gameVersionLoading">
          <template #item="{ props: itemProps, item }">
            <v-list-item v-bind="itemProps" role="option" :aria-selected="selectedGameVersion?.id === item.raw.id"
                         :title="item.raw.name" :subtitle="`DataVersion ${item.raw.id}`"/>
          </template>
          <template #selection="{ item }">
            <span>{{ item.raw.name }} <span class="ui-muted">· DataVersion {{ item.raw.id }}</span></span>
          </template>
        </v-select>
        <p class="ui-muted">{{ $t(props.data?.schematic_type === 6 ? 'toolsSchematic.confirmGameVersion' : 'toolsSchematic.editGameVersionHint') }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn :disabled="gameVersionLoading" @click="showGameVersionDialog = false">{{ $t('toolsSchematic.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="gameVersionLoading" :disabled="!selectedGameVersion || selectedGameVersion.name === props.data?.game_version" @click="setGameVersion">{{ $t('toolsSchematic.confirmEdit') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog v-model="showBeClearAirDialog" max-width="460" :persistent="beAirActionLoading">
    <v-card>
      <v-card-title>{{ $t('toolsSchematic.clearAirBlocks') }}</v-card-title>
      <v-card-text class="version-form">
        <div class="version-current"><FormatIcon :type="5" :size="34"/><span class="ui-truncate" :title="props.data?.name">{{ props.data?.name }}</span></div>
        <p>{{ $t('toolsSchematic.clearAirBlocksHint') }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn :disabled="beAirActionLoading" @click="showBeClearAirDialog = false">{{ $t('toolsSchematic.cancel') }}</v-btn>
        <v-btn color="warning" variant="flat" :loading="beAirActionLoading" @click="clearBeAirBlocks">{{ $t('toolsSchematic.clearAirBlocks') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.detail-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) clamp(320px, 32%, 420px);
  align-items: start;
  max-width: 1320px;
  margin: 0 auto;
  padding: var(--ui-inset);
  gap: clamp(20px, 2vw, 32px);
}
.version-form { display: grid; grid-template-columns: minmax(0,1fr); gap: 18px; }
.version-current { display: flex; align-items: center; gap: 10px; background: var(--ui-soft); padding: 11px 14px; border-radius: 10px; }
.version-current strong { margin-inline-start: auto; }
.metadata-form { display: grid; gap: 18px; min-width: 0; grid-template-columns: minmax(0, 1fr); }
.read-metadata { overflow-wrap: anywhere; }
.read-metadata h3 { font-size: 1.38rem; font-weight: 650; line-height: 1.38; }
.read-metadata p { white-space: pre-wrap; margin: 12px 0 0; line-height: 1.7; }
.tags, .detail-actions, .dimension-link span { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.tags { margin-top: 10px; }
.tags span { background: var(--ui-tint); color: var(--ui-accent); padding: 2px 7px; border-radius: 5px; font-size: .84rem; }
.dimension-link { position: relative; height: clamp(164px, 26vh, 274px); border: 1px solid var(--ui-line); border-radius: 12px; }
.dimension-link:hover { border-color: var(--ui-accent); }
.dimension-link span { position: absolute; bottom: 10px; right: 12px; font-size: .85rem; color: var(--ui-accent); }
.detail-actions .v-file-input { margin-left: auto; flex: 1 1 180px; max-width: 280px; }
.metadata-form :deep(.v-field--readonly .v-field__outline) { --v-field-border-opacity: .14; }
.metadata-summary { padding: 16px 20px; border: 1px solid var(--ui-line); border-radius: 10px; background: var(--ui-soft); }
.format-name, dl > div, dd { display: flex; align-items: center; gap: 10px; }
.format-name { padding-bottom: 14px; border-bottom: 1px solid var(--ui-line); }
.format-name > .ml-auto, dt { color: var(--ui-muted); font-size: .9rem; }
dl { margin-top: 10px; }
dl > div { min-height: 35px; justify-content: space-between; }
dt { flex-shrink: 0; }
dd { margin: 0; font-size: .925rem; font-weight: 500; overflow-wrap: anywhere; text-align: right; }
dd .v-btn { color: var(--ui-accent); margin-right: -4px; }
@media (max-width: 830px) { .detail-layout { grid-template-columns: minmax(0, 1fr); } }
@media (max-height: 660px) {
  .metadata-form { gap: 14px; }
  dl > div { min-height: 32px; }
}
</style>
