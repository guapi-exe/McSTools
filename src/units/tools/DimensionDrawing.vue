<script setup lang="ts">
import {computed} from 'vue'

const props = defineProps<{dimensions: number[]}>()
// Orthographic bounding box, not a block preview. Do not pay the cost of a
// resource load or GPU context just to show the proportions of a file.
const box = computed(() => {
  const [x,y,z] = props.dimensions
  if (![x,y,z].every(value => Number.isFinite(value) && value > 0)) return null
  const scale = Math.min(236 / ((x + z) * .866), 128 / ((x + z) * .5 + y))
  const dx = x * scale * .866, dz = z * scale * .866, dy = y * scale
  const hx = x * scale / 2, hz = z * scale / 2
  const start = 180 + (dz - dx) / 2
  const top = 86 - (hx + hz + dy) / 2
  return {dx,dz,dy,hx,hz,start,top,x,y,z}
})
</script>

<template>
  <svg v-if="box" viewBox="0 0 360 172" fill="none" aria-hidden="true" class="drawing">
    <g :transform="`translate(${box.start},${box.top})`" stroke="currentColor" stroke-linejoin="round" stroke-width="1.2">
      <path :d="`M0 0 v${box.dy} l${box.dx} ${box.hx} M0 ${box.dy} l${-box.dz} ${box.hz}`" stroke-dasharray="4 3" opacity=".6"/>
      <g fill="currentColor">
        <path :d="`M0 0 l${box.dx} ${box.hx} l${-box.dz} ${box.hz} l${-box.dx} ${-box.hx} Z`" fill-opacity=".075"/>
        <path :d="`M${-box.dz} ${box.hz} v${box.dy} l${box.dx} ${box.hx} v${-box.dy} Z`" fill-opacity=".18"/>
        <path :d="`M${box.dx} ${box.hx} v${box.dy} l${-box.dz} ${box.hz} v${-box.dy} Z`" fill-opacity=".32"/>
      </g>
      <g fill="currentColor" stroke="none" text-anchor="middle">
        <text :x="box.dx / 2 + 6" :y="box.hx / 2 - 8" text-anchor="start">X {{ box.x }}</text>
        <text :x="-box.dz / 2 - 6" :y="box.hz / 2 - 8" text-anchor="end">Z {{ box.z }}</text>
        <text :x="box.dx + 6" :y="box.hx + box.dy / 2 + 8" text-anchor="start">Y {{ box.y }}</text>
      </g>
    </g>
  </svg>
</template>

<style scoped>
.drawing { display: block; width: 100%; height: 100%; font-size: 12px; font-weight: 580; color: var(--ui-accent); }
</style>
