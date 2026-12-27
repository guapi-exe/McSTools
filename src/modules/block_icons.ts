import { shallowReactive, watch } from 'vue'
import { blockIconSpriteMap, iconItem } from './3DBLOCKS/resources/IconSprites'
import unknownBlock from '../static/img/unknown-block.svg'
import { blockResources } from './3DBLOCKS/resources/ResourceStore'

// Only lazy editor panels import this module. Use one static lookup map, never
// a dynamic path derived from an untrusted blueprint in a WebView URL.
const icons = import.meta.glob<string>('../assets/icon/icon-exports-x32/*.png', {
  eager: true, query: '?url', import: 'default',
})
const lookup = (id: string) => icons[`../assets/icon/icon-exports-x32/${id.replace(':', '__')}.png`]
const fallback = (id: string) => lookup(id) ?? lookup(iconItem(id)) ?? unknownBlock
const sprites = shallowReactive(new Map<string, string>())
const loading = new Set<string>()
const atlases = new Map<string, Promise<HTMLImageElement>>()

watch(blockResources, () => {
  atlases.clear()
  sprites.clear()
}, {flush: 'sync'})

function loadAtlas(url: string) {
  let promise = atlases.get(url)
  if (!promise) {
    promise = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Icon atlas could not be decoded'))
      img.src = url
    })
    atlases.set(url, promise)
  }
  return promise
}

async function extract(id: string, sprite: (typeof blockIconSpriteMap)[string]) {
  const key = `${sprite.atlasUrl}|${id}`
  loading.add(key)
  try {
    const image = await loadAtlas(sprite.atlasUrl)
    if (!blockResources.value || blockIconSpriteMap[id] !== sprite) return
    const [u0, v0, u1, v1] = sprite.uv
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 32
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingEnabled = false
    ctx.drawImage(image, Math.round(u0 * image.width), Math.round(v0 * image.height),
      Math.round((u1 - u0) * image.width), Math.round((v1 - v0) * image.height), 0, 0, 32, 32)
    sprites.set(key, canvas.toDataURL())
  } catch {
    if (blockResources.value && blockIconSpriteMap[id] === sprite) sprites.set(key, fallback(id))
  } finally { loading.delete(key) }
}

export function getIconUrl(blockId: string) {
  const base = blockId.trim().split(/[\[{]/, 1)[0]
  const id = base.includes(':') ? base : `minecraft:${base}`
  const sprite = blockResources.value && blockIconSpriteMap[id]
  if (!sprite) return fallback(id)
  const key = `${sprite.atlasUrl}|${id}`
  const url = sprites.get(key)
  if (!url && !loading.has(key)) void extract(id, sprite)
  return url ?? fallback(id)
}
