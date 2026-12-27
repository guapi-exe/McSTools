<script setup lang="ts">
import {computed, ref} from 'vue'
import {blueprintAccept, files, handleUpload, isBlueprintFile, rememberDirectory, uploadStatus} from '../../modules/upload_schematic'
import {toast} from '../../modules/others'

const emit = defineEmits<{imported: []}>()
const picker = ref<HTMLInputElement>()
const folder = ref<HTMLInputElement>()
const dragging = ref(false)
const scanning = ref(false)
const busy = computed(() => scanning.value || uploadStatus.value === 'uploading')
const pick = () => { if (!busy.value) picker.value?.click() }
const pickFolder = () => { if (!busy.value) folder.value?.click() }

async function submit(selection: File[], directory = false) {
  if (!selection.length || busy.value) return
  // Only filter unrelated files when the user selected a whole directory.
  const queue = directory ? selection.filter(isBlueprintFile) : selection
  if (!queue.length) { toast.warning('文件夹中没有支持的蓝图文件'); return }
  files.value = queue
  const imported = await handleUpload(-1)
  if (imported) emit('imported')
}

function choose(event: Event, directory = false) {
  const input = event.target as HTMLInputElement
  const selection = Array.from(input.files ?? [])
  input.value = ''
  void submit(selection, directory)
}

function drag(event: DragEvent) {
  // Library category chips use text/plain drags in the same region.
  if (!event.dataTransfer?.types.includes('Files')) return
  event.stopPropagation()
  event.preventDefault()
  event.dataTransfer.dropEffect = busy.value ? 'none' : 'copy'
  dragging.value = !busy.value
}
function leave(event: DragEvent) {
  if (event.relatedTarget instanceof Node && (event.currentTarget as HTMLElement).contains(event.relatedTarget)) return
  dragging.value = false
}
async function readEntries(roots: FileSystemEntry[]) {
  const found: File[] = []
  let visited = 0
  async function read(entry: FileSystemEntry, parent = '', depth = 0) {
    if (++visited > 50000 || depth > 64) throw new Error('目录过大或层级过深，请分批导入')
    if (entry.isFile) {
      if (parent && !isBlueprintFile(entry)) return
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject))
      if (parent) rememberDirectory(file, parent)
      found.push(file)
      return
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    const path = parent ? `${parent}/${entry.name}` : entry.name
    // Chromium may return only the first 100 entries per read.
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject))
      if (!batch.length) break
      for (const child of batch) await read(child, path, depth + 1)
    }
  }
  for (const root of roots) await read(root)
  return found
}

async function drop(event: DragEvent) {
  dragging.value = false
  const transfer = event.dataTransfer
  if (!transfer?.types.includes('Files')) return
  event.preventDefault()
  event.stopPropagation()
  if (busy.value) return
  const items = Array.from(transfer.items).filter(item => item.kind === 'file')
  const roots = items.map(item => item.webkitGetAsEntry?.()).filter((item): item is FileSystemEntry => !!item)
  if (!roots.some(entry => entry.isDirectory)) return submit(Array.from(transfer.files))
  if (roots.length !== items.length) { toast.warning('无法读取部分目录，请使用导入文件夹'); return }
  scanning.value = true
  let selection: File[]
  try { selection = await readEntries(roots) }
  catch (error) { toast.error(String(error)); return }
  finally { scanning.value = false }
  if (!selection.length) { toast.warning('文件夹中没有支持的蓝图文件'); return }
  await submit(selection)
}
</script>

<template>
  <div class="import-surface" @dragenter.capture="drag" @dragover.capture="drag" @dragleave="leave" @drop.capture="drop">
    <input ref="picker" hidden type="file" :accept="blueprintAccept" multiple @change="choose($event)" />
    <input ref="folder" hidden type="file" webkitdirectory multiple @change="choose($event, true)" />
    <slot :pick="pick" :pick-folder="pickFolder" :busy="busy" />
    <div v-if="dragging" class="import-target"><v-icon icon="mdi-tray-arrow-down" size="42"/>{{ $t('desktop.importBlueprint') }}</div>
  </div>
</template>

<style scoped>
.import-surface { position: relative; min-width: 0; }
.import-target {
  position: absolute; inset: 8px; z-index: 20; pointer-events: none;
  display: grid; place-content: center; justify-items: center; gap: 12px;
  background: rgba(var(--v-theme-surface), .95); color: var(--ui-accent);
  border: 2px dashed currentColor; border-radius: 12px; font-size: 1.2rem; font-weight: 600;
}
</style>
