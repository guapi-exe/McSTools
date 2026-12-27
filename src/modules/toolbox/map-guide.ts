import type {MapArtResult} from './types'

export const TILE = 128
export interface MapArea {left: number; top: number; width: number; height: number}

export function guideArea({width, height}: MapArtResult, column: number, row: number): MapArea {
  const left = column * TILE, top = row * TILE
  if (!Number.isInteger(column) || !Number.isInteger(row) || left < 0 || top < 0 || left >= width || top >= height) {
    throw new RangeError('Tile outside map')
  }
  return {left, top, width: Math.min(TILE, width - left), height: Math.min(TILE, height - top)}
}

export function guideCell(result: MapArtResult, x: number, y: number) {
  if (![x,y].every(Number.isInteger) || x < 0 || y < 0 || x >= result.width || y >= result.height) return null
  const i = y * result.width + x, index = result.indices[i]
  if (!index) return null
  const d = result.elevations[i], v = result.height - 1 - y
  const position = result.axis === 'x' ? [d, v, x] : result.axis === 'z' ? [x, v, d] : [x, d, y]
  return {index, id: result.structure.palette[index], position}
}

/** Surface materials only, without counting the backing or scaffold. */
export function areaMaterials(result: MapArtResult, area: MapArea) {
  const counts = new Map<number, number>()
  for (let y = area.top; y < area.top + area.height; y++) {
    let p = y * result.width + area.left
    for (let x = 0; x < area.width; x++) {
      const index = result.indices[p++]
      if (index) counts.set(index, (counts.get(index) ?? 0) + 1)
    }
  }
  return [...counts].sort((a, b) => b[1] - a[1])
}
