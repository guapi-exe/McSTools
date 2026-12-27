<script setup lang="ts">
import {schematicTypeName} from "../../modules/schematics_data.ts";
import { useI18n } from 'vue-i18n';
const { t: $t, locale } = useI18n();
import {computed, defineProps, ref, watch, onMounted} from "vue";
import {HistoryRecordData} from "../../modules/history_data.ts";
import dayjs from "dayjs";
import {compareMaterials} from '../../modules/blueprint_inspection'
import FormatIcon from '../schematics/FormatIcon.vue'
import {toast} from "../../modules/others.ts";
import {getIconUrl} from '../../modules/block_icons'
import {copySchematic} from "../../modules/copy_file.ts";
import {fetch_history, schematic_id} from "../../modules/tools_data.ts";

const props = defineProps<{
  data: HistoryRecordData | undefined,
}>()

// History is the heaviest payload of a schematic load (it parses every past
// requirements/blocks snapshot), so it is fetched lazily — only when this
// panel is actually opened with no history present yet.
const loadingHistory = ref(false)
const failed = ref(false)
const ensureHistory = async () => {
  if (props.data || loadingHistory.value || !schematic_id.value) return
  loadingHistory.value = true
  failed.value = false
  try {
    await fetch_history(schematic_id.value)
  } catch (error) {
    failed.value = true
    toast.error(String(error), {timeout: 3000})
  } finally {
    loadingHistory.value = false
  }
}
onMounted(ensureHistory)
// Selecting a different blueprint clears the records first — refetch for the
// new id once it is known.
watch([() => props.data, schematic_id], () => ensureHistory())

const indexId = ref(0)

const parseDimensions = (sizeStr: string) => {
  const [length, width, height] = sizeStr.split(',').map(Number);
  return [`X${length}`, `Y${width}`, `Z${height}`]
};

const formatTime = (time: any) => {
  return dayjs(time).format('YYYY/MM/DD HH:mm')
}

const reversedSchematics = computed(() => {
  return props.data ? [...props.data.schematic].reverse() : [];
});

const reversedRequirements = computed(() => {
  return props.data ? [...props.data.requirements].reverse() : [];
});

const compareDialog = ref(false)
const onlyChanges = ref(true)
const currentDiff = computed(() => compareDialog.value ? compareMaterials(
  reversedRequirements.value[indexId.value] ?? [], reversedRequirements.value[indexId.value + 1] ?? [],
) : [])
const visibleChanges = computed(() => onlyChanges.value ? currentDiff.value.filter(item => item.delta !== 0) : currentDiff.value)
function showDiff(index: number) {
  if (!reversedRequirements.value[index + 1] || !reversedRequirements.value[index]) return
  indexId.value = index
  onlyChanges.value = true
  compareDialog.value = true
}
watch(() => props.data, () => { compareDialog.value = false })
</script>

<template>
  <section class="ui-reading history-list">
    <v-progress-linear v-if="loadingHistory" indeterminate color="primary" />
    <v-btn v-else-if="failed" variant="tonal" @click="ensureHistory">{{ $t('desktop.retry') }}</v-btn>
    <div v-else-if="!reversedSchematics.length" class="ui-empty"><v-icon icon="mdi-history" size="36" />{{ $t('desktop.noVersions') }}</div>
    <article v-for="(bp, index) in reversedSchematics" :key="`${bp.id}:${bp.version}`" class="revision">
      <div class="revision-date"><strong>v{{ bp.version }}</strong><time>{{ formatTime(bp.updated_at) }}</time></div>
      <FormatIcon :type="bp.schematic_type" />
      <div class="revision-content">
        <h3>{{ bp.name }}</h3>
        <div class="ui-muted">
          {{ schematicTypeName(bp.schematic_type, locale) ?? $t('toolsHistory.unparsed') }}
          <template v-if="bp.game_version"> · {{ bp.game_version }}</template>
          <template v-if="bp.sizes"> · {{ parseDimensions(bp.sizes).join(' × ') }}</template>
          <template v-if="bp.user"> · {{ bp.user }}</template>
        </div>
        <p v-if="bp.description">{{ bp.description }}</p>
      </div>
      <div class="workspace-actions">
        <v-btn v-if="reversedRequirements[index + 1] && reversedRequirements[index]" variant="text" prepend-icon="mdi-compare-horizontal" @click="showDiff(index)">{{ $t('toolsHistory.diffCompare') }}</v-btn>
        <v-btn variant="outlined" prepend-icon="mdi-tray-arrow-up" @click="copySchematic(bp.id, bp.sub_type, bp.version, bp.schematic_type, bp.name)">{{ $t('toolsHistory.exportSchematic') }}</v-btn>
      </div>
    </article>
  </section>
  <v-dialog v-model="compareDialog" max-width="860" scrollable>
    <v-card class="compare-card">
      <v-card-title class="d-flex align-center ga-3">
        {{ $t('toolsHistory.diffRequirements') }}
        <v-spacer />
        <v-switch v-model="onlyChanges" :label="$t('desktop.changesOnly')" hide-details density="compact" />
        <v-btn icon="mdi-close" variant="text" size="small" :aria-label="$t('desktop.close')" @click="compareDialog = false" />
      </v-card-title>
      <div class="change-row change-heading">
        <span>{{ $t('toolsHistory.currentRequirements') }}</span>
        <span>v{{ reversedSchematics[indexId + 1]?.version }}</span>
        <span>v{{ reversedSchematics[indexId]?.version }}</span>
        <span>{{ $t('desktop.delta') }}</span>
      </div>
      <v-virtual-scroll v-if="visibleChanges.length" :items="visibleChanges" :item-height="55" class="changes">
        <template #default="{item}">
          <div :key="item.id" class="change-row">
            <div class="change-name">
              <img width="30" height="30" :src="getIconUrl(item.id)" alt="" loading="lazy" decoding="async"/>
              <div class="ui-truncate">{{ item.zh_cn || item.id }}<small class="ui-truncate ui-muted">{{ item.id }}</small></div>
            </div>
            <span class="ui-muted">{{ item.before.toLocaleString() }}</span>
            <span>{{ item.num.toLocaleString() }}</span>
            <strong :class="item.delta > 0 ? 'text-success' : item.delta < 0 ? 'text-error' : 'ui-muted'">{{ item.delta > 0 ? '+' : '' }}{{ item.delta.toLocaleString() }}</strong>
          </div>
        </template>
      </v-virtual-scroll>
      <p v-else class="ui-empty">{{ $t('desktop.noMaterialChanges') }}</p>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.history-list { max-width: 1240px; padding-top: 8px; }
.revision { display: grid; grid-template-columns: 142px auto minmax(0, 1fr) auto; align-items: center; gap: 18px; padding: 22px 0; }
.revision + .revision { border-top: 1px solid var(--ui-line); }
.revision-date strong { color: var(--ui-accent); font-size: 1rem; }
.revision-date time, .revision-content .ui-muted { display: block; font-size: .865rem; margin-top: 4px; color: var(--ui-muted); }
.revision-content { overflow-wrap: anywhere; }
.revision-content h3 { font-size: 1rem; font-weight: 600; }
.revision-content p { margin-top: 8px; white-space: pre-wrap; }
.compare-card .v-switch { flex: none; }
.changes { max-height: 64vh; flex: 1 1 auto; }
.change-row { display: grid; grid-template-columns: minmax(0, 1fr) repeat(3, 16%); align-items: center; height: 55px; padding-inline: 24px; text-align: end; border-bottom: 1px solid var(--ui-rule); }
.change-row > :first-child { text-align: start; }
.change-heading { height: 40px; background: var(--ui-soft); font-size: .87rem; font-weight: 580; flex: none; }
.change-name { display: flex; gap: 12px; align-items: center; min-width: 0; }
.change-name img { object-fit: contain; image-rendering: pixelated; }
.change-name small { display: block; }
@media (max-width: 1120px) { .revision { gap: 12px; grid-template-columns: 128px auto minmax(0, 1fr) 156px; } .workspace-actions { justify-content: end; } }
</style>
