import { BlockColors, BlockState, Direction, Identifier, Mesh, Quad, Vector, type Cull } from 'deepslate';
import type { BlockWorld, PlacedBlock } from '../core/BlockWorld';
import type { ThreeDBlocksResources, Vec3 } from '../types';

export type FluidKind = 'water' | 'lava';
/** Corners in winding order: north-west, south-west, south-east, north-east. */
export type FluidHeights = readonly [number, number, number, number];

/** These blocks contain water even without a waterlogged property. Their plant
 * model (if any) comes from the block definition, not a special entity model. */
const INTRINSIC_WATER = new Set([
  'minecraft:bubble_column', 'minecraft:kelp', 'minecraft:kelp_plant',
  'minecraft:seagrass', 'minecraft:tall_seagrass',
]);
export const hasIntrinsicWater = (state: BlockState): boolean => INTRINSIC_WATER.has(state.getName().toString());

export const fluidKindForBlockState = (state: BlockState): FluidKind | null => {
  const id = state.getName().toString();
  if (id === 'minecraft:water' || id === 'minecraft:flowing_water' || id === 'minecraft:bubble_column') return 'water';
  if (id === 'minecraft:lava' || id === 'minecraft:flowing_lava') return 'lava';
  if (state.getProperty('mcs_fluid') === 'lava') return 'lava';
  if (hasIntrinsicWater(state) || state.getProperty('mcs_fluid') === 'water' || state.isWaterlogged()) return 'water';
  return null;
};

export const fluidLevelForBlockState = (state: BlockState): string => {
  const id = state.getName().toString();
  // The level of an embedded fluid is unrelated to its host block's properties.
  return /^minecraft:(?:flowing_)?(?:water|lava)$/.test(id)
    ? state.getProperty('level') ?? state.getProperty('liquid_depth') ?? '0' : '0';
};

const fluidHeight = (level: string): number => {
  const value = Number(level);
  return Number.isInteger(value) && value >= 0 && value < 8 ? (8 - value) / 9 : 8 / 9;
};

/** Sample the one-block halo, not just the palette state. A shared corner has
 * the same height from both cells, including across worker/chunk boundaries.
 * Full/source samples carry more weight; solid banks don't lower the surface.
 * Reads physical neighbours even in slice mode: hiding an upper layer must not
 * lower the water below it. Culling the newly exposed cut face is separate. */
export function sampleFluidHeights(
  world: BlockWorld, block: PlacedBlock, kind: FluidKind,
  isSolid: (block: PlacedBlock) => boolean,
): FluidHeights {
  const heights = new Map<number, number>();
  const sample = (dx: number, dz: number): number => {
    const key = (dx + 1) * 3 + dz + 1;
    const cached = heights.get(key);
    if (cached !== undefined) return cached;
    const pos: Vec3 = [block.pos[0] + dx, block.pos[1], block.pos[2] + dz];
    const other = dx === 0 && dz === 0 ? block : world.getPhysicalBlock(pos);
    let height = 0;
    if (other && fluidKindForBlockState(other.state) === kind) {
      const above = world.getPhysicalBlock([pos[0], pos[1] + 1, pos[2]]);
      height = above && fluidKindForBlockState(above.state) === kind ? 1 : fluidHeight(fluidLevelForBlockState(other.state));
    } else if (other && isSolid(other)) height = -1;
    heights.set(key, height);
    return height;
  };
  const center = sample(0, 0);
  if (center === 1) return [1, 1, 1, 1];
  const corner = (dx: number, dz: number): number => {
    const x = sample(dx, 0), z = sample(0, dz);
    const samples = [center, x, z];
    // Don't sample water through two solid banks touching at a corner.
    if (x > 0 || z > 0) samples.push(sample(dx, dz));
    if (samples.some(height => height === 1)) return 1;
    let sum = 0, weight = 0;
    for (const height of samples) {
      if (height < 0) continue;
      const contribution = height >= 0.8 ? 10 : 1;
      sum += height * contribution;
      weight += contribution;
    }
    // Canonical rounding makes the cached mesh identical on both sides of a seam.
    return Math.round(sum / weight * 1e6) / 1e6;
  };
  return [corner(-1, -1), corner(-1, 1), corner(1, 1), corner(1, -1)];
}

/** Build connected fluid surfaces in block units. Unlike the generic special
 * block renderer, the opaque block's cull mask is never used as a water level. */
export function createFluidOverlayMesh(
  kind: FluidKind, level: string, resources: ThreeDBlocksResources, cull: Cull,
  heights?: FluidHeights,
): Mesh {
  const mesh = new Mesh();
  const ownHeight = fluidHeight(level);
  heights ??= [ownHeight, ownHeight, ownHeight, ownHeight];
  const tint = kind === 'water' ? BlockColors.water({}) : [1, 1, 1] as [number, number, number];
  // Keep the top of continuous columns at exactly 1. Only exposed fractional
  // surfaces get an inset; lowering full cells would reopen waterfall seams.
  const [nw, sw, se, ne] = heights.map(height => height < 1 ? height - 0.001 : 1);
  const still = resources.getTextureUV(Identifier.parse(`minecraft:block/${kind}_still`));
  const flow = resources.getTextureUV(Identifier.parse(`minecraft:block/${kind}_flow`));
  const add = (points: Vec3[], uv: number[], texture: readonly number[]) => {
    const quad = Quad.fromPoints(...points.map(point => new Vector(...point)) as [Vector, Vector, Vector, Vector]);
    const [u0, v0, u1, v1] = texture;
    quad.setColor(tint);
    quad.setTexture(uv.map((value, index) => index % 2 ? v0 + value * (v1 - v0) : u0 + value * (u1 - u0)), [u0, v0, u1, v1]);
    mesh.quads.push(quad);
  };
  if (!cull.up) {
    const dx = nw + sw - ne - se, dz = nw + ne - sw - se;
    const moving = Math.abs(dx) + Math.abs(dz) > 1e-5;
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
    const angle = Math.atan2(dx, dz), cos = Math.cos(angle), sin = Math.sin(angle);
    add([[0, sw, 1], [1, se, 1], [1, ne, 0], [0, nw, 0]], moving
      ? uv.flatMap(([u, v]) => [0.5 + ((u - 0.5) * cos - (v - 0.5) * sin) * 0.5,
        0.5 + ((u - 0.5) * sin + (v - 0.5) * cos) * 0.5])
      : uv.flat(), moving ? flow : still);
  }
  // Cutout hosts (open trapdoors, leaves, etc.) can have a visible face on the
  // cell boundary. Water must sit just inside it, not compete for the same depth
  // and flicker over the solid pixels. Keep the vertical edges at 0..1 so full
  // waterfall cells still meet without horizontal gaps.
  const inset = 0.001;
  if (!cull.down) add([[0, inset, 0], [1, inset, 0], [1, inset, 1], [0, inset, 1]], [0, 0, 1, 0, 1, 1, 0, 1], still);
  const side = (direction: keyof Cull, a: Vec3, b: Vec3) => {
    if (cull[direction]) return;
    // Flow sprites are 32px wide: half a sprite covers one 16px block, and
    // individual top UVs follow the sloped edge without stretching the texture.
    add([[a[0], 0, a[2]], [b[0], 0, b[2]], b, a], [0, 0.5, 0.5, 0.5, 0.5, (1 - b[1]) * 0.5, 0, (1 - a[1]) * 0.5], flow);
  };
  side(Direction.NORTH, [1, ne, inset], [0, nw, inset]);
  side(Direction.SOUTH, [0, sw, 1 - inset], [1, se, 1 - inset]);
  side(Direction.EAST, [1 - inset, se, 1], [1 - inset, ne, 0]);
  side(Direction.WEST, [inset, nw, 0], [inset, sw, 1]);
  return mesh;
}
