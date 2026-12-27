import { mat4 } from 'gl-matrix';
import type { Vec3 } from '../types';

export const OrbitViewPreset = {
  Reset: 'reset',
  Isometric: 'isometric',
  Front: 'front',
  Side: 'side',
  Top: 'top',
} as const;

export type OrbitViewPreset = (
  typeof OrbitViewPreset
)[keyof typeof OrbitViewPreset];

export interface OrbitView {
  xRotation: number;
  yRotation: number;
  viewDist: number;
  focus: Vec3;
}

export interface OrbitViewFitOptions {
  aspectRatio?: number;
  verticalFieldOfView?: number;
  margin?: number;
}

// The renderer, drag scale and selection rays must use the same projection.
export const VIEW_FOV = 48 * Math.PI / 180;
const DEFAULT_MARGIN = 1.10;
const MINIMUM_VIEW_DISTANCE = 2;

const PRESET_ROTATIONS: Readonly<Record<OrbitViewPreset, readonly [number, number]>> = {
  reset: [Math.PI / 6, Math.PI / 5],
  isometric: [Math.atan(1 / Math.sqrt(2)), Math.PI / 4],
  front: [0, 0],
  side: [0, Math.PI / 2],
  top: [Math.PI / 2, 0],
};

// Face the broad side of map art and murals, not their one-block edge.
function initialRotation([width, height, length]: Vec3) {
  if (height * 12 <= Math.min(width, length)) return PRESET_ROTATIONS.top;
  if (length * 12 <= Math.min(width, height)) return PRESET_ROTATIONS.front;
  if (width * 12 <= Math.min(length, height)) return PRESET_ROTATIONS.side;
  return PRESET_ROTATIONS.reset;
}

const assertSize = (size: Vec3) => {
  if (size.some((value) => !Number.isFinite(value) || value <= 0)) {
    throw new RangeError('orbit-view bounds must contain positive finite dimensions');
  }
};

const normalizeAspectRatio = (value: number | undefined) => {
  if (value === undefined) return 1;
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError('orbit-view aspect ratio must be positive and finite');
  }
  return Math.min(10, Math.max(0.1, value));
};

const normalizeFieldOfView = (value: number | undefined) => {
  const fieldOfView = value ?? VIEW_FOV;
  if (!Number.isFinite(fieldOfView) || fieldOfView <= 0 || fieldOfView >= Math.PI) {
    throw new RangeError('orbit-view field of view must be between zero and pi radians');
  }
  return fieldOfView;
};

const normalizeMargin = (value: number | undefined) => {
  const margin = value ?? DEFAULT_MARGIN;
  if (!Number.isFinite(margin) || margin < 1) {
    throw new RangeError('orbit-view margin must be finite and at least one');
  }
  return margin;
};

const fitViewDistance = (
  size: Vec3,
  xRotation: number,
  yRotation: number,
  options: OrbitViewFitOptions,
) => {
  const aspectRatio = normalizeAspectRatio(options.aspectRatio);
  const verticalFieldOfView = normalizeFieldOfView(options.verticalFieldOfView);
  const margin = normalizeMargin(options.margin);
  const verticalTangent = Math.tan(verticalFieldOfView / 2);
  const horizontalTangent = verticalTangent * aspectRatio;
  const rotation = mat4.create();
  mat4.rotate(rotation, rotation, xRotation, [1, 0, 0]);
  mat4.rotate(rotation, rotation, yRotation, [0, 1, 0]);

  const half: Vec3 = [size[0] / 2, size[1] / 2, size[2] / 2];
  let requiredDistance = 0;
  for (const xSign of [-1, 1]) {
    for (const ySign of [-1, 1]) {
      for (const zSign of [-1, 1]) {
        const x = half[0] * xSign;
        const y = half[1] * ySign;
        const z = half[2] * zSign;
        const viewX = rotation[0] * x + rotation[4] * y + rotation[8] * z;
        const viewY = rotation[1] * x + rotation[5] * y + rotation[9] * z;
        const viewZ = rotation[2] * x + rotation[6] * y + rotation[10] * z;
        const projectedDistance = Math.max(
          Math.abs(viewX) / horizontalTangent,
          Math.abs(viewY) / verticalTangent,
        );
        requiredDistance = Math.max(
          requiredDistance,
          viewZ + projectedDistance * margin,
        );
      }
    }
  }

  const depthPadding = Math.max(0.25, Math.max(...size) * 0.02);
  return Math.max(MINIMUM_VIEW_DISTANCE, requiredDistance + depthPadding);
};

export const resolveOrbitViewPreset = (
  size: Vec3,
  preset: OrbitViewPreset,
  options: OrbitViewFitOptions = {},
): OrbitView => {
  assertSize(size);
  const rotation = preset === 'reset' ? initialRotation(size) : PRESET_ROTATIONS[preset];
  if (!rotation) throw new TypeError(`unsupported orbit-view preset: ${String(preset)}`);
  const [xRotation, yRotation] = rotation;
  return {
    xRotation,
    yRotation,
    viewDist: fitViewDistance(size, xRotation, yRotation, options),
    focus: [size[0] / 2, size[1] / 2, size[2] / 2],
  };
};
