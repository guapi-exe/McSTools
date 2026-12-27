<script setup lang="ts">
import {computed, defineAsyncComponent, onDeactivated, ref} from 'vue'
import {useI18n} from 'vue-i18n'
import {mapArtData} from '../../modules/map_art/map_art_data'
import {gravityBlocks} from '../../modules/toolbox/block-families'

const ToolPaletteDialog = defineAsyncComponent(() => import('./ToolPaletteDialog.vue'))
const {t: $t} = useI18n()
const props = defineProps<{modelValue: string[]; disabled?: boolean}>()
const emit = defineEmits<{'update:modelValue': [value: string[]]}>()
const open = ref(false)
const canonical = (id: string) => id.includes(':') ? id : 'minecraft:' + id
// The closed picker only needs the colours of selected blocks.
const colors = computed(() => {
  const selected = new Set(props.modelValue)
  const result = new Set<string>()
  for (const group of mapArtData.value ?? []) {
    for (const block of group.items) {
      if (selected.has(block.id)) result.add(block.average_rgb_hex)
    }
  }
  return [...result]
})
const gravityCount = computed(() => props.modelValue.filter(id => gravityBlocks.has(canonical(id))).length)

function apply(value: string[]) {
  emit('update:modelValue', value)
  open.value = false
}
onDeactivated(() => { open.value = false })
</script>

<template>
  <section class="tool-palette">
    <button class="palette-choice" type="button" :disabled="disabled" aria-haspopup="dialog" :aria-expanded="open" @click="open = true">
      <span>{{ $t('desktop.paletteTitle') }}</span><v-icon icon="mdi-chevron-right" size="18"/>
      <span v-if="colors.length" class="colors" aria-hidden="true"><i v-for="color in colors.slice(0, 24)" :key="color" :style="{background: color}" /></span>
      <span class="ui-muted">{{ $t('desktop.paletteSummary', {count: modelValue.length, colors: colors.length}) }}</span>
    </button>
    <p v-if="gravityCount" class="gravity-hint"><v-icon icon="mdi-arrow-collapse-down" size="16"/>{{ $t('desktop.gravitySummary', {count: gravityCount}) }}</p>
    <v-dialog v-model="open" max-width="800" scrollable>
      <ToolPaletteDialog :active="open" :model-value="modelValue" @apply="apply" @cancel="open = false"/>
    </v-dialog>
  </section>
</template>

<style scoped>
.palette-choice { display: grid; grid-template-columns: 1fr auto; gap: 7px; align-items: center; padding: 11px 14px; width: 100%; font-size: .9rem; font-weight: 550; text-align: start; border: 1px solid var(--ui-line); border-radius: 10px; transition: border-color var(--motion-fast), background-color var(--motion-fast); }
.palette-choice:enabled:hover { border-color: var(--ui-accent); background: var(--ui-soft); }
.palette-choice:disabled { opacity: .6; }
.colors, .ui-muted { grid-column: 1 / -1; }
.colors { height: 12px; display: flex; border-radius: 3px; overflow: hidden; outline: 1px solid var(--ui-line); }
.colors i { flex: 1; }
.ui-muted, .gravity-hint { font-size: .84rem; font-weight: 450; }
.gravity-hint { display: flex; gap: 6px; align-items: center; margin-top: 8px; }
</style>
