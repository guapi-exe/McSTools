import { Direction, type Quad } from 'deepslate';
import type { Vec3 } from '../types';

export type TextureAlphaMode = 'invisible' | 'opaque' | 'cutout' | 'translucent';

export interface AtlasPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

const EPSILON = 1e-5;

const clampPixel = (value: number, maximum: number) => (
  Math.max(0, Math.min(maximum, value))
);

export const classifyTextureAlpha = (
  atlas: AtlasPixels,
  textureLimit: readonly [number, number, number, number] | undefined,
  fallback: TextureAlphaMode = 'cutout',
): TextureAlphaMode => {
  if (!textureLimit || atlas.width <= 0 || atlas.height <= 0 || atlas.data.length === 0) {
    return fallback;
  }

  const minU = Math.min(textureLimit[0], textureLimit[2]);
  const maxU = Math.max(textureLimit[0], textureLimit[2]);
  const minV = Math.min(textureLimit[1], textureLimit[3]);
  const maxV = Math.max(textureLimit[1], textureLimit[3]);
  if (![minU, maxU, minV, maxV].every(Number.isFinite) || maxU <= minU || maxV <= minV) {
    return fallback;
  }

  const xStart = clampPixel(Math.floor(minU * atlas.width), atlas.width - 1);
  const xEnd = clampPixel(Math.ceil(maxU * atlas.width) - 1, atlas.width - 1);
  const yStart = clampPixel(Math.floor(minV * atlas.height), atlas.height - 1);
  const yEnd = clampPixel(Math.ceil(maxV * atlas.height) - 1, atlas.height - 1);
  let hasVisiblePixel = false;
  let hasTransparentPixel = false;

  for (let y = yStart; y <= yEnd; y += 1) {
    for (let x = xStart; x <= xEnd; x += 1) {
      const alpha = atlas.data[(y * atlas.width + x) * 4 + 3] ?? 0;
      if (alpha === 0) {
        hasTransparentPixel = true;
      } else {
        hasVisiblePixel = true;
        if (alpha < 255) return 'translucent';
      }
    }
  }

  if (!hasVisiblePixel) return 'invisible';
  return hasTransparentPixel ? 'cutout' : 'opaque';
};

const facePlane = (direction: Direction) => {
  switch (direction) {
    case Direction.UP: return { axis: 1 as const, value: 1, projection: [0, 2] as const };
    case Direction.DOWN: return { axis: 1 as const, value: 0, projection: [0, 2] as const };
    case Direction.NORTH: return { axis: 2 as const, value: 0, projection: [0, 1] as const };
    case Direction.SOUTH: return { axis: 2 as const, value: 1, projection: [0, 1] as const };
    case Direction.WEST: return { axis: 0 as const, value: 0, projection: [2, 1] as const };
    case Direction.EAST: return { axis: 0 as const, value: 1, projection: [2, 1] as const };
  }
};

export const positionsCoverUnitFace = (
  positions: readonly Vec3[],
  direction: Direction,
) => {
  if (positions.length < 3) return false;
  const plane = facePlane(direction);
  if (!positions.every(position => Math.abs(position[plane.axis] - plane.value) <= EPSILON)) {
    return false;
  }

  const projected = positions.map(position => (
    [position[plane.projection[0]], position[plane.projection[1]]] as const
  ));
  const firstAxis = projected.map(position => position[0]);
  const secondAxis = projected.map(position => position[1]);
  if (Math.min(...firstAxis) > EPSILON || Math.max(...firstAxis) < 1 - EPSILON) return false;
  if (Math.min(...secondAxis) > EPSILON || Math.max(...secondAxis) < 1 - EPSILON) return false;

  let twiceArea = 0;
  for (let index = 0; index < projected.length; index += 1) {
    const current = projected[index];
    const next = projected[(index + 1) % projected.length];
    twiceArea += current[0] * next[1] - next[0] * current[1];
  }
  return Math.abs(twiceArea) / 2 >= 1 - EPSILON;
};

export const quadCoversUnitFace = (quad: Quad, direction: Direction) => (
  positionsCoverUnitFace(
    quad.vertices().map(vertex => [vertex.pos.x, vertex.pos.y, vertex.pos.z]),
    direction,
  )
);
