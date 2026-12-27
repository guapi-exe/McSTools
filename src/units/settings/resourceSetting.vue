<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {invoke} from '@tauri-apps/api/core';
import {changePacks, localPacks, parseModAssets, type ModSummary} from '../../modules/3DBLOCKS/resources/modAssets';
import {invalidateBlockResources} from '../../modules/3DBLOCKS/resources/ResourceStore';
import { useI18n } from 'vue-i18n';
import {
  resourceList,
  remoteUnavailable,
  isLoadingResources,
  loadResourceList,
  downloadResource,
  deleteResource,
  getResourceDisplayName,
  getResourceDescription,
  getResourceVersion,
  getResourceAuthors,
  getResourceBlockCount,
  getResourceItemCount,
  getResourceIconUrl,
  getRemoteIconUrl,
  ResourceItem,
  ResourceStatus
} from '../../modules/resource_manager';
import { toast } from '../../modules/others';

const { t: $t } = useI18n()

const iconUrls = ref<Record<string, string>>({});
const showDeleteDialog = ref(false);
const deleteTargetKey = ref('');
const deleteTargetName = ref('');
const isDeleting = ref(false);
const query = ref('')
const modFile = ref<HTMLInputElement>()
const importing = ref(false)
const savedPacks = ref<ModSummary[]>([])
const deleteLocal = ref(false)
const matches = (title: string) => title.toLowerCase().includes(query.value.trim().toLowerCase())
const remoteRows = computed(() => resourceList.value.filter(row=>matches(`${row.key} ${getResourceDisplayName(row)}`)))
const localRows = computed(() => savedPacks.value.filter(p=>matches(`${p.namespace} ${p.source}`)))

async function importMod() {
  const file = modFile.value?.files?.[0]
  if (!file || importing.value) return
  modFile.value!.value = ''
  if (!/\.(jar|zip)$/i.test(file.name) || file.size > 128 * 1024 * 1024) {
    toast.warning($t('desktop.modLimit')); return
  }
  importing.value = true
  try {
    const raw = await invoke<ArrayBuffer>('read_mod_assets', new Uint8Array(await file.arrayBuffer()))
    const packs = parseModAssets(file.name, raw)
    const conflict = packs.find(p => savedPacks.value.some(row => row.namespace === p.namespace) ||
      resourceList.value.some(row => row.key === p.namespace && (row.local || row.status === 'downloading')))
    if (conflict) {toast.warning($t('desktop.modConflict',{name:conflict.namespace}));return}
    const {buildStaticResource} = await import('../../modules/3DBLOCKS/resources/loadResource')
    for (const pack of packs) await buildStaticResource(pack)
    await changePacks(packs)
    await invalidateBlockResources()
    savedPacks.value = await localPacks()
    query.value = ''
    toast.success($t('desktop.modAdded',{name:packs.map(p=>p.namespace).join(', ')}))
  } catch (error) {toast.error($t('desktop.modError',{error:String(error)}))}
  finally {importing.value = false}
}

const getStatusColor = (status: ResourceStatus) => {
  switch (status) {
    case 'installed': return 'success';
    case 'not-installed': return 'grey';
    case 'update-available': return 'warning';
    case 'downloading': return 'info';
    default: return 'grey';
  }
};

const getStatusText = (status: ResourceStatus) => {
  switch (status) {
    case 'installed': return $t('settings.resourceSetting.status.installed');
    case 'not-installed': return $t('settings.resourceSetting.status.notInstalled');
    case 'update-available': return $t('settings.resourceSetting.status.updateAvailable');
    case 'downloading': return $t('settings.resourceSetting.status.downloading');
    default: return $t('settings.resourceSetting.status.unknown');
  }
};

const getStatusIcon = (status: ResourceStatus) => {
  switch (status) {
    case 'installed': return 'mdi-check-circle';
    case 'not-installed': return 'mdi-download';
    case 'update-available': return 'mdi-update';
    case 'downloading': return 'mdi-loading';
    default: return 'mdi-help-circle';
  }
};

const loadIcons = async () => {
  for (const item of resourceList.value) {
    if (item.status === 'installed' || item.status === 'update-available') {
      const url = await getResourceIconUrl(item.key);
      if (url) {
        iconUrls.value[item.key] = url;
      }
    } else {
      iconUrls.value[item.key] = getRemoteIconUrl(item.key);
    }
  }
};

const handleDownload = async (item: ResourceItem) => {
  if (item.status === 'downloading') {
    toast.warning($t('settings.resourceSetting.toast.downloading'));
    return;
  }
  if (savedPacks.value.some(p=>p.namespace===item.key)) {
    toast.warning($t('desktop.modConflict',{name:item.key}));return
  }
  if (!await downloadResource(item.key)) return;
  await invalidateBlockResources();
  const url = await getResourceIconUrl(item.key);
  if (url) {
    iconUrls.value[item.key] = url;
  }
};

const handleRefresh = async () => {
  await loadResourceList();
  await loadIcons();
};

const handleIconError = (key: string) => {
  delete iconUrls.value[key];
};

const openDeleteDialog = (item: ResourceItem) => {
  deleteLocal.value = false
  deleteTargetKey.value = item.key;
  deleteTargetName.value = getResourceDisplayName(item);
  showDeleteDialog.value = true;
};

const confirmDelete = async () => {
  if (!deleteTargetKey.value) return;
  
  isDeleting.value = true;
  try {
    if (deleteLocal.value) {
      await changePacks(deleteTargetKey.value)
      savedPacks.value = await localPacks()
      await invalidateBlockResources()
      return
    }
    if (!await deleteResource(deleteTargetKey.value)) return;
    await invalidateBlockResources()
    // 清除图标缓存
    delete iconUrls.value[deleteTargetKey.value];
    await loadIcons();
  } finally {
    isDeleting.value = false;
    showDeleteDialog.value = false;
    deleteTargetKey.value = '';
    deleteTargetName.value = '';
  }
};

onMounted(() => {
  void localPacks().then(rows=>{savedPacks.value = rows}).catch(()=>{})
  void handleRefresh()
});
</script>

<template>
  <section class="resource-setting-card ui-reading">
    <div class="resource-tools">
      <v-text-field v-model="query" :placeholder="$t('desktop.searchPacks')" :aria-label="$t('desktop.searchPacks')" prepend-inner-icon="mdi-magnify" density="compact" variant="outlined" hide-details/>
      <v-chip v-if="remoteUnavailable" size="small" variant="tonal">{{ $t('desktop.localOnly') }}</v-chip>
      <input ref="modFile" type="file" accept=".jar,.zip" hidden @change="importMod"/>
      <v-spacer/>
      <v-btn variant="outlined" prepend-icon="mdi-refresh" @click="handleRefresh" :loading="isLoadingResources">{{ $t('settings.resourceSetting.refresh') }}</v-btn>
      <v-btn variant="flat" color="primary" prepend-icon="mdi-package-up" :loading="importing" :disabled="isDeleting" @click="modFile?.click()">{{ $t('desktop.importMod') }}</v-btn>
    </div>
    <div class="resource-list-container">
      <v-progress-linear
        v-if="isLoadingResources"
        indeterminate
        color="primary"
        class="mb-2"
      ></v-progress-linear>
      
      <v-list class="resource-list" density="compact">
        <v-list-item v-for="pack in localRows" :key="'local:'+pack.namespace" class="resource-item mb-2" rounded="lg" prepend-icon="mdi-package-variant" :title="pack.namespace" :subtitle="pack.source">
          <template #append>
            <v-chip size="small" color="primary" class="mr-2">{{ $t('desktop.localMod') }} · {{ pack.count }}</v-chip>
            <v-btn size="small" variant="text" color="error" icon="mdi-delete-outline" :aria-label="$t('settings.resourceSetting.delete')" @click="deleteLocal = true; deleteTargetKey = deleteTargetName = pack.namespace; showDeleteDialog = true"/>
          </template>
        </v-list-item>
        <v-list-item
          v-for="item in remoteRows"
          :key="item.key"
          class="resource-item mb-2"
          :class="{ 'downloading-item': item.status === 'downloading' }"
          rounded
        >
          <template #prepend>
            <v-avatar 
              :color="iconUrls[item.key] ? 'transparent' : 'primary'" 
              variant="tonal" 
              size="48"
              class="resource-icon"
            >
              <v-img
                v-if="iconUrls[item.key]"
                :src="iconUrls[item.key]"
                cover
                @error="handleIconError(item.key)"
              ></v-img>
              <span v-else class="text-h6 font-weight-bold">
                {{ item.key.charAt(0).toUpperCase() }}
              </span>
            </v-avatar>
          </template>
          
          <template #title>
            <div class="resource-title">
              <span class="ui-truncate" :title="getResourceDisplayName(item)">
                {{ getResourceDisplayName(item) }}
              </span>
              <v-chip
                :color="getStatusColor(item.status)"
                size="small"
                variant="tonal"
              >
                <v-icon 
                  start 
                  :icon="getStatusIcon(item.status)" 
                  size="12"
                  :class="{ 'animate-spin': item.status === 'downloading' }"
                ></v-icon>
                {{ getStatusText(item.status) }}
              </v-chip>
              <span v-if="getResourceVersion(item)" class="resource-version ui-truncate ui-muted" :title="getResourceVersion(item)">
                <template v-if="item.status === 'update-available' && item.local?.version">v{{ item.local.version }} → </template>
                v{{ getResourceVersion(item) }}
              </span>
            </div>
          </template>
          
          <template #subtitle>
            <p v-if="getResourceDescription(item) && getResourceDescription(item) !== getResourceDisplayName(item)" class="resource-description ui-truncate" :title="getResourceDescription(item)">{{ getResourceDescription(item) }}</p>
            <div class="resource-meta">
              <span>{{ $t('settings.resourceSetting.blocks') }}: {{ getResourceBlockCount(item) }}</span>
              <span>{{ $t('settings.resourceSetting.items') }}: {{ getResourceItemCount(item) }}</span>
              <span v-if="getResourceAuthors(item).length">{{ getResourceAuthors(item).join(', ') }}</span>
              <span>{{ item.key }}</span>
            </div>
          </template>
          <template #append>
            <div class="d-flex align-center ga-2">
              <v-progress-circular
                v-if="item.status === 'downloading'"
                :model-value="item.downloadProgress || 0"
                :size="36"
                :width="3"
                color="info"
              >
                <span class="text-caption">{{ item.downloadProgress }}%</span>
              </v-progress-circular>
              
              <v-btn
                v-else-if="item.status === 'not-installed'"
                variant="tonal"
                color="success"
                size="small"
                @click="handleDownload(item)"
              >
                <v-icon icon="mdi-download"></v-icon>
                {{ $t('settings.resourceSetting.download') }}
              </v-btn>
              
              <template v-else-if="item.status === 'update-available'">
                <v-btn
                  variant="tonal"
                  color="warning"
                  size="small"
                  @click="handleDownload(item)"
                >
                  <v-icon icon="mdi-update"></v-icon>
                  {{ $t('settings.resourceSetting.update') }}
                </v-btn>
                <v-btn
                  v-if="item.key !== 'minecraft'"
                  :aria-label="`${$t('settings.resourceSetting.delete')} ${getResourceDisplayName(item)}`"
                  variant="tonal"
                  color="error"
                  size="small"
                  @click="openDeleteDialog(item)"
                >
                  <v-icon icon="mdi-delete"></v-icon>
                </v-btn>
              </template>
              
              <template v-else-if="item.status === 'installed' && item.key !== 'minecraft'">
                <v-btn
                  variant="tonal"
                  color="error"
                  size="small"
                  @click="openDeleteDialog(item)"
                >
                  <v-icon icon="mdi-delete"></v-icon>
                  {{ $t('settings.resourceSetting.delete') }}
                </v-btn>
              </template>
            </div>
          </template>
        </v-list-item>
        
        <div v-if="!remoteRows.length && !localRows.length && !isLoadingResources" class="ui-empty">
          <v-icon icon="mdi-package-variant-closed" size="42"/>
          <p>{{ $t('settings.resourceSetting.noResources') }}</p>
        </div>
      </v-list>
    </div>
  </section>
  <!-- 删除确认对话框 -->
  <v-dialog v-model="showDeleteDialog" max-width="450" persistent>
    <v-card>
      <v-card-title class="d-flex align-center ga-2">
        <v-icon color="error" icon="mdi-alert-circle"></v-icon>
        {{ $t('settings.resourceSetting.deleteDialog.title') }}
      </v-card-title>
      
      <v-card-text>
        {{ $t('settings.resourceSetting.deleteDialog.message', { name: deleteTargetName }) }}
        <br>
        <span class="text-caption text-grey">{{ $t('settings.resourceSetting.deleteDialog.hint') }}</span>
      </v-card-text>
      
      <v-card-actions>
        <v-spacer></v-spacer>
        <v-btn
          variant="text"
          @click="showDeleteDialog = false"
          :disabled="isDeleting"
        >
          {{ $t('settings.resourceSetting.deleteDialog.cancel') }}
        </v-btn>
        <v-btn
          color="error"
          variant="tonal"
          @click="confirmDelete"
          :loading="isDeleting"
        >
          {{ $t('settings.resourceSetting.deleteDialog.confirm') }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.resource-setting-card { height: 100%; display: flex; flex-direction: column; padding-block: 18px 0; }
.resource-tools { display: flex; gap: 10px; align-items: center; flex-wrap: wrap; border-bottom: 1px solid var(--ui-line); padding-bottom: 16px; }
.resource-tools .v-text-field { flex: 1 1 180px; max-width: 340px; }
.resource-list-container { flex: 1; min-height: 0; overflow-y: auto; }
.resource-list { background: transparent; padding-block: 0; }
.resource-list .resource-item { transition: background-color var(--motion-fast); border-bottom: 1px solid var(--ui-line); border-radius: 0 !important; padding: 14px 10px; margin: 0 !important; }
.resource-title { display: flex; align-items: center; gap: 9px; font-size: 1rem; font-weight: 600; }
.resource-title .v-chip { flex: none; font-size: .8rem; }
.resource-title .resource-version { font-size: .85rem; font-weight: 450; max-width: 38%; flex-shrink: 0; }
.resource-title .text-grey { color: var(--ui-muted) !important; }
.resource-item:hover { background: var(--ui-soft); }
.resource-item :deep(.v-list-item-subtitle) { display: block; font-size: .86rem; color: var(--ui-muted); opacity: 1; }
.resource-description { margin-top: 3px; }
.resource-meta { display: flex; align-items: center; flex-wrap: wrap; gap: 4px 16px; margin-top: 5px; }
.resource-meta span { overflow-wrap: anywhere; }
.resource-item :deep(.v-list-item__append) { margin-left: 16px; }
.resource-item.downloading-item {
  border-color: rgba(var(--v-theme-info), 0.6);
  background: rgba(var(--v-theme-info), 0.08);
}

.resource-icon {
  border-radius: 8px;
  overflow: hidden;
}

.resource-icon :deep(.v-img) {
  image-rendering: pixelated;
}

.animate-spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>
