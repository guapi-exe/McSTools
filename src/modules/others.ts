import { useToast } from "vue-toastification";
import {open} from "@tauri-apps/plugin-shell";
import {ref} from "vue";
import {appStore} from "./store.ts";
import {ThemeInstance} from "vuetify/framework";
export const toast = useToast();
export const selectLoading = ref();
// Vuetify's v-list `selected` model is an array, even when the list uses a
// single-selection strategy. Keep the shared state compatible with both the
// initial scalar value and the array emitted by the component.
export const selectClassification = ref<string | string[]>('');

export const openLink = async (url: string) => {
    try {
        await open(url)
    } catch (err) {
        console.error('打开链接失败:', err)
    }
}
let darkModeMatcher: MediaQueryList | null = null;
let darkModeHandler: ((e: MediaQueryListEvent) => void) | null = null;

export const autoTheme = ref(false)
let themeRequest = 0
// Follow the OS without overwriting the user's saved palette or reloading their wallpaper/font.
export const detectTheme = async (theme: ThemeInstance) => {
    const request = ++themeRequest
    clearThemeListeners()
    const [follow, manual, previous] = await Promise.all([
        appStore.get('autoTheme', false), appStore.get<string>('selectedTheme', 'mcs'), appStore.get<string>('oldTheme', 'mcs'),
    ])
    if (request !== themeRequest) return
    autoTheme.value = follow
    const palette = theme.themes.value[manual] ? manual : 'mcs'
    if (!window.matchMedia || !follow) {
        theme.global.name.value = palette
        return
    }
    const dark = theme.themes.value[palette].dark
    const lightPalette = dark ? (theme.themes.value[previous]?.dark === false ? previous : 'mcs') : palette
    const darkPalette = dark ? palette : (palette === 'mcs' ? 'mcs_dark' : 'grey_dark')
    darkModeMatcher = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = (matches: boolean) => { theme.global.name.value = matches ? darkPalette : lightPalette }
    darkModeHandler = event => apply(event.matches)
    darkModeMatcher.addEventListener('change', darkModeHandler)
    apply(darkModeMatcher.matches)
}

export const clearThemeListeners = () => {
    if (darkModeMatcher && darkModeHandler) {
        darkModeMatcher.removeEventListener('change', darkModeHandler);
    }
    darkModeMatcher = null;
    darkModeHandler = null;
}
