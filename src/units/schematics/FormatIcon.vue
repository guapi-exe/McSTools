<script setup lang="ts">
import {computed} from 'vue'
import {localFormat} from '../../modules/blueprint_formats'

const props = withDefaults(defineProps<{type: number; size?: number}>(), {size: 40})
const format = computed(() => localFormat(props.type))
</script>

<template>
  <span class="format-icon" :title="format?.title" aria-hidden="true"
        :style="{'--format':format?.ink, width:`${size}px`,height:`${size}px`}">
    <v-icon :icon="format?.icon ?? 'mdi-file-outline'" :size="Math.round(size * .6)" />
  </span>
</template>

<style scoped>
.format-icon {
  display: inline-grid; place-items: center; flex: none; border-radius: 10px;
  color: color-mix(in srgb, var(--format, var(--ui-accent)) 78%, var(--ui-ink));
  background: color-mix(in srgb, currentColor 11%, transparent);
}
</style>
