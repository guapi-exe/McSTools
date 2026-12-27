import { BlockState } from 'deepslate';
import { chunkKey, parseChunkKey } from './chunk';
import type { BlockProperties, RenderableBlock, Vec3 } from '../types';

export interface PlacedBlock {
  pos: Vec3;
  state: BlockState;
  key: string;
  nbt?: unknown;
}

const normalizeProperties = (properties: Record<string, unknown> = {}): BlockProperties => {
  const normalized: BlockProperties = {};
  Object.keys(properties).forEach((key) => {
    const value = properties[key];
    if (value !== undefined && value !== null) {
      normalized[key] = String(value);
    }
  });
  return normalized;
};

const createStateKey = (id: string, properties: BlockProperties) => {
  const entries = Object.keys(properties)
    .sort()
    .map((key) => `${key}=${properties[key]}`)
    .join(',');
  return entries.length > 0 ? `${id}[${entries}]` : id;
};

// Some imported palettes and older cached previews use raw Bedrock names.
// Normalize once per palette entry for both WebGL and the OBJ mesh builder.
function normalizePreviewState(id: string, state: BlockProperties) {
  if (id.includes(':') && !id.startsWith('minecraft:')) return id;
  const name = id.replace(/^minecraft:/, '');
  if (name === 'slime') return 'minecraft:slime_block';
  const piston = name.replace(/_/g,'').toLowerCase();
  if (['piston','stickypiston','pistonhead','pistonarmcollision','stickypistonarmcollision'].includes(piston)) {
    const facing = ['down','up','south','north','east','west'][Number(state.facing_direction)]
      ?? state['minecraft:facing_direction'] ?? state.facing;
    state.facing = ['down','up','north','south','east','west'].includes(facing) ? facing : 'north';
    delete state.facing_direction;
    delete state['minecraft:facing_direction'];
    if (piston.endsWith('armcollision') || piston === 'pistonhead') {
      state.short = ['true','1'].includes(state.short) ? 'true' : 'false';
      state.type = piston.startsWith('sticky') || state.type === 'sticky' ? 'sticky' : 'normal';
      return 'minecraft:piston_head';
    }
    state.extended = ['true','1'].includes(state.extended) ? 'true' : 'false';
    return piston === 'stickypiston' ? 'minecraft:sticky_piston' : 'minecraft:piston';
  }
  return id;
}

const SIZE = 16;
const VOLUME = SIZE ** 3;
type Cells = Map<number, number> | Uint8Array | Uint16Array | Uint32Array;
interface StoredChunk { pos: Vec3; cells: Cells; nbt?: Map<number, unknown> }

const cellIndex = ([x, y, z]: Vec3) => ((x % SIZE) * SIZE + y % SIZE) * SIZE + z % SIZE;
const storageKey = ([x, y, z]: Vec3) => `${Math.floor(x / SIZE)},${Math.floor(y / SIZE)},${Math.floor(z / SIZE)}`;
const allocateCells = (id: number) => id <= 255 ? new Uint8Array(VOLUME) : id <= 65535 ? new Uint16Array(VOLUME) : new Uint32Array(VOLUME);

export class BlockWorld {
  private readonly storage: {
    states: { state: BlockState; key: string }[];
    stateIds: Map<string, number>;
    chunks: Map<string, StoredChunk>;
    positions: Map<number, Vec3[]>;
  };

  constructor(private readonly size: Vec3, source?: BlockWorld,
    readonly minY = 0, readonly maxY = size[1] - 1) {
    this.storage = source?.storage ?? { states: [], stateIds: new Map(), chunks: new Map(), positions: new Map() };
  }

  getSize(): Vec3 { return this.size; }

  withLayers(minY: number, maxY: number) {
    return new BlockWorld(this.size, this, minY, maxY);
  }

  registerState(id: string, properties: Record<string, unknown> = {}) {
    const normalized = normalizeProperties(properties);
    id = normalizePreviewState(id, normalized);
    const key = createStateKey(id, normalized);
    const existing = this.storage.stateIds.get(key);
    if (existing !== undefined) return existing;
    const index = this.storage.states.length + 1;
    this.storage.states.push({ state: new BlockState(id, normalized), key });
    this.storage.stateIds.set(key, index);
    return index;
  }

  addBlock(pos: Vec3, id: string, properties: Record<string, unknown> = {}, nbt?: unknown) {
    this.setIndexedBlock(pos, this.registerState(id, properties), nbt);
    return this;
  }

  setIndexedBlock(pos: Vec3, id: number, nbt?: unknown) {
    if (!this.isInside(pos) || !this.storage.states[id - 1]) throw new RangeError('Invalid preview block');
    const key = storageKey(pos);
    let chunk = this.storage.chunks.get(key);
    if (!chunk) {
      chunk = {pos: pos.map(n => Math.floor(n / SIZE)) as Vec3, cells: new Map()};
      this.storage.chunks.set(key, chunk);
      this.storage.positions.clear();
    }
    const index = cellIndex(pos);
    const previous = chunk.cells instanceof Map ? chunk.cells.get(index) : chunk.cells[index];
    if (chunk.cells instanceof Map) {
      chunk.cells.set(index, id);
      if (chunk.cells.size === 128) {
        const dense = allocateCells(Math.max(...chunk.cells.values()));
        for (const [offset, value] of chunk.cells) dense[offset] = value;
        chunk.cells = dense;
      }
    } else {
      if (id > 2 ** (8 * chunk.cells.BYTES_PER_ELEMENT) - 1) {
        const wider = allocateCells(id);
        wider.set(chunk.cells);
        chunk.cells = wider;
      }
      chunk.cells[index] = id;
    }
    if (nbt !== undefined) (chunk.nbt ??= new Map()).set(index, nbt);
    else chunk.nbt?.delete(index);
    return previous ? this.storage.states[previous - 1].state : null;
  }

  addRenderableBlock(block: RenderableBlock) {
    return this.addBlock(block.pos, block.id, block.properties, block.nbt);
  }

  getPhysicalBlock(pos: Vec3): PlacedBlock | null {
    if (!this.isInside(pos)) return null;
    const chunk = this.storage.chunks.get(storageKey(pos));
    if (!chunk) return null;
    const index = cellIndex(pos);
    const id = chunk.cells instanceof Map ? chunk.cells.get(index) : chunk.cells[index];
    return id ? {pos, ...this.storage.states[id - 1], nbt: chunk.nbt?.get(index)} : null;
  }

  getBlock(pos: Vec3) {
    return pos[1] >= this.minY && pos[1] <= this.maxY ? this.getPhysicalBlock(pos) : null;
  }

  getBlockState(pos: Vec3) { return this.getBlock(pos)?.state ?? null; }

  getBlocks() { return Array.from(this.iterateBlocks()); }

  *iterateBlocks(): Generator<PlacedBlock> {
    for (const pos of this.getChunkPositions(SIZE)) yield* this.iterateBlocksInChunk(pos, SIZE);
  }

  forEachBlock(callback: (block: PlacedBlock) => void) {
    for (const block of this.iterateBlocks()) callback(block);
  }

  async forEachBlockAsync(callback: (block: PlacedBlock) => Promise<void>) {
    for (const block of this.iterateBlocks()) await callback(block);
  }

  getChunkPositions(chunkSize: number): Vec3[] {
    let positions = this.storage.positions.get(chunkSize);
    if (!positions) {
      if (!Number.isSafeInteger(chunkSize) || chunkSize <= 0) throw new RangeError('Invalid chunk size');
      const keys = new Set<string>();
      for (const {pos} of this.storage.chunks.values()) {
        const min = pos.map(n => Math.floor(n * SIZE / chunkSize));
        const max = pos.map((n, axis) => Math.floor((Math.min((n + 1) * SIZE, this.size[axis]) - 1) / chunkSize));
        for (let x = min[0]; x <= max[0]; x++)
          for (let y = min[1]; y <= max[1]; y++)
            for (let z = min[2]; z <= max[2]; z++) keys.add(chunkKey([x, y, z]));
      }
      positions = Array.from(keys, parseChunkKey);
      this.storage.positions.set(chunkSize, positions);
    }
    return positions.filter(([, y]) => y * chunkSize <= this.maxY && (y + 1) * chunkSize > this.minY);
  }

  *iterateBlocksInChunk(pos: Vec3, chunkSize: number): Generator<PlacedBlock> {
    const min = pos.map(n => n * chunkSize);
    const max = min.map((n, a) => Math.min(n + chunkSize, this.size[a]));
    min[1] = Math.max(min[1], this.minY);
    max[1] = Math.min(max[1], this.maxY + 1);
    if (min[1] >= max[1]) return;
    for (let x = Math.floor(min[0] / SIZE); x * SIZE < max[0]; x++) {
      for (let y = Math.floor(min[1] / SIZE); y * SIZE < max[1]; y++) {
        for (let z = Math.floor(min[2] / SIZE); z * SIZE < max[2]; z++) {
          const chunk = this.storage.chunks.get(chunkKey([x, y, z]));
          if (!chunk) continue;
          const ox = x * SIZE, oy = y * SIZE, oz = z * SIZE;
          if (chunk.cells instanceof Map) {
            for (const [index, id] of chunk.cells) {
              const bx = ox + Math.floor(index / (SIZE * SIZE));
              const by = oy + Math.floor(index / SIZE) % SIZE;
              const bz = oz + index % SIZE;
              if (bx < min[0] || bx >= max[0] || by < min[1] || by >= max[1] || bz < min[2] || bz >= max[2]) continue;
              yield {pos: [bx, by, bz], ...this.storage.states[id - 1], nbt: chunk.nbt?.get(index)};
            }
            continue;
          }
          // Dense storage is Z-contiguous. Visit just the intersection of the
          // requested mesh chunk and layer range, even for a one-block slice.
          const stopX = Math.min(max[0], ox + SIZE), stopY = Math.min(max[1], oy + SIZE);
          const firstZ = Math.max(min[2], oz), stopZ = Math.min(max[2], oz + SIZE);
          for (let bx = Math.max(min[0], ox); bx < stopX; bx++) {
            for (let by = Math.max(min[1], oy); by < stopY; by++) {
              let index = ((bx - ox) * SIZE + by - oy) * SIZE + firstZ - oz;
              for (let bz = firstZ; bz < stopZ; bz++, index++) {
                const id = chunk.cells[index];
                if (id) yield {pos: [bx, by, bz], ...this.storage.states[id - 1], nbt: chunk.nbt?.get(index)};
              }
            }
          }
        }
      }
    }
  }

  getBlocksInChunk(pos: Vec3, chunkSize: number) { return Array.from(this.iterateBlocksInChunk(pos, chunkSize)); }

  isInside(pos: Vec3) {
    return pos.every((n, a) => Number.isInteger(n) && n >= 0 && n < this.size[a]);
  }

  changedLayerChunks(previous: BlockWorld, next: BlockWorld, chunkSize: number) {
    return this.getChunkPositions(chunkSize).filter(([, y]) => {
      // A mesh reads both adjacent layers when deciding which faces are exposed.
      const low = y * chunkSize - 1, high = (y + 1) * chunkSize;
      const a = Math.max(low, previous.minY), b = Math.min(high, previous.maxY);
      const c = Math.max(low, next.minY), d = Math.min(high, next.maxY);
      if (a > b && c > d) return false;
      return a !== c || b !== d;
    });
  }
}
