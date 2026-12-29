<script setup lang="ts">
import { ref, watch } from 'vue';
import { Camera, Download, Mic, MicOff, RefreshCw, Trash2, ZoomIn, X } from 'lucide-vue-next';
import {
  downloadDataUrl,
  readFileAsDataUrl,
  renderBottomLeftWatermark,
} from '../utils/watermark';
import { startChineseSpeech, type SpeechController } from '../utils/speech';

export interface PendingWatermarkPhoto {
  localId: string;
  rawDataUrl: string;
  watermarkedDataUrl: string;
  garmentDetail: string;
  watermarkText: string;
  takenAtIso: string;
}

const props = defineProps<{
  customerName: string;
  phone: string;
  defaultDetail: string;
  photos: PendingWatermarkPhoto[];
  compact?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:photos', value: PendingWatermarkPhoto[]): void;
  (e: 'detail-change', value: string): void;
}>();

const detailText = ref(props.defaultDetail || '');
const speechStatus = ref('');
const listening = ref(false);
const busy = ref(false);
const previewPhoto = ref<PendingWatermarkPhoto | null>(null);
const cameraInputRef = ref<HTMLInputElement | null>(null);
let speechCtrl: SpeechController | null = null;

watch(
  () => props.defaultDetail,
  (val) => {
    if (val && !detailText.value.trim()) {
      detailText.value = val;
    }
  },
);

function onDetailInput(e: Event) {
  detailText.value = (e.target as HTMLTextAreaElement).value;
  emit('detail-change', detailText.value);
}

function toggleVoice() {
  if (listening.value) {
    speechCtrl?.stop();
    listening.value = false;
    speechStatus.value = '';
    return;
  }

  speechStatus.value = '正在听您说话，请说出衣物颜色、污渍或破损...';
  listening.value = true;
  speechCtrl = startChineseSpeech({
    onTranscript(finalChunk, interimText) {
      if (interimText) {
        speechStatus.value = `识别中：${interimText}`;
      }
      if (finalChunk) {
        const sep = detailText.value.trim() ? '，' : '';
        detailText.value = `${detailText.value.trim()}${sep}${finalChunk.trim()}`;
        emit('detail-change', detailText.value);
        speechStatus.value = '语音已填入衣物详情（如已拍照可点“刷新水印”）';
      }
    },
    onError(msg) {
      speechStatus.value = msg;
      listening.value = false;
    },
    onEnd() {
      listening.value = false;
    },
  });
}

function triggerCamera() {
  cameraInputRef.value?.click();
}

async function onFileSelected(e: Event) {
  const input = e.target as HTMLInputElement;
  const files = input.files;
  if (!files || files.length === 0) return;

  busy.value = true;
  try {
    const nextPhotos = [...props.photos];
    for (const file of Array.from(files)) {
      const rawDataUrl = await readFileAsDataUrl(file);
      const takenAtIso = new Date().toISOString();
      const effectiveDetail = detailText.value.trim() || props.defaultDetail || '衣物存证';
      const rendered = await renderBottomLeftWatermark(rawDataUrl, {
        takenAtIso,
        customerName: props.customerName,
        phone: props.phone,
        garmentDetail: effectiveDetail,
      });
      nextPhotos.push({
        localId: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
        rawDataUrl,
        watermarkedDataUrl: rendered.watermarkedDataUrl,
        garmentDetail: effectiveDetail,
        watermarkText: rendered.watermarkText,
        takenAtIso: rendered.takenAtIso,
      });
    }
    emit('update:photos', nextPhotos);
  } catch (err) {
    speechStatus.value = err instanceof Error ? err.message : '生成水印图片失败';
  } finally {
    busy.value = false;
    input.value = '';
  }
}

async function refreshAllWatermarks() {
  if (props.photos.length === 0) return;
  busy.value = true;
  try {
    const effectiveDetail = detailText.value.trim() || props.defaultDetail || '衣物存证';
    const updated: PendingWatermarkPhoto[] = [];
    for (const p of props.photos) {
      const rendered = await renderBottomLeftWatermark(p.rawDataUrl, {
        takenAtIso: p.takenAtIso,
        customerName: props.customerName,
        phone: props.phone,
        garmentDetail: effectiveDetail,
      });
      updated.push({
        ...p,
        watermarkedDataUrl: rendered.watermarkedDataUrl,
        garmentDetail: effectiveDetail,
        watermarkText: rendered.watermarkText,
      });
    }
    emit('update:photos', updated);
    speechStatus.value = '已按最新姓名、联系方式与衣物详情刷新左下角水印';
  } finally {
    busy.value = false;
  }
}

function removePhoto(localId: string) {
  emit(
    'update:photos',
    props.photos.filter((p) => p.localId !== localId),
  );
  if (previewPhoto.value?.localId === localId) {
    previewPhoto.value = null;
  }
}

function saveToDevice(photo: PendingWatermarkPhoto) {
  const safeName = (props.customerName || '干洗存证').replace(/[^\u4e00-\u9fa5A-Za-z0-9_-]/g, '');
  downloadDataUrl(photo.watermarkedDataUrl, `${safeName}_水印存证_${photo.localId}.jpg`);
}
</script>

<template>
  <div class="wm-box">
    <div class="row-between" style="margin-bottom: 8px;">
      <span class="wm-title">拍照留档（自动左下角水印）</span>
      <span class="muted">仅店员可见</span>
    </div>

    <label class="field-label" style="margin-bottom: 4px;">
      水印衣物详情（可手写或语音说）
    </label>
    <div class="wm-detail-row">
      <textarea
        class="textarea wm-textarea"
        :value="detailText"
        placeholder="例如：黑色羽绒服，左袖油点，帽子毛领随衣"
        @input="onDetailInput"
      />
      <button
        type="button"
        class="btn wm-mic-btn"
        :class="listening ? 'btn-danger' : 'btn-soft'"
        @click="toggleVoice"
      >
        <MicOff v-if="listening" :size="18" />
        <Mic v-else :size="18" />
        <span>{{ listening ? '停止' : '语音' }}</span>
      </button>
    </div>

    <div v-if="speechStatus" class="wm-tip">{{ speechStatus }}</div>

    <div class="wm-actions">
      <input
        ref="cameraInputRef"
        type="file"
        accept="image/*"
        capture="environment"
        multiple
        style="display: none"
        @change="onFileSelected"
      />
      <button
        type="button"
        class="btn btn-primary btn-sm"
        style="flex: 1"
        :disabled="busy"
        @click="triggerCamera"
      >
        <Camera :size="17" />
        <span>{{ busy ? '正在合成水印...' : '拍照 / 选图自动打水印' }}</span>
      </button>
      <button
        v-if="photos.length > 0"
        type="button"
        class="btn btn-outline btn-sm"
        :disabled="busy"
        @click="refreshAllWatermarks"
      >
        <RefreshCw :size="15" />
        <span>刷新水印</span>
      </button>
    </div>

    <div v-if="photos.length > 0" class="wm-grid">
      <div v-for="p in photos" :key="p.localId" class="wm-thumb-card">
        <div class="wm-thumb-wrap" @click="previewPhoto = p">
          <img :src="p.watermarkedDataUrl" alt="带左下角水印存证照" class="wm-thumb-img" />
          <span class="wm-zoom-badge"><ZoomIn :size="13" /> 看大图</span>
        </div>
        <div class="wm-thumb-footer">
          <button type="button" class="wm-icon-btn" @click="saveToDevice(p)">
            <Download :size="14" /> 保存
          </button>
          <button type="button" class="wm-icon-btn danger" @click="removePhoto(p.localId)">
            <Trash2 :size="14" /> 删除
          </button>
        </div>
      </div>
    </div>

    <!-- Fullscreen preview modal -->
    <div v-if="previewPhoto" class="modal-backdrop" @click.self="previewPhoto = null">
      <div class="modal-panel">
        <div class="row-between" style="margin-bottom: 10px;">
          <strong>水印存证原图预览</strong>
          <button type="button" class="btn btn-outline btn-sm" @click="previewPhoto = null">
            <X :size="16" /> 关闭
          </button>
        </div>
        <img :src="previewPhoto.watermarkedDataUrl" alt="水印大图" class="wm-full-img" />
        <div class="banner banner-blue" style="margin-top: 10px; font-size: 13px;">
          水印内容：{{ previewPhoto.watermarkText }}
        </div>
        <div class="row-gap" style="margin-top: 10px;">
          <button type="button" class="btn btn-primary btn-block" @click="saveToDevice(previewPhoto)">
            <Download :size="17" /> 保存水印图到手机
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.wm-box {
  background: #F8FAFD;
  border: 1px dashed #B9CBE2;
  border-radius: 12px;
  padding: 12px;
  margin-top: 10px;
}

.wm-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--ink-primary);
}

.wm-detail-row {
  display: flex;
  gap: 8px;
  align-items: stretch;
}

.wm-textarea {
  min-height: 60px;
  font-size: 14px;
  padding: 8px 10px;
}

.wm-mic-btn {
  flex-direction: column;
  min-width: 64px;
  padding: 6px 8px;
  font-size: 13px;
  gap: 3px;
}

.wm-tip {
  margin-top: 6px;
  font-size: 13px;
  color: var(--brand-blue-dark);
  font-weight: 600;
}

.wm-actions {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.wm-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
  margin-top: 10px;
}

.wm-thumb-card {
  background: #FFFFFF;
  border: 1px solid var(--border-line);
  border-radius: 10px;
  overflow: hidden;
}

.wm-thumb-wrap {
  position: relative;
  aspect-ratio: 4 / 3;
  background: #0F172A;
  cursor: pointer;
}

.wm-thumb-img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.wm-zoom-badge {
  position: absolute;
  right: 6px;
  top: 6px;
  background: rgba(15, 23, 42, 0.72);
  color: #FFFFFF;
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 999px;
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.wm-thumb-footer {
  display: flex;
  border-top: 1px solid var(--border-line);
}

.wm-icon-btn {
  flex: 1;
  padding: 7px 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ink-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.wm-icon-btn + .wm-icon-btn {
  border-left: 1px solid var(--border-line);
}

.wm-icon-btn.danger {
  color: var(--accent-rose);
}

.wm-full-img {
  width: 100%;
  max-height: 54dvh;
  object-fit: contain;
  border-radius: 10px;
  display: block;
  background: #0F172A;
}
</style>
