<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Camera, CheckCircle2, Trash2 } from 'lucide-vue-next';
import { api, ApiClientError, resolveApiUrl, type OrderDetail, type OrderItemDetail, type OrderPhotoMeta } from '../api/client';
import {
  computeGarmentTagNo,
  formatFenToYuan,
  formatShanghaiDateTime,
  getPhoneTail4,
} from '../utils/money';
import DraggableWindow from './DraggableWindow.vue';
import StatusPill from './StatusPill.vue';
import WatermarkCameraBox, { type PendingWatermarkPhoto } from './WatermarkCameraBox.vue';

const props = defineProps<{
  orderId: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'updated'): void;
}>();

const detail = ref<OrderDetail | null>(null);
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const infoMsg = ref('');
const showTimeline = ref(false);

const photoTargetItem = ref<OrderItemDetail | null>(null);
const pendingPhotos = ref<PendingWatermarkPhoto[]>([]);
const viewingPhoto = ref<OrderPhotoMeta | null>(null);

async function load() {
  loading.value = true;
  errorMsg.value = '';
  try {
    detail.value = await api.getOrderDetail(props.orderId);
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '加载订单详情失败';
  } finally {
    loading.value = false;
  }
}

onMounted(load);

const isSettled = computed(
  () => detail.value?.status === 'PICKED_UP' || detail.value?.status === 'EXCEPTION_CLOSED',
);

const phoneTail = computed(() => (detail.value ? getPhoneTail4(detail.value.phone) : ''));

function displayTagNo(item: OrderItemDetail, idx: number): string {
  if (item.tag_no) return item.tag_no;
  if (!detail.value) return '';
  return computeGarmentTagNo(detail.value.phone, idx, detail.value.items.length);
}

async function confirmDirectSettle() {
  if (!detail.value || isSettled.value) return;
  const deliverable = detail.value.items.filter((i) => i.status !== 'EXCEPTION_CLOSED');
  if (
    !window.confirm(
      `确认尾号 ${phoneTail.value}（${detail.value.customer_name}）的 ${deliverable.length} 件衣物已取走并结单吗？`,
    )
  ) {
    return;
  }
  busy.value = true;
  errorMsg.value = '';
  try {
    await api.confirmPickupDirect(detail.value.id, {
      version: detail.value.version,
      item_ids: deliverable.map((i) => i.id),
    });
    infoMsg.value = `已结单（共 ${deliverable.length} 件）`;
    await load();
    emit('updated');
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '结单失败';
  } finally {
    busy.value = false;
  }
}

function openAddPhoto(item: OrderItemDetail) {
  photoTargetItem.value = item;
  pendingPhotos.value = [];
  errorMsg.value = '';
}

async function submitPhotos() {
  if (!detail.value || !photoTargetItem.value) return;
  if (pendingPhotos.value.length === 0) {
    errorMsg.value = '请先拍照或选择图片';
    return;
  }
  busy.value = true;
  errorMsg.value = '';
  try {
    for (const p of pendingPhotos.value) {
      await api.uploadItemPhoto(detail.value.id, photoTargetItem.value.id, {
        image_base64: p.watermarkedDataUrl,
        garment_detail: p.garmentDetail,
        watermark_text: p.watermarkText,
        taken_at: p.takenAtIso,
      });
    }
    infoMsg.value = `已上传 ${pendingPhotos.value.length} 张水印存证照片`;
    photoTargetItem.value = null;
    await load();
    emit('updated');
  } catch (err) {
    errorMsg.value = err instanceof ApiClientError ? err.message : '上传失败，请重试';
  } finally {
    busy.value = false;
  }
}

async function deleteServerPhoto(item: OrderItemDetail, photo: OrderPhotoMeta) {
  if (!detail.value || !window.confirm('确定删除这张存证照片吗？')) return;
  busy.value = true;
  errorMsg.value = '';
  try {
    await api.deleteItemPhoto(detail.value.id, item.id, photo.id);
    infoMsg.value = '照片已删除';
    viewingPhoto.value = null;
    await load();
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '删除失败';
  } finally {
    busy.value = false;
  }
}

const ACTION_LABELS: Record<string, string> = {
  RECEIVE: '收衣登记',
  START_WASH: '状态更新',
  MARK_READY: '状态更新',
  REWASH: '返洗',
  MOVE_RACK: '换位',
  PICKUP: '结单取走',
};
</script>

<template>
  <div>
    <!-- Main Draggable Order Detail Window -->
    <DraggableWindow
      title="订单详情"
      :subtitle="detail ? `尾号 ${phoneTail} · ${detail.order_no} · 可拖动` : '加载中'"
      :width="620"
      :z-index="65"
      @close="emit('close')"
    >
      <div v-if="errorMsg" class="banner banner-rose" style="margin-bottom: 10px;">
        {{ errorMsg }}
      </div>
      <div v-if="infoMsg" class="banner banner-emerald" style="margin-bottom: 10px;">
        {{ infoMsg }}
      </div>

      <div v-if="loading" class="muted" style="padding: 16px; text-align: center;">加载中...</div>

      <template v-else-if="detail">
        <div class="card" style="margin-top: 0;">
          <div class="row-between">
            <div class="row-gap">
              <span class="tail-hero tabular-nums">{{ phoneTail }}</span>
              <div>
                <div style="font-size: 18px; font-weight: 800;">{{ detail.customer_name }}</div>
                <div class="muted tabular-nums">{{ detail.phone }}</div>
              </div>
            </div>
            <StatusPill :status="detail.status" />
          </div>

          <div class="detail-metrics">
            <div>
              <span class="muted">整单应收</span>
              <strong class="tabular-nums">¥{{ formatFenToYuan(detail.amount_fen) }}</strong>
            </div>
            <div>
              <span class="muted">预计取衣</span>
              <strong class="tabular-nums">{{ detail.expected_pickup_date }}</strong>
            </div>
            <div>
              <span class="muted">衣物数量</span>
              <strong>共 {{ detail.items.length }} 件</strong>
            </div>
          </div>

          <div class="row-gap" style="margin-top: 12px; flex-wrap: wrap;">
            <button
              v-if="!isSettled"
              type="button"
              class="btn btn-success btn-sm"
              :disabled="busy"
              @click="confirmDirectSettle"
            >
              <CheckCircle2 :size="16" /> 确认取走结单（{{ detail.items.length }} 件）
            </button>
            <button
              type="button"
              class="btn btn-outline btn-sm"
              @click="showTimeline = true"
            >
              查看记录（{{ detail.timeline.length }} 步）
            </button>
          </div>
        </div>

        <div class="card">
          <h3 class="section-title">衣物清单与水印照片（{{ detail.items.length }} 件）</h3>

          <div v-for="(item, idx) in detail.items" :key="item.id" class="item-block">
            <div class="row-between">
              <div class="row-gap" style="flex-wrap: wrap;">
                <span v-if="displayTagNo(item, idx)" class="pill pill-rack tabular-nums">{{ displayTagNo(item, idx) }}</span>
                <strong style="font-size: 16px;">#{{ item.item_no }} {{ item.garment_type }}</strong>
                <span v-if="item.brand" class="item-attr-chip brand">{{ item.brand }}</span>
                <span v-if="item.service_type" class="item-attr-chip">{{ item.service_type }}</span>
                <span v-if="item.color" class="item-attr-chip">{{ item.color }}</span>
              </div>
              <StatusPill :status="item.status" />
            </div>

            <div class="item-meta-lines">
              <div v-if="item.note">备注：{{ item.note }}</div>
              <div v-if="item.existing_damage">旧损：{{ item.existing_damage }}</div>
              <div v-if="item.accessories">附件：{{ item.accessories }}</div>
            </div>

            <div v-if="item.photos && item.photos.length > 0" class="saved-photo-row">
              <div
                v-for="photo in item.photos"
                :key="photo.id"
                class="saved-photo-chip"
                @click="viewingPhoto = photo"
              >
                <img :src="resolveApiUrl(photo.file_url)" alt="水印存证照" class="saved-photo-img" />
                <div class="saved-photo-cap">{{ photo.garment_detail }}</div>
              </div>
            </div>

            <div class="item-btn-row" v-if="!isSettled">
              <button
                type="button"
                class="btn btn-outline btn-sm"
                @click="openAddPhoto(item)"
              >
                <Camera :size="14" /> 补拍水印照
              </button>
            </div>
          </div>
        </div>
      </template>
    </DraggableWindow>

    <!-- 2nd-Level Draggable Window: Add Watermark Photo -->
    <DraggableWindow
      v-if="photoTargetItem && detail"
      :title="`#${photoTargetItem.item_no} ${photoTargetItem.garment_type}`"
      subtitle="补拍水印存证照"
      :width="480"
      :z-index="75"
      :offset-x="24"
      :offset-y="20"
      @close="photoTargetItem = null"
    >
      <WatermarkCameraBox
        :customer-name="detail.customer_name"
        :phone="detail.phone"
        :default-detail="
          [photoTargetItem.brand, photoTargetItem.garment_type, photoTargetItem.note]
            .filter(Boolean)
            .join('，')
        "
        :photos="pendingPhotos"
        @update:photos="pendingPhotos = $event"
      />
      <template #footer>
        <button type="button" class="btn btn-primary btn-block" :disabled="busy" @click="submitPhotos">
          {{ busy ? '提交中...' : '保存水印照' }}
        </button>
      </template>
    </DraggableWindow>

    <!-- 2nd-Level Draggable Window: Operation Timeline -->
    <DraggableWindow
      v-if="showTimeline && detail"
      title="操作记录"
      :subtitle="detail.order_no"
      :width="460"
      :z-index="75"
      :offset-x="30"
      :offset-y="24"
      @close="showTimeline = false"
    >
      <div v-for="step in detail.timeline" :key="step.order_version" class="timeline-row">
        <div class="row-between">
          <strong>v{{ step.order_version }} · {{ ACTION_LABELS[step.action] || step.action }}</strong>
          <span class="muted tabular-nums">{{ formatShanghaiDateTime(step.occurred_at) }}</span>
        </div>
        <div class="muted">
          件号：#{{ step.item_nos.join(', #') }}
          <span v-if="step.reason"> · {{ step.reason }}</span>
        </div>
      </div>
    </DraggableWindow>

    <!-- 3rd-Level Draggable Window: Watermark Photo Preview -->
    <DraggableWindow
      v-if="viewingPhoto && detail"
      title="收衣水印存证照"
      :width="560"
      :z-index="85"
      @close="viewingPhoto = null"
    >
      <img
        :src="resolveApiUrl(viewingPhoto.file_url)"
        alt="水印存证照"
        style="width: 100%; max-height: 54dvh; object-fit: contain; border-radius: 10px; background: #0F172A; display: block;"
      />
      <div class="banner banner-blue" style="margin-top: 10px; font-size: 13px;">
        {{ viewingPhoto.watermark_text }}
      </div>
      <template #footer>
        <div class="row-gap">
          <a :href="resolveApiUrl(viewingPhoto.file_url)" download class="btn btn-primary" style="flex: 1; text-decoration: none;">
            下载照片
          </a>
          <button
            v-if="!isSettled"
            type="button"
            class="btn btn-danger"
            @click="
              () => {
                const owner = detail?.items.find((i) => i.photos?.some((p) => p.id === viewingPhoto?.id));
                if (owner && viewingPhoto) deleteServerPhoto(owner, viewingPhoto);
              }
            "
          >
            <Trash2 :size="16" /> 删除
          </button>
        </div>
      </template>
    </DraggableWindow>
  </div>
</template>

<style scoped>
.tail-hero {
  background: #132238;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 19px;
  padding: 5px 12px;
  border-radius: 10px;
}

.item-attr-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 7px;
  background: #EEF3FA;
  color: #1E324F;
  font-size: 15px;
  font-weight: 700;
}

.item-attr-chip.brand {
  background: #E8EEFF;
  color: #2B3FB5;
}

.detail-metrics {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px solid var(--border-line);
}

.detail-metrics > div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.item-block {
  padding: 12px 0;
  border-top: 1px solid var(--border-line);
}

.item-block:first-of-type {
  border-top: none;
  padding-top: 2px;
}

.item-meta-lines {
  margin-top: 6px;
  font-size: 14px;
  color: var(--ink-secondary);
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.item-btn-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 10px;
}

.saved-photo-row {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  margin-top: 8px;
  padding-bottom: 4px;
}

.saved-photo-chip {
  width: 112px;
  flex-shrink: 0;
  border: 1px solid var(--border-line);
  border-radius: 8px;
  overflow: hidden;
  cursor: pointer;
  background: #FFFFFF;
}

.saved-photo-img {
  width: 100%;
  height: 76px;
  object-fit: cover;
  display: block;
}

.saved-photo-cap {
  padding: 4px 6px;
  font-size: 11px;
  color: var(--ink-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.timeline-row {
  padding: 8px 0;
  border-top: 1px solid var(--border-line);
  font-size: 14px;
}

.timeline-row:first-of-type {
  border-top: none;
}
</style>
