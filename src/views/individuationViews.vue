<script setup lang="ts">
import {onMounted, ref, watch} from 'vue';
import {navigationGuard} from "../modules/navigation.ts";
import {onBeforeRouteLeave} from "vue-router";
import {appStore} from '../modules/store.ts';
import {saveImage} from "../modules/uploadImage.ts";
import {useTheme} from "vuetify/framework";
import {
  backgroundOpacity,
  backgroundUrl,
  initTheme,
  layoutMode,
  opacity,
  removeCustomFont,
  resolveBackgroundLayout
} from "../modules/theme.ts";
import {useI18n} from 'vue-i18n';
import {saveFont} from "../modules/fonts.ts";
import {storedFileSize} from '../modules/preference-values';
import {autoTheme, clearThemeListeners, detectTheme, toast} from '../modules/others'

const { t } = useI18n()
const backgroundFile = ref<HTMLInputElement>()
const fontFile = ref<HTMLInputElement>()
const selectFile = async (event: Event, save: (file: File) => Promise<void>) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  try { await save(file) } catch (error) { toast.error(t('messages.error', {error: String(error)})) }
}
const backgroundImage = ref('null');
const backgroundSize = ref(0);
const backgroundDimensions = ref();
const backgroundName = ref();
const fontPath = ref();
const fontName = ref();
const fontSize = ref(0);
const theme = useTheme()
const selectedTheme = theme.global.name
const layoutModes = ['cover', 'contain', 'stretch', 'repeat']
const themes = [
  ['mcs', 'MCS'], ['mcs_dark', 'MCS Dark'], ['grey', 'grey'], ['blue', 'blue'], ['dark_blue', 'darkBlue'],
  ['green', 'green'], ['orange', 'orange'], ['yellow', 'yellow'], ['brown', 'brown'], ['white_dark', 'whiteDark'], ['grey_dark', 'greyDark'],
]
const selectPalette = async (value: string) => {
  if (value === 'auto') {
    await appStore.set('autoTheme', true)
    await detectTheme(theme)
    return
  }
  if (autoTheme.value) {
    clearThemeListeners()
    autoTheme.value = false
    await appStore.set('autoTheme', false)
  }
  selectedTheme.value = value
  await appStore.set('selectedTheme', value)
  if (!theme.themes.value[value].dark) await appStore.set('oldTheme', value)
}
onBeforeRouteLeave(navigationGuard)

onMounted(async () => {
  backgroundImage.value = await appStore.get('backgroundImage', 'null');
  backgroundSize.value = storedFileSize(await appStore.get<unknown>('backgroundSize', 0));
  backgroundDimensions.value = await appStore.get('backgroundDimensions', "null")
  backgroundName.value = await appStore.get('backgroundName', "null")
  fontName.value = await appStore.get('fontName', "null")
  fontSize.value = storedFileSize(await appStore.get<unknown>('fontSize', 0))
  fontPath.value = await appStore.get('fontPath', "null")
});

// All changes below apply instantly through the reactive theme refs — no
// page refresh involved (initTheme updates backgroundUrl / the FontFace).
const updateBackGround = async (file: File | undefined) => {
  const data = await saveImage(file)
  if (!data) return
  await appStore.set('backgroundImage', data.path);
  await appStore.set('backgroundSize', data.size)
  await appStore.set('backgroundDimensions', data.dimensions)
  await appStore.set('backgroundName', data.name)
  backgroundImage.value = data.path
  backgroundSize.value = data.size
  backgroundDimensions.value = data.dimensions
  backgroundName.value = data.name
  await initTheme();
}

const updateFont = async (file: File | undefined) => {
  const data = await saveFont(file)
  if (!data) return
  await appStore.set('fontPath', data.path);
  await appStore.set('fontSize', data.size)
  await appStore.set('fontName', data.name)
  fontPath.value = data.path
  fontSize.value = data.size
  fontName.value = data.name
  await initTheme();
}

const clearBackGround = async () => {
  await appStore.set('backgroundImage', 'null');
  await appStore.set('backgroundSize', 0)
  await appStore.set('backgroundDimensions', 'null')
  await appStore.set('backgroundName', 'null')
  backgroundImage.value = 'null'
  backgroundSize.value = 0
  backgroundDimensions.value = 'null'
  backgroundName.value = 'null'
  await initTheme();
}

const clearFont = async () => {
  await appStore.set('fontPath', 'null');
  await appStore.set('fontSize', 0)
  await appStore.set('fontName', 'null')
  fontPath.value = 'null'
  fontSize.value = 0
  fontName.value = 'null'
  removeCustomFont();
  document.body.style.fontFamily = '';
  await initTheme();
}

watch(layoutMode, (val) => appStore.setDebounced('layoutMode', val));
watch(opacity, (val) => appStore.setDebounced('opacity', val));
watch(backgroundOpacity, (val) => appStore.setDebounced('backgroundOpacity', val));
</script>

<template>
  <div class="page-view">
    <section class="workspace-sheet customization">
      <header class="workspace-header">
        <h1>{{ t('individuation.title') }}</h1>
        <v-btn variant="outlined" prepend-icon="mdi-cog-outline" to="/setting">{{ t('settings.title') }}</v-btn>
      </header>
      <div class="ui-reading">
      <section>
        <h2 class="ui-heading">{{ t('individuation.theme.title') }}</h2>
        <div class="palette-grid">
          <button type="button" :aria-pressed="autoTheme" @click="selectPalette('auto')">
            <span class="swatch auto"><v-icon icon="mdi-theme-light-dark" size="30" /></span>
            {{ t('settings.theme.autoTheme') }}
            <v-icon v-if="autoTheme" icon="mdi-check-circle" class="check" size="19" />
          </button>
          <button v-for="[value, label] in themes" :key="value" type="button" :aria-pressed="!autoTheme && selectedTheme === value" @click="selectPalette(value)">
            <span class="swatch" aria-hidden="true" :style="{'--sw-bg':theme.themes.value[value].colors.background, '--sw-fg':theme.themes.value[value].colors['on-surface'], '--sw-main':theme.themes.value[value].colors.primary, '--sw-paper':theme.themes.value[value].colors.surface}">
              <i class="mock-rail"><b/><b/><b/></i>
              <i class="mock-sheet"><b/><b/><b/><b/></i>
            </span>
            {{ value.startsWith('mcs') ? label : t(`individuation.theme.options.${label}`) }}
            <v-icon v-if="!autoTheme && selectedTheme === value" icon="mdi-check-circle" class="check" size="19" />
          </button>
        </div>
      </section>
      <section>
        <div class="section-heading">
          <h2><v-icon icon="mdi-image-outline"/>{{ t('individuation.background.title') }}</h2>
          <div class="workspace-actions">
            <v-btn v-if="backgroundImage !== 'null'" color="error" variant="text" @click="clearBackGround">{{ t('individuation.background.actions.clear') }}</v-btn>
            <input ref="backgroundFile" type="file" hidden accept="image/png,image/jpeg,image/bmp,image/webp" @change="selectFile($event, updateBackGround)" />
            <v-btn variant="outlined" prepend-icon="mdi-folder-open-outline" @click="backgroundFile?.click()">{{ t('individuation.background.actions.select') }}</v-btn>
          </div>
        </div>
        <div v-if="backgroundImage !== 'null'" class="wallpaper">
          <div class="sample" :style="{...resolveBackgroundLayout(layoutMode), opacity: backgroundOpacity, backgroundImage: `url(${backgroundUrl})`}" />
          <div>
            <p>{{ backgroundName }} · {{ backgroundDimensions?.width }} × {{ backgroundDimensions?.height }} · {{ backgroundSize.toFixed(1) }} KiB</p>
            <div class="slider-row">
              <span>{{ t('desktop.panelOpacity') }}</span>
              <v-slider v-model="opacity" :aria-label="t('desktop.panelOpacity')" hide-details density="compact" :max="1" :min=".2" :step=".01" color="primary" />
              <output>{{ Math.round(opacity * 100) }}%</output>
            </div>
            <div class="slider-row">
              {{ t('desktop.wallpaperOpacity') }}
              <v-slider v-model="backgroundOpacity" :aria-label="t('desktop.wallpaperOpacity')" hide-details density="compact" :max="1" :min="0" :step=".01" color="primary" />
              <output>{{ Math.round(backgroundOpacity * 100) }}%</output>
            </div>
            <v-btn-toggle v-model="layoutMode" :aria-label="t('individuation.background.layoutMode')" mandatory variant="tonal" color="primary" density="compact">
              <v-btn v-for="mode in layoutModes" :key="mode" :value="mode">{{ t(`individuation.background.layoutModes.${mode}`) }}</v-btn>
            </v-btn-toggle>
          </div>
        </div>
      </section>
      <section>
        <div class="section-heading">
          <h2><v-icon icon="mdi-format-font"/>{{ t('individuation.font.title') }}</h2>
          <div class="workspace-actions">
            <v-btn v-if="fontPath && fontPath !== 'null'" color="error" variant="text" @click="clearFont">{{ t('individuation.font.actions.clear') }}</v-btn>
            <input ref="fontFile" type="file" hidden accept=".ttf,.woff,.woff2" @change="selectFile($event, updateFont)" />
            <v-btn variant="outlined" prepend-icon="mdi-folder-open-outline" @click="fontFile?.click()">{{ t('individuation.font.actions.select') }}</v-btn>
          </div>
        </div>
        <template v-if="fontPath && fontPath !== 'null'">
          <p>{{ fontName }} · {{ fontSize.toFixed(1) }} KiB</p>
          <p class="font-preview">{{ t('individuation.font.effect.content1') }} · Aa Bb 0123456789 · <b>{{ t('individuation.font.effect.content3') }}</b></p>
        </template>
      </section>
      </div>
    </section>
  </div>
</template>

<style scoped>
.customization section + section { border-top: 1px solid var(--ui-line); padding-block: var(--ui-gap); }
.section-heading { flex-wrap: wrap; }
.section-heading .v-icon { color: var(--ui-muted); font-size: 22px; }
.palette-grid { display: grid; grid-template-columns: repeat(6,minmax(0,1fr)); gap: 14px; margin: 16px 0 var(--ui-inset); }
.palette-grid button { display: grid; align-content: start; position: relative; gap: 9px; padding: 7px 7px 10px; font-size: .88rem; border: 1px solid var(--ui-line); border-radius: 12px; transition: border-color var(--motion-fast), background var(--motion-fast); }
.palette-grid button:hover { background: var(--ui-soft); border-color: var(--ui-edge); }
.palette-grid button[aria-pressed=true] { background: var(--ui-tint); border-color: var(--ui-accent); font-weight: 600; color: var(--ui-accent); }
.palette-grid .check { position: absolute; top: 12px; right: 12px; color: var(--ui-accent); background: var(--ui-card); border-radius: 50%; }
.swatch { display: flex; height: clamp(68px, 10vh, 96px); background: var(--sw-bg); color: var(--sw-fg); border-radius: 7px; padding: 10px; gap: 8%; overflow: hidden; border: 1px solid var(--ui-rule); }
.swatch.auto { align-items: center; justify-content: center; background: linear-gradient(110deg,#e6efeb 50%,#21312b 50%); color: #147453; }
.swatch.auto .v-icon { background: white; border-radius: 50%; }
.swatch i { display: flex; flex-direction: column; gap: 13%; }
.swatch b { height: 10%; border-radius: 3px; background: currentColor; opacity: .22; }
.mock-rail { width: 21%; padding-top: 6%; }
.mock-sheet { flex: 1; padding: 8%; border-radius: 5px; background: var(--sw-paper); }
.swatch b:first-child { height: 24%; background: var(--sw-main); opacity: 1; }
.mock-sheet b:first-child { width: 47%; }
.mock-sheet b:last-child { width: 68%; }
@media (max-width: 920px) { .palette-grid { grid-template-columns: repeat(auto-fit, minmax(130px,1fr)); } }
.slider-row { display: flex; align-items: center; gap: 16px; margin-top: 16px; font-size: .92rem; }
.slider-row output { min-width: 4ch; text-align: right; font-variant-numeric: tabular-nums; }
.wallpaper { margin-top: 15px; display: flex; flex-wrap: wrap; gap: 22px; }
.sample { flex: 1 1 220px; min-height: 140px; background-position: center; border-radius: 8px; }
.wallpaper > div + div { flex: 2 1 360px; }
.wallpaper .v-btn-toggle { margin-top: 12px; max-width: 100%; overflow-x: auto; }
.customization p { margin-top: 8px; color: var(--ui-muted); font-size: .9rem; }
.customization .font-preview { font-family: CustomFont, sans-serif; font-size: 1.25rem; color: var(--ui-ink); }
</style>
