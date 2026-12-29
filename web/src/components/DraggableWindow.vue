<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { GripHorizontal, X } from 'lucide-vue-next';

const props = withDefaults(
  defineProps<{
    title: string;
    subtitle?: string;
    width?: number;
    zIndex?: number;
    offsetX?: number;
    offsetY?: number;
  }>(),
  {
    subtitle: '',
    width: 560,
    zIndex: 60,
    offsetX: 0,
    offsetY: 0,
  },
);

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const dx = ref(props.offsetX);
const dy = ref(props.offsetY);
const dragging = ref(false);

let startX = 0;
let startY = 0;
let originDx = 0;
let originDy = 0;

function onPointerDown(e: PointerEvent) {
  // Don't start drag when clicking close button or controls inside header
  if ((e.target as HTMLElement)?.closest('button')) return;
  dragging.value = true;
  startX = e.clientX;
  startY = e.clientY;
  originDx = dx.value;
  originDy = dy.value;
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
}

function onPointerMove(e: PointerEvent) {
  if (!dragging.value) return;
  const maxX = Math.max(120, Math.floor(window.innerWidth * 0.42));
  const maxY = Math.max(100, Math.floor(window.innerHeight * 0.38));
  const nextX = originDx + (e.clientX - startX);
  const nextY = originDy + (e.clientY - startY);
  dx.value = Math.max(-maxX, Math.min(maxX, nextX));
  dy.value = Math.max(-maxY, Math.min(maxY, nextY));
}

function onPointerUp() {
  dragging.value = false;
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape') {
    emit('close');
  }
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('pointermove', onPointerMove);
  window.removeEventListener('pointerup', onPointerUp);
});
</script>

<template>
  <div class="dw-backdrop" :style="{ zIndex }" @click.self="emit('close')">
    <div
      class="dw-window"
      :class="{ dragging }"
      :style="{
        maxWidth: `${width}px`,
        transform: `translate3d(${dx}px, ${dy}px, 0)`,
      }"
    >
      <header class="dw-header" @pointerdown="onPointerDown">
        <div class="dw-title-group">
          <GripHorizontal :size="18" class="dw-grip" />
          <div class="dw-title-wrap">
            <strong class="dw-title">{{ title }}</strong>
            <span v-if="subtitle" class="dw-sub">{{ subtitle }}</span>
          </div>
        </div>
        <button type="button" class="dw-close" aria-label="关闭窗口" @click="emit('close')">
          <X :size="18" />
        </button>
      </header>

      <div class="dw-body">
        <slot />
      </div>

      <footer v-if="$slots.footer" class="dw-footer">
        <slot name="footer" />
      </footer>
    </div>
  </div>
</template>

<style scoped>
.dw-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(15, 28, 50, 0.34);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px;
}

.dw-window {
  width: 100%;
  max-height: 88dvh;
  background: #FFFFFF;
  border: 1px solid #D4DFEE;
  border-radius: 16px;
  box-shadow: 0 18px 48px rgba(15, 32, 62, 0.2);
  display: flex;
  flex-direction: column;
  overflow: hidden;
  will-change: transform;
}

.dw-window.dragging {
  box-shadow: 0 24px 60px rgba(15, 32, 62, 0.28);
  user-select: none;
}

.dw-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 14px;
  background: #F6F8FB;
  border-bottom: 1px solid #E2E9F3;
  cursor: grab;
  touch-action: none;
}

.dw-window.dragging .dw-header {
  cursor: grabbing;
}

.dw-title-group {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.dw-grip {
  color: #8496AE;
  flex-shrink: 0;
}

.dw-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 8px;
  min-width: 0;
  flex-wrap: wrap;
}

.dw-title {
  font-size: 16px;
  font-weight: 800;
  color: #132238;
}

.dw-sub {
  font-size: 12px;
  color: #6B7E97;
}

.dw-close {
  width: 34px;
  height: 34px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #485E7A;
  background: #FFFFFF;
  border: 1px solid #DCE5F2;
  flex-shrink: 0;
}

.dw-close:hover {
  background: #FDECEF;
  color: #C8283B;
  border-color: #F5BCC4;
}

.dw-body {
  padding: 16px;
  overflow-y: auto;
  flex: 1;
  background: #FAFBFD;
}

.dw-footer {
  padding: 12px 16px;
  background: #FFFFFF;
  border-top: 1px solid #E2E9F3;
}
</style>
