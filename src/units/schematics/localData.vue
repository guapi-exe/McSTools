<script setup lang="ts">

import {batchExportSchematics, copySchematic} from "../../modules/copy_file.ts";
import {
  fetchDistinctGameVersions,
  fetchSchematicCategoryCounts,
  fetchSchematics,
  SchematicsData,
  schematicTypeName
} from "../../modules/schematics_data.ts";
import {computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch} from "vue";
import dayjs from "dayjs";
import {clear_tools, schematic_id} from '../../modules/tools_data'
import {openBlueprint} from '../../modules/open_blueprint'
import {hasNextPage, mergeRows} from '../../modules/library_pages'
import {blueprintFormats} from '../../modules/blueprint_formats'
import FormatIcon from './FormatIcon.vue'
import {fetchUserClassification, userData} from "../../modules/user_data.ts";
import {delete_schematic, deleteSchematics} from "../../modules/delete_schematic.ts";
import {useRoute, useRouter} from 'vue-router'
import {selectClassification, toast} from '../../modules/others'
import {update_schematic_name, update_user_classification} from "../../modules/update_schematic.ts";
import {useI18n} from "vue-i18n";
import {localSchematicsRefreshVersion, uploadStatus} from '../../modules/upload_schematic'

const BULK_PAGE_SIZE = 100

const router = useRouter()
const route = useRoute()
const viewport = ref<{scrollToIndex(index: number): void}>()
const loadFailed = ref(false)
const autoPage = ref(1)
const total = ref(0)
const pageSize = ref(20)
const sortBy = ref<'created_at' | 'updated_at' | 'name'>('created_at')
const sortOrder = ref<'asc' | 'desc'>('desc')
const filterType = ref(-1)
const filterGameVersion = ref('')
const jumpPageInput = ref('')
const gameVersionOptions = ref<string[]>([])
const showDeleteDialog = ref(false)
const showDeleteDialog2 = ref(false)
const showBatchDeleteDialog = ref(false)
const selectedBpId = ref<number>()
const draggingOverId = ref<number | null>(null)
const selectedBpName = ref('')
const hasMore = ref(true);
const isDraggingTag = ref(false)
const rail_e = ref(true) // rail 折叠状态
const isLoading = ref(false);
const checks = ref(false);
const tags = ref<string[]>([])
const allCategoryOption = ref<{ $el: HTMLElement }>()
const categoryViewport = ref<{ $el: HTMLElement; scrollToIndex(index: number): void }>()
let categoryFocusObserver: MutationObserver | undefined
function stopWaitingForCategory() {
  categoryFocusObserver?.disconnect()
  categoryFocusObserver = undefined
}
onDeactivated(stopWaitingForCategory)
onBeforeUnmount(stopWaitingForCategory)

function moveCategoryFocus(event: KeyboardEvent, tag: string) {
  const index = tags.value.indexOf(tag)
  const destinations: Record<string, number> = {
    ArrowDown: index + 1, ArrowUp: index - 1, Home: -1, End: tags.value.length - 1,
  }
  if (!(event.key in destinations) || !categoryViewport.value) return
  const next = Math.min(tags.value.length - 1, Math.max(-1, destinations[event.key]))
  event.preventDefault()
  event.stopPropagation()
  stopWaitingForCategory()
  if (next === -1) {
    allCategoryOption.value?.$el.focus()
    return
  }
  const name = tags.value[next]
  const viewport = categoryViewport.value.$el
  const selector = `[data-category="${CSS.escape(name)}"]`
  const mounted = viewport.querySelector<HTMLElement>(selector)
  if (mounted) mounted.focus()
  else {
    const origin = document.activeElement
    // Virtual rows may be mounted in a detached fragment. Focus after the
    // scroller has actually inserted the destination into its viewport.
    categoryFocusObserver = new MutationObserver(() => {
      const target = viewport.querySelector<HTMLElement>(selector)
      if (!target) return
      stopWaitingForCategory()
      const focus = document.activeElement
      if (focus === origin || (focus === document.body && !origin?.isConnected)) target.focus()
    })
    categoryFocusObserver.observe(viewport, {childList: true, subtree: true})
    categoryViewport.value.scrollToIndex(next)
  }
}
const selectedIds = ref<number[]>([])

type DisplaySchematicsData = SchematicsData & {
  displayDimensions: string[]
  displayTags: string[]
  displayVisibleTags: string[]
  displayExtraTagCount: number
  displayUpdatedAt: string
}

const schematics = shallowRef<DisplaySchematicsData[]>([])
const showCreateTagDialog = ref(false);
const newTagName = ref<string | null>('')
const normalizedTag = computed(() => newTagName.value?.trim().replace(/,/g, '，') ?? '')
const categoryBusy = ref(false)
const deletingOne = ref(false)
const countMap = shallowRef(new Map<string, number>())
let countsRevision = 0
let loadedCountsRevision = -1
let pendingCountsRevision = -1
const lastHandledRefreshVersion = ref(0)
const selectingAll = ref(false)
const exportingSelected = ref(false)
const deletingSelected = ref(false)
const filters = ref({
  keyword: '',
})
const { t: $t, locale } = useI18n()

let reloadToken = 0
let lastRequestedQueryKey = ''
let keywordReloadTimer: number | null = null

const getCurrentClassification = () => {
  const value = selectClassification.value

  if (Array.isArray(value)) {
    return value[0] || ''
  }

  return typeof value === 'string' ? value : ''
}

const currentClassification = computed(() => getCurrentClassification())
const selectedIdSet = computed(() => new Set(selectedIds.value))

const getQueryKey = (
    classification = currentClassification.value,
    keyword = filters.value.keyword,
) => [
  classification,
  keyword,
  filterType.value,
  filterGameVersion.value,
  sortBy.value,
  sortOrder.value,
  pageSize.value,
].join('\u0000')

// Shared query shape for every fetch path (reload / infinite load / jump to
// page / bulk select) so list and counts always agree on the filter set.
const requestParams = () => ({
  filter: filters.value.keyword,
  classification: currentClassification.value,
  page_size: pageSize.value,
  sort_by: sortBy.value,
  sort_order: sortOrder.value,
  schematic_type: filterType.value,
  game_version: filterGameVersion.value,
})

const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize.value)))

const parseDimensions = (sizeStr: string) => {
  const [length, width, height] = sizeStr.split(',').map(Number);
  return [`${length}`, `${width}`, `${height}`]
};
function selectSchematic(id: number) {
  if (checks.value) {
    selectedIds.value = selectedIdSet.value.has(id) ? selectedIds.value.filter(value => value !== id) : [...selectedIds.value, id]
    return
  }
  void openBlueprint(router, id, route.query.tab === 'threeD' ? 'threeD' : 'schematic')
}
const reload = async () => {
  if (keywordReloadTimer !== null) {
    window.clearTimeout(keywordReloadTimer)
    keywordReloadTimer = null
  }

  const requestToken = ++reloadToken
  const queryKey = getQueryKey()
  lastRequestedQueryKey = queryKey

  autoPage.value = 1
  loadFailed.value = false
  jumpPageInput.value = ''
  hasMore.value = true
  selectedIds.value = []
  // Keep the previous page visible while the new query is loading.  Replacing
  // it only after the response arrives avoids a blank frame and a second full
  // layout pass when categories are switched quickly.
  isLoading.value = true

  try {
    const { data, total: totalCount } = await fetchSchematics({
      ...requestParams(),
      page: 1
    });

    // A slower request from a previous category/filter must never overwrite
    // the result that the user currently sees.
    if (requestToken !== reloadToken || queryKey !== getQueryKey()) return

    schematics.value = decorateSchematics(data)
    total.value = totalCount
    autoPage.value = 2
    hasMore.value = hasNextPage(1, pageSize.value, data.length, totalCount)
    viewport.value?.scrollToIndex(0)
  } catch (error) {
    if (requestToken === reloadToken) {
      lastRequestedQueryKey = ''
      loadFailed.value = true
      toast.error(`加载失败:${error}`, {
        timeout: 3000
      });
    }
  } finally {
    if (requestToken === reloadToken) {
      isLoading.value = false;
    }
  }
}

const selectCategory = (classification: string) => {
  const nextClassification = classification || ''
  const nextQueryKey = getQueryKey(nextClassification)

  // A repeated click on the requested category should preserve its list and scroll.
  if (nextQueryKey === lastRequestedQueryKey) return

  if (keywordReloadTimer !== null) {
    window.clearTimeout(keywordReloadTimer)
    keywordReloadTimer = null
  }
  selectClassification.value = nextClassification ? [nextClassification] : []
  void reload()
}

const loadCounts = async () => {
  const revision = countsRevision
  if (rail_e.value || !tags.value.length || pendingCountsRevision === revision || loadedCountsRevision === revision) return
  pendingCountsRevision = revision
  try {
    const counts = await fetchSchematicCategoryCounts([...tags.value])
    if (revision !== countsRevision) return
    countMap.value = new Map(Object.entries(counts))
    loadedCountsRevision = revision
  } catch (error) {
    if (revision === countsRevision) console.error('加载分类数量失败:', error)
  } finally {
    if (pendingCountsRevision === revision) pendingCountsRevision = -1
  }
}

function invalidateCounts() {
  countsRevision++
  countMap.value = new Map()
  void loadCounts()
}
watch(rail_e, collapsed => { if (!collapsed) void loadCounts() })

const openCreateTagDialog = async () => {
  showCreateTagDialog.value = true;
}

async function saveTags(next: string[]) {
  if (categoryBusy.value) return false
  categoryBusy.value = true
  try {
    const value = next.join(',')
    if (!await update_user_classification(value)) {
      toast.error($t('desktop.categoryFailed'))
      return false
    }
    tags.value = next
    if (userData.value) userData.value.classification = value
    invalidateCounts()
    return true
  } catch {
    // The IPC wrapper has already shown the error. Keep the draft for retry.
    return false
  } finally { categoryBusy.value = false }
}

const createTag = async () => {
  const name = normalizedTag.value
  if (!name || categoryBusy.value) return

  if (tags.value.includes(name)) {
    toast.error($t('desktop.categoryExists', {name}), { timeout: 2000 })
    return
  }

  if (!await saveTags([...tags.value, name])) return
  newTagName.value = ''
  showCreateTagDialog.value = false
}

const onScroll = async (event: Event) => {
  const list = event.currentTarget as HTMLElement
  if (list.scrollHeight - list.scrollTop - list.clientHeight > 350) return
  if (!hasMore.value || isLoading.value || loadFailed.value || lastRequestedQueryKey !== getQueryKey()) return

  const requestToken = reloadToken
  const queryKey = getQueryKey()
  const page = autoPage.value

  try {
    isLoading.value = true;
    const { data, total: totalCount } = await fetchSchematics({
      ...requestParams(),
      page
    });

    if (requestToken !== reloadToken || queryKey !== getQueryKey()) {
      return
    }

    schematics.value = mergeRows(schematics.value, decorateSchematics(data))
    total.value = totalCount
    autoPage.value = page + 1;
    hasMore.value = hasNextPage(page, pageSize.value, data.length, totalCount)
  } catch (error) {
    console.error('加载失败:', error);
    if (requestToken === reloadToken) loadFailed.value = true
  } finally {
    if (requestToken === reloadToken) {
      isLoading.value = false;
    }
  }
}

const openDeleteDialog = (bp: SchematicsData) => {
  selectedBpId.value = bp.id
  selectedBpName.value = bp?.name || '未命名蓝图'
  showDeleteDialog.value = true
}

const schematicTags = (str: string) => {
  let schematic_tags = [] as string[];
  if ((str && typeof str === 'string') && str != "{}") {
    schematic_tags = str
        ? str.split(',').map(tag => tag.trim()).filter(tag => tag.length > 0)
        : [];
  } else {
    schematic_tags = [];
  }
  return schematic_tags
}

const formatTime = (time: any) => {
  return dayjs(time).format('YYYY/MM/DD HH:mm')
}

const decorateSchematic = (bp: SchematicsData): DisplaySchematicsData => {
  const display = bp as DisplaySchematicsData
  display.displayDimensions = parseDimensions(bp.sizes)
  display.displayTags = schematicTags(bp.schematic_tags)
  display.displayVisibleTags = display.displayTags.slice(0, 8)
  display.displayExtraTagCount = Math.max(0, display.displayTags.length - 8)
  display.displayUpdatedAt = formatTime(bp.updated_at)
  return display
}

const decorateSchematics = (data: SchematicsData[]) => mergeRows([], data.map(decorateSchematic))

const handleDragStart = (event: DragEvent, tag: string) => {
  if (!event.dataTransfer) return
  event.dataTransfer.setData('tag', tag)
  event.dataTransfer.effectAllowed = 'copy'

  const ghost = document.createElement('div')
  ghost.innerText = `🏷 ${tag}`
  ghost.style.padding = '4px 8px'
  ghost.style.background = '#1976d2'
  ghost.style.color = '#fff'
  ghost.style.borderRadius = '6px'
  ghost.style.fontSize = '12px'
  document.body.appendChild(ghost)

  event.dataTransfer.setDragImage(ghost, 0, 0)
  setTimeout(() => document.body.removeChild(ghost), 0)
  isDraggingTag.value = true
}


const handleDragEnter = (bp: SchematicsData) => {
  draggingOverId.value = bp.id
}

const handleDragLeave = (bp: SchematicsData) => {
  if (draggingOverId.value === bp.id) {
  }
}

const handleDrop = async (event: DragEvent, bp: DisplaySchematicsData) => {
  draggingOverId.value = null
  if (!event.dataTransfer) return
  const tag = event.dataTransfer.getData('tag')
  if (!tag) return

  let currentTags = schematicTags(bp.schematic_tags)

  if (currentTags.includes(tag)) {
    toast.error(`蓝图「${bp.name}」已有标签「${tag}」`, { timeout: 3000 })
    return
  }

  currentTags.push(tag)

  const tagsString = currentTags.join(',');
  await update_schematic_name(
      bp.id,
      bp.name,
      tagsString,
      bp.description
  );

  schematics.value = schematics.value.map(item => item.id === bp.id
      ? decorateSchematic({...item, schematic_tags: tagsString})
      : item)
  isDraggingTag.value = false
  invalidateCounts()
  toast.success(`已为蓝图「${bp.name}」添加标签「${tag}」`, { timeout: 3000 })
}
const confirmDeleteClassification = async () => {
  const classification = getCurrentClassification()
  if (!classification || !await saveTags(tags.value.filter(t => t !== classification))) return
  showDeleteDialog2.value = false
  selectClassification.value = []
  await reload()
}

const confirmDelete = async () => {
  if (selectedBpId.value == null || deletingOne.value) return
  deletingOne.value = true
  try {
    await delete_schematic(selectedBpId.value)
    if (selectedBpId.value === schematic_id.value) clear_tools()
    selectedIds.value = selectedIds.value.filter(id => id !== selectedBpId.value)
    if (userData.value) {
      userData.value.schematics = Math.max((userData.value.schematics ?? 0) - 1, 0)
    }
    showDeleteDialog.value = false
    invalidateCounts()
    await reload()
  } catch (error) {
    console.error('删除失败:', error)
  } finally { deletingOne.value = false }
}

watch(
    [
      () => filters.value.keyword,
    ],
    () => {
      if (keywordReloadTimer !== null) {
        window.clearTimeout(keywordReloadTimer)
        keywordReloadTimer = null
      }
      if (getQueryKey() === lastRequestedQueryKey) return
      keywordReloadTimer = window.setTimeout(() => {
        keywordReloadTimer = null
        void reload()
      }, 180)
    },
    { flush: 'post' }
)
const syncClassificationState = async () => {
  const classification = await fetchUserClassification() ?? userData.value?.classification
  if (typeof classification === 'string') {
    tags.value = classification
        ? classification.split(',').map(tag => tag.trim()).filter(tag => tag.length > 0)
        : [];
  } else {
    tags.value = [];
  }

  invalidateCounts()
}

const fetchAllMatchingSchematics = async () => {
  const allSchematics: SchematicsData[] = []
  const requestToken = reloadToken
  const key = getQueryKey()
  const params = requestParams()
  let page = 1

  while (true) {
    const {data, total} = await fetchSchematics({
      ...params,
      page,
      page_size: BULK_PAGE_SIZE,
    })

    if (requestToken !== reloadToken || key !== getQueryKey()) return null
    allSchematics.push(...data)

    if (!hasNextPage(page, BULK_PAGE_SIZE, data.length, total)) {
      break
    }

    page += 1
  }

  return mergeRows([], allSchematics)
}

// The page currently on screen: the last page pulled into the accumulated
// list (after a jump this is the jumped-to page; scrolling appends the next).
const currentPage = computed(() => Math.max(1, autoPage.value - 1))

// Jump straight to a page: replaces the list with that single page, then
// continues the usual infinite accumulation from page+1 while scrolling.
const gotoPage = async (targetPage?: number) => {
  const requested = targetPage ?? (parseInt(jumpPageInput.value, 10) || 1)
  const target = Math.min(Math.max(requested, 1), totalPages.value)
  jumpPageInput.value = String(target)
  if (isLoading.value) return

  const requestToken = ++reloadToken
  const queryKey = getQueryKey()
  lastRequestedQueryKey = queryKey
  isLoading.value = true

  try {
    const { data, total: totalCount } = await fetchSchematics({
      ...requestParams(),
      page: target
    })

    if (requestToken !== reloadToken || queryKey !== getQueryKey()) return

    schematics.value = decorateSchematics(data)
    total.value = totalCount
    autoPage.value = target + 1
    hasMore.value = hasNextPage(target, pageSize.value, data.length, totalCount)
    loadFailed.value = false
    viewport.value?.scrollToIndex(0)
  } catch (error) {
    toast.error(`加载失败:${error}`, { timeout: 3000 })
  } finally {
    if (requestToken === reloadToken) {
      isLoading.value = false
    }
  }
}

const sortOptions = computed(() => [
  { title: $t('localData.toolbar.sortNewest'), value: 'created_at:desc' },
  { title: $t('localData.toolbar.sortOldest'), value: 'created_at:asc' },
  { title: $t('localData.toolbar.sortUpdated'), value: 'updated_at:desc' },
  { title: $t('localData.toolbar.sortName'), value: 'name:asc' },
])

const sortSelection = computed({
  get: () => `${sortBy.value}:${sortOrder.value}`,
  set: (value: string) => {
    const [by, order] = value.split(':')
    sortBy.value = (by as typeof sortBy.value) || 'created_at'
    sortOrder.value = (order === 'asc' ? 'asc' : 'desc') as typeof sortOrder.value
  },
})

const typeOptions = computed(() => [
  { title: $t('localData.filter.allTypes'), value: -1 },
  ...blueprintFormats.map(({id, title}) => ({ title: schematicTypeName(id, locale.value) ?? title, value: id })),
])

const versionOptions = computed(() => [
  { title: $t('localData.filter.allVersions'), value: '' },
  ...gameVersionOptions.value.map(v => ({ title: v, value: v })),
])

const loadGameVersions = async () => {
  if (gameVersionOptions.value.length > 0) return
  try {
    gameVersionOptions.value = await fetchDistinctGameVersions()
  } catch {
    // toast already surfaced by the fetch wrapper
  }
}

watch(() => route.fullPath, () => {
  if (route.name !== 'schematic' || route.query.source !== 'local') return
  // Only a workspace search (including an explicit empty search) resets filters.
  if (route.query.q == null && route.query.format == null) return
  selectClassification.value = []
  filters.value.keyword = typeof route.query.q === 'string' ? route.query.q : ''
  filterType.value = blueprintFormats.find(item => item.source === route.query.format)?.id ?? -1
  filterGameVersion.value = ''
  if (lastRequestedQueryKey && lastRequestedQueryKey !== getQueryKey()) void reload()
}, {immediate: true})

watch([pageSize, sortBy, sortOrder, filterType, filterGameVersion], () => {
  if (getQueryKey() !== lastRequestedQueryKey) void reload()
})

function refreshLibrary() {
  lastHandledRefreshVersion.value = localSchematicsRefreshVersion.value
  void reload()
  void syncClassificationState()
  gameVersionOptions.value = []
  void loadGameVersions()
}
let visible = false
onMounted(() => { visible = true; refreshLibrary() })
onDeactivated(() => { visible = false })
watch([localSchematicsRefreshVersion, uploadStatus], () => {
  if (visible && uploadStatus.value !== 'uploading' && lastHandledRefreshVersion.value !== localSchematicsRefreshVersion.value) refreshLibrary()
})
onActivated(() => {
  visible = true
  if (lastHandledRefreshVersion.value !== localSchematicsRefreshVersion.value) refreshLibrary()
})

onBeforeUnmount(() => {
  countsRevision++
  if (keywordReloadTimer !== null) {
    window.clearTimeout(keywordReloadTimer)
    keywordReloadTimer = null
  }
  reloadToken += 1
})

const selectAll = async () => {
  try {
    checks.value = true
    selectingAll.value = true
    const allSchematics = await fetchAllMatchingSchematics()
    if (!allSchematics || !checks.value) return
    selectedIds.value = allSchematics.map(bp => bp.id)
  } catch (error) {
    toast.error(`全选失败:${error}`, { timeout: 3000 })
  } finally {
    selectingAll.value = false
  }
}
const clearAll = () => {
  selectedIds.value = []
}

const toggleMultiSelect = () => {
  checks.value = !checks.value
  if (!checks.value) {
    selectedIds.value = []
  }
}

const batchExport = async () => {
  if (selectedIds.value.length === 0) {
    toast.error("请至少选择一个蓝图！", { timeout: 2000 })
    return
  }

  try {
    exportingSelected.value = true
    const selectedIdSet = new Set(selectedIds.value)
    let selectedBps: SchematicsData[] = schematics.value.filter(b => selectedIdSet.has(b.id))

    if (selectedBps.length !== selectedIds.value.length) {
      const allSchematics = await fetchAllMatchingSchematics()
      if (!allSchematics) return
      selectedBps = allSchematics.filter(b => selectedIdSet.has(b.id))
    }

    if (selectedBps.length === 0) {
      toast.error("未找到可导出的蓝图！", { timeout: 2000 })
      return
    }

    await batchExportSchematics(selectedBps)
  } finally {
    exportingSelected.value = false
  }
}

const openBatchDeleteDialog = () => {
  if (selectedIds.value.length === 0) {
    toast.error("请至少选择一个蓝图！", { timeout: 2000 })
    return
  }

  showBatchDeleteDialog.value = true
}

const confirmBatchDelete = async () => {
  if (deletingSelected.value) return
  const idsToDelete = Array.from(new Set(selectedIds.value))
  if (idsToDelete.length === 0) {
    showBatchDeleteDialog.value = false
    return
  }

  try {
    deletingSelected.value = true
    await deleteSchematics(idsToDelete)
    if (schematic_id.value != null && idsToDelete.includes(schematic_id.value)) clear_tools()

    selectedIds.value = []
    if (userData.value) {
      userData.value.schematics = Math.max((userData.value.schematics ?? 0) - idsToDelete.length, 0)
    }
    showBatchDeleteDialog.value = false
    invalidateCounts()
    await reload()
    toast.success($t('localData.deleteSuccess', { count: idsToDelete.length }), { timeout: 3000 })
  } catch (error) {
    console.error('批量删除失败:', error)
    toast.error($t('localData.deleteFailed', { error: String(error) }), { timeout: 3000 })
  } finally {
    deletingSelected.value = false
  }
}

</script>

<template>
  <div class="schematics-page">
  <div class="library-filters">
    <v-text-field v-model="filters.keyword" :placeholder="$t('localData.inputBlueprintNameOrDesc')"
                  :aria-label="$t('desktop.localSearch')" clearable density="compact" variant="outlined"
                  prepend-inner-icon="mdi-magnify" hide-details />
    <v-select v-model="filterType" :items="typeOptions" :label="$t('localData.filter.type')" density="compact" variant="outlined" hide-details/>
    <v-select v-model="filterGameVersion" :items="versionOptions" :label="$t('localData.filter.gameVersion')" density="compact" variant="outlined" hide-details/>
    <v-select v-model="sortSelection" :items="sortOptions" :aria-label="$t('desktop.sortBy')" density="compact" variant="outlined" hide-details/>
    <v-btn :color="checks ? 'primary' : undefined" prepend-icon="mdi-checkbox-multiple-marked-outline" variant="tonal" @click="toggleMultiSelect">
      {{ checks ? $t('localData.exitMultiSelect') : $t('localData.multiSelect') }}
    </v-btn>
  </div>
  <div v-if="checks" class="bulk-actions">
    <strong>{{ selectedIds.length }} / {{ total }}</strong>
    <v-btn size="small" variant="text" @click="selectAll" :loading="selectingAll" :disabled="isLoading">{{ $t('localData.selectAll') }}</v-btn>
    <v-btn size="small" variant="text" @click="clearAll" :disabled="selectingAll">{{ $t('localData.clearAll') }}</v-btn>
    <v-spacer/>
    <v-btn size="small" prepend-icon="mdi-download" variant="tonal" @click="batchExport" :loading="exportingSelected" :disabled="!selectedIds.length || deletingSelected">{{ $t('localData.batchExport') }}</v-btn>
    <v-btn size="small" prepend-icon="mdi-delete-outline" color="error" variant="tonal" @click="openBatchDeleteDialog" :loading="deletingSelected" :disabled="!selectedIds.length || exportingSelected || selectingAll">{{ $t('localData.batchDelete') }}</v-btn>
  </div>
  <div style="flex: 1 1 0; min-height: 0; display: flex; flex-direction: column;">
    <div class="library-split" :class="{expanded: !rail_e}">
      <aside class="schematics-drawer" :aria-label="$t('desktop.categories')">
          <div class="drawer-toggle">
            <strong>{{ $t('desktop.categories') }}</strong>
            <v-btn
                variant="text"
                size="small"
                :icon="rail_e ? 'mdi-chevron-right' : 'mdi-chevron-left'"
                :title="$t(rail_e ? 'desktop.expandCategories' : 'desktop.collapseCategories')"
                :aria-label="$t(rail_e ? 'desktop.expandCategories' : 'desktop.collapseCategories')" :aria-expanded="!rail_e"
                @click.stop="rail_e = !rail_e"
            />
          </div>
        <v-list
            density="compact"
            nav
            class="nav-list"
        >
          <v-list-item
              ref="allCategoryOption"
              link
              value=""
              :active="currentClassification === ''"
              :aria-selected="currentClassification === ''"
              class="nav-item"
              :class="{ 'active-item': currentClassification === '' }"
              @click="selectCategory('')"
              @keydown="moveCategoryFocus($event, '')"
          >
              <v-list-item-title
                  class="category-line"
              >
                <v-icon size="18">mdi-folder-multiple-outline</v-icon>
                {{$t('localData.allBlueprints')}}
              </v-list-item-title>
            <template #append>
              <span v-if="!rail_e" class="category-count">{{ userData?.schematics ?? '—' }}</span>
            </template>
          </v-list-item>
          <v-divider class="my-2"></v-divider>

          <v-virtual-scroll ref="categoryViewport" class="category-viewport" :items="tags" :item-height="40">
            <template #default="{ item: tag }">
              <v-list-item
                :key="tag"
                :data-category="tag"
                :value="tag"
                :active="currentClassification === tag"
                :aria-selected="currentClassification === tag"
                link
                class="nav-item category-option"
                :class="{ 'active-item': currentClassification === tag }"
                @click="selectCategory(tag)"
                @keydown="moveCategoryFocus($event, tag)"
                draggable="true"
                @dragstart="handleDragStart($event, tag)"
                @dragend="isDraggingTag = false; draggingOverId = null"
              >
                <v-list-item-title class="category-line" :title="tag">
                  <v-icon size="17">{{ currentClassification === tag ? 'mdi-folder-open-outline' : 'mdi-folder-outline' }}</v-icon>
                  <span class="ui-truncate">{{ tag }}</span>
                </v-list-item-title>
                <template #append>
                  <span v-if="!rail_e" class="category-count">{{ countMap.get(tag) ?? '…' }}</span>
                  <v-btn
                      v-if="currentClassification === tag"
                      icon="mdi-close"
                      variant="text"
                      :title="$t('localData.confirmDeleteCategory')" :aria-label="$t('localData.confirmDeleteCategory')"
                      size="x-small" density="compact"
                      @click.stop="showDeleteDialog2 = true"
                  />
                </template>
              </v-list-item>
            </template>
          </v-virtual-scroll>
        </v-list>


        <button type="button" class="category-add" @click="openCreateTagDialog">
          <v-icon size="18">mdi-plus</v-icon>{{ $t('localData.createCategory') }}
        </button>
      </aside>
      <section class="library-results">
        <v-progress-linear v-if="isLoading" absolute indeterminate height="2" color="primary"/>
        <v-virtual-scroll v-if="schematics.length" ref="viewport" class="mc-blueprint-list" :items="schematics" :item-height="70" @scroll.passive="onScroll">
          <template #default="{ item: bp }">
            <article :key="bp.id" class="blueprint-item" :data-blueprint-id="bp.id"
                     :class="{'drag-over': draggingOverId === bp.id, 'selected-item': selectedIdSet.has(bp.id)}"
                     @drop="handleDrop($event, bp)" @dragover.prevent @dragenter="handleDragEnter(bp)" @dragleave="handleDragLeave(bp)">
              <v-checkbox-btn v-if="checks" v-model="selectedIds" :value="bp.id" :aria-label="bp.name" density="compact" />
              <button type="button" class="blueprint-open" :title="bp.description || bp.name" @click="selectSchematic(bp.id)">
                <FormatIcon :type="bp.schematic_type" :size="38"/>
                <span class="bp-info">
                  <span class="bp-heading"><strong class="ui-truncate" :title="bp.name">{{ bp.name }}</strong><span class="bp-id">#{{ bp.id }}</span>
                    <span v-if="bp.displayVisibleTags.length" class="bp-tags ui-truncate" :title="bp.displayTags.join(' · ')">{{ bp.displayVisibleTags.map(tag => `#${tag}`).join('  ') }}<template v-if="bp.displayExtraTagCount"> +{{ bp.displayExtraTagCount }}</template></span>
                  </span>
                  <span class="bp-meta ui-truncate">
                    {{ schematicTypeName(bp.schematic_type, locale) || $t('localData.unparsed') }} · v{{ bp.version }}
                    <template v-if="bp.game_version"> · {{ bp.game_version }}</template>
                    <template v-if="bp.sizes"> · {{ bp.displayDimensions.join(' × ') }}</template>
                    <template v-if="bp.user"> · {{ bp.user }}</template>
                  </span>
                </span>
                <time>{{ bp.displayUpdatedAt }}</time>
              </button>
              <div v-if="!checks" class="bp-actions">
                <v-btn variant="text" icon="mdi-cube-scan" size="small" :title="$t('tools.tabs.threeD')" @click="openBlueprint(router, bp.id, 'threeD')"/>
                <v-btn variant="text" icon="mdi-pencil-outline" size="small" :title="$t('tools.title')" @click="openBlueprint(router, bp.id, 'schematic')"/>
                <v-btn variant="text" icon="mdi-tray-arrow-up" size="small" :title="$t('localData.export')" @click="copySchematic(bp.id, bp.sub_type, bp.version, bp.schematic_type, bp.name)"/>
                <v-btn variant="text" icon="mdi-delete-outline" size="small" :title="$t('localData.confirmDelete')" @click="openDeleteDialog(bp)"/>
              </div>
            </article>
          </template>
        </v-virtual-scroll>
        <div v-else-if="!isLoading && !loadFailed" class="empty-library"><v-icon icon="mdi-folder-search-outline" size="44"/>{{ $t(filters.keyword || filterType > 0 || currentClassification || filterGameVersion ? 'desktop.noResults' : 'desktop.emptyLibrary') }}</div>
        <v-btn v-if="loadFailed" variant="tonal" class="ma-2" @click="reload">{{ $t('desktop.retry') }}</v-btn>
      </section>
    </div>

    <div class="list-toolbar">
      <span class="text-caption text-medium-emphasis">
        {{ $t('localData.toolbar.total', { count: total }) }}
      </span>
      <v-spacer />
      <span class="text-caption text-medium-emphasis">{{ $t('localData.toolbar.perPage') }}</span>
      <v-select
          v-model="pageSize"
          :items="[20, 50, 100]"
          density="compact"
          variant="outlined"
          hide-details
          class="toolbar-select toolbar-select--narrow"
      ></v-select>
      <v-divider vertical inset class="mx-1 toolbar-divider" />
      <v-btn
          icon="mdi-chevron-left"
          size="small"
          variant="text"
          :disabled="currentPage <= 1 || isLoading"
          @click="gotoPage(currentPage - 1)"
      />
      <span class="page-indicator text-caption text-medium-emphasis">
        {{ currentPage }} / {{ totalPages }}
      </span>
      <v-btn
          icon="mdi-chevron-right"
          size="small"
          variant="text"
          :disabled="currentPage >= totalPages || isLoading"
          @click="gotoPage(currentPage + 1)"
      />
      <v-divider vertical inset class="mx-1 toolbar-divider" />
      <v-text-field
          v-model="jumpPageInput"
          type="number"
          min="1"
          :max="totalPages"
          density="compact"
          variant="outlined"
          hide-details
          class="toolbar-jump"
          :placeholder="$t('localData.toolbar.jumpTo')"
          @keyup.enter="gotoPage()"
      ></v-text-field>
      <v-btn density="compact" variant="outlined" @click="gotoPage()">
        {{ $t('localData.toolbar.go') }}
      </v-btn>
    </div>

  </div>
  <v-dialog v-model="showCreateTagDialog" max-width="440" :persistent="categoryBusy">
    <v-card>
      <v-card-title>{{ $t('localData.createNewCategory') }}</v-card-title>
      <v-card-text class="pt-3 pb-2">
        <v-text-field v-model="newTagName" :label="$t('localData.tagName')" :disabled="categoryBusy" clearable hide-details autofocus
                      @keydown.enter="!$event.isComposing && createTag()" />
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn :disabled="categoryBusy" @click="showCreateTagDialog = false">{{ $t('localData.cancel') }}</v-btn>
        <v-btn color="primary" variant="flat" :loading="categoryBusy" :disabled="!normalizedTag" @click="createTag">{{ $t('localData.create') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog v-model="showDeleteDialog" max-width="470" :persistent="deletingOne">
    <v-card>
      <v-card-title>{{ $t('localData.confirmDelete') }}</v-card-title>
      <v-card-text class="delete-content">
        {{ $t('localData.confirmDeleteBlueprint') }} <strong>{{ selectedBpName }}</strong> (#{{ selectedBpId }})
        <p>{{ $t('localData.thisActionCannotBeUndone') }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn :disabled="deletingOne" @click="showDeleteDialog = false">{{ $t('localData.cancel') }}</v-btn>
        <v-btn variant="flat" color="error" :loading="deletingOne" @click="confirmDelete">{{ $t('localData.confirmDelete') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog v-model="showDeleteDialog2" max-width="470" :persistent="categoryBusy">
    <v-card>
      <v-card-title>{{ $t('localData.confirmDelete') }}</v-card-title>
      <v-card-text class="delete-content">
        {{ $t('localData.confirmDeleteCategory') }} <strong>{{ currentClassification }}</strong>
        <p>{{ $t('localData.thisActionCannotBeUndone') }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn :disabled="categoryBusy" @click="showDeleteDialog2 = false">{{ $t('localData.cancel') }}</v-btn>
        <v-btn variant="flat" color="error" :loading="categoryBusy" @click="confirmDeleteClassification">{{ $t('localData.confirmDelete') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  <v-dialog v-model="showBatchDeleteDialog" max-width="470" :persistent="deletingSelected">
    <v-card>
      <v-card-title>{{ $t('localData.confirmDelete') }}</v-card-title>
      <v-card-text class="delete-content">
        {{ $t('localData.confirmBatchDeleteBlueprints', { count: selectedIds.length }) }}
        <p>{{ $t('localData.thisActionCannotBeUndone') }}</p>
      </v-card-text>
      <v-card-actions>
        <v-spacer/>
        <v-btn :disabled="deletingSelected" @click="showBatchDeleteDialog = false">{{ $t('localData.cancel') }}</v-btn>
        <v-btn color="error" variant="flat" :loading="deletingSelected" @click="confirmBatchDelete">{{ $t('localData.batchDelete') }}</v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
  </div>
</template>

<style scoped>
.delete-content { overflow-wrap: anywhere; }
.delete-content p { color: var(--ui-muted); margin-top: 8px; }
.library-filters, .bulk-actions {
  display: grid; align-items: center; gap: 12px;
  padding: 15px var(--ui-gap) 13px; border-bottom: 1px solid var(--ui-line);
  grid-template-columns: minmax(176px, 1fr) repeat(3, clamp(132px, 14vw, 214px)) auto;
}
.library-filters > * { min-width: 0; }
.bulk-actions { display: flex; flex-wrap: wrap; padding-block: 8px; background: var(--ui-soft); }
.empty-library { display: grid; place-content: center; justify-items: center; height: 100%; color: var(--ui-muted); gap: 10px; }
.schematics-page {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.list-toolbar {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px var(--ui-gap);
  border-top: 1px solid var(--ui-line);
  color: var(--ui-muted);
}

.page-indicator {
  min-width: 56px;
  text-align: center;
  font-variant-numeric: tabular-nums;
}

.toolbar-divider {
  align-self: stretch;
  margin: 2px 0;
}

.toolbar-select {
  max-width: 168px;
  flex: 0 1 auto;
}

.toolbar-select--narrow {
  max-width: 86px;
}

.toolbar-jump { max-width: 84px; }
.list-toolbar :deep(.v-field) { --v-input-control-height: 34px; --v-field-padding-top: 0px; --v-field-padding-bottom: 0px; }
.list-toolbar :deep(.v-field__input) { min-height: 34px; padding-block: 4px; }
.list-toolbar .text-caption { font-size: .84rem !important; letter-spacing: normal !important; }

.mc-blueprint-list {
  --v-list-item-padding: 12px;

  height: 100%;
  overflow-y: auto;
  contain: layout paint;
  overscroll-behavior: contain;
}
.library-split {
  display: grid; flex: 1; min-height: 0;
  grid-template-columns: clamp(156px, 13vw, 184px) minmax(0, 1fr);
  transition: grid-template-columns var(--motion-page) var(--ease-standard);
  overflow: hidden;
}
.library-split.expanded { grid-template-columns: clamp(210px, 19vw, 284px) minmax(0, 1fr); }
.schematics-drawer, .library-results { position: relative; min-height: 0; min-width: 0; }
.schematics-drawer { display: flex; flex-direction: column; border-inline-end: 1px solid var(--ui-line); background: var(--ui-canvas); }
.drawer-toggle, .category-add { display: flex; align-items: center; font-size: .875rem; color: var(--ui-muted); }
.drawer-toggle { min-height: 46px; justify-content: space-between; padding: 4px 9px 0 20px; }
.category-add { padding: 11px; justify-content: center; gap: 7px; border-top: 1px solid var(--ui-line); }
.category-add:hover { color: var(--ui-accent); background: var(--ui-soft); }
.schematics-drawer .nav-list { display: flex; flex: 1; flex-direction: column; min-height: 0; overflow: hidden; padding: 0 8px; background: transparent !important; }
.nav-list > .nav-item, .nav-list > .v-divider { flex: none; }
.category-viewport { flex: 1 1 0; min-height: 0; overscroll-behavior: contain; }
.nav-list .nav-item { height: 40px; min-height: 40px; margin: 0; border-radius: 8px; padding-inline: 11px; }
.nav-item[draggable="true"] { cursor: grab; }
.nav-item[draggable="true"]:active { cursor: grabbing; }
.nav-item.active-item { color: var(--ui-accent); background: var(--ui-tint); }
.category-count { font-size: .81rem; color: var(--ui-muted); margin-inline: 6px 2px; font-variant-numeric: tabular-nums; animation: reveal-count var(--motion-page) var(--ease-standard); }
@keyframes reveal-count { from { opacity: 0; transform: translateX(-5px); } }
.category-line { display: flex; align-items: center; gap: 8px; font-size: .88rem !important; font-weight: 500; }
.category-line .v-icon { flex: none; opacity: .85; }
.blueprint-item {
  display: flex;
  gap: 10px;
  align-items: center;
  height: 70px;
  padding: 0 var(--ui-stack) 0 var(--ui-gap);
  border-bottom: 1px solid var(--ui-rule);
  transition: background-color var(--motion-fast) var(--ease-standard);
}
.blueprint-item:hover { background: var(--ui-soft); }
.blueprint-open, .bp-actions, .bp-heading { display: flex; align-items: center; gap: 10px; }
.blueprint-open { flex: 1; min-width: 0; gap: 14px; text-align: start; padding: 10px 0; }
.bp-info { display: grid; min-width: 0; gap: 4px; grid-template-columns: minmax(0,1fr); flex: 1; }
.bp-heading, .bp-heading strong { min-width: 0; font-weight: 580; }
.bp-tags { max-width: 40%; padding-inline: 6px; border-radius: 5px; background: var(--ui-tint); }
.bp-id, .bp-meta, .bp-tags, time { font-size: .84rem; color: var(--ui-muted); font-variant-numeric: tabular-nums; }
.bp-tags, .blueprint-open:hover strong { color: var(--ui-accent); }
time { margin-left: auto; white-space: nowrap; }
.bp-actions { gap: 2px; color: var(--ui-muted); }
.bp-actions .v-btn { border-radius: 8px; width: 32px; height: 32px; }
.bp-actions .v-btn :deep(.v-icon) { font-size: 18px; }
.bp-actions .v-btn:hover { color: var(--ui-accent); }
.bp-actions .v-btn:last-child:hover { color: rgb(var(--v-theme-error)); }
.blueprint-item :deep(.v-selection-control) { flex: none; }
.blueprint-item.drag-over {
  /* outline instead of border: same highlight without shifting item layout */
  outline: 2px dashed rgb(var(--v-theme-primary));
  outline-offset: -2px;
  box-shadow: 0 0 10px rgba(var(--v-theme-primary), 0.35);
  transition: outline-color var(--motion-fast) var(--ease-standard), box-shadow var(--motion-fast) var(--ease-standard);
}

.blueprint-item.selected-item {
  background-color: rgba(var(--v-theme-primary), 0.08); /* 选中高亮 */
  /* inset bar: keeps the 4px accent without shifting item content */
  box-shadow: inset 4px 0 0 rgb(var(--v-theme-primary));
}
.cursor-grab {
  cursor: grab;
}
.cursor-grab:active {
  cursor: grabbing;
}
@media (max-width: 1100px) { time { display: none; } }
@media (max-width: 940px) {
  .library-filters { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding: 10px; }
  .library-filters > :first-child { grid-column: 1 / span 2; }
  .library-filters > :last-child { grid-area: 1 / 3; }
  .list-toolbar { gap: 3px; }
  .blueprint-item { padding-inline: 8px; }
}
@media (max-width: 740px) {
  .list-toolbar { flex-wrap: wrap; }
  .list-toolbar :is(.toolbar-jump, .toolbar-divider), .list-toolbar > :last-child { display: none; }
  .blueprint-item { display: grid; gap: 0; }
  .blueprint-open { gap: 6px; }
  .bp-actions { justify-content: flex-end; }
}

</style>
