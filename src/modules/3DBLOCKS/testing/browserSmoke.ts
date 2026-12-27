import { mat4 } from 'gl-matrix';
import {
  BlockDefinition,
  BlockModel,
  Identifier,
  TextureAtlas,
  type BlockFlags,
  type ItemRenderingContext,
  type ItemStack,
} from 'deepslate';
import { BlockWorld } from '../core/BlockWorld';
import { ThreeDBlocksRenderer } from '../renderer/ThreeDBlocksRenderer';
import { ChunkMeshBuilder } from '../renderer/ChunkMeshBuilder';
import { fluidKindForBlockState, sampleFluidHeights } from '../renderer/FluidSurface';
import type { RendererStats, ThreeDBlocksResources, Vec3 } from '../types';

export interface ThreeDBlocksSmokeResult {
  passed: boolean;
  context: 'webgl2' | 'webgl';
  size: Vec3;
  nonEmptyPixels: number;
  eagerStats: RendererStats;
  lazyStats: RendererStats;
  renderDistanceLimited: boolean;
  lazyUploadWorked: boolean;
  durationMs: number;
}

const createCubeModel = (height = 16) => BlockModel.fromJson({
  textures: { all: 'minecraft:block/smoke' },
  elements: [{
    from: [0, 0, 0],
    to: [16, height, 16],
    faces: {
      up: { texture: '#all', cullface: 'up' },
      down: { texture: '#all', cullface: 'down' },
      north: { texture: '#all', cullface: 'north' },
      south: { texture: '#all', cullface: 'south' },
      west: { texture: '#all', cullface: 'west' },
      east: { texture: '#all', cullface: 'east' },
    },
  }],
});

const createSmokeAtlas = () => {
  const image = new ImageData(16, 16);
  for (let i = 0; i < image.data.length; i += 4) {
    image.data[i] = 168;
    image.data[i + 1] = 210;
    image.data[i + 2] = 95;
    image.data[i + 3] = 255;
  }
  return new TextureAtlas(image, {
    'minecraft:block/smoke': [0, 0, 1, 1],
  });
};

const createSmokeResources = (): ThreeDBlocksResources => {
  const atlas = createSmokeAtlas();
  const blockDefinition = BlockDefinition.fromJson({
    variants: {
      '': { model: 'minecraft:block/smoke_cube' },
    },
  });
  const blockModel = createCubeModel();
  const blockDefinitions = new Map([
    ['minecraft:stone', blockDefinition],
    ['minecraft:glass', blockDefinition],
    ['minecraft:oak_slab', BlockDefinition.fromJson({variants: {'': {model: 'minecraft:block/smoke_slab'}}})],
  ]);
  const blockModels = new Map([
    ['minecraft:block/smoke_cube', blockModel],
    ['minecraft:block/smoke_slab', createCubeModel(8)],
  ]);

  return {
    getBlockDefinition(id: Identifier) {
      return blockDefinitions.get(id.toString()) ?? null;
    },
    getBlockModel(id: Identifier) {
      return blockModels.get(id.toString()) ?? null;
    },
    getTextureUV(id: Identifier) {
      return atlas.getTextureUV(id);
    },
    getTextureAtlas() {
      return atlas.getTextureAtlas();
    },
    getPixelSize() {
      return atlas.getPixelSize();
    },
    getBlockFlags(id: Identifier): BlockFlags | null {
      if (id.toString() === 'minecraft:glass') {
        return { opaque: false, semi_transparent: true };
      }
      return { opaque: id.toString() === 'minecraft:stone' };
    },
    getBlockProperties() {
      return null;
    },
    getDefaultBlockProperties() {
      return {};
    },
    getItemModel() {
      return null;
    },
    getItemComponents() {
      return null;
    },
    getItemTint() {
      return undefined;
    },
    getItemModelResolver() {
      return null;
    },
    getItemDefinitions() {
      return null;
    },
    getItemRenderingContext(_item?: ItemStack): ItemRenderingContext {
      return {};
    },
  } as ThreeDBlocksResources;
};

const addSmokeBlocks = (addBlock: (pos: Vec3, id: string) => void) => {
  const size: Vec3 = [32, 16, 32];
  for (let x = 0; x < size[0]; x += 1) {
    for (let z = 0; z < size[2]; z += 1) {
      for (let y = 0; y < 5; y += 1) {
        addBlock([x, y, z], 'minecraft:stone');
      }
      if (x % 6 === 0 && z % 6 === 0) {
        for (let y = 5; y < 12; y += 1) {
          addBlock([x, y, z], 'minecraft:glass');
        }
      }
    }
  }
  return size;
};

const createSmokeWorld = () => {
  const size: Vec3 = [32, 16, 32];
  const world = new BlockWorld(size);
  addSmokeBlocks((pos, id) => world.addBlock(pos, id));
  return world;
};

const verifyDenseLayer = (world: BlockWorld) => {
  const slice = world.withLayers(2, 2);
  for (const size of [8, 10, 16, 24]) {
    const seen = new Set<number>();
    for (const chunk of slice.getChunkPositions(size)) {
      for (const {pos: [x, y, z], state} of slice.iterateBlocksInChunk(chunk, size)) {
        const index = x * 32 + z;
        if (y !== 2 || x < 0 || x >= 32 || z < 0 || z >= 32 || seen.has(index) || state.getName().toString() !== 'minecraft:stone')
          throw new Error(`Incorrect dense layer intersection for chunk size ${size}`);
        seen.add(index);
      }
    }
    if (seen.size !== 32 * 32) throw new Error(`Missing cells in dense layer for chunk size ${size}`);
  }
};

const createView = (size: Vec3) => {
  const view = mat4.create();
  mat4.translate(view, view, [0, 0, -72]);
  mat4.rotate(view, view, -0.62, [1, 0, 0]);
  mat4.rotate(view, view, 0.72, [0, 1, 0]);
  mat4.translate(view, view, [-size[0] / 2, -size[1] / 2, -size[2] / 2]);
  return view;
};

const countNonEmptyPixels = (gl: WebGLRenderingContext | WebGL2RenderingContext) => {
  const { width, height } = gl.canvas as HTMLCanvasElement;
  const pixels = new Uint8Array(width * height * 4);
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

  let count = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    if (pixels[i + 3] > 0) {
      count += 1;
    }
  }
  return count;
};

const createCanvas = () => {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 384;
  canvas.style.cssText = 'position:fixed;left:-10000px;top:0;width:512px;height:384px;';
  document.body.appendChild(canvas);
  return canvas;
};

const getContext = (canvas: HTMLCanvasElement) => {
  const webgl2 = canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false });
  if (webgl2) return { gl: webgl2, context: 'webgl2' as const };

  const webgl = canvas.getContext('webgl', { preserveDrawingBuffer: true, antialias: false });
  if (webgl) return { gl: webgl, context: 'webgl' as const };

  throw new Error('3DBLOCKS smoke test requires WebGL');
};

const reportResult = (result: ThreeDBlocksSmokeResult | Error) => {
  const target = document.getElementById('three-dblocks-smoke-result') ?? document.createElement('pre');
  target.id = 'three-dblocks-smoke-result';
  target.textContent = JSON.stringify(
    result instanceof Error
      ? { passed: false, error: result.message, stack: result.stack }
      : result,
    null,
    2,
  );
  document.body.appendChild(target);
};

const postResultIfRequested = async (payload: unknown) => {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('3dblocksSmokeReport')) return;

  await fetch('/__3dblocks_smoke_result', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  }).catch((error) => {
    console.warn('[3DBLOCKS smoke] result POST failed', error);
  });
};

const verifyPreviewLayers = async (gl: WebGLRenderingContext | WebGL2RenderingContext, resources: ThreeDBlocksResources) => {
  const world = new BlockWorld([32, 48, 16]);
  world.addBlock([0, 15, 0], 'minecraft:stone').addBlock([0, 16, 0], 'minecraft:stone');
  world.addBlock([0, 32, 0], 'minecraft:stone');
  const cut = world.withLayers(0, 15), taller = world.withLayers(0, 16);
  const dirty = world.changedLayerChunks(cut, taller, 16);
  if (dirty.length !== 2 || !dirty.some(pos => pos[1] === 0) || !dirty.some(pos => pos[1] === 1))
    throw new Error('A layer change must rebuild both sides of a chunk boundary');
  const renderer = new ThreeDBlocksRenderer(gl, cut, resources, {chunkSize: 16});
  try {
    if (renderer.getStats().triangles !== 12) throw new Error('The cut surface is missing');
    await renderer.setLayerView(taller, dirty, 1200, new AbortController().signal);
    if (renderer.getStats().triangles !== 20) throw new Error('The shared solid face was retained');
    const cancelled = new AbortController();
    cancelled.abort();
    await renderer.setLayerView(cut, dirty, 1, cancelled.signal).then(
      () => { throw new Error('A cancelled slice was published'); },
      error => { if (error.name !== 'AbortError') throw error; });
    if (renderer.getStats().triangles !== 20) throw new Error('Cancellation changed the displayed geometry');
  } finally {
    renderer.dispose();
  }

  const wet = new BlockWorld([32, 24, 2]);
  wet.addBlock([15, 15, 0], 'minecraft:bubble_column').addBlock([16, 15, 0], 'minecraft:water', {level: '4'});
  wet.addBlock([15, 16, 0], 'minecraft:water');
  wet.addBlock([14, 15, 0], 'minecraft:oak_slab', {waterlogged: 'true'});
  const slice = wet.withLayers(15, 15);
  const left = slice.getBlock([15, 15, 0])!, right = slice.getBlock([16, 15, 0])!;
  const a = sampleFluidHeights(slice, left, 'water', () => false);
  const b = sampleFluidHeights(slice, right, 'water', () => false);
  if (fluidKindForBlockState(left.state) !== 'water' || slice.getBlock([15, 16, 0]) ||
      a[2] !== b[1] || a[3] !== b[0] || a.some(h => h !== 1))
    throw new Error('Fluid seam or physical water level changed on slicing');
  const [leftChunk] = new ChunkMeshBuilder(gl, slice, resources, 16).buildChunks([[0, 0, 0]]);
  if (!leftChunk.solid?.triangleCount || !leftChunk.transparent?.triangleCount)
    throw new Error('A waterlogged slab must have both a host mesh and a fluid surface');
};

export const runThreeDBlocksBrowserSmoke = async (): Promise<ThreeDBlocksSmokeResult> => {
  const aliases = new BlockWorld([4,1,1]);
  aliases.addBlock([0,0,0], 'minecraft:slime');
  aliases.addBlock([1,0,0], 'minecraft:piston');
  aliases.addBlock([2,0,0], 'minecraft:stickyPistonArmCollision', { facing_direction: 4 });
  aliases.addBlock([3,0,0], 'test:slime');
  if (aliases.getBlockState([0,0,0])?.getName().toString() !== 'minecraft:slime_block'
    || aliases.getBlockState([1,0,0])?.getProperty('extended') !== 'false'
    || aliases.getBlockState([2,0,0])?.getProperty('facing') !== 'east'
    || aliases.getBlockState([2,0,0])?.getProperty('type') !== 'sticky'
    || aliases.getBlockState([3,0,0])?.getName().toString() !== 'test:slime') {
    throw new Error('BE preview aliases or custom namespaces regressed');
  }
  const start = performance.now();
  const canvas = createCanvas();
  const { gl, context } = getContext(canvas);
  const resources = createSmokeResources();
  await verifyPreviewLayers(gl, resources);
  const world = createSmokeWorld();
  verifyDenseLayer(world);
  const view = createView(world.getSize());

  const eagerRenderer = new ThreeDBlocksRenderer(gl, world, resources, {
    chunkSize: 8,
    lazyUpload: false,
    versionTag: '3DBLOCKS-smoke-eager',
  });
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  eagerRenderer.drawStructure(view);
  eagerRenderer.drawGrid(view);
  const nonEmptyPixels = countNonEmptyPixels(gl);
  const eagerStats = eagerRenderer.getStats();
  eagerRenderer.dispose();

  const visibilityWorld = new BlockWorld([8, 8, 40]);
  visibilityWorld.addBlock([4, 4, 4], 'minecraft:stone');
  visibilityWorld.addBlock([4, 4, 12], 'minecraft:stone').addBlock([3, 4, 12], 'minecraft:glass');
  visibilityWorld.addBlock([4, 4, 28], 'minecraft:glass');
  const lazyRenderer = new ThreeDBlocksRenderer(gl, visibilityWorld, resources, {
    chunkSize: 8,
    lazyUpload: true,
    renderDistanceChunks: 1,
    versionTag: '3DBLOCKS-smoke-lazy',
  });
  const beforeLazyDraw = lazyRenderer.getStats();
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  const eye: Vec3 = [4, 4, 20];
  const forward = mat4.lookAt(mat4.create(), eye, [4, 4, 0], [0, 1, 0]);
  lazyRenderer.drawStructure(forward);
  const lazyStats = lazyRenderer.getStats();
  lazyRenderer.drawStructure(mat4.lookAt(mat4.create(), eye, [4, 4, 40], [0, 1, 0]));
  const reverseStats = lazyRenderer.getStats();
  lazyRenderer.setRenderDistanceChunks(Infinity);
  lazyRenderer.drawStructure(forward);
  const unlimitedStats = lazyRenderer.getStats();
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  lazyRenderer.drawStructure(forward);
  const redrawStats = lazyRenderer.getStats();
  const redrawPixels = countNonEmptyPixels(gl);
  lazyRenderer.dispose();
  canvas.remove();

  const lazyUploadWorked = beforeLazyDraw.gpuChunks === 0 && lazyStats.gpuChunks === 1 &&
    reverseStats.gpuChunks === 2 && unlimitedStats.gpuChunks === 3 && redrawStats.gpuChunks === 3 &&
    lazyStats.drawCalls === 2 && reverseStats.drawCalls === 1 && unlimitedStats.drawCalls === 3 &&
    redrawStats.drawCalls === 3 && redrawPixels > 0;
  const renderDistanceLimited = lazyStats.visibleChunks === 1 && reverseStats.visibleChunks === 1 &&
    unlimitedStats.visibleChunks === 2;
  const passed = eagerStats.triangles > 0
    && eagerStats.chunkCount > 0
    && eagerStats.gpuChunks === eagerStats.chunkCount
    && nonEmptyPixels > 0
    && lazyUploadWorked
    && renderDistanceLimited;

  return {
    passed,
    context,
    size: world.getSize(),
    nonEmptyPixels,
    eagerStats,
    lazyStats,
    renderDistanceLimited,
    lazyUploadWorked,
    durationMs: performance.now() - start,
  };
};

export const runAndReportThreeDBlocksBrowserSmoke = async () => {
  try {
    const result = await runThreeDBlocksBrowserSmoke();
    window.__threeDBlocksSmokeResult = result;
    document.body.dataset.threeDblocksSmoke = result.passed ? 'passed' : 'failed';
    reportResult(result);
    await postResultIfRequested(result);
    return result;
  } catch (error) {
    const err = error instanceof Error ? error : new Error(String(error));
    const payload = { passed: false as const, error: err.message, stack: err.stack };
    window.__threeDBlocksSmokeResult = payload;
    document.body.dataset.threeDblocksSmoke = 'failed';
    reportResult(err);
    await postResultIfRequested(payload);
    throw err;
  }
};

declare global {
  interface Window {
    __threeDBlocksSmokeResult?: ThreeDBlocksSmokeResult | { passed: false; error: string; stack?: string };
  }
}
