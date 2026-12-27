<script setup lang="ts">
import {computed, defineAsyncComponent, onActivated, onDeactivated, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import {open as openDialog} from "@tauri-apps/plugin-dialog";
import {fetchSchematicPreviewData, type SchematicPreviewData} from "../../modules/schematic_data.ts";
import type {EditRegion, EditorPoint, PickMode, WorkPlane} from '../../modules/blueprint_editor';
import {hitRegionFace, moveRegionFace, pickWorkPlane, rayAxisParameter, type RegionFace} from '../../modules/editor_geometry';
const BlueprintEditor = defineAsyncComponent(() => import('./BlueprintEditor.vue'));
const editor = ref<{getPreview: () => SchematicPreviewData | null; pick: (pos: EditorPoint, id?: string) => void; adjustRegion: (region: EditRegion) => void; selectMaterial: (id: string) => void} | null>(null);
const editorOpened = ref(false);
const editorVisible = ref(false);
const editorModified = ref(false);
const componentActive = ref(true);
const editorRegion = shallowRef<EditRegion | null>(null);
const editorPickMode = ref<PickMode>(null);
const editorWorkPlane = shallowRef<WorkPlane | null>(null);
const editorDragMode = ref(false);
let editorHighlightId: string | null = null;
let regionDrag: {face: RegionFace; start: number; region: EditRegion} | null = null;
const toggleEditor = () => { editorOpened.value = true; editorVisible.value = !editorVisible.value; };
import {schematic_id, schematicData} from "../../modules/tools_data.ts";
import {toast} from "../../modules/others.ts";
import {getIconUrl} from '../../modules/block_icons'
import {
  BlockWorld,
  InteractiveCanvas,
  ThreeDBlocksRenderer,
  blockResources,
  ensureThreeDBlocksResources,
  exportObjStructurePackageToDirectory,
  loadThreeDBlocksResources,
  type ObjStructureExportProgress,
  type Vec3,
} from "../../modules/3DBLOCKS";
import {
  currentLayer,
  camera_l,
  interactiveCanvas,
  size_l,
  loading_threeD,
  structure_l,
  structureRenderer,
  gl_ctx
} from "../../modules/threeD_data.ts"
import {resolveOrbitViewPreset} from '../../modules/3DBLOCKS/runtime/viewPresets';
import {materialName} from '../../modules/materials/block_names';
import { useI18n } from 'vue-i18n';
import {useTheme} from 'vuetify'
const { t: $t, locale } = useI18n();
const theme = useTheme()
const canvasColor = computed<Vec3>(() => theme.current.value.dark ? [0.076, 0.109, 0.099] : [0.942, 0.957, 0.951])
watch(canvasColor, () => { if (componentActive.value) interactiveCanvas.value?.redraw() })
const materialCounts = shallowRef<Map<string, number>>(new Map());
const materialSearch = ref('');
const sortedMaterials = computed(() => Array.from(materialCounts.value,
  ([id, count]) => ({id, count, name: materialName(id, locale.value)}))
  .sort((a, b) => b.count - a.count || a.id.localeCompare(b.id)));
const materialOverview = computed(() => {
  const term = (materialSearch.value ?? '').trim().toLowerCase();
  return term ? sortedMaterials.value.filter(item => item.id.toLowerCase().includes(term) || item.name.toLowerCase().includes(term))
    : sortedMaterials.value;
});
const selectedMaterialId = ref<string | null>(null);
const progress = ref(0)
const sureLoading = ref<boolean>(false);
const showMaterialList = ref(window.matchMedia('(min-width: 720px)').matches);
const exportingView = ref(false);
const exportingObjPackage = ref(false);
const objExportProgress = ref<ObjStructureExportProgress | null>(null);
const exportdata = ref(false);
const previewFullscreen = ref(false);
const exportMenu = ref(false);

const LARGE_VOLUME_THRESHOLD = 100 * 100 * 100;
const LARGE_BLOCK_THRESHOLD = 250_000;
const PARSE_SLICE_SIZE = 20_000;
const MESH_BUILD_SLICE_SIZE = 1_200;
const MATERIAL_HIGHLIGHT_SLICE_SIZE = 25_000;

let activeRunId = 0;
let activeAbortController: AbortController | null = null;
let activeLayerAbortController: AbortController | null = null;
let activeObjExportAbortController: AbortController | null = null;
let materialHighlightTaskId = 0;

const isAbortError = (error: unknown) => (
  error instanceof DOMException && error.name === 'AbortError'
);

const throwIfStale = (runId: number, signal?: AbortSignal) => {
  if (signal?.aborted || runId !== activeRunId) {
    throw new DOMException('3D preview task aborted', 'AbortError');
  }
};

const yieldToUi = async (runId: number, signal?: AbortSignal) => {
  await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
  throwIfStale(runId, signal);
};

const startPreviewTask = () => {
  activeAbortController?.abort();
  activeLayerAbortController?.abort();
  activeAbortController = new AbortController();
  activeLayerAbortController = null;
  activeRunId += 1;
  return {runId: activeRunId, signal: activeAbortController.signal};
};

const abortPreviewTask = () => {
  activeAbortController?.abort();
  activeLayerAbortController?.abort();
  activeObjExportAbortController?.abort();
  activeAbortController = null;
  activeLayerAbortController = null;
  activeObjExportAbortController = null;
  activeRunId += 1;
};

const formatExportBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
};

const objExportPercent = computed(() => {
  const percent = objExportProgress.value?.percent ?? 0;
  return Math.max(0, Math.min(100, Math.round(percent)));
});

const objExportStatusText = computed(() => {
  const status = objExportProgress.value;
  if (!status) return $t('toolsThreeD.objExportPreparing');

  if (status.stage === 'geometry') {
    return $t('toolsThreeD.objExportGeometryProgress', {
      built: status.builtChunks,
      total: status.totalChunks,
      triangles: status.triangleCount,
      size: formatExportBytes(status.bytesWritten),
    });
  }

  const keyByStage: Record<Exclude<typeof status.stage, 'geometry'>, string> = {
    prepare: 'toolsThreeD.objExportPreparing',
    material: 'toolsThreeD.objExportWritingMaterial',
    texture: 'toolsThreeD.objExportWritingTexture',
    done: 'toolsThreeD.objExportFinalizing',
  };
  return $t(keyByStage[status.stage]);
});

const cancelObjExport = () => {
  activeObjExportAbortController?.abort();
};

const hoveredBlock = ref<{
  pos: [number, number, number], 
  id: string, 
  properties: Record<string, any>,
  items?: Array<{id: string, count: number, slot: number}>
} | null>(null);
const showBlockInfo = ref(false);

const tileEntitiesMap = shallowRef<Map<string, any>>(new Map());

const rayIntersectBounds = (
  rayOrigin: [number, number, number],
  rayDir: [number, number, number],
  boxMin: [number, number, number],
  boxMax: [number, number, number]
): { entry: number, exit: number } | null => {
  let entry = -Infinity;
  let exit = Infinity;

  for (let i = 0; i < 3; i++) {
    if (Math.abs(rayDir[i]) < 1e-8) {
      if (rayOrigin[i] < boxMin[i] || rayOrigin[i] > boxMax[i]) {
        return null;
      }
      continue;
    }

    const t1 = (boxMin[i] - rayOrigin[i]) / rayDir[i];
    const t2 = (boxMax[i] - rayOrigin[i]) / rayDir[i];
    entry = Math.max(entry, Math.min(t1, t2));
    exit = Math.min(exit, Math.max(t1, t2));
    if (entry > exit) return null;
  }

  if (exit < 0) return null;
  return {entry, exit};
};

const extractItemsFromNbt = (nbt: any): Array<{id: string, count: number, slot: number}> | undefined => {
  if (!nbt) return undefined;
  
  let items: any[] | undefined;
  if (nbt.type === 'Compound' && nbt.value) {
    const itemsField = nbt.value.Items;
    if (itemsField?.type === 'List' && Array.isArray(itemsField.value)) {
      items = itemsField.value;
    }
  } else if (nbt.Items && Array.isArray(nbt.Items)) {
    items = nbt.Items;
  }
  
  if (!items || items.length === 0) return undefined;
  
  return items.map((item: any) => {
    if (item.type === 'Compound' && item.value) {
      const v = item.value;
      return {
        id: v.id?.value || v.Name?.value || '',
        count: v.Count?.value || v.count?.value || 1,
        slot: v.Slot?.value ?? 0
      };
    }
    return {
      id: item.id || item.Name || '',
      count: item.Count || item.count || 1,
      slot: item.Slot ?? 0
    };
  });
};

const raycastBlocks = (
  rayOrigin: [number, number, number],
  rayDir: [number, number, number]
): { pos: [number, number, number], id: string, properties: Record<string, any>, items?: Array<{id: string, count: number, slot: number}> } | null => {
  const world = structure_l.value;
  const size = size_l.value;
  if (!world || !size) return null;

  const boundsHit = rayIntersectBounds(rayOrigin, rayDir, [0, world.minY, 0], [size[0], world.maxY + 1, size[2]]);
  if (boundsHit === null) return null;

  const startT = Math.max(0, boundsHit.entry);
  const start: Vec3 = [
    rayOrigin[0] + rayDir[0] * (startT + 1e-5),
    rayOrigin[1] + rayDir[1] * (startT + 1e-5),
    rayOrigin[2] + rayDir[2] * (startT + 1e-5),
  ];
  let x = Math.floor(start[0]);
  let y = Math.floor(start[1]);
  let z = Math.floor(start[2]);

  const stepX = rayDir[0] > 0 ? 1 : -1;
  const stepY = rayDir[1] > 0 ? 1 : -1;
  const stepZ = rayDir[2] > 0 ? 1 : -1;
  const tDeltaX = rayDir[0] !== 0 ? Math.abs(1 / rayDir[0]) : Infinity;
  const tDeltaY = rayDir[1] !== 0 ? Math.abs(1 / rayDir[1]) : Infinity;
  const tDeltaZ = rayDir[2] !== 0 ? Math.abs(1 / rayDir[2]) : Infinity;
  let tMaxX = rayDir[0] !== 0 ? (((rayDir[0] > 0 ? x + 1 : x) - rayOrigin[0]) / rayDir[0]) : Infinity;
  let tMaxY = rayDir[1] !== 0 ? (((rayDir[1] > 0 ? y + 1 : y) - rayOrigin[1]) / rayDir[1]) : Infinity;
  let tMaxZ = rayDir[2] !== 0 ? (((rayDir[2] > 0 ? z + 1 : z) - rayOrigin[2]) / rayDir[2]) : Infinity;
  const maxSteps = Math.max(1, size[0] + size[1] + size[2] + 16);
  let currentT = startT;

  for (let step = 0; step < maxSteps; step += 1) {
    if (currentT > boundsHit.exit) break;
    if (x < 0 || y < 0 || z < 0 || x >= size[0] || y >= size[1] || z >= size[2]) {
      break;
    }

    const pos: Vec3 = [x, y, z];
    const block = world.getBlock(pos);
    if (block) {
      const key = `${x},${y},${z}`;
      const nbt = tileEntitiesMap.value.get(key);
      return {
        pos,
        id: block.state.getName().toString(),
        properties: block.state.getProperties(),
        items: extractItemsFromNbt(nbt),
      };
    }

    if (tMaxX <= tMaxY && tMaxX <= tMaxZ) {
      x += stepX;
      currentT = tMaxX;
      tMaxX += tDeltaX;
    } else if (tMaxY <= tMaxZ) {
      y += stepY;
      currentT = tMaxY;
      tMaxY += tDeltaY;
    } else {
      z += stepZ;
      currentT = tMaxZ;
      tMaxZ += tDeltaZ;
    }
  }

  return null;
};

type ViewType = 'free' | 'isometric' | 'front' | 'side' | 'top';
const views = [
  {id: 'free', icon: 'mdi-fit-to-screen', label: 'fitView'},
  {id: 'isometric', icon: 'mdi-cube-outline', label: 'isometricView'},
  {id: 'front', icon: 'mdi-axis-z-arrow', label: 'frontView'},
  {id: 'side', icon: 'mdi-axis-x-arrow', label: 'sideView'},
  {id: 'top', icon: 'mdi-axis-y-arrow', label: 'topView'},
] as const;
const currentView = ref<ViewType>('free');
const sliceMode = ref<'all' | 'range' | 'single'>('all');
const sliceModes = ['all', 'range', 'single'] as const;
const maxLayer = computed(() => Math.max(0, (size_l.value?.[1] ?? 1) - 1));
const showGrid = ref(false);
const orbitControls = ref(true);
const busySlice = ref(false);
const previewShell = ref<HTMLElement | null>(null);
const canvasElement = ref<HTMLCanvasElement | null>(null);
let layerFrame = 0;
let fullWorld: BlockWorld | null = null;
let countsByLayer = new Map<number, Map<string, number>>();
let allCounts = new Map<string, number>();

const setMode = (mode: typeof sliceMode.value) => {
  sliceMode.value = mode;
  if (mode === 'all') currentLayer.value = maxLayer.value;
};
const setLayer = (y: number) => {
  if (sliceMode.value === 'all') sliceMode.value = 'range';
  currentLayer.value = Math.max(0, Math.min(maxLayer.value, y));
};
const layerView = () => {
  const top = sliceMode.value === 'all' ? maxLayer.value : currentLayer.value;
  return fullWorld!.withLayers(sliceMode.value === 'single' ? top : 0, top);
};
const materialsInView = (world: BlockWorld) => {
  if (world.minY === 0 && world.maxY === maxLayer.value) return allCounts;
  if (world.minY === world.maxY) return countsByLayer.get(world.minY) ?? new Map<string, number>();
  const counts = new Map<string, number>();
  for (const [y, layer] of countsByLayer) {
    if (y < world.minY || y > world.maxY) continue;
    for (const [id, count] of layer) counts.set(id, (counts.get(id) ?? 0) + count);
  }
  return counts;
};

const clearSelectedMaterialHighlight = (clearSelection = true, redraw = true) => {
  materialHighlightTaskId += 1;
  if (clearSelection) selectedMaterialId.value = null;
  structureRenderer.value?.clearSelectionHighlights();
  if (redraw) interactiveCanvas.value?.redraw();
};

const refreshSelectedMaterialHighlight = async (
  runId: number = activeRunId,
  signal: AbortSignal | undefined = activeAbortController?.signal,
) => {
  const materialId = selectedMaterialId.value;
  const renderer = structureRenderer.value;
  const world = structure_l.value;

  if (!materialId || !renderer || !world) {
    clearSelectedMaterialHighlight(false);
    return;
  }

  const taskId = ++materialHighlightTaskId;
  const positions: Vec3[] = [];
  let index = 0;
  for (const block of world.iterateBlocks()) {
    if (taskId !== materialHighlightTaskId || selectedMaterialId.value !== materialId) return;

    if (block.state.getName().toString() === materialId) {
      positions.push([block.pos[0], block.pos[1], block.pos[2]]);
    }

    if (++index % MATERIAL_HIGHLIGHT_SLICE_SIZE === 0) {
      await yieldToUi(runId, signal);
    }
  }

  if (taskId !== materialHighlightTaskId || selectedMaterialId.value !== materialId) return;
  renderer.setSelectionHighlightPositions(positions);
  interactiveCanvas.value?.redraw();
};

const toggleMaterialHighlight = (materialId: string) => {
  if (selectedMaterialId.value === materialId) {
    clearSelectedMaterialHighlight();
    return;
  }

  selectedMaterialId.value = materialId;
  void refreshSelectedMaterialHighlight().catch((error) => {
    if (!isAbortError(error)) {
      console.error('[3DBLOCKS] material highlight failed', error);
    }
  });
};

const scheduleLayerUpdate = () => {
  if (loading_threeD.value || !fullWorld || !structureRenderer.value) return;
  activeLayerAbortController?.abort();
  if (layerFrame) cancelAnimationFrame(layerFrame);
  busySlice.value = true;
  const runId = activeRunId;
  layerFrame = requestAnimationFrame(async () => {
    layerFrame = 0;
    const controller = new AbortController();
    activeLayerAbortController = controller;
    try {
      const previous = structure_l.value!;
      const next = layerView();
      if (previous.minY === next.minY && previous.maxY === next.maxY) return;
      const renderer = structureRenderer.value!;
      const chunks = fullWorld!.changedLayerChunks(previous, next, renderer.getChunkSize());
      await renderer.setLayerView(next, chunks, MESH_BUILD_SLICE_SIZE, controller.signal);
      throwIfStale(runId, controller.signal);
      structure_l.value = next;
      materialCounts.value = materialsInView(next);
      hoveredBlock.value = null;
      showBlockInfo.value = false;
      clearSelectedMaterialHighlight(false, false);
      interactiveCanvas.value?.redraw();
      await refreshSelectedMaterialHighlight(runId, activeAbortController?.signal);
    } catch (error) {
      if (!isAbortError(error)) toast.error($t('toolsThreeD.error', {error: String(error)}));
    } finally {
      if (activeLayerAbortController === controller) {
        activeLayerAbortController = null;
        if (!layerFrame) busySlice.value = false;
      }
    }
  });
};

const loadStructure = async (runId: number, signal: AbortSignal, override?: SchematicPreviewData) => {
  const data = override ?? editor.value?.getPreview() ?? await fetchSchematicPreviewData(schematic_id.value);
  throwIfStale(runId, signal);
  const {width, height, length} = data.size;
  const world = new BlockWorld([width, height, length]);
  const palette = data.palette.map(state => world.registerState(state.id, state.properties));
  const materialIds = data.palette.map(({id}) => id.includes(':') ? id : `minecraft:${id}`);
  const perLayer = new Map<number, Map<string, number>>();
  const totals = new Map<string, number>();
  const tileEntities = new Map<string, unknown>();
  for (const [i, te] of (data.tile_entities_list?.elements ?? []).entries()) {
    const {x, y, z} = te.pos;
    tileEntities.set(`${x},${y},${z}`, te.nbt);
    if ((i + 1) % PARSE_SLICE_SIZE === 0) await yieldToUi(runId, signal);
  }
  const flat = data.blocks;
  for (let i = 0; i < flat.length; i += 4) {
    const y = flat[i + 1], index = flat[i + 3];
    if (palette[index]) {
      const previous = world.setIndexedBlock([flat[i], y, flat[i + 2]], palette[index]);
      const id = materialIds[index];
      let counts = perLayer.get(y);
      if (!counts) perLayer.set(y, counts = new Map());
      if (previous) {
        const oldId = previous.getName().toString();
        for (const map of [counts, totals]) {
          const remaining = map.get(oldId)! - 1;
          if (remaining) map.set(oldId, remaining);
          else map.delete(oldId);
        }
      }
      counts.set(id, (counts.get(id) ?? 0) + 1);
      totals.set(id, (totals.get(id) ?? 0) + 1);
    }
    if (i % (PARSE_SLICE_SIZE * 4) === 0) {
      progress.value = Math.floor(50 * i / flat.length);
      await yieldToUi(runId, signal);
    }
  }
  fullWorld = world;
  size_l.value = world.getSize();
  countsByLayer = perLayer;
  allCounts = totals;
  tileEntitiesMap.value = tileEntities;
  currentLayer.value = maxLayer.value;
  sliceMode.value = width * height * length >= LARGE_VOLUME_THRESHOLD || flat.length / 4 >= LARGE_BLOCK_THRESHOLD ? 'single' : 'all';
  progress.value = 50;
};

const reloadRenderer = async (runId: number, signal: AbortSignal) => {
  throwIfStale(runId, signal);
  if (structureRenderer.value) return;

  const structureCanvas = canvasElement.value!;
  const webglOptions: WebGLContextAttributes & {desynchronized?: boolean} = {
    preserveDrawingBuffer: false,
    antialias: false,
    alpha: false,
    powerPreference: 'high-performance',
    desynchronized: false,
  };
  const structureGl = (
    structureCanvas.getContext('webgl2', webglOptions)
    || structureCanvas.getContext('webgl', webglOptions)
  ) as WebGL2RenderingContext | WebGLRenderingContext | null;

  if (!structureGl) {
    throw new Error('WebGL is not available');
  }

  if (!blockResources.value) {
    await loadThreeDBlocksResources();
    throwIfStale(runId, signal);
  }
  const renderResources = ensureThreeDBlocksResources(blockResources.value);

  gl_ctx.value = structureGl;
  if (interactiveCanvas.value) {
    camera_l.value = interactiveCanvas.value.getCameraState();
  }

  structureRenderer.value = new ThreeDBlocksRenderer(
      structureGl,
      structure_l.value,
      renderResources,
      {
        atlasMipmaps: false,
        deferInitialBuild: true,
        lazyUpload: true,
        maxPixelRatio: 1.25,
        versionTag: `mcstools@${schematicData.value.game_version ?? 'unknown'}`,
      }
  );

  interactiveCanvas.value = new InteractiveCanvas(
      structureCanvas,
      camera_l.value ?? resolveOrbitViewPreset(size_l.value, 'reset', {
        aspectRatio: structureCanvas.clientWidth / Math.max(1, structureCanvas.clientHeight) || 1,
      }),
      view => {
        structureRenderer.value?.prepareFrame(canvasColor.value);

        structureRenderer.value?.drawStructure(view)
        structureRenderer.value?.drawSelectionHighlights(view)
        if (showGrid.value) structureRenderer.value?.drawGrid(view)
        if (editorVisible.value && editorRegion.value) {
          structureRenderer.value?.drawRegionBounds(view, editorRegion.value.min, editorRegion.value.max.map(n => n + 1) as Vec3);
        }
        if (editorVisible.value && editorWorkPlane.value && size_l.value) {
          const plane = editorWorkPlane.value;
          const min: Vec3 = [0, 0, 0]; const max: Vec3 = [...size_l.value];
          min[plane.axis] = max[plane.axis] = plane.coordinate + .5;
          structureRenderer.value?.drawRegionBounds(view, min, max, [0.95, 0.55, 0.12]);
        }
        
        if (hoveredBlock.value) {
          const pos = hoveredBlock.value.pos;
          structureRenderer.value?.drawOutline(view, pos);
        }
      },
      [size_l.value[0] / 2, size_l.value[1] / 2, size_l.value[2] / 2]
  );
  
  interactiveCanvas.value.setOrbitControls(orbitControls.value);
  let hoverClearTimer: number | null = null;
  signal.addEventListener('abort', () => {
    if (hoverClearTimer !== null) window.clearTimeout(hoverClearTimer);
  }, {once: true});

  const clearHover = () => {
    hoverClearTimer = null;
    if (runId !== activeRunId) return;
    if (hoveredBlock.value) {
      hoveredBlock.value = null;
      showBlockInfo.value = false;
      interactiveCanvas.value?.redraw();
    }
  };

  const scheduleClearHover = () => {
    if (hoverClearTimer !== null || !hoveredBlock.value) return;
    hoverClearTimer = window.setTimeout(clearHover, 80);
  };
  
  // InteractiveCanvas already coalesces pointer moves into one hit test per frame.
  interactiveCanvas.value.setBlockHoverHandler(rayData => {
    if (runId !== activeRunId) return;
    
    if (!rayData || !structure_l.value) {
      scheduleClearHover();
      return;
    }
    
    const { rayOrigin, rayDir } = rayData;
    const hitBlock = raycastBlocks(rayOrigin, rayDir);

    if (!hitBlock) {
      scheduleClearHover();
      return;
    }

    if (hoverClearTimer !== null) {
      clearTimeout(hoverClearTimer);
      hoverClearTimer = null;
    }
    
    const prevPos = hoveredBlock.value?.pos;
    if (!prevPos || hitBlock.pos.some((n, axis) => n !== prevPos[axis])) {
      hoveredBlock.value = hitBlock;
      showBlockInfo.value = true;
      interactiveCanvas.value?.redraw();
    }
  });
  interactiveCanvas.value.setBlockClickHandler(ray => {
    if (!editorVisible.value || !editorPickMode.value || loading_threeD.value || !size_l.value) return;
    const hit = raycastBlocks(ray.rayOrigin, ray.rayDir);
    if (editorPickMode.value === 'block') { if (hit) editor.value?.pick(hit.pos, hit.id); return; }
    const point = editorWorkPlane.value ? pickWorkPlane(ray, editorWorkPlane.value, size_l.value) : hit?.pos;
    if (point) editor.value?.pick(point);
  });
  interactiveCanvas.value.setEditPointerHandler((phase, ray) => {
    if (phase === 'end') { regionDrag = null; return false; }
    if (!editorVisible.value || !editorDragMode.value || !editorRegion.value || !ray || !size_l.value || loading_threeD.value) return false;
    if (phase === 'start') {
      const face = hitRegionFace(ray, editorRegion.value);
      const start = face ? rayAxisParameter(ray, face.center, face.axis) : null;
      regionDrag = face && start !== null ? {face, start, region: editorRegion.value} : null;
      return !!regionDrag;
    }
    if (!regionDrag) return false;
    const distance = rayAxisParameter(ray, regionDrag.face.center, regionDrag.face.axis);
    if (distance !== null) editor.value?.adjustRegion(moveRegionFace(regionDrag.region, regionDrag.face, distance - regionDrag.start, size_l.value));
    return true;
  });
};

watch([editorRegion, editorWorkPlane, editorVisible], () => interactiveCanvas.value?.redraw(), {flush: 'post'});
const highlightEditorMaterial = (id: string | null) => {
  editorHighlightId = id;
  selectedMaterialId.value = id;
  void refreshSelectedMaterialHighlight();
};

const switchView = (id: ViewType) => {
  const canvas = canvasElement.value, world = structure_l.value;
  if (!canvas || !world || !interactiveCanvas.value) return;
  currentView.value = id;
  const [width, , length] = world.getSize();
  const fit = resolveOrbitViewPreset([width, world.maxY - world.minY + 1, length], id === 'free' ? 'reset' : id,
    {aspectRatio: canvas.clientWidth / Math.max(1, canvas.clientHeight) || 1});
  fit.focus[1] += world.minY;
  interactiveCanvas.value.setOrbitView(fit.xRotation, fit.yRotation, fit.viewDist, fit.focus);
};

const focusRegion = () => {
  const region = editorRegion.value, canvas = canvasElement.value;
  if (!editorVisible.value || !region || !canvas || !interactiveCanvas.value) return;
  const size = region.max.map((n, axis) => n - region.min[axis] + 1) as Vec3;
  const fit = resolveOrbitViewPreset(size, currentView.value === 'free' ? 'reset' : currentView.value,
    {aspectRatio: canvas.clientWidth / Math.max(1, canvas.clientHeight) || 1});
  const focus = fit.focus.map((n, axis) => n + region.min[axis]) as Vec3;
  interactiveCanvas.value.setOrbitView(fit.xRotation, fit.yRotation, fit.viewDist, focus);
};

const toggleMaterials = () => {
  showMaterialList.value = editorVisible.value || !showMaterialList.value;
  editorVisible.value = false;
};
const onPreviewKey = (event: KeyboardEvent) => {
  const target = event.target as HTMLElement;
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey ||
      target.closest('input, textarea, select, [contenteditable=true], [role=dialog], .v-overlay__content, .viewer-panel.editor-panel') ||
      loading_threeD.value || exportingObjPackage.value || !fullWorld) return;
  const key = event.key.toLowerCase();
  if (key === 'escape' && previewFullscreen.value && !document.fullscreenElement) previewFullscreen.value = false;
  else if (key === 'f' && event.shiftKey) void togglePreviewFullscreen();
  else if (event.shiftKey) return;
  else if (/^[0-4]$/.test(key)) switchView(views[Number(key)].id);
  else if (key === '[' || key === ']') setLayer(currentLayer.value + (key === '[' ? -1 : 1));
  else if (key === '\\') setMode('all');
  else if (key === 'l') setMode(sliceModes[(sliceModes.indexOf(sliceMode.value) + 1) % 3]);
  else if (key === 'b') toggleMaterials();
  else if (key === 'f') focusRegion();
  else return;
  event.preventDefault();
};

const requestPreviewRedraw = () => {
  requestAnimationFrame(() => {
    interactiveCanvas.value?.redraw();
    window.setTimeout(() => interactiveCanvas.value?.redraw(), 80);
  });
};

const getPreviewElement = () => previewShell.value;

const syncPreviewFullscreen = () => {
  const element = getPreviewElement();
  if (!componentActive.value) return;
  previewFullscreen.value = !!element && document.fullscreenElement === element;
  requestPreviewRedraw();
};

const togglePreviewFullscreen = async () => {
  const element = getPreviewElement();
  if (!element) return;

  if (previewFullscreen.value && document.fullscreenElement !== element) {
    previewFullscreen.value = false;
    requestPreviewRedraw();
    return;
  }

  try {
    if (document.fullscreenElement === element) {
      await document.exitFullscreen();
    } else {
      await element.requestFullscreen();
    }
  } catch (error) {
    previewFullscreen.value = !previewFullscreen.value;
  } finally {
    requestPreviewRedraw();
  }
};

const captureView = () => size_l.value && interactiveCanvas.value ? {
  source: schematic_id.value, size: [...size_l.value], mode: sliceMode.value, layer: currentLayer.value,
  view: currentView.value, camera: interactiveCanvas.value.getCameraState(),
  search: materialSearch.value, material: selectedMaterialId.value,
} : null;
let suspendedView: ReturnType<typeof captureView> = null;

const prepareCurrentSchematic = async () => {
  destroyData();
  if (!componentActive.value || !schematicData.value || schematic_id.value === undefined) return;
  if (suspendedView && suspendedView.source !== schematic_id.value) suspendedView = null;
  if (suspendedView || editor.value?.getPreview()) { await loadInit(); return; }
  let size = schematicData.value.sizes
  const [length, width, height] = size.split(',').map(Number);
  if (length * width * height >= LARGE_VOLUME_THRESHOLD) sureLoading.value = true
  else await loadInit();
};

onMounted(async () => {
  document.addEventListener('fullscreenchange', syncPreviewFullscreen);
  await prepareCurrentSchematic();
})

let wasDeactivated = false;
onDeactivated(() => {
  suspendedView = captureView() ?? suspendedView;
  componentActive.value = false;
  previewFullscreen.value = false;
  exportMenu.value = false;
  wasDeactivated = true;
  destroyData();
});
onActivated(() => {
  componentActive.value = true;
  if (wasDeactivated) { wasDeactivated = false; void prepareCurrentSchematic(); }
});

const loadInit = async (override?: SchematicPreviewData, propagateError = false) => {
  const restore = override ? captureView() : suspendedView;
  const {runId, signal} = startPreviewTask();
  try {
    resetViewData();
    loading_threeD.value = true;
    await loadStructure(runId, signal, override);
    throwIfStale(runId, signal);
    if (restore && size_l.value?.every((n, axis) => n === restore.size[axis])) {
      sliceMode.value = restore.mode;
      currentLayer.value = restore.layer;
      currentView.value = restore.view;
      camera_l.value = restore.camera;
      materialSearch.value = restore.search;
      selectedMaterialId.value = restore.material;
    }
    structure_l.value = layerView();
    materialCounts.value = materialsInView(structure_l.value);
    await reloadRenderer(runId, signal);
    throwIfStale(runId, signal);
    if (!camera_l.value) switchView('free');
    await structureRenderer.value!.updateStructureBuffersProgressiveAsync(undefined, MESH_BUILD_SLICE_SIZE, signal,
      (built, total) => {
        if (total) progress.value = 50 + Math.round(50 * built / total);
        interactiveCanvas.value?.redraw();
      });
    progress.value = 100;
    throwIfStale(runId, signal);

    suspendedView = null;
    if (editorVisible.value && editorHighlightId) selectedMaterialId.value = editorHighlightId;
    if (selectedMaterialId.value) {
      await refreshSelectedMaterialHighlight(runId, signal);
      throwIfStale(runId, signal);
    }
  }catch (e) {
    if (propagateError) throw e;
    if (!isAbortError(e)) {
      toast.error($t('toolsThreeD.error', {error: String(e)}), {timeout: 3000});
    }
  }finally {
    if (runId === activeRunId) {
      loading_threeD.value = false;
    }
  }
}
const applyEditorPreview = (preview: SchematicPreviewData) => loadInit(preview, true);
watch([currentLayer, sliceMode], scheduleLayerUpdate, {flush: 'sync'});
watch(orbitControls, value => interactiveCanvas.value?.setOrbitControls(value));
watch(showGrid, () => interactiveCanvas.value?.redraw());

watch(schematic_id, () => {
  void prepareCurrentSchematic();
});

const resetViewData = () => {
  hoveredBlock.value = null;
  showBlockInfo.value = false;
  regionDrag = null;
  clearSelectedMaterialHighlight(true, false);
  structureRenderer.value?.dispose();
  interactiveCanvas.value?.dispose?.();
  fullWorld = null;
  countsByLayer = new Map();
  allCounts = new Map();
  materialCounts.value = new Map();
  materialSearch.value = '';
  tileEntitiesMap.value = new Map();
  if (layerFrame) cancelAnimationFrame(layerFrame);
  layerFrame = 0;
  busySlice.value = false;
  loading_threeD.value = false;
  structure_l.value = undefined;
  size_l.value = undefined;
  camera_l.value = undefined;
  sliceMode.value = 'all';
  currentView.value = 'free';
  sureLoading.value = false;
  currentLayer.value = 0;
  structureRenderer.value = null;
  interactiveCanvas.value = null;
  gl_ctx.value = null;
}

const destroyData = () => {
  abortPreviewTask();
  resetViewData();
}

const exportCurrentView = async () => {
  const canvas = canvasElement.value;
  const camera = interactiveCanvas.value;
  if (exportingView.value) return;
  if (!canvas || !camera || gl_ctx.value?.isContextLost()) {
    toast.error($t('toolsThreeD.viewsNotReady'), { timeout: 3000 });
    return;
  }

  try {
    exportingView.value = true;
    const view = currentView.value;
    // Capture in the same task as the draw, before WebGL presents and discards the buffer.
    camera.renderImmediately();
    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height + 120;

    const ctx = exportCanvas.getContext('2d')!;

    ctx.fillStyle = `rgb(${canvasColor.value.map(value => Math.round(value * 255)).join(',')})`;
    ctx.fillRect(0, 0, exportCanvas.width, exportCanvas.height);

    ctx.fillStyle = theme.current.value.dark ? '#edf4f0' : '#141a17';
    ctx.font = 'bold 24px Arial';

    if (!exportdata.value) {
      let viewName = '';
      switch (view) {
        case 'isometric': viewName = $t('toolsThreeD.isometricView'); break;
        case 'front': viewName = $t('toolsThreeD.frontView'); break;
        case 'side':  viewName = $t('toolsThreeD.sideView');  break;
        case 'top':   viewName = $t('toolsThreeD.topView');   break;
        case 'free':  viewName = $t('toolsThreeD.freeView');  break;
      }
      ctx.fillText(viewName, 20, 35);
    } else {
      const info = schematicData.value;

      const [sx, sy, sz] = info.sizes.split(',').map(Number);

      ctx.font = 'bold 26px Arial';
      ctx.fillText(info.name, 20, 35);

      ctx.font = '18px Arial';
      ctx.fillText(`${$t('toolsThreeD.size')}: ${sx} × ${sy} × ${sz}`, 20, 65);
      ctx.fillText(`${$t('toolsThreeD.author')}: ${info.user}`, 20, 90);
      ctx.fillText(`${$t('toolsThreeD.version')}: ${info.game_version}`, 20, 115);
    }

    ctx.drawImage(canvas, 0, 120);

    const png = await new Promise<Blob | null>(resolve => exportCanvas.toBlob(resolve, 'image/png'));
    if (!png) throw new Error($t('desktop.encodePng'));
    const url = URL.createObjectURL(png);
    const link = document.createElement('a');
    link.download = `structure-${view}-${Date.now()}.png`;
    link.href = url;
    try {
      link.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    toast.success($t('toolsThreeD.exportSuccess'), { timeout: 3000 });

  } catch (error) {
    toast.error($t('toolsThreeD.exportError', { error: String(error) }), { timeout: 3000 });

  } finally {
    exportingView.value = false;
  }
};

const getObjExportBaseName = () => {
  const sourceName = schematicData.value?.name || `structure_${schematic_id.value}`;
  const maxLayer = size_l.value ? Math.max(0, size_l.value[1] - 1) : currentLayer.value;
  const layerSuffix = sliceMode.value === 'single'
    ? `layer_${currentLayer.value}`
    : (currentLayer.value >= maxLayer ? 'full' : `to_layer_${currentLayer.value}`);
  return `${sourceName}_${layerSuffix}`;
};

const exportCurrentStructureObjPackage = async () => {
  if (exportingObjPackage.value) return;

  const world = structure_l.value;
  const gl = gl_ctx.value;
  const resources = blockResources.value ? ensureThreeDBlocksResources(blockResources.value) : null;

  if (!world || !gl || !resources || loading_threeD.value || busySlice.value) {
    toast.error($t('toolsThreeD.objExportNoStructure'), {timeout: 3000});
    return;
  }

  const runId = activeRunId;
  const previewSignal = activeAbortController?.signal;
  const baseName = getObjExportBaseName();
  const exportAbortController = new AbortController();
  const abortExportOnPreviewAbort = () => exportAbortController.abort();

  try {
    exportingObjPackage.value = true;
    objExportProgress.value = null;
    activeObjExportAbortController?.abort();
    activeObjExportAbortController = exportAbortController;
    previewSignal?.addEventListener('abort', abortExportOnPreviewAbort, {once: true});

    const targetDirectory = await openDialog({
      title: $t('toolsThreeD.objExportSelectDirectory'),
      directory: true,
      multiple: false,
      recursive: true,
      canCreateDirectories: true,
    });

    if (!targetDirectory) return;
    throwIfStale(runId, previewSignal);

    const result = await exportObjStructurePackageToDirectory({
      world,
      resources,
      gl,
      name: baseName,
      targetDirectory,
      chunkSize: structureRenderer.value?.getChunkSize(),
      blocksPerSlice: MESH_BUILD_SLICE_SIZE,
      signal: exportAbortController.signal,
      onProgress: (nextProgress) => {
        objExportProgress.value = nextProgress;
      },
    });

    throwIfStale(runId, previewSignal);
    toast.success($t('toolsThreeD.objExportSuccess', {triangles: result.triangleCount}), {timeout: 3000});
  } catch (error) {
    if (isAbortError(error)) {
      toast.info($t('toolsThreeD.objExportCancelled'), {timeout: 2500});
      return;
    }
    const message = error instanceof Error && error.message === 'No exportable geometry'
      ? $t('toolsThreeD.objExportEmpty')
      : $t('toolsThreeD.objExportError', {error: String(error)});
    toast.error(message, {timeout: 3000});
  } finally {
    previewSignal?.removeEventListener('abort', abortExportOnPreviewAbort);
    if (activeObjExportAbortController === exportAbortController) {
      activeObjExportAbortController = null;
    }
    exportingObjPackage.value = false;
    objExportProgress.value = null;
  }
};

onBeforeUnmount(async () => {
  document.removeEventListener('fullscreenchange', syncPreviewFullscreen);
  destroyData();
});
</script>

<template>
  <section id="structure-preview-pane" ref="previewShell" class="preview-shell"
    :class="{'preview-pane-fullscreen': previewFullscreen}" tabindex="-1" @keydown="onPreviewKey"
    @touchstart.stop @touchmove.stop @touchend.stop @touchcancel.stop>
    <div class="top-controls" role="toolbar" :aria-label="$t('toolsThreeD.preview')">
      <div class="panel-switch">
        <v-btn prepend-icon="mdi-format-list-bulleted" size="small" variant="text" :active="showMaterialList && !editorVisible"
          :aria-pressed="showMaterialList && !editorVisible" :title="`${$t(showMaterialList && !editorVisible ? 'toolsThreeD.hideMaterialList' : 'toolsThreeD.showMaterialList')} (B)`"
          :aria-label="$t(showMaterialList && !editorVisible ? 'toolsThreeD.hideMaterialList' : 'toolsThreeD.showMaterialList')" @click="toggleMaterials">{{ $t('desktop.previewMaterials') }}</v-btn>
        <v-btn size="small" variant="text" prepend-icon="mdi-vector-square-edit"
          :aria-pressed="editorVisible" @click="toggleEditor">{{ editorModified ? $t('desktop.editedCopy') + ' *' : $t('desktop.edit') }}</v-btn>
      </div>
      <div class="toolbar-spacer"></div>
      <v-btn :icon="orbitControls ? 'mdi-orbit-variant' : 'mdi-airplane'" density="comfortable" variant="text"
        :title="$t(orbitControls ? 'toolsThreeD.orbitMode' : 'toolsThreeD.flyMode')"
        :aria-label="$t(orbitControls ? 'toolsThreeD.orbitMode' : 'toolsThreeD.flyMode')" :aria-pressed="orbitControls" @click="orbitControls = !orbitControls"/>
      <div class="view-presets" role="group" :aria-label="$t('toolsThreeD.freeView')">
        <v-btn v-for="(view, index) in views" :key="view.id" :icon="view.icon" :title="`${$t('toolsThreeD.' + view.label)} (${index})`"
          :aria-label="$t('toolsThreeD.' + view.label)" :aria-pressed="currentView === view.id"
          :active="currentView === view.id" color="primary" density="comfortable" variant="text" @click="switchView(view.id)"/>
      </div>
      <v-btn v-if="editorVisible && editorRegion" icon="mdi-target" density="comfortable" variant="text"
        :title="`${$t('toolsThreeD.focusSelection')} (F)`" :aria-label="$t('toolsThreeD.focusSelection')" @click="focusRegion"/>
      <span class="control-divider"></span>
      <v-btn icon="mdi-grid" density="comfortable" variant="text" :active="showGrid" :aria-pressed="showGrid"
        :title="$t('toolsThreeD.grid')" :aria-label="$t('toolsThreeD.grid')" @click="showGrid = !showGrid"/>
      <div class="toolbar-spacer"></div>
      <v-menu :attach="previewShell ?? false" location="bottom end" :close-on-content-click="false" v-model="exportMenu">
        <template #activator="{props}">
          <v-btn v-bind="props" size="small" prepend-icon="mdi-download-outline" color="primary" append-icon="mdi-chevron-down" variant="tonal"
            :disabled="loading_threeD || busySlice || !structure_l">{{ $t('toolsThreeD.exportMenu') }}</v-btn>
        </template>
        <v-list density="compact">
          <v-list-item><v-checkbox-btn v-model="exportdata" :label="$t('toolsThreeD.annotation')"/></v-list-item>
          <v-list-item prepend-icon="mdi-image-outline" :title="$t('toolsThreeD.exportView')" :disabled="exportingView || busySlice"
            @click="exportMenu = false; exportCurrentView()"/>
          <v-list-item prepend-icon="mdi-cube-send" :title="$t('toolsThreeD.exportObjPackage')" :disabled="exportingObjPackage || busySlice"
            @click="exportMenu = false; exportCurrentStructureObjPackage()"/>
        </v-list>
      </v-menu>
      <v-btn :icon="previewFullscreen ? 'mdi-fullscreen-exit' : 'mdi-fullscreen'" density="comfortable" variant="text"
        :title="`${$t(previewFullscreen ? 'desktop.exitFullscreen' : 'desktop.fullscreen')} (Shift + F)`"
        :aria-label="$t(previewFullscreen ? 'desktop.exitFullscreen' : 'desktop.fullscreen')" @click="togglePreviewFullscreen"/>
    </div>
    <div class="viewer-body">
      <aside v-if="showMaterialList || editorOpened" v-show="showMaterialList || editorVisible"
        class="viewer-panel" :class="{'editor-panel': editorVisible}">
        <v-defaults-provider :defaults="previewFullscreen ? {VMenu: {attach: previewShell}, VDialog: {attach: previewShell}, VTooltip: {attach: previewShell}} : {}">
          <BlueprintEditor v-if="editorOpened && schematic_id !== undefined" v-show="editorVisible" ref="editor"
        :source-id="schematic_id" :apply-preview="applyEditorPreview" :inactive="!componentActive"
        @region="editorRegion = $event" @highlight="highlightEditorMaterial" @pick-mode="editorPickMode = $event"
        @work-plane="editorWorkPlane = $event" @drag-mode="editorDragMode = $event" @view="switchView" @modified="editorModified = $event"/>
        </v-defaults-provider>
        <div v-if="showMaterialList && !editorVisible" class="material-panel">
          <v-text-field v-model="materialSearch" :placeholder="$t('toolsThreeD.searchMaterials')" :aria-label="$t('toolsThreeD.searchMaterials')"
            prepend-inner-icon="mdi-magnify" variant="outlined" density="compact" hide-details clearable @click:clear="materialSearch = ''"/>
          <v-virtual-scroll v-if="materialOverview.length" :items="materialOverview" :item-height="58" item-key="id" class="scrollable-list">
            <template #default="{item}">
              <v-list-item class="material-item" :class="{'material-item-selected': selectedMaterialId === item.id}"
                :aria-pressed="selectedMaterialId === item.id" @click="toggleMaterialHighlight(item.id); editor?.selectMaterial(item.id)">
                <template #prepend><img class="material-icon" :src="getIconUrl(item.id)" alt="" loading="lazy" decoding="async"></template>
                <v-list-item-title :title="item.name">{{ item.name }}</v-list-item-title>
                <v-list-item-subtitle :title="item.id">{{ item.id.replace(/^minecraft:/, '') }}</v-list-item-subtitle>
                <template #append><span class="material-count">{{ item.count.toLocaleString() }}</span></template>
              </v-list-item>
            </template>
          </v-virtual-scroll>
          <p v-else-if="!loading_threeD" class="pa-3 text-center ui-muted">{{ $t('toolsThreeD.noMaterials') }}</p>
          <div v-if="!loading_threeD && size_l" class="material-foot ui-muted">
            <span>{{ $t('desktop.materialCount', {count: materialOverview.length}) }}</span>
            <span>{{ size_l.join(' × ') }}</span>
          </div>
        </div>
      </aside>
      <div class="preview-pane">
        <canvas class="gpu-canvas" id="structure-display" ref="canvasElement" tabindex="0"
          :aria-label="$t('toolsThreeD.preview')"></canvas>

      <div v-if="loading_threeD" class="loading-overlay">
        <div class="loader">
          <div class="spinner"></div>
          <p>{{$t('toolsThreeD.loadingStructure')}}</p>
          <div class="progress-container">
            <div
                class="progress-bar"
                :style="{ width: progress + '%' }"
            ></div>
          </div>
          <p>{{ progress }}%</p>
        </div>
      </div>

      <div v-if="exportingObjPackage" class="loading-overlay export-progress-overlay">
        <div class="loader export-progress-card">
          <div class="spinner"></div>
          <p class="export-progress-title">{{$t('toolsThreeD.objExporting')}}</p>
          <div class="progress-container export-progress-track">
            <div
              class="progress-bar"
              :style="{ width: objExportPercent + '%' }"
            ></div>
          </div>
          <p class="export-progress-percent">{{ objExportPercent }}%</p>
          <p class="export-progress-detail">{{ objExportStatusText }}</p>
          <v-btn
            color="error"
            variant="outlined"
            size="small"
            @click="cancelObjExport"
          >
            {{$t('toolsThreeD.objExportCancel')}}
          </v-btn>
        </div>
      </div>

      <div v-if="sureLoading" class="loading-overlay">
        <div class="loader">
          <v-alert
              variant="tonal"
              color="warning"
              icon="mdi-information-outline"
              class="mt-4 monospace-font"
          >
            {{$t('toolsThreeD.confirmLargeLoad', {size: schematicData.sizes})}}
          </v-alert>
          <div class="button-group">
            <v-btn
                density="default"
                color="primary"
                variant="outlined"
                prepend-icon="mdi-reload-alert"
                @click="sureLoading = false;loadInit()"
            >
              {{$t('toolsThreeD.confirmLoad')}}
            </v-btn>
          </div>
        </div>
      </div>

      <!-- 方块信息悬浮框 -->
      <v-card
        v-if="showBlockInfo && hoveredBlock"
        class="block-info-card"
        elevation="8"
      >
        <v-card-title class="d-flex align-center py-2">
          <v-avatar size="32" rounded="0" class="mr-2">
            <img :src="getIconUrl(hoveredBlock.id)" :alt="hoveredBlock.id">
          </v-avatar>
          {{ materialName(hoveredBlock.id, locale) }}
        </v-card-title>
        <v-card-text class="py-2">
          <div><strong>{{ $t('toolsThreeD.blockId') }}:</strong> {{ hoveredBlock.id }}</div>
          <div><strong>{{ $t('toolsThreeD.blockCoord') }}:</strong> [{{ hoveredBlock.pos.join(', ') }}]</div>
          <div v-if="Object.keys(hoveredBlock.properties).length > 0">
            <strong>{{ $t('toolsThreeD.blockProperties') }}:</strong>
            <ul class="properties-list">
              <li v-for="(value, key) in hoveredBlock.properties" :key="key">
                {{ key }}: {{ value }}
              </li>
            </ul>
          </div>
          <div v-if="hoveredBlock.items && hoveredBlock.items.length > 0" class="mt-2">
            <strong>{{ $t('toolsThreeD.containerItems') }}:</strong>
            <div class="items-grid mt-1">
              <div v-for="(item, idx) in hoveredBlock.items" :key="idx" class="item-slot">
                <v-avatar size="32" rounded="0" class="item-icon">
                  <img :src="getIconUrl(item.id)" :alt="item.id">
                </v-avatar>
                <span class="item-count" v-if="item.count > 1">{{ item.count }}</span>
                <v-tooltip activator="parent" location="top">
                  {{ item.id.split(':').pop() }} x{{ item.count }}
                </v-tooltip>
              </div>
            </div>
          </div>
        </v-card-text>
      </v-card>

      </div>
    </div>
    <fieldset class="layer-controls" :disabled="loading_threeD || !structure_l || exportingObjPackage">
      <div class="slice-modes" role="group" :aria-label="$t('toolsThreeD.currentLayer')">
        <button v-for="mode in sliceModes" :key="mode" type="button" :aria-pressed="sliceMode === mode"
          @click="setMode(mode)">{{ $t('toolsThreeD.slice_' + mode) }}</button>
      </div>
      <button type="button" class="layer-step" :title="$t('toolsThreeD.previousLayer')" :aria-label="$t('toolsThreeD.previousLayer')"
        :disabled="currentLayer <= 0" @click="setLayer(currentLayer - 1)"><v-icon icon="mdi-chevron-left"/></button>
      <input type="range" class="layer-slider" min="0" :max="maxLayer" :value="currentLayer" :aria-label="$t('toolsThreeD.currentLayer')"
        @input="setLayer(Number(($event.target as HTMLInputElement).value))">
      <button type="button" class="layer-step" :title="$t('toolsThreeD.nextLayer')" :aria-label="$t('toolsThreeD.nextLayer')"
        :disabled="currentLayer >= maxLayer" @click="setLayer(currentLayer + 1)"><v-icon icon="mdi-chevron-right"/></button>
      <output class="layer-indicator">Y {{ currentLayer }} / {{ maxLayer }}</output>
    </fieldset>
  </section>
</template>

<style scoped>
.preview-shell {
  position: relative;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-width: 0;
  overflow: hidden;
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
}
.preview-pane-fullscreen, .preview-shell:fullscreen {
  position: fixed;
  inset: 0;
  z-index: 3000;
  width: 100%;
  height: 100dvh;
}
.top-controls, .layer-controls {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px var(--ui-gap);
  min-width: 0;
}
.top-controls {
  overflow-x: auto;
  scrollbar-width: thin;
  border-bottom: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.top-controls > *, .view-presets > *, .panel-switch > * { flex-shrink: 0; }
.top-controls .v-btn { min-height: 32px; border-radius: 7px; }
.top-controls .v-btn--icon { height: 33px; width: 33px; font-size: .84rem; }
.panel-switch { display: flex; gap: 3px; }
.panel-switch .v-btn { padding-inline: 11px; color: var(--ui-muted); }
.panel-switch .v-btn[aria-pressed=true] { color: var(--ui-accent); background-color: var(--ui-tint); }
.top-controls .v-btn[aria-pressed=true] :deep(.v-btn__overlay) { opacity: 0; }
.control-divider { width: 1px; height: 20px; margin: 0 4px; background: rgba(var(--v-border-color), var(--v-border-opacity)); }
.view-presets, .slice-modes { display: flex; gap: 2px; align-items: center; }
.view-presets { background: var(--ui-soft); border-radius: 9px; padding: 3px; }
.view-presets .v-btn { color: var(--ui-muted) !important; border-radius: 8px; }
.view-presets .v-btn[aria-pressed=true] { color: var(--ui-accent) !important; background: var(--ui-card); box-shadow: 0 1px 4px #0d261821, 0 0 0 1px var(--ui-rule); }
.toolbar-spacer { flex: 1 0 4px; }
.viewer-body { position: relative; display: flex; min-height: 0; flex: 1; }
.viewer-panel {
  flex: 0 0 clamp(246px, 23%, 336px);
  min-width: 0;
  overflow: auto;
  background: rgb(var(--v-theme-surface));
  border-inline-end: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}
.viewer-panel.editor-panel { flex-basis: clamp(300px, 33%, 400px); }
.material-panel { height: 100%; display: flex; flex-direction: column; padding: 14px 0 0; }
.material-panel > .v-input { flex: 0 0 auto; margin: 0 12px; }
.material-foot { display: flex; flex-wrap: wrap; font-size: .825rem; gap: 6px; justify-content: space-between; margin-top: auto; border-top: 1px solid var(--ui-line); padding: 12px 14px; }
.scrollable-list { flex: 1; min-height: 0; margin-top: 10px; padding-inline: 7px; }
.material-item { height: 58px; padding-inline: 6px; border-inline-start: 3px solid transparent; border-radius: 7px; }
.material-item .v-list-item-title { font-size: .93rem; font-weight: 550; }
.material-item .v-list-item-subtitle { font-size: .8rem; white-space: nowrap; text-overflow: ellipsis; display: block; overflow: hidden; }
.material-item-selected { background: rgba(var(--v-theme-primary), .12); border-inline-start-color: rgb(var(--v-theme-primary)); }
.material-icon { width: 28px; height: 28px; object-fit: contain; image-rendering: pixelated; margin-inline-end: 8px; }
.material-count, .layer-indicator { font-variant-numeric: tabular-nums; white-space: nowrap; }
.material-count { padding: 2px 6px; margin-left: 3px; border-radius: 6px; background: var(--ui-soft); font-size: .84rem; }
.preview-pane { position: relative; flex: 1; min-width: 0; min-height: 0; overflow: hidden; background: var(--ui-soft); }
.gpu-canvas { display: block; width: 100%; height: 100%; touch-action: none; }
.gpu-canvas:focus:not(:focus-visible) { outline: none; }
.gpu-canvas:focus-visible { outline: 2px solid var(--ui-accent); outline-offset: -2px; }
.layer-controls { border: 0; border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity)); }
.slice-modes { background: var(--ui-soft); border-radius: 9px; padding: 3px; }
.slice-modes button { padding: 5px 14px; border-radius: 6px; white-space: nowrap; font-size: .86rem; color: var(--ui-muted); font-weight: 550; }
.slice-modes button[aria-pressed=true] { background: var(--ui-card); color: var(--ui-accent); box-shadow: 0 1px 4px #0d261821, 0 0 0 1px var(--ui-rule); }
.layer-slider { flex: 1; min-width: 35px; accent-color: var(--ui-accent); cursor: pointer; }
.layer-indicator { font-size: .875rem; }
.layer-step { width: 32px; height: 32px; border-radius: 7px; }
.layer-step:enabled:hover { background: var(--ui-tint); color: var(--ui-accent); }
.layer-controls button:disabled, .layer-controls:disabled { opacity: .55; }
@media (max-width: 719px) {
  .viewer-panel, .viewer-panel.editor-panel { position: absolute; inset: 0 auto 0 0; width: min(84%, 320px); z-index: 2; }
  .top-controls, .layer-controls { padding-inline: 6px; }
  .layer-controls { flex-wrap: wrap; }
  .slice-modes button { padding-inline: 5px; }
}

@keyframes spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}


.spinner {
  width: 40px;
  height: 40px;
  border: 4px solid var(--ui-line);
  border-top: 4px solid var(--ui-accent);
  border-radius: 50%;
  animation: spin 1s linear infinite;
}

.export-progress-overlay {
  z-index: 260;
  background: rgba(var(--v-theme-surface), .86);
}

.export-progress-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: min(520px, calc(100vw - 40px));
  padding: 24px 28px;
  border-radius: 8px;
  background: rgba(var(--v-theme-surface), .96);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.18);
}

.export-progress-card .spinner {
  align-self: center;
}

.export-progress-card .v-btn {
  align-self: center;
}

.export-progress-title,
.export-progress-percent,
.export-progress-detail {
  width: 100%;
  margin-left: 0;
  margin-right: 0;
}

.export-progress-title {
  margin: 12px 0 14px;
  text-align: center;
  font-size: 15px;
}

.export-progress-track {
  width: 100%;
}

.export-progress-percent {
  margin: 10px 0 0;
  text-align: center;
  color: #263238;
}

.export-progress-detail {
  min-height: 42px;
  margin: 8px 0 14px;
  font-size: 13px;
  line-height: 1.45;
  color: #455a64;
  word-break: break-word;
}


.button-group {
  display: flex;
  gap: 16px;
  justify-content: center;
}

.block-info-card {
  position: absolute;
  right: 20px;
  top: 20px;
  width: min(310px, calc(100% - 32px));
  max-height: min(45vh, 420px);
  z-index: 140;
  pointer-events: none;
  overflow: hidden;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(0, 220, 180, 0.55);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.18), 0 0 18px rgba(0, 220, 180, 0.22);
}

.properties-list {
  margin: 4px 0 0 16px;
  padding: 0;
  list-style: disc;
}

.properties-list li {
  font-family: monospace;
  font-size: 0.9rem;
}

.items-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.item-slot {
  position: relative;
  width: 32px;
  height: 32px;
  background: rgba(139, 139, 139, 0.3);
  border: 1px solid rgba(0, 0, 0, 0.2);
  border-radius: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.item-icon {
  background: transparent;
}

.item-count {
  position: absolute;
  bottom: 0;
  right: 2px;
  font-size: 10px;
  font-weight: bold;
  color: white;
  text-shadow: 1px 1px 1px rgba(0, 0, 0, 0.8);
}

</style>
