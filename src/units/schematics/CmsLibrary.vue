<script setup lang="ts">
import {onBeforeUnmount, onMounted, reactive, ref, shallowRef, watch} from 'vue';
import {performSearch} from '../../modules/web_schematic/get_cms';
import type {CMSchematicData, SearchParams} from '../../modules/web_schematic/get_cms';
import {openLink} from '../../modules/others';
import {safeMcsImageUrl} from '../../modules/web_schematic/mcs_api_contract';
import {useI18n} from 'vue-i18n';

const {t: $t} = useI18n();

const filters = reactive<Omit<SearchParams, 'page'>>({filter: '', sort: 'time', order: 'down'});
const items = shallowRef<CMSchematicData[]>([]);
const loading = ref(false);
const hasMore = ref(true);
const error = ref('');
let page = 0;
let generation = 0;
let timer: ReturnType<typeof setTimeout>;
let replaceNextPage = true;

async function loadMore() {
  if (loading.value || !hasMore.value) return;
  const request = generation;
  loading.value = true;
  error.value = '';
  try {
    const result = await performSearch({...filters, filter: filters.filter || '', page}, {parseHTML: true});
    if (request !== generation) return;
    if (!result.success || !Array.isArray(result.data)) throw new Error(result.error || $t('desktop.webInvalid'));
    const existing = replaceNextPage ? [] : items.value;
    items.value = [...new Map([...existing, ...result.data].map(item => [item.id, item])).values()];
    replaceNextPage = false;
    page++;
    hasMore.value = result.data.length === 20;
  } catch (cause) { if (request === generation) error.value = String(cause); }
  finally { if (request === generation) loading.value = false; }
}

function reload() {
  generation++; page = 0; loading.value = false; hasMore.value = true; replaceNextPage = true;
  clearTimeout(timer);
  timer = setTimeout(() => void loadMore(), 300);
}
watch(filters, reload);
onMounted(() => void loadMore());
onBeforeUnmount(() => { generation++; clearTimeout(timer); });
</script>

<template>
  <section class="cms-library" :aria-label="$t('desktop.cmsLabel')">
    <div class="cms-filters">
      <v-text-field v-model="filters.filter" :label="$t('desktop.webQuery')" prepend-inner-icon="mdi-magnify" clearable density="compact" variant="outlined" hide-details />
      <v-select v-model="filters.sort" :label="$t('desktop.webSort')" :items="[{title: $t('desktop.cmsDate'), value: 'time'}, {title: $t('desktop.cmsYield'), value: 'speed'}, {title: $t('desktop.cmsDownloads'), value: 'download'}]" density="compact" variant="outlined" hide-details />
      <v-select v-model="filters.order" :label="$t('desktop.cmsOrder')" :items="[{title: $t('desktop.cmsDesc'), value: 'down'}, {title: $t('desktop.cmsAsc'), value: 'up'}]" density="compact" variant="outlined" hide-details />
    </div>
    <v-progress-linear :active="loading" :indeterminate="loading" height="2" color="info" />
    <v-alert v-if="error" type="error" variant="tonal" density="compact" class="ma-3">{{ error }} <v-btn variant="text" size="small" @click="loadMore">{{ $t('desktop.retry') }}</v-btn></v-alert>
    <v-virtual-scroll :items="items" :item-height="152" class="cms-list">
      <template #default="{ item }">
        <article class="cms-row" :key="item.id">
          <img :src="safeMcsImageUrl(item.img)" :alt="item.name" loading="lazy" decoding="async" class="cms-cover">
          <div class="cms-info">
            <h3 class="text-subtitle-1 font-weight-medium text-truncate">{{ item.name }}</h3>
            <p class="text-body-2 text-medium-emphasis text-truncate">{{ item.desc }}</p>
            <div class="text-caption text-medium-emphasis mt-2">{{ item.author }} · {{ item.type }} · {{ item.size }}</div>
            <div class="ui-muted">{{ item.time }} · {{ $t('desktop.cmsDownloads') }} {{ item.download }} · {{ $t('desktop.cmsStress') }} {{ item.stress }}</div>
          </div>
          <div class="d-flex flex-column ga-2">
            <v-btn variant="tonal" color="primary" append-icon="mdi-open-in-new" @click="openLink('https://www.creativemechanicserver.com/detail/' + item.id + '/')">{{ $t('desktop.webOpen') }}</v-btn>
          </div>
        </article>
      </template>
    </v-virtual-scroll>
    <div class="text-center pa-2"><v-btn v-if="hasMore" variant="text" size="small" :loading="loading" @click="loadMore">{{ $t('desktop.webNext') }}</v-btn><span v-else class="text-caption text-medium-emphasis">{{ $t('desktop.webDone') }}</span></div>
  </section>
</template>

<style scoped>
.cms-library { height: 100%; min-height: 0; display: flex; flex-direction: column; }
.cms-filters { display: grid; grid-template-columns: minmax(0,1fr) repeat(2, min(20%, 214px)); gap: 12px; padding: 14px var(--ui-gap); border-bottom: 1px solid var(--ui-line); }
.cms-list { flex: 1 1 0; min-height: 160px; }
.cms-row { height: 152px; box-sizing: border-box; padding: 12px 16px; display: flex; align-items: center; gap: 16px; border-bottom: 1px solid rgba(var(--v-theme-on-surface), .07); }
.cms-cover { width: 165px; height: 114px; object-fit: cover; border-radius: 10px; background: var(--ui-canvas); }
.cms-row { padding-inline: var(--ui-gap); }
.cms-info { flex: 1; min-width: 0; }
</style>
