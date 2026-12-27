// A vertex stores XYZ and barycentric A,B (C = 1 - A - B). Splitting a convex
// polygon by six planes adds at most six vertices to the original three.
const STRIDE = 5
const EPSILON = 1e-8
type Visit = (offset: number, index: number, a: number, b: number, c: number) => void

/** Clip a convex polygon to one side of a grid plane, carrying UV/color weights. */
function clip(src: Float64Array, n: number, axis: number, plane: number, sign: number, dst: Float64Array) {
  let count = 0
  let prev = n - STRIDE
  for (let curr = 0; curr < n; curr += STRIDE) {
    const a = (src[prev + axis] - plane) * sign
    const b = (src[curr + axis] - plane) * sign
    if ((a < 0 && b > 0) || (a > 0 && b < 0)) {
      const t = a / (a - b)
      for (let k = 0; k < STRIDE; k++) dst[count++] = src[prev + k] + (src[curr + k] - src[prev + k]) * t
    }
    if (b >= 0) for (let k = 0; k < STRIDE; k++) dst[count++] = src[curr + k]
    prev = curr
  }
  return count
}

/** Visit each voxel crossed by a triangle once. Clip one axis at a time, so a
 * thin diagonal face doesn't require iterating its entire 3D bounding box.
 * Buffers are shared across all triangles and cells for this worker job. */
export function createTriangleGrid(size: [number,number,number], colored: boolean, visit: Visit) {
  const buffers = Array.from({length: 7}, () => new Float64Array(9 * STRIDE))
  const strides = [1, size[0] * size[2], size[0]] // dense YZX
  let offset = 0
  function slice(axis: number, count: number, base: number) {
    const src = buffers[2 * axis]
    const middle = buffers[2 * axis + 1]
    const dst = buffers[2 * axis + 2]
    let min = Infinity, max = -Infinity
    for (let i = axis; i < count; i += STRIDE) {
      min = Math.min(min, src[i]); max = Math.max(max, src[i])
    }
    // Do not thicken plane-aligned faces that land exactly on a half-cell.
    const first = Math.min(size[axis]-1, Math.max(0, Math.floor(min + .5 + EPSILON)))
    const last = Math.min(size[axis]-1, Math.max(first, Math.floor(max + .5 - EPSILON)))
    for (let cell = first; cell <= last; cell++) {
      const key = base + cell * strides[axis]
      if (axis === 2 && !colored) {
        // A convex polygon intersects every interval between its extrema.
        visit(offset, key, 0, 0, 0)
        continue
      }
      const remaining = clip(src, count, axis, cell - .5, 1, middle)
      const length = clip(middle, remaining, axis, cell + .5, -1, dst)
      if (!length) continue
      if (axis < 2) { slice(axis + 1, length, key); continue }
      // Average clipped vertices to obtain a sample inside this cell and face.
      let a = 0, b = 0
      for (let i = 0; i < length; i += STRIDE) { a += dst[i+3]; b += dst[i+4] }
      a *= STRIDE / length; b *= STRIDE / length
      visit(offset, key, a, b, 1 - a - b)
    }
  }
  return (xyz: Float32Array, t: number) => {
    offset = t
    const src = buffers[0]
    for (let v = 0; v < 3; v++) {
      for (let d = 0; d < 3; d++) src[v * STRIDE + d] = xyz[t + v * 3 + d]
      src[v * STRIDE + 3] = v === 0 ? 1 : 0
      src[v * STRIDE + 4] = v === 1 ? 1 : 0
    }
    slice(0, 3 * STRIDE, 0)
  }
}
