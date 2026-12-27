<script setup lang="ts">
import {defineAsyncComponent, ref, watch} from 'vue'
import {useRoute} from 'vue-router'
import {useI18n} from 'vue-i18n'
import {selectedSite} from '../modules/web_schematic/web_data'
import BlueprintImporter from '../units/schematics/BlueprintImporter.vue'
import MCS from '../static/img/fav512.png'
import CMS from '../static/img/CMS.png'

const LocalData = defineAsyncComponent(() => import('../units/schematics/localData.vue'))
const WebData = defineAsyncComponent(() => import('../units/schematics/webData.vue'))
const {t} = useI18n()
const route = useRoute()
const active = ref<'local' | 'web'>('local')
watch(() => route.fullPath, () => {
  if (route.name !== 'schematic') return
  if (route.query.source === 'web') {
    selectedSite.value = 'MCS'
    active.value = 'web'
  } else if (route.query.source === 'local') active.value = 'local'
}, {immediate: true})
const sites = [
  {title: 'MCS', value: 'MCS', image: MCS, host: 'mcschematic.top'},
  {title: 'CMS', value: 'CMS', image: CMS, host: 'creativemechanicserver.com'},
]
</script>

<template>
  <div class="page-view library-view">
    <BlueprintImporter v-slot="{pick, pickFolder, busy}" class="workspace-sheet library-panel" @imported="active = 'local'">
      <header class="workspace-header">
        <h1>{{ t('desktop.library') }}</h1>
        <v-tabs v-model="active" class="library-tabs" density="compact" hide-slider>
          <v-tab value="local" prepend-icon="mdi-folder-outline">{{ t('schematics.local') }}</v-tab>
          <v-tab value="web" prepend-icon="mdi-earth">{{ t('schematics.web') }}</v-tab>
        </v-tabs>
        <v-select v-if="active === 'web'" v-model="selectedSite" :items="sites" :aria-label="t('schematics.source')"
                  density="compact" variant="outlined" class="site-select" hide-details>
          <template #selection="{item}"><img width="22" height="22" :src="item.raw.image" alt="" class="mr-2"/>{{ item.title }}</template>
          <template #item="{item, props}"><v-list-item v-bind="props" :subtitle="item.raw.host" :prepend-avatar="item.raw.image"/></template>
        </v-select>
        <div class="workspace-actions ml-auto">
          <v-btn variant="outlined" prepend-icon="mdi-folder-plus-outline" :disabled="busy" @click="pickFolder">{{ t('desktop.importFolder') }}</v-btn>
          <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" :loading="busy" @click="pick">{{ t('desktop.importBlueprint') }}</v-btn>
        </div>
      </header>
      <div class="library-body">
        <Suspense>
          <KeepAlive>
            <LocalData v-if="active === 'local'"/>
            <WebData v-else/>
          </KeepAlive>
          <template #fallback><v-progress-linear indeterminate color="primary"/></template>
        </Suspense>
      </div>
    </BlueprintImporter>
  </div>
</template>

<style scoped>
.library-view { height: 100%; display: flex; flex-direction: column; }
.library-panel { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; }
.library-body { flex: 1; min-height: 0; position: relative; }
.workspace-header { flex: none; justify-content: start; border-bottom: 1px solid var(--ui-line); }
.library-tabs { flex: 0 0 auto; background: var(--ui-soft); padding: 3px; height: auto; border-radius: 9px; margin-inline-start: 8px; }
.library-tabs .v-tab { border-radius: 7px !important; color: var(--ui-muted); height: 31px !important; font-size: .86rem; }
.library-tabs .v-tab--selected { background: rgb(var(--v-theme-surface)); color: var(--ui-accent); box-shadow: 0 1px 4px #14251a1a; }
.site-select { flex: 0 0 116px; }
.site-select :deep(.v-field) { --v-input-control-height: 36px; }
@media (max-width: 1220px) { .workspace-header { column-gap: 10px; } .library-tabs .v-tab { padding-inline: 10px; } }
@media (max-width: 900px) { .library-tabs { order: 3; } .site-select { order: 4; } }
</style>
