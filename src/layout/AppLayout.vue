<template>
  <v-navigation-drawer
      class="fixed-sidebar"
      :class="{ compact }"
      :width="compact ? 66 : 208"
      permanent
      fixed
      floating
      :elevation="0"
      app
  >
    <div class="logo-container">
      <button type="button" class="brand" aria-label="MCS" @click="navigate('home')">
        <StudioMark />
        <span v-if="!compact">MCS</span>
      </button>
      <button v-if="!narrow" type="button" class="rail-toggle" :aria-expanded="!compact"
              :title="$t(compact ? 'desktop.expandMenu' : 'desktop.collapseMenu')" @click="collapsed = !collapsed">
        <v-icon :icon="compact ? 'mdi-chevron-double-right' : 'mdi-page-layout-sidebar-left'" size="18" />
      </button>
    </div>

    <nav ref="navList" class="nav-list" :aria-label="$t('desktop.workspace')">
      <div
          class="nav-indicator"
          :style="{ transform: `translateY(${indicatorOffset}px)`, opacity: indicatorVisible ? 1 : 0 }"
      ></div>
      <v-tooltip
          v-for="item in navItems"
          :key="item.value"
          :disabled="!compact"
          location="right"
          :open-delay="100"
          :transition="false"
      >
        <template v-slot:activator="{ props }">
          <button type="button"
              v-bind="props"
              :value="item.value"
              :aria-label="$t(item.title)"
              :aria-current="activeTab === item.value ? 'page' : undefined"
              :class="{ 'active-item': activeTab === item.value, 'secondary-start': item.value === 'individuation' }"
              class="nav-item"
              @pointerenter="schedulePreload(item.value, $event)"
              @pointerleave="cancelHoverPreload"
              @focus="preloadNavigation(item.value)"
              @click="navigate(item.value)"
          >
            <div class="icon-wrapper ">
              <v-icon :icon="item.icon" size="20"/>
              <span v-if="!compact" class="ui-truncate">{{ $t(item.title) }}</span>
            </div>
          </button>
        </template>
        <span class="tooltip-text">{{ $t(item.title) }}</span>
      </v-tooltip>
    </nav>
    <template v-slot:append>
      <div class="bottom-actions">
        <v-tooltip location="right" :text="mcsStatusLabel" :disabled="!compact">
          <template #activator="{props}">
            <button type="button" v-bind="props" :aria-label="mcsStatusLabel" class="rail-action station" @click="mcsConnectionDialog = true">
              <v-badge :color="mcsStatus === 'connected' ? 'success' : mcsSaved ? 'warning' : 'grey'" dot location="bottom end"><v-icon icon="mdi-account-outline" size="21" /></v-badge>
              <span v-if="!compact" class="ui-truncate">{{ mcsStatusLabel }}</span>
              <v-icon v-if="!compact" icon="mdi-chevron-right" class="ml-auto" size="16" />
            </button>
          </template>
        </v-tooltip>
        <v-tooltip location="right" :transition="false" :disabled="!compact">
          <template v-slot:activator="{ props }">
            <button type="button" v-bind="props" class="rail-action" :aria-label="$t('menu.settings')"
                    :aria-current="activeTab === 'setting' ? 'page' : undefined" @click="navigate('setting')">
              <v-icon icon="mdi-cog-outline" size="20" />
              <span v-if="!compact">{{ $t('menu.settings') }}</span>
            </button>
          </template>
          <span>{{ $t('menu.settings') }}</span>
        </v-tooltip>
      </div>
    </template>
  </v-navigation-drawer>

</template>

<script setup lang="ts">
import {computed, onMounted, onBeforeUnmount, ref, watch} from "vue";
import StudioMark from './StudioMark.vue'
import {activeTab, navItems} from '../modules/layout.ts'
import {useRouter} from "vue-router";
import {useDisplay} from 'vuetify'
import {preloadRoute} from "../../router/index.js";
import {mcsConnectionDialog, mcsSaved, mcsStatus, mcsStatusLabel} from '../modules/web_schematic/mcs_api';

const router = useRouter()
const {width} = useDisplay()
const narrow = computed(() => width.value < 1160)
const collapsed = ref(false)
const compact = computed(() => narrow.value || collapsed.value)
let pendingDestination: string | undefined
let navigationId = 0
let hoverTimer: ReturnType<typeof setTimeout> | undefined
watch(() => router.currentRoute.value.name, name => {
  if (name && !pendingDestination) activeTab.value = String(name)
}, {immediate: true})
const preloadedRoutes = new Set<string>()

// Measure the active item's center, including theme/density differences.
// Hidden when the active route is not in the list (e.g. settings).
const navList = ref<HTMLElement>()
const indicatorOffset = ref(0)
const navIndex = computed(() => navItems.findIndex(item => item.value === activeTab.value))
const indicatorVisible = computed(() => navIndex.value !== -1)
const updateIndicator = () => {
  const item = navList.value?.querySelector<HTMLElement>('.active-item')
  if (item) indicatorOffset.value = item.offsetTop
}
let observer: ResizeObserver | undefined
onMounted(() => {
  updateIndicator()
  observer = new ResizeObserver(updateIndicator)
  if (navList.value) observer.observe(navList.value)
})
watch([activeTab, compact], updateIndicator, {flush: 'post'})
onBeforeUnmount(() => { observer?.disconnect(); cancelHoverPreload() })

const preloadNavigation = (value: string) => {
  if (preloadedRoutes.has(value)) return
  preloadedRoutes.add(value)
  void preloadRoute(value).catch(() => {
    // The router retries the import when the route is opened.
    preloadedRoutes.delete(value)
  })
}

function cancelHoverPreload() {
  clearTimeout(hoverTimer)
}
function schedulePreload(value: string, event: PointerEvent) {
  cancelHoverPreload()
  if (event.pointerType === 'mouse' && !preloadedRoutes.has(value)) {
    hoverTimer = setTimeout(() => preloadNavigation(value), 80)
  }
}

async function navigate(value: string) {
  const current = router.currentRoute.value
  if (value === pendingDestination || (!pendingDestination && current.name === value)) return
  const id = ++navigationId
  pendingDestination = value
  activeTab.value = value
  cancelHoverPreload()
  try {
    // Pushing the current location also cancels a previous unresolved import.
    await router.push(current.name === value ? current.fullPath : {name: value})
  } catch (error) {
    console.error('页面切换失败:', error)
  } finally {
    if (id === navigationId) {
      pendingDestination = undefined
      activeTab.value = String(router.currentRoute.value.name)
    }
  }
}
</script>

<style scoped>
.fixed-sidebar {
  --hit: 41px;
  --pad: 13px;
  height: 100dvh; z-index: 1000; isolation: isolate;
  color: var(--ui-ink); background: rgb(var(--v-theme-background));
  font-size: .91rem; font-weight: 500;
}
.logo-container, .brand, .rail-toggle, .rail-action, .icon-wrapper { display: flex; align-items: center; }
.logo-container { justify-content: space-between; height: 74px; padding: 0 16px 0 21px; }
.brand { gap: 9px; font-size: 1.32rem; letter-spacing: -.045em; font-weight: 730; border-radius: 7px; }
.brand svg { width: 30px; transition: transform var(--motion-page) var(--ease-standard); }
.brand:hover svg { transform: translateY(-2px); }
.rail-toggle { width: 30px; height: 30px; justify-content: center; border-radius: 7px; color: var(--ui-muted); }
.nav-list { display: grid; align-content: start; gap: 3px; position: relative; padding: 6px var(--pad); }
.nav-item, .rail-action {
  width: 100%; position: relative; border-radius: 9px; height: var(--hit); text-align: start;
  color: rgba(var(--v-theme-on-surface),.78); transition: color var(--motion-fast), background var(--motion-fast);
}
.rail-action, .icon-wrapper { gap: 12px; padding: 0 13px; }
.secondary-start { margin-top: 25px; }
.secondary-start::before { content: ''; position: absolute; inset: -14px 12px auto; height: 1px; background: var(--ui-line); }
.rail-action:hover, .rail-toggle:hover, .nav-item:not(.active-item):hover { background: var(--ui-soft); color: var(--ui-ink); }
.nav-item.active-item, .rail-action[aria-current] { font-weight: 640; color: var(--ui-accent); }
.nav-indicator, .rail-action[aria-current] { background: color-mix(in srgb, var(--ui-accent) 11%, transparent); }
.nav-indicator {
  position: absolute; top: 0; inset-inline: var(--pad); height: var(--hit); border-radius: 9px;
  transition: transform var(--motion-page) var(--ease-emphasized), opacity var(--motion-fast);
  pointer-events: none;
}
.icon-wrapper { height: 100%; transition: transform var(--motion-fast) var(--ease-standard); }
.nav-item:active .icon-wrapper { transform: scale(.96); }
.bottom-actions { display: grid; gap: 9px; width: 100%; padding: 10px var(--pad) 16px; }
.rail-action.station { grid-row: 2; height: 53px; background: var(--ui-card); border: 1px solid var(--ui-line); padding: 0 11px; gap: 9px; font-size: .855rem; box-shadow: var(--ui-shadow); }
.rail-action.station:hover { border-color: var(--ui-edge); }
.station .v-badge { color: var(--ui-muted); }
.compact { --pad: 11px; --hit: 43px; }
.compact .logo-container { justify-content: center; flex-direction: column; height: auto; gap: 6px; padding: 14px 0; }
.compact :is(.rail-action, .rail-action.station, .icon-wrapper) { justify-content: center; padding: 0; }
.compact .rail-action.station { height: 42px; }
.tooltip-text { font-size: .85rem; }
@media (max-height: 655px) {
  .fixed-sidebar { --hit: 38px; }
  .bottom-actions { padding-block: 5px 10px; }
}
</style>
