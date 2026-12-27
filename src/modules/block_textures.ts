// Loaded with map-art tools only, independently of the editor's item icons.
const textures = import.meta.glob<string>('../assets/blocks_img/*.png', {
  eager: true, query: '?url', import: 'default',
})

export function getBlockImg(blockId: string) {
  return textures[`../assets/blocks_img/${blockId.replace(/^minecraft:/, '')}.png`]
}
