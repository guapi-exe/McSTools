<template>
  <div
      ref="trackEl"
      class="scroll-rail"
      :class="{ 'scroll-rail--visible': isVisible }"
      :style="position === 'left' ? { left: offset } : { right: offset }"
      @pointerdown="onTrackPointerDown"
  >
    <div
        class="scroll-rail__thumb"
        :class="{ 'scroll-rail__thumb--active': dragging }"
        :style="{ height: thumbHeightPx + 'px', transform: `translateY(${thumbOffsetPx}px)` }"
        @pointerdown.stop="onThumbPointerDown"
        @pointermove="onThumbPointerMove"
        @lostpointercapture="endDrag"
    ></div>
  </div>
</template>

<script setup lang="ts">
import {computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref} from "vue";

// Overlay scroll indicator for pages whose native scrollbars are hidden.
// Mirrors (and drives) the scroll position of `target` — the app shell page
// scroller or an inner list such as the blueprint library.
//
// Visibility follows macOS overlay-scrollbar behaviour: it fades in while the
// target scrolls, fades out after ~1s idle, and also fades in when the pointer
// comes close so it can be grabbed. While hidden it is pointer-events:none and
// never blocks the content underneath.
const props = withDefaults(defineProps<{
  target: string;
  position?: 'left' | 'right';
  offset?: string;
}>(), {
  position: 'left',
  offset: '0px',
});

const trackEl = ref<HTMLElement | null>(null);
const active = ref(false);
const near = ref(false);
const dragging = ref(false);
const thumbHeightPx = ref(0);
const thumbOffsetPx = ref(0);

const hasOverflow = ref(false);
const isVisible = computed(() => hasOverflow.value && (active.value || near.value || dragging.value));
let targetEl: HTMLElement | null = null;

const update = () => {
  const el = targetEl;
  const track = trackEl.value;
  if (!el || !track) return;
  const scrollable = el.scrollHeight - el.clientHeight;
  hasOverflow.value = el.clientHeight > 0 && scrollable > 4;
  if (!hasOverflow.value) return;
  const trackHeight = track.clientHeight;
  thumbHeightPx.value = Math.min(trackHeight, Math.max(32, trackHeight * Math.max(.05, el.clientHeight / el.scrollHeight)));
  thumbOffsetPx.value = Math.max(0, Math.min(1, el.scrollTop / scrollable)) * (trackHeight - thumbHeightPx.value);
};

let fadeTimer: ReturnType<typeof setTimeout> | null = null;
const bumpActivity = () => {
  active.value = true;
  if (fadeTimer !== null) clearTimeout(fadeTimer);
  fadeTimer = setTimeout(() => {
    fadeTimer = null;
    active.value = false;
  }, 1000);
};

const setScrollFromThumbTop = (topPx: number) => {
  const el = targetEl;
  const track = trackEl.value;
  if (!el || !track) return;
  const scrollable = el.scrollHeight - el.clientHeight;
  const travel = track.clientHeight - thumbHeightPx.value;
  const top = Math.max(0, Math.min(travel, topPx));
  thumbOffsetPx.value = top;
  el.scrollTop = (top / Math.max(1, travel)) * scrollable;
};

let dragPointer: number | null = null;
let dragOrigin = 0;
const onThumbPointerDown = (event: PointerEvent) => {
  const track = trackEl.value;
  if (!track || !hasOverflow.value) return;
  const thumb = event.currentTarget as HTMLElement;
  dragOrigin = track.getBoundingClientRect().top + event.clientY - thumb.getBoundingClientRect().top;
  dragPointer = event.pointerId;
  dragging.value = true;
  thumb.setPointerCapture(event.pointerId);
};
const onThumbPointerMove = (event: PointerEvent) => {
  if (event.pointerId === dragPointer) setScrollFromThumbTop(event.clientY - dragOrigin);
};
function endDrag() {
  dragPointer = null;
  dragging.value = false;
}

const onTrackPointerDown = (e: PointerEvent) => {
  const track = trackEl.value;
  if (!track || e.target !== trackEl.value) return;
  const rect = track.getBoundingClientRect();
  setScrollFromThumbTop(e.clientY - rect.top - thumbHeightPx.value / 2);
};

let cachedRect: DOMRect | null = null;
let updateFrame: number | null = null;
let sizes: ResizeObserver | undefined;
let children: MutationObserver | undefined;
const scheduleUpdate = () => {
  if (updateFrame !== null) return;
  updateFrame = requestAnimationFrame(() => {
    updateFrame = null;
    update();
  });
};
const onScroll = () => {
  bumpActivity();
  scheduleUpdate();
};
const onPointerMove = (event: PointerEvent) => {
  if (!cachedRect || event.pointerType === 'touch') return;
  const inside = event.clientX >= cachedRect.left - 16 && event.clientX <= cachedRect.right + 16
      && event.clientY >= cachedRect.top - 16 && event.clientY <= cachedRect.bottom + 16;
  if (inside !== near.value) {
    near.value = inside;
    if (inside) scheduleUpdate();
  }
};

function observeContent() {
  sizes?.disconnect();
  if (!sizes || !trackEl.value || !targetEl) return;
  sizes.observe(trackEl.value);
  sizes.observe(targetEl);
  for (const child of targetEl.children) sizes.observe(child);
}

function connect() {
  if (targetEl || !trackEl.value) return;
  targetEl = document.querySelector<HTMLElement>(props.target);
  if (!targetEl) return;
  cachedRect = trackEl.value.getBoundingClientRect();
  targetEl.addEventListener('scroll', onScroll, {passive: true});
  window.addEventListener('pointermove', onPointerMove, {passive: true});
  sizes = new ResizeObserver(() => {
    cachedRect = trackEl.value?.getBoundingClientRect() ?? null;
    scheduleUpdate();
  });
  observeContent();
  children = new MutationObserver(observeContent);
  children.observe(targetEl, {childList: true});
  scheduleUpdate();
}

function disconnect() {
  targetEl?.removeEventListener('scroll', onScroll);
  window.removeEventListener('pointermove', onPointerMove);
  children?.disconnect();
  sizes?.disconnect();
  if (fadeTimer !== null) clearTimeout(fadeTimer);
  if (updateFrame !== null) cancelAnimationFrame(updateFrame);
  updateFrame = fadeTimer = null;
  targetEl = cachedRect = null;
  active.value = near.value = hasOverflow.value = false;
  endDrag();
}

onMounted(connect);
onActivated(connect);
onDeactivated(disconnect);
onBeforeUnmount(disconnect);
</script>

<style scoped>
.scroll-rail {
  position: fixed;
  top: 16px;
  bottom: 16px;
  width: 14px;
  z-index: 1200;
  display: flex;
  justify-content: center;
  opacity: 0;
  pointer-events: none;
  transition: opacity 400ms var(--ease-standard);
}

.scroll-rail--visible {
  opacity: 1;
  pointer-events: auto;
  touch-action: none;
}

.scroll-rail__thumb {
  width: 4px;
  border-radius: 999px;
  background: rgba(var(--v-theme-on-surface), 0.28);
  transition:
      width var(--motion-fast) var(--ease-standard),
      background-color var(--motion-fast) var(--ease-standard);
}

.scroll-rail:hover .scroll-rail__thumb,
.scroll-rail__thumb--active {
  width: 6px;
  background: rgba(var(--v-theme-on-surface), 0.45);
}

@media (prefers-reduced-motion: reduce) {
  .scroll-rail,
  .scroll-rail__thumb {
    transition: none;
  }
}
</style>
