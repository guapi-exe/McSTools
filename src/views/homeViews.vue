<script setup lang="ts">
import {computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch} from 'vue'
import {useDisplay} from 'vuetify'
import {useRouter} from 'vue-router'
import {useI18n} from 'vue-i18n'
import dayjs from 'dayjs'
import BlueprintImporter from '../units/schematics/BlueprintImporter.vue'
import {blueprintFormats, localFormat} from '../modules/blueprint_formats'
import FormatIcon from '../units/schematics/FormatIcon.vue'
import {fetchSchematics, type SchematicsData} from '../modules/schematics_data'
import {localSchematicsRefreshVersion, uploadStatus} from '../modules/upload_schematic'
import {openBlueprint} from '../modules/open_blueprint'
import {schematic_id} from '../modules/tools_data'
import {mcsBlueprintCount, mcsConnected} from '../modules/web_schematic/mcs_api'

const {t} = useI18n()
const router = useRouter()
const scope = ref<'local' | 'web'>('web')
const keyword = ref('')
const searchBox = ref<HTMLInputElement>()
function focusSearch(event: KeyboardEvent) {
  if (event.defaultPrevented || event.altKey || event.isComposing || document.querySelector('.v-dialog.v-overlay--active')) return
  const command = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k'
  if (!command && (event.key !== '/' || (event.target as HTMLElement)?.closest('input, textarea, select, [contenteditable]'))) return
  event.preventDefault()
  searchBox.value?.focus()
  searchBox.value?.select()
}
const recent = shallowRef<SchematicsData[]>([])
const {height} = useDisplay()
const recentLimit = 10
// Fit more recent files on taller displays without refetching on resize.
const rowCount = computed(() => Math.max(5, Math.floor((height.value - 300) / 64)))
const visibleRecent = computed(() => recent.value.slice(0, rowCount.value))
const count = ref<number>()
const failed = ref(false)
const quickTools = [
  {tool: 'img', label: 'mapArt', icon: 'mdi-image-outline', tone: 'green'},
  {tool: 'model', label: 'ModelToSchem', icon: 'mdi-cube-outline', tone: 'blue'},
  {tool: 'batch', label: 'batchConvert', icon: 'mdi-swap-horizontal', tone: 'orange'},
  {tool: 'preview', label: 'threeD', icon: 'mdi-cube-scan', tone: 'purple'},
]

function openTool(tool: string) {
  if (tool !== 'preview') return router.push({name: 'others', query: {tool}})
  if (schematic_id.value) return openBlueprint(router, schematic_id.value, 'threeD')
  return router.push({name: 'schematic', query: {source: 'local', tab: 'threeD'}})
}

function search(format?: string) {
  void router.push({name: 'schematic', query: {
    source: scope.value, q: keyword.value.trim(), format,
    collection: scope.value === 'web' ? 'public' : undefined,
  }})
}
function browse(collection = 'public') {
  void router.push({name: 'schematic', query: {source: 'web', collection}})
}
function openLocal() {
  void router.push({name: 'schematic', query: {source: 'local', q: ''}})
}

let visible = false
let revision = 0
async function loadRecent() {
  if (!visible || uploadStatus.value === 'uploading') return
  const request = ++revision
  failed.value = false
  try {
    const result = await fetchSchematics({page_size: recentLimit, sort_by: 'updated_at'})
    if (request !== revision) return
    recent.value = result.data
    count.value = result.total
  } catch {
    if (request === revision) failed.value = true
  }
}
function activate() {
  if (visible) return
  visible = true
  window.addEventListener('keydown', focusSearch)
  void loadRecent()
}
function deactivate() { visible = false; revision++; window.removeEventListener('keydown', focusSearch) }
onMounted(activate)
onActivated(activate)
onDeactivated(deactivate)
onBeforeUnmount(deactivate)
watch([localSchematicsRefreshVersion, uploadStatus], ([, status]) => {
  if (status !== 'uploading' && status !== 'idle') void loadRecent()
  else if (status === 'idle' && visible && count.value === undefined) void loadRecent()
})
</script>

<template>
  <BlueprintImporter v-slot="{pick, pickFolder, busy}" class="page-view home-view">
    <header class="workspace-header">
      <h1>{{ t('desktop.workspace') }}</h1>
      <div class="workspace-actions">
        <template v-if="mcsConnected">
          <v-btn variant="text" prepend-icon="mdi-star-outline" @click="browse('favourites')">{{ t('desktop.favourites') }}</v-btn>
          <v-btn variant="text" @click="browse('mine')">{{ t('desktop.myBlueprints') }} {{ mcsBlueprintCount }}</v-btn>
        </template>
        <v-btn variant="outlined" prepend-icon="mdi-compass-outline" @click="browse()">{{ t('desktop.browseSite') }}</v-btn>
        <v-btn variant="flat" color="primary" prepend-icon="mdi-plus" :loading="busy" @click="pick">{{ t('desktop.importBlueprint') }}</v-btn>
      </div>
    </header>
    <div class="home-content">
      <section class="search-panel" :aria-label="t('desktop.explore')">
        <div class="section-heading">
          <h2>{{ t('desktop.explore') }}</h2>
          <div class="search-scope" role="group" :aria-label="t('schematics.source')">
            <button type="button" :aria-pressed="scope === 'web'" @click="scope = 'web'">
              <v-icon icon="mdi-earth" size="17" />{{ t('desktop.site') }}
            </button>
            <button type="button" :aria-pressed="scope === 'local'" @click="scope = 'local'">
              <v-icon icon="mdi-folder-outline" size="17" />{{ t('schematics.local') }}
            </button>
          </div>
        </div>
        <form role="search" class="home-search" @submit.prevent="search()">
          <v-icon icon="mdi-magnify" size="22" />
          <input ref="searchBox" v-model="keyword" type="search" :aria-label="t('desktop.search')" aria-keyshortcuts="Control+k Meta+k /"
                 :placeholder="t(scope === 'web' ? 'desktop.siteSearch' : 'desktop.localSearch')" />
          <kbd aria-hidden="true" v-if="!keyword">/</kbd>
          <button type="submit">{{ t('desktop.search') }}<v-icon icon="mdi-arrow-right" size="18" /></button>
        </form>
        <div class="format-links" role="group" :aria-label="t('desktop.webFormat')">
          <button v-for="type in blueprintFormats" :key="type.id" type="button" :title="type.title" @click="search(type.source)">.{{ type.extension }}</button>
        </div>
      </section>
      <section class="recent-panel">
        <div class="section-heading">
          <h2>{{ t('desktop.recentUpdates') }}</h2>
          <button class="link" type="button" @click="openLocal">{{ t('schematics.local') }} <span v-if="count != null">{{ count }}</span><v-icon icon="mdi-chevron-right" size="18"/></button>
        </div>
        <div v-if="failed" class="empty-recent"><v-btn variant="tonal" @click="loadRecent">{{ t('desktop.retry') }}</v-btn></div>
        <div v-else-if="!recent.length" class="empty-recent">
          <v-progress-circular v-if="count == null" indeterminate size="28" />
          <template v-else>
            <v-icon icon="mdi-folder-open-outline" size="48" />
            {{ t('desktop.emptyLibrary') }}
            <v-btn prepend-icon="mdi-earth" variant="tonal" color="primary" @click="browse()">{{ t('desktop.browseSite') }}</v-btn>
          </template>
        </div>
        <div v-else class="recent-list">
          <div class="recent-head" aria-hidden="true">
            <span>{{ t('toolsSchematic.name') }}</span>
            <span>{{ t('desktop.webFormat') }}</span>
            <span class="version">{{ t('toolsSchematic.gameVersion') }}</span>
            <span class="date">{{ t('toolsSchematic.updatedAt') }}</span>
          </div>
          <div v-for="bp in visibleRecent" :key="bp.id" class="recent-row">
            <button type="button" class="recent-open" :title="bp.name" @click="openBlueprint(router, bp.id)">
              <span class="name">
                <FormatIcon :type="bp.schematic_type" :size="34"/>
                <strong class="ui-truncate">{{ bp.name }}</strong>
                <span class="row-meta">#{{ bp.id }}</span>
              </span>
              <span class="row-meta ui-truncate">{{ localFormat(bp.schematic_type)?.title ?? t('desktop.unknown') }}</span>
              <span class="row-meta version ui-truncate">{{ bp.game_version || '—' }}</span>
              <time class="row-meta date">{{ bp.updated_at && dayjs(bp.updated_at).isValid() ? dayjs(bp.updated_at).format('MM/DD HH:mm') : '—' }}</time>
            </button>
            <v-btn variant="text" icon="mdi-cube-scan" size="small" :title="t('tools.tabs.threeD')" :aria-label="`${t('tools.tabs.threeD')} · ${bp.name}`" @click="openBlueprint(router, bp.id, 'threeD')" />
          </div>
        </div>
      </section>
      <aside class="actions-panel">
        <section class="import-panel">
          <div class="section-heading"><h2>{{ t('desktop.importBlueprint') }}</h2></div>
          <button class="drop-zone" type="button" :disabled="busy" @click="pick">
            <v-progress-circular v-if="busy" indeterminate size="32" />
            <v-icon v-else icon="mdi-tray-arrow-down" size="32" />
            <span>{{ t('desktop.dropBlueprint') }}</span>
          </button>
          <button type="button" class="folder-link" :disabled="busy" @click="pickFolder">
            <v-icon icon="mdi-folder-plus-outline" size="19"/>{{ t('desktop.importFolder') }}
          </button>
        </section>
        <section class="quick-tools">
          <div class="section-heading"><h2>{{ t('desktop.quickTools') }}</h2></div>
          <button v-for="item in quickTools" :key="item.tool" type="button" :class="item.tone" @click="openTool(item.tool)">
            <v-icon :icon="item.icon" size="20" />
            <span>{{ t(item.tool === 'preview' ? 'tools.tabs.threeD' : `others.tabs.${item.label}`) }}</span>
            <v-icon icon="mdi-chevron-right" size="18" class="shortcut-arrow" />
          </button>
        </section>
      </aside>
    </div>
  </BlueprintImporter>
</template>

<style scoped>
.home-view { background: var(--ui-panel); display: flex; flex-direction: column; }
.workspace-header { border-bottom: 1px solid var(--ui-line); }
.home-content {
  --section: clamp(24px, 4.4vh, 44px);
  display: grid; grid-template-columns: minmax(0,1fr) clamp(270px, 24vw, 348px);
  grid-template-rows: auto 1fr; gap: var(--section) var(--ui-inset); flex: 1;
  width: 100%; max-width: 1500px; margin-inline: auto;
  padding: clamp(20px, 3.8vh, 40px) var(--ui-inset) 18px;
}
.section-heading { min-height: 32px; margin-bottom: 13px; flex-wrap: wrap; }
.import-panel .section-heading { min-height: 37px; }
.section-heading h2 { font-size: 1.08rem; }
.search-panel, .recent-panel { min-width: 0; }
.search-panel h2 { font-size: 1.24rem; }
.search-scope, .search-scope button, .home-search, .home-search button, .format-links, .link, .name, .quick-tools button, .folder-link {
  display: flex; align-items: center;
}
.search-scope { gap: 2px; border-radius: 9px; padding: 3px; background: var(--ui-soft); }
.search-scope button { gap: 7px; padding: 5px 13px; color: var(--ui-muted); font-weight: 550; font-size: .89rem; border-radius: 6px; }
.search-scope button:hover { color: var(--ui-accent); }
.search-scope button[aria-pressed=true] { color: var(--ui-accent); background: var(--ui-card); box-shadow: 0 1px 4px #122d241a, 0 0 0 1px var(--ui-rule); }
.home-search {
  gap: 11px; padding: 5px 5px 5px 16px; border: 1px solid var(--ui-edge); border-radius: 11px;
  background: var(--ui-card); color: var(--ui-ink); transition: border-color var(--motion-fast), box-shadow var(--motion-fast);
}
.home-search:focus-within { border-color: var(--ui-accent); box-shadow: 0 0 0 3px var(--ui-tint); }
.home-search > .v-icon, .home-search input::placeholder { color: var(--ui-muted); opacity: 1; }
.home-search input { flex: 1; min-width: 0; outline: none; font-size: .96rem; }
.home-search kbd { color: var(--ui-muted); padding: 1px 7px; margin-right: 3px; border: 1px solid var(--ui-line); border-radius: 5px; font-size: .82rem; }
.home-search:focus-within kbd { visibility: hidden; }
.home-search button { height: 39px; padding: 0 16px; gap: 8px; background: var(--ui-accent); color: rgb(var(--v-theme-on-primary)); border-radius: 7px; font-weight: 600; }
.home-search button:hover { filter: brightness(.93); }
.format-links { margin-top: 11px; gap: 6px; flex-wrap: wrap; }
.format-links button { color: var(--ui-muted); font-weight: 500; padding: 4px 10px; background: var(--ui-soft); border-radius: 6px; font-size: .85rem; }
.format-links button:hover { color: var(--ui-accent); background: var(--ui-tint); }
.link { color: var(--ui-accent); font-size: .875rem; gap: 6px; font-weight: 550; padding: 3px 0; }
.link:hover { text-decoration: underline; text-underline-offset: 4px; }
.recent-panel, .recent-list { display: flex; flex-direction: column; }
.recent-list { flex: 1; }
.recent-head, .recent-open {
  display: grid; grid-template-columns: minmax(0,1fr) 21% 14% 92px; align-items: center;
  column-gap: 12px; min-width: 0; text-align: start; padding-left: 10px;
}
.recent-head { background: var(--ui-soft); padding-right: 44px; min-height: 35px; color: var(--ui-muted); font-size: .84rem; font-weight: 550; border-radius: 6px; }
.recent-row { display: grid; grid-template-columns: minmax(0,1fr) 44px; align-items: center; flex: 1 0 50px; max-height: 68px; }
.recent-row + .recent-row { border-top: 1px solid var(--ui-rule); }
.recent-row:hover { background: var(--ui-soft); }
.recent-row .v-btn { color: var(--ui-muted); justify-self: center; }
.recent-open { align-self: stretch; padding-block: 5px; }
.name { gap: 9px; min-width: 0; }
.name strong { font-weight: 580; font-size: .94rem; }
.recent-open:hover strong, .recent-row .v-btn:hover { color: var(--ui-accent); }
.row-meta { color: var(--ui-muted); font-size: .84rem; white-space: nowrap; }
.empty-recent { display: grid; place-content: center; justify-items: center; gap: 14px; color: var(--ui-muted); min-height: clamp(222px, 38vh, 380px); border-block: 1px solid var(--ui-line); }
.actions-panel { grid-area: 1 / 2 / 3 / 3; min-width: 0; border-inline-start: 1px solid var(--ui-line); padding-left: var(--ui-inset); }
.drop-zone {
  display: grid; place-content: center; justify-items: center; gap: 14px; width: 100%;
  min-height: clamp(124px, 21vh, 220px); padding: 12px;
  border-radius: 10px; border: 1px dashed color-mix(in srgb, var(--ui-accent) 43%, transparent);
  background: color-mix(in srgb, var(--ui-accent) 4%, transparent); color: var(--ui-ink);
  font-size: .9rem; transition: background-color var(--motion-fast);
}
.drop-zone .v-icon { color: var(--ui-accent); transition: transform var(--motion-fast); }
.drop-zone:hover .v-icon { transform: translateY(-3px); }
.drop-zone:hover { background: var(--ui-tint); }
.folder-link { justify-content: center; width: 100%; gap: 8px; margin-top: 10px; min-height: 40px; font-weight: 520; font-size: .9rem; border: 1px solid var(--ui-line); border-radius: 8px; }
.quick-tools { margin-top: var(--section); }
.quick-tools button { width: 100%; min-height: clamp(51px, 7.8vh, 72px); text-align: left; padding: 7px 8px 7px 0; gap: 13px; border-radius: 8px; font-weight: 550; font-size: .94rem; transition: background var(--motion-fast); }
.quick-tools button:hover, .folder-link:hover { background: var(--ui-soft); color: var(--ui-accent); }
.quick-tools .v-icon:first-child { min-width: 36px; min-height: 36px; color: color-mix(in srgb, var(--tone) 80%, var(--ui-ink)); background: color-mix(in srgb, currentColor 10%, transparent); border-radius: 9px; }
.shortcut-arrow { margin-left: auto; color: var(--ui-muted); }
.green { --tone: #328356; }
.blue { --tone: #4475b3; }
.orange { --tone: #be702b; }
.purple { --tone: #8465ae; }
@media (max-height: 690px) {
  .home-content { --section: 22px; padding-block: 17px; }
  .section-heading { margin-bottom: 10px; }
  .quick-tools button { min-height: 49px; }
}
@media (max-width: 1300px) {
  .recent-head, .recent-open { grid-template-columns: minmax(0,1fr) 23% 92px; }
  .version { display: none; }
  .format-links button { padding-inline: 7px; }
}
@media (max-width: 920px) {
  .home-content { grid-template-columns: minmax(0,1fr); }
  .actions-panel { grid-area: auto; padding-left: 0; border: none; }
  .quick-tools { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); }
  .quick-tools .section-heading { grid-column: 1 / -1; }
}
@media (max-width: 620px) {
  .recent-head, .recent-open { grid-template-columns: minmax(0,1fr) minmax(86px,28%); padding-left: 4px; gap: 6px; }
  .date, .shortcut-arrow, .home-search kbd { display: none; }
  .quick-tools button { gap: 8px; }
  .home-search { padding-left: 10px; gap: 6px; }
  .home-search button { padding: 0 10px; }
}
</style>
