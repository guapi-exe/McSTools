// Lightweight shared icon registry. General UI helpers must not import the
// renderer/resource loader just to look up an icon.
export const blockIconSpriteMap: Record<string, {atlasUrl: string; uv: [number, number, number, number]}> = Object.create(null);

// Recognise the item counterpart only for the built-in icon fallback. The full
// block ID still identifies mod sprites, material counts, and exported rows.
const items = new Map([
  ['redstone_wire', 'redstone'], ['tripwire', 'string'], ['piston_head', 'piston'],
  ['wheat', 'wheat_seeds'], ['carrots', 'carrot'], ['potatoes', 'potato'],
  ['beetroots', 'beetroot_seeds'], ['cocoa', 'cocoa_beans'],
  ['wall_torch', 'torch'], ['redstone_wall_torch', 'redstone_torch'], ['soul_wall_torch', 'soul_torch'],
])
export function iconItem(id: string) {
  if (!id.startsWith('minecraft:')) return id
  const block = id.slice(10)
  return `minecraft:${items.get(block) ?? block.replace(/_wall_(hanging_sign|sign|banner|head|skull)$/, '_$1')}`
}
