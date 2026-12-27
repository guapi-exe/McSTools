import type {Requirement} from './requirements'

export interface MaterialChange extends Requirement {
  before: number
  delta: number
}

// History rows are shared across the comparison and export views. Never write
// deltas into those snapshots, even if the same version is opened twice.
export function compareMaterials(current: readonly Requirement[], previous: readonly Requirement[]): MaterialChange[] {
  const old = new Map(previous.map(block => [block.id, block]))
  const rows = current.map(block => {
    const before = old.get(block.id)?.num ?? 0
    old.delete(block.id)
    return {...block, before, delta: block.num - before}
  })
  for (const block of old.values()) rows.push({...block, before: block.num, num: 0, delta: -block.num})
  return rows.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
}

// Match split_block_positions: X is the outer loop, Z the inner loop;
// any remainder belongs to the last part on the corresponding axis.
export function partitionPlan(sizes: string, method: number, count: number) {
  const [x, y, z] = sizes.split(',').map(Number)
  const side = method === 3 ? Math.sqrt(count) : 1
  const nx = method === 1 ? count : side
  const ny = method === 2 ? count : 1
  if (![1, 2, 3].includes(method) || ![x, y, z, side, count].every(Number.isSafeInteger) ||
      x < nx || y < ny || z < side || count < 2 || count > 25) return []
  const length = (size: number, parts: number, i: number) => Math.floor(size / parts) + (i === parts - 1 ? size % parts : 0)
  return Array.from({length: count}, (_, index) => {
    const column = method === 2 ? 0 : Math.floor(index / side)
    const row = method === 2 ? index : index % side
    return {
      index, column, row, width: length(x, nx, column),
      height: length(y, ny, method === 2 ? row : 0), length: length(z, side, index % side),
    }
  })
}
