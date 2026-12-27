<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch} from 'vue';
import dayjs from 'dayjs';
import {useI18n} from 'vue-i18n';
import McsPreview from './McsPreview.vue';
import FormatIcon from './FormatIcon.vue';
import {blueprintFormats} from '../../modules/blueprint_formats';
import {fetchMcSchematics, fetchMcsCategories, fetchMcsVersion, fetchMcsVersions, importMcsVersion, mcsConnected, mcsErrorMessage, mcsSessionRevision, mcsConnectionDialog, mcsStatusLabel} from '../../modules/web_schematic/mcs_api';
import {useRoute} from 'vue-router';
import {blueprintWebUrl, formatLabel as siteFormat, mergeLibraryItems, sourceFormats} from '../../modules/web_schematic/mcs_api_contract';
import type {McsCategory, McsCollection, McsFilters, McsLibraryItem, McsVersion, McsVersionDetail} from '../../modules/web_schematic/mcs_api_contract';
import {openLink, toast} from '../../modules/others';
import {markLocalSchematicsDirty} from '../../modules/upload_schematic';
import {fetchUserData} from '../../modules/user_data';

const {t: $t, locale} = useI18n();
const formatLabel = (source?: string) => {
  const format = blueprintFormats.find(item => item.source === source);
  if (!format) return $t('desktop.unknown');
  return locale.value === 'zh' ? siteFormat(source) : `${format.title} · .${format.extension}`;
};
const compactFormat = (source?: string) => sourceFormats.find(entry => entry.value === source)?.extension ?? formatLabel(source);
const formatId = (source?: string) => blueprintFormats.find(f => f.source === source)?.id ?? 0;
const collection = ref<McsCollection>('public');
const route = useRoute();
const filters = reactive<McsFilters>({keyword: '', sort: 'latest', featured: false, category: '', format: '', gameVersion: ''});
const items = shallowRef<McsLibraryItem[]>([]);
const categories = shallowRef<McsCategory[]>([]);
const loading = ref(false);
const error = ref('');
const categoryError = ref(false);
const totalCount = ref<number>();
const hasMore = ref(true);
const expanded = ref(false);
const filterCount = computed(() => [filters.category, filters.format, filters.gameVersion,
  collection.value === 'public' && filters.featured, collection.value === 'public' && filters.sort !== 'latest'].filter(Boolean).length);
watch(() => route.fullPath, () => {
  if (route.name !== 'schematic' || route.query.source !== 'web') return;
  const {collection: target, q, format} = route.query;
  collection.value = target === 'mine' || target === 'favourites' ? target : 'public';
  filters.keyword = typeof q === 'string' ? q : '';
  filters.format = sourceFormats.find(item => item.value === format)?.value ?? '';
  filters.gameVersion = '';
  filters.category = '';
  filters.featured = false;
  expanded.value = !!filters.format;
}, {immediate: true});
const list = ref<any>();
const container = ref<HTMLElement>();
const gallery = ref(true);
const columns = ref(3);
const cardsPerRow = computed(() => gallery.value ? columns.value : 1);
const rows = computed(() => {
  const result: McsLibraryItem[][] = [];
  const size = cardsPerRow.value;
  for (let i = 0; i < items.value.length; i += size) result.push(items.value.slice(i, i + size));
  return result;
});
let resize: ResizeObserver | undefined;
watch([cardsPerRow, gallery], () => list.value?.scrollToIndex(0), {flush: 'post'});
const authenticated = computed(() => collection.value !== 'public');
const needsKey = computed(() => authenticated.value && !mcsConnected.value);
let cursor: string | undefined;
let page = 1;
let generation = 0;
let debounce: ReturnType<typeof setTimeout> | undefined;
let retryAt = 0;
let replaceNextPage = true;
let scheduled = false;

const sorts = computed(() => [
  {title: $t('desktop.webNewest'), value: 'latest'}, {title: $t('desktop.webOldest'), value: 'oldest'},
  {title: $t('desktop.webPopular'), value: 'popular'}, {title: $t('desktop.webLeast'), value: 'least_popular'},
]);
const anyFilter = computed(() => ({title: $t('desktop.webAny'), value: ''}));
const categoryOptions = computed(() => [anyFilter.value, ...categories.value.map(({name, slug}) => ({title: name, value: slug}))]);
const formatOptions = computed(() => [anyFilter.value, ...sourceFormats.map(({value}) => ({title: formatLabel(value), value}))]);
const gameVersions = computed(() => [
  anyFilter.value,
  {title: 'Bedrock', value: 'bedrock'}, {title: 'Java 1.7.10', value: 'java-1.7.10'},
  ...Array.from({length: 10}, (_, i) => ({title: `Java 1.${i + 12}`, value: `java-1.${i + 12}`})),
  {title: $t('desktop.unknown'), value: 'unknown'},
]);

function invalidate() {
  generation++;
  clearTimeout(debounce);
  loading.value = false;
  cursor = undefined;
  page = 1;
  hasMore.value = true;
  totalCount.value = undefined;
  error.value = '';
  replaceNextPage = true;
}

async function loadMore(reset = false) {
  if (needsKey.value || loading.value || (!reset && !hasMore.value)) return;
  clearTimeout(debounce);
  scheduled = false;
  reset = reset || replaceNextPage;
  if (Date.now() < retryAt) {
    error.value = $t('desktop.webRetryTime', {count: Math.ceil((retryAt - Date.now()) / 1000)});
    return;
  }
  const request = generation;
  const requestedCollection = collection.value;
  const previousCursor = cursor;
  loading.value = true;
  error.value = '';
  try {
    const result = await fetchMcSchematics(requestedCollection, {...filters}, reset ? undefined : cursor, reset ? 1 : page);
    if (request !== generation) return;
    items.value = reset ? result.items : mergeLibraryItems(items.value, result.items);
    replaceNextPage = false;
    totalCount.value = result.totalCount;
    cursor = result.nextCursor;
    hasMore.value = requestedCollection === 'mine'
      ? page < (result.totalPages ?? page)
      : !!cursor && cursor !== previousCursor;
    page++;
    if (reset) list.value?.scrollToIndex(0);
  } catch (cause) {
    if (request !== generation) return;
    error.value = mcsErrorMessage(cause);
    const retrySeconds = (cause as {retryAfterSeconds?: number})?.retryAfterSeconds;
    if (retrySeconds) retryAt = Date.now() + retrySeconds * 1000;
  } finally {
    if (request === generation) loading.value = false;
  }
}

function reload(delay = 0, clear = false) {
  invalidate();
  if (clear) items.value = [];
  scheduled = true;
  debounce = setTimeout(() => void loadMore(true), delay);
}

function onScroll(event: Event) {
  const element = event.target as HTMLElement;
  if (!scheduled && !error.value && element.scrollHeight - element.scrollTop - element.clientHeight < 360) void loadMore();
}

async function loadCategories() {
  categoryError.value = false;
  try { categories.value = await fetchMcsCategories(); }
  catch { categoryError.value = true; }
}

watch(() => filters.keyword, () => reload(300));
watch(() => [filters.sort, filters.featured, filters.category, filters.format, filters.gameVersion], () => reload());
watch(collection, () => { closeDetails(); reload(0, true); });
watch(mcsSessionRevision, () => { closeDetails(); reload(0, true); });

// A single app-level dialog owns the connection, including the home/sidebar.

const selected = shallowRef<McsLibraryItem>();
const detailDialog = ref(false);
const versions = shallowRef<McsVersion[]>([]);
const selectedVersion = ref<number>();
const detail = shallowRef<McsVersionDetail>();
const detailsLoading = ref(false);
const versionsLoading = ref(false);
const detailsError = ref('');
const versionsError = ref('');
const versionsCursor = ref<string>();
const importing = ref<string>();
let detailEpoch = 0;
let versionEpoch = 0;

function closeDetails() {
  detailEpoch++; versionEpoch++;
  detailDialog.value = false; selected.value = undefined; detail.value = undefined;
  versions.value = []; versionsCursor.value = undefined;
  detailsLoading.value = false; versionsLoading.value = false;
}

async function loadVersions() {
  if (!selected.value || versionsLoading.value) return;
  const request = versionEpoch;
  versionsLoading.value = true;
  versionsError.value = '';
  try {
    const result = await fetchMcsVersions(selected.value.id, authenticated.value, versionsCursor.value);
    if (request !== versionEpoch) return;
    if (!Array.isArray(result.items)) throw new Error($t('desktop.webInvalid'));
    versions.value = [...new Map([...versions.value, ...result.items].map(item => [item.number, item])).values()];
    versionsCursor.value = result.nextCursor || undefined;
  } catch (cause) { if (request === versionEpoch) versionsError.value = mcsErrorMessage(cause); }
  finally { if (request === versionEpoch) versionsLoading.value = false; }
}

async function loadDetail() {
  if (!selected.value || !selectedVersion.value) return;
  const request = ++detailEpoch;
  detail.value = undefined;
  detailsLoading.value = true;
  detailsError.value = '';
  try {
    const result = await fetchMcsVersion(selected.value.id, selectedVersion.value, authenticated.value);
    if (request === detailEpoch) detail.value = result;
  } catch (cause) { if (request === detailEpoch) detailsError.value = mcsErrorMessage(cause); }
  finally { if (request === detailEpoch) detailsLoading.value = false; }
}

function openDetails(item: McsLibraryItem) {
  closeDetails();
  selected.value = item;
  selectedVersion.value = item.version;
  versions.value = [{number: item.version, sourceFormat: item.sourceFormat!, createdAt: item.updatedAt}];
  detailDialog.value = true;
  void loadVersions();
  void loadDetail();
}

async function importSelected() {
  if (!selected.value || !selectedVersion.value || !detail.value || importing.value) return;
  const item = selected.value;
  importing.value = item.id;
  detailsError.value = '';
  try {
    const result = await importMcsVersion(item.id, selectedVersion.value, authenticated.value);
    markLocalSchematicsDirty();
    void fetchUserData();
    toast.success($t('desktop.webImported', {file: result.filename}));
    closeDetails();
  } catch (cause) { detailsError.value = mcsErrorMessage(cause); }
  finally { importing.value = undefined; }
}

const formatTime = (value: string) => dayjs(value).isValid() ? dayjs(value).format('YYYY/MM/DD HH:mm') : '—';
const fileSize = (bytes: number) => bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MiB` : `${(bytes / 1024).toFixed(1)} KiB`;
onMounted(() => {
  resize = new ResizeObserver(([entry]) => {
    const width = entry.contentRect.width;
    if (width > 0) columns.value = Math.max(1, Math.min(5, Math.floor(width / 280)));
  });
  if (container.value) resize.observe(container.value);
  void loadMore(true);
  void loadCategories();
});
onBeforeUnmount(() => { resize?.disconnect(); invalidate(); closeDetails(); });
</script>

<template>
  <section ref="container" class="mcs-library" :class="{gallery}" :aria-label="$t('desktop.webLibrary')">
    <div class="library-controls">
      <div class="site-tools">
        <v-btn-toggle v-model="collection" mandatory density="compact" :aria-label="$t('desktop.webScope')">
          <v-btn value="public" size="small">{{ $t('desktop.webPublic') }}</v-btn>
          <v-btn value="mine" size="small">{{ $t('desktop.myBlueprints') }}</v-btn>
          <v-btn value="favourites" size="small">{{ $t('desktop.favourites') }}</v-btn>
        </v-btn-toggle>
        <template v-if="collection !== 'favourites'">
          <v-text-field v-model="filters.keyword" :placeholder="$t('desktop.webQuery')" :aria-label="$t('desktop.webQuery')" prepend-inner-icon="mdi-magnify" hide-details clearable maxlength="120" />
          <v-btn :variant="expanded || filterCount ? 'tonal' : 'outlined'" :color="expanded || filterCount ? 'primary' : undefined" :aria-expanded="expanded" @click="expanded = !expanded" prepend-icon="mdi-filter-variant">{{ $t('desktop.webFilters') }}<span v-if="filterCount"> · {{ filterCount }}</span></v-btn>
        </template>
        <v-spacer v-else />
        <v-btn size="small" variant="text" icon="mdi-account-circle-outline" :title="mcsStatusLabel" :aria-label="mcsStatusLabel" @click="mcsConnectionDialog = true" />
        <v-btn variant="text" size="small" :icon="gallery ? 'mdi-view-list-outline' : 'mdi-view-grid-outline'" :title="gallery ? $t('desktop.webRows') : $t('desktop.webGrid')" :aria-label="gallery ? $t('desktop.webRows') : $t('desktop.webGrid')" @click="gallery = !gallery"/>
        <v-btn size="small" variant="text" icon="mdi-refresh" :aria-label="$t('desktop.webReload')" :disabled="loading || needsKey" @click="reload()" />
      </div>
      <v-expand-transition>
        <div v-if="expanded && collection !== 'favourites'" class="filter-grid mt-3">
          <v-select v-model="filters.category" :items="categoryOptions" :label="$t('desktop.categories')" density="compact" variant="outlined" hide-details />
          <v-select v-model="filters.format" :items="formatOptions" :label="$t('desktop.webFormat')" density="compact" variant="outlined" hide-details />
          <v-select v-model="filters.gameVersion" :items="gameVersions" :label="$t('desktop.webGame')" density="compact" variant="outlined" hide-details />
          <v-select v-model="filters.sort" :items="sorts" :disabled="collection !== 'public'" :label="$t('desktop.webSort')" density="compact" variant="outlined" hide-details />
          <v-checkbox v-if="collection === 'public'" v-model="filters.featured" :label="$t('desktop.webFeaturedOnly')" density="compact" hide-details />
          <v-btn v-if="categoryError" variant="text" color="warning" size="small" @click="loadCategories">{{ $t('desktop.webRetryCategories') }}</v-btn>
        </div>
      </v-expand-transition>
    </div>
    <v-progress-linear :indeterminate="loading" :active="loading" height="2" color="info" class="flex-grow-0" />
    <div v-if="needsKey" class="empty-library">
      <v-btn variant="tonal" color="primary" prepend-icon="mdi-account-circle-outline" @click="mcsConnectionDialog = true">{{ $t('desktop.webConnect') }}</v-btn>
    </div>
    <v-alert v-else-if="error" type="error" variant="tonal" class="ma-3" density="compact" role="alert">
      {{ error }}
      <template #append><v-btn size="small" variant="text" @click="loadMore(!items.length)">{{ $t('desktop.retry') }}</v-btn></template>
    </v-alert>
    <v-virtual-scroll v-if="!needsKey && items.length" ref="list" :key="`${gallery}-${cardsPerRow}`" :items="rows"
                      :item-height="gallery ? 292 : 132" class="blueprint-virtual-list" @scroll.passive="onScroll">
      <template #default="{ item: row }">
        <div class="result-row" :style="{gridTemplateColumns: `repeat(${cardsPerRow}, minmax(0, 1fr))`}">
          <article v-for="item in row" :key="item.id" class="blueprint-row" :data-blueprint-id="item.id">
            <button class="cover" :disabled="!item.available || !!importing" :aria-label="item.title" @click="openDetails(item)">
              <McsPreview :id="item.id" :version="item.version" :src="item.previewUrl" :authenticated="authenticated">
                <FormatIcon :type="formatId(item.sourceFormat)" :size="52" />
              </McsPreview>
              <span v-if="item.featured" class="featured"><v-icon icon="mdi-star" size="14"/> {{ $t('desktop.webFeatured') }}</span>
              <span v-if="item.visibility === 'private'" class="private"><v-icon icon="mdi-lock-outline" size="14"/> {{ $t('desktop.webPrivate') }}</span>
            </button>
            <div class="blueprint-info">
              <h3 class="ui-truncate" :title="item.title">{{ item.title }}</h3>
              <p v-if="!gallery && item.description" class="ui-truncate" :title="item.description">{{ item.description }}</p>
              <div class="item-meta">
                <span v-if="item.author" class="ui-truncate" :title="item.author"><v-icon size="15" icon="mdi-account-outline"/> {{ item.author }}</span>
                <span class="ui-truncate" :title="formatLabel(item.sourceFormat)">{{ gallery ? compactFormat(item.sourceFormat) : formatLabel(item.sourceFormat) }} · v{{ item.version || '?' }}</span>
                <span v-if="!gallery && item.category" class="ui-truncate">{{ item.category }}</span>
                <span v-if="item.downloads !== undefined"><v-icon size="15" icon="mdi-download-outline"/> {{ item.downloads }}</span>
              </div>
              <p v-if="!gallery">{{ formatTime(item.updatedAt) }}<template v-if="item.gameVersion && item.gameVersion !== 'unknown'"> · {{ item.gameVersion }}</template></p>
            </div>
            <div class="blueprint-actions">
              <v-btn size="small" variant="tonal" color="primary" :disabled="!item.available || !!importing" :loading="importing === item.id" @click="openDetails(item)">{{ $t('desktop.webBrowseVersions') }}</v-btn>
              <v-btn size="small" variant="text" append-icon="mdi-open-in-new" :disabled="!item.slug" @click="openLink(blueprintWebUrl(item))">{{ $t('desktop.webOpen') }}</v-btn>
            </div>
          </article>
        </div>
      </template>
    </v-virtual-scroll>
    <div v-else-if="!needsKey" class="empty-library text-medium-emphasis">
      <v-progress-circular v-if="loading" indeterminate color="info" size="28" />
      <span v-else-if="!error">{{ $t(collection === 'favourites' ? 'desktop.webEmptyFavs' : 'desktop.noResults') }}</span>
    </div>
    <footer v-if="!needsKey" class="d-flex align-center justify-space-between px-3 py-2 text-caption text-medium-emphasis">
      <span>{{ $t('desktop.webLoaded', {count: totalCount === undefined ? items.length : `${items.length} / ${totalCount}`}) }}</span>
      <v-btn v-if="hasMore" size="small" variant="text" :loading="loading" @click="loadMore()">{{ $t('desktop.webNext') }}</v-btn>
      <span v-else>{{ $t('desktop.webDone') }}</span>
    </footer>

    <v-dialog :model-value="detailDialog" max-width="584" scrollable :persistent="!!importing" @update:model-value="value => { if (!value) closeDetails(); }">
      <v-card :title="selected?.title || $t('desktop.webBrowseVersions')">
        <v-card-text class="pt-3 pb-3">
          <v-select v-model="selectedVersion" :items="versions" :item-title="version => `v${version.number} · ${formatLabel(version.sourceFormat)} · ${formatTime(version.createdAt)}`" item-value="number" :label="$t('desktop.webVersion')" variant="outlined" density="comfortable" :loading="versionsLoading" :disabled="!!importing" @update:model-value="loadDetail" />
          <v-alert v-if="versionsError" type="warning" variant="tonal" density="compact" class="mb-3">{{ versionsError }} <v-btn variant="text" size="small" @click="loadVersions">{{ $t('desktop.webRetryVersions') }}</v-btn></v-alert>
          <v-btn v-if="versionsCursor" size="small" variant="text" :loading="versionsLoading" @click="loadVersions">{{ $t('desktop.webLoadPrevious') }}</v-btn>
          <v-progress-linear v-if="detailsLoading" indeterminate color="info" class="mb-3" />
          <div v-if="detail" class="version-overview" aria-live="polite">
            <div class="version-file">
              <FormatIcon :type="formatId(detail.sourceFormat)" :size="44" />
              <div>
                <strong>{{ detail.originalFilename }}</strong>
                <div class="version-facts ui-muted">
                  <span>{{ fileSize(detail.originalSourceByteSize) }}</span>
                  <template v-if="detail.trustedAnalysis">
                    <span><v-icon icon="mdi-cube-scan" size="16"/> {{ detail.trustedAnalysis.dimensions.x }} × {{ detail.trustedAnalysis.dimensions.y }} × {{ detail.trustedAnalysis.dimensions.z }}</span>
                    <span>{{ $t('desktop.webCount', {count: detail.trustedAnalysis.visibleBlockCount.toLocaleString()}) }}</span>
                  </template>
                </div>
              </div>
            </div>
            <p v-if="detail.changelog" class="version-changelog">{{ detail.changelog }}</p>
          </div>
          <v-alert v-if="detailsError" type="error" variant="tonal" density="compact" class="mt-3">{{ detailsError }} <v-btn v-if="!detail" variant="text" size="small" @click="loadDetail">{{ $t('desktop.retry') }}</v-btn></v-alert>
        </v-card-text>
        <v-card-actions><v-spacer /><v-btn :disabled="!!importing" @click="closeDetails">{{ $t('desktop.cancel') }}</v-btn><v-btn color="primary" variant="flat" prepend-icon="mdi-download-outline" :loading="!!importing" :disabled="!detail || detailsLoading" @click="importSelected">{{ $t('desktop.webImport') }}</v-btn></v-card-actions>
      </v-card>
    </v-dialog>
  </section>
</template>

<style scoped>
.mcs-library { display: flex; flex-direction: column; height: 100%; min-height: 0; min-width: 0; }
.library-controls { flex-shrink: 0; padding: 14px var(--ui-gap); }
.site-tools { display: flex; align-items: center; gap: 9px; flex-wrap: wrap; }
.site-tools .v-input { flex: 1 0 180px; min-width: 0; margin-left: 8px; }
.site-tools .v-btn--icon { border-radius: 8px; color: var(--ui-muted); }
.site-tools .v-btn--icon + .v-btn--icon { margin-left: -6px; }
.version-overview { border-radius: 10px; background: var(--ui-soft); padding: 16px 18px; overflow-wrap: anywhere; }
.version-file, .version-facts { display: flex; align-items: center; gap: 14px; }
.version-file strong { font-weight: 600; }
.version-facts { margin-top: 3px; flex-wrap: wrap; gap: 4px 16px; font-size: .87rem; font-variant-numeric: tabular-nums; }
.mcs-library footer { padding-inline: var(--ui-gap) !important; border-top: 1px solid var(--ui-line); }
.filter-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)) auto; gap: 10px; align-items: center; }
.library-controls { border-bottom: 1px solid var(--ui-line); }
.blueprint-virtual-list { flex: 1 1 0; min-height: 0; overflow-anchor: none; }
.result-row { display: grid; padding: 0 var(--ui-gap); gap: var(--ui-stack); }
.blueprint-row { height: 132px; display: flex; align-items: center; gap: 16px; min-width: 0; padding: 12px 2px; border-bottom: 1px solid var(--ui-line); }
.blueprint-info { flex: 1; min-width: 0; }
.blueprint-info h3 { font-weight: 620; font-size: 1rem; }
.item-meta, .blueprint-info p { color: var(--ui-muted); font-size: .84rem; line-height: 1.65; margin-top: 3px; }
.item-meta { display: flex; align-items: center; gap: 10px; }
.item-meta > span:last-child { white-space: nowrap; margin-left: auto; }
.item-meta > span:not(:first-child) { flex-shrink: 0; max-width: 48%; }
.blueprint-actions { display: flex; flex-direction: column; gap: 6px; }
.cover { position: relative; overflow: hidden; border-radius: 8px; }
.cover :deep(.mcs-preview) { width: 150px; height: 100px; border-radius: 0; background-color: var(--ui-soft); }
.cover > :is(.featured, .private) { position: absolute; top: 8px; background: #15332ce0; color: white; font-size: .78rem; border-radius: 5px; padding: 2px 7px; }
.cover .featured { left: 8px; }
.cover .private { right: 8px; }
.gallery .result-row { padding-block: 14px 2px; }
.gallery .blueprint-row {
  flex-direction: column; align-items: stretch; gap: 10px;
  border: 1px solid var(--ui-line); border-radius: 12px; height: 276px;
  overflow: hidden; padding: 0 0 12px;
  transition: border-color var(--motion-fast) var(--ease-standard);
}
.gallery .blueprint-row:hover { border-color: var(--ui-accent); }
.gallery .cover { border-radius: 0; }
.gallery .cover :deep(.mcs-preview) { width: 100%; height: 152px; background: var(--ui-tint); color: var(--ui-accent); }
.gallery .cover :deep(img) { transition: transform var(--motion-page) var(--ease-standard); }
@media (prefers-reduced-motion: no-preference) { .gallery .cover:hover :deep(img) { transform: scale(1.025); } }
.gallery .blueprint-info, .gallery .blueprint-actions { padding-inline: 12px; }
.gallery .blueprint-actions { flex-direction: row; align-items: center; justify-content: space-between; }
.empty-library { display: flex; align-items: center; justify-content: center; gap: 12px; flex: 1; min-height: 50px; }
.version-changelog { white-space: pre-wrap; line-height: 1.65; border-top: 1px solid var(--ui-line); padding-top: 12px; margin-top: 14px; font-size: .92rem; }
@media (max-width: 950px) { .filter-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } .blueprint-row { gap: 10px; } }
@media (max-width: 650px) { .library-controls { max-height: 39%; overflow-y: auto; } .mcs-library:not(.gallery) .cover { display: none; } }
</style>
