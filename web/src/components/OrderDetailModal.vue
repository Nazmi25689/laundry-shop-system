<script setup lang="ts">
import { onMounted, ref } from 'vue';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Copy,
  KeyRound,
  MapPin,
  RotateCcw,
  Trash2,
  X,
} from 'lucide-vue-next';
import { api, ApiClientError, type OrderDetail, type OrderItemDetail, type OrderPhotoMeta } from '../api/client';
import { formatFenToYuan, formatShanghaiDateTime } from '../utils/money';
import { authState } from '../stores/auth';
import StatusPill from './StatusPill.vue';
import WatermarkCameraBox, { type PendingWatermarkPhoto } from './WatermarkCameraBox.vue';

const props = defineProps<{
  orderId: string;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'updated'): void;
  (e: 'go-pickup', orderNo: string): void;
}>();

const detail = ref<OrderDetail | null>(null);
const loading = ref(true);
const busy = ref(false);
const errorMsg = ref('');
const infoMsg = ref('');

// Sub-action dialog state
const activeItemAction = ref<{
  kind: 'MARK_READY' | 'MOVE_RACK' | 'REWASH' | 'REPORT_ISSUE' | 'RESOLVE_ISSUE' | 'ADD_PHOTO';
  item: OrderItemDetail;
} | null>(null);
const rackInput = ref('');
const reasonInput = ref('');
const issueKind = ref<'DAMAGED' | 'MISSING'>('DAMAGED');
const resolveAction = ref<'RESUME' | 'CLOSE_EXCEPTION'>('RESUME');
const resolutionKind = ref('线下协商已处理');
const pendingPhotos = ref<PendingWatermarkPhoto[]>([]);

// Reissue pickup code state
const reissueModal = ref(false);
const reissueReason = ref('');
const newlyIssuedCode = ref('');

// Fullscreen server photo viewer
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

const isTerminal = () =>
  detail.value?.status === 'PICKED_UP' || detail.value?.status === 'EXCEPTION_CLOSED';

async function quickStartWash(itemIds: string[]) {
  if (!detail.value || itemIds.length === 0) return;
  busy.value = true;
  errorMsg.value = '';
  try {
    await api.transitionItems(detail.value.id, {
      action: 'START_WASH',
      item_ids: itemIds,
      version: detail.value.version,
    });
    infoMsg.value = `已开始洗涤 ${itemIds.length} 件`;
    await load();
    emit('updated');
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '操作失败';
  } finally {
    busy.value = false;
  }
}

function openItemAction(
  kind: 'MARK_READY' | 'MOVE_RACK' | 'REWASH' | 'REPORT_ISSUE' | 'RESOLVE_ISSUE' | 'ADD_PHOTO',
  item: OrderItemDetail,
) {
  activeItemAction.value = { kind, item };
  rackInput.value = item.rack_no || '';
  reasonInput.value = '';
  pendingPhotos.value = [];
  errorMsg.value = '';
}

async function submitItemAction() {
  if (!detail.value || !activeItemAction.value) return;
  const { kind, item } = activeItemAction.value;
  busy.value = true;
  errorMsg.value = '';
  try {
    if (kind === 'MARK_READY') {
      await api.transitionItems(detail.value.id, {
        action: 'MARK_READY',
        item_ids: [item.id],
        version: detail.value.version,
        rack_no: rackInput.value.trim() || undefined,
      });
      infoMsg.value = `第 ${item.item_no} 件已标记洗好待取`;
    } else if (kind === 'MOVE_RACK') {
      await api.transitionItems(detail.value.id, {
        action: 'MOVE_RACK',
        item_ids: [item.id],
        version: detail.value.version,
        rack_no: rackInput.value.trim(),
      });
      infoMsg.value = `第 ${item.item_no} 件已移库至 ${rackInput.value.trim()}（仍可随时取走）`;
    } else if (kind === 'REWASH') {
      await api.transitionItems(detail.value.id, {
        action: 'REWASH',
        item_ids: [item.id],
        version: detail.value.version,
        reason: reasonInput.value.trim(),
      });
      infoMsg.value = `第 ${item.item_no} 件已退回返洗`;
    } else if (kind === 'REPORT_ISSUE') {
      await api.reportIssue(detail.value.id, {
        item_id: item.id,
        issue_kind: issueKind.value,
        reason: reasonInput.value.trim(),
        version: detail.value.version,
      });
      infoMsg.value = `第 ${item.item_no} 件已报异常，整单暂停核销`;
    } else if (kind === 'RESOLVE_ISSUE') {
      await api.resolveIssue(detail.value.id, {
        item_id: item.id,
        action: resolveAction.value,
        reason: reasonInput.value.trim(),
        resolution_kind: resolveAction.value === 'CLOSE_EXCEPTION' ? resolutionKind.value.trim() : undefined,
        version: detail.value.version,
      });
      infoMsg.value = resolveAction.value === 'RESUME' ? '已解除异常并恢复原进度' : '该件已异常结案';
    } else if (kind === 'ADD_PHOTO') {
      if (pendingPhotos.value.length === 0) {
        errorMsg.value = '请先拍照或选择图片';
        busy.value = false;
        return;
      }
      for (const p of pendingPhotos.value) {
        await api.uploadItemPhoto(detail.value.id, item.id, {
          image_base64: p.watermarkedDataUrl,
          garment_detail: p.garmentDetail,
          watermark_text: p.watermarkText,
          taken_at: p.takenAtIso,
        });
      }
      infoMsg.value = `已上传 ${pendingPhotos.value.length} 张水印存证照片`;
    }

    activeItemAction.value = null;
    await load();
    emit('updated');
  } catch (err) {
    errorMsg.value = err instanceof ApiClientError ? err.message : '操作失败，请重试';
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

async function submitReissue() {
  if (!detail.value) return;
  busy.value = true;
  errorMsg.value = '';
  try {
    const res = await api.reissuePickupCode(detail.value.id, {
      reason: reissueReason.value.trim(),
      version: detail.value.version,
    });
    newlyIssuedCode.value = res.pickup_code;
    reissueModal.value = false;
    reissueReason.value = '';
    await load();
    emit('updated');
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '重发取衣码失败';
  } finally {
    busy.value = false;
  }
}

function copyText(val: string) {
  navigator.clipboard?.writeText(val);
  infoMsg.value = `已复制：${val}`;
}

const ACTION_LABELS: Record<string, string> = {
  RECEIVE: '收衣登记',
  START_WASH: '开始洗涤',
  MARK_READY: '洗好上架',
  REWASH: '交付前返洗',
  MOVE_RACK: '移库换架',
  REPORT_ISSUE: '报异常挂起',
  RESUME: '店长解除异常',
  CLOSE_EXCEPTION: '店长异常结案',
  PICKUP: '取衣核销',
  REISSUE_CODE: '店长重发取衣码',
};
</script>

<template>
  <div class="modal-backdrop" @click.self="emit('close')">
    <div class="modal-panel">
      <div class="row-between" style="margin-bottom: 12px;">
        <div>
          <strong style="font-size: 18px;">订单详情</strong>
          <span v-if="detail" class="muted tabular-nums" style="margin-left: 8px;">
            {{ detail.order_no }}
          </span>
        </div>
        <button type="button" class="btn btn-outline btn-sm" @click="emit('close')">
          <X :size="16" /> 关闭
        </button>
      </div>

      <div v-if="errorMsg" class="banner banner-rose" style="margin-bottom: 10px;">
        {{ errorMsg }}
      </div>
      <div v-if="infoMsg" class="banner banner-emerald" style="margin-bottom: 10px;">
        {{ infoMsg }}
      </div>

      <div v-if="newlyIssuedCode" class="card" style="border-color: var(--brand-blue); margin-bottom: 12px;">
        <div style="font-weight: 700; color: var(--brand-blue);">新取衣码（仅本次显示，旧码已立即作废）</div>
        <div class="row-between" style="margin-top: 8px;">
          <span class="tabular-nums" style="font-size: 30px; font-weight: 800; letter-spacing: 4px;">
            {{ newlyIssuedCode }}
          </span>
          <button type="button" class="btn btn-soft btn-sm" @click="copyText(newlyIssuedCode)">
            <Copy :size="15" /> 复制
          </button>
        </div>
      </div>

      <div v-if="loading" class="card">加载中...</div>

      <template v-else-if="detail">
        <!-- Summary Header -->
        <div class="card">
          <div class="row-between">
            <div>
              <div style="font-size: 18px; font-weight: 700;">{{ detail.customer_name }}</div>
              <div class="muted tabular-nums">{{ detail.phone }}</div>
            </div>
            <div style="text-align: right;">
              <StatusPill :status="detail.status" />
              <div v-if="detail.overdue_days > 0" style="margin-top: 4px;">
                <span class="pill pill-overdue">逾期 {{ detail.overdue_days }} 天</span>
              </div>
            </div>
          </div>

          <div class="detail-metrics">
            <div>
              <span class="muted">整单应收（旧系统收款）</span>
              <strong class="tabular-nums">¥{{ formatFenToYuan(detail.amount_fen) }}</strong>
            </div>
            <div>
              <span class="muted">预计取衣日</span>
              <strong class="tabular-nums">{{ detail.expected_pickup_date }}</strong>
            </div>
            <div>
              <span class="muted">备齐进度</span>
              <strong>{{ detail.ready_count }} / {{ detail.deliverable_count }} 件</strong>
            </div>
          </div>

          <div v-if="detail.note" class="banner banner-blue" style="margin-top: 10px;">
            整单备注：{{ detail.note }}
          </div>

          <div class="row-gap" style="margin-top: 12px; flex-wrap: wrap;">
            <button
              v-if="detail.allowed_actions.start_wash_item_ids.length > 0"
              type="button"
              class="btn btn-primary btn-sm"
              :disabled="busy"
              @click="quickStartWash(detail.allowed_actions.start_wash_item_ids)"
            >
              一键开洗 {{ detail.allowed_actions.start_wash_item_ids.length }} 件
            </button>
            <button
              v-if="detail.can_pickup"
              type="button"
              class="btn btn-success btn-sm"
              @click="emit('go-pickup', detail.order_no)"
            >
              <CheckCircle2 :size="16" /> 去输入取衣码核销
            </button>
            <button
              v-if="!isTerminal() && authState.staff?.role === 'MANAGER'"
              type="button"
              class="btn btn-outline btn-sm"
              @click="reissueModal = true"
            >
              <KeyRound :size="15" /> 重发取衣码
            </button>
          </div>
        </div>

        <!-- Per-item cards -->
        <div class="card">
          <h3 class="section-title">单件衣物与水印照片（{{ detail.items.length }} 件）</h3>

          <div v-for="item in detail.items" :key="item.id" class="item-block">
            <div class="row-between">
              <div class="row-gap">
                <strong>#{{ item.item_no }} {{ item.garment_type }}</strong>
                <span v-if="item.color" class="muted">{{ item.color }}</span>
                <span v-if="item.rack_no" class="pill pill-rack">{{ item.rack_no }}</span>
              </div>
              <StatusPill :status="item.issue_kind ? 'ON_HOLD' : item.status" />
            </div>

            <div class="item-meta-lines">
              <div v-if="item.existing_damage">原有破损：{{ item.existing_damage }}</div>
              <div v-if="item.accessories">附件：{{ item.accessories }}</div>
              <div v-if="item.note">备注：{{ item.note }}</div>
              <div v-if="item.issue_kind" style="color: var(--accent-rose); font-weight: 700;">
                异常（{{ item.issue_kind === 'MISSING' ? '待查找' : '疑似损伤' }}）：{{ item.issue_note }}
              </div>
            </div>

            <!-- Saved watermarked photos -->
            <div v-if="item.photos && item.photos.length > 0" class="saved-photo-row">
              <div
                v-for="photo in item.photos"
                :key="photo.id"
                class="saved-photo-chip"
                @click="viewingPhoto = photo"
              >
                <img :src="photo.file_url" alt="水印存证照" class="saved-photo-img" />
                <div class="saved-photo-cap">{{ photo.garment_detail }}</div>
              </div>
            </div>

            <!-- Item actions -->
            <div class="item-btn-row" v-if="!isTerminal()">
              <button
                v-if="item.status === 'RECEIVED' && !item.issue_kind"
                type="button"
                class="btn btn-soft btn-sm"
                :disabled="busy"
                @click="quickStartWash([item.id])"
              >
                开洗
              </button>
              <button
                v-if="item.status === 'WASHING' && !item.issue_kind"
                type="button"
                class="btn btn-success btn-sm"
                @click="openItemAction('MARK_READY', item)"
              >
                标记洗好
              </button>
              <button
                v-if="item.status === 'READY' && !item.issue_kind"
                type="button"
                class="btn btn-outline btn-sm"
                @click="openItemAction('MOVE_RACK', item)"
              >
                <MapPin :size="14" /> 移库
              </button>
              <button
                v-if="item.status === 'READY' && !item.issue_kind"
                type="button"
                class="btn btn-outline btn-sm"
                @click="openItemAction('REWASH', item)"
              >
                <RotateCcw :size="14" /> 返洗
              </button>
              <button
                v-if="!item.issue_kind && item.status !== 'EXCEPTION_CLOSED' && item.status !== 'PICKED_UP'"
                type="button"
                class="btn btn-outline btn-sm"
                @click="openItemAction('ADD_PHOTO', item)"
              >
                <Camera :size="14" /> 补拍水印照
              </button>
              <button
                v-if="!item.issue_kind && item.status !== 'EXCEPTION_CLOSED' && item.status !== 'PICKED_UP'"
                type="button"
                class="btn btn-outline btn-sm"
                style="color: var(--accent-rose);"
                @click="openItemAction('REPORT_ISSUE', item)"
              >
                <AlertTriangle :size="14" /> 报异常
              </button>
              <button
                v-if="item.issue_kind && authState.staff?.role === 'MANAGER'"
                type="button"
                class="btn btn-amber btn-sm"
                @click="openItemAction('RESOLVE_ISSUE', item)"
              >
                店长处理异常
              </button>
            </div>
          </div>
        </div>

        <!-- Inline action panel -->
        <div v-if="activeItemAction" class="card" style="border-color: var(--brand-blue);">
          <div class="row-between" style="margin-bottom: 10px;">
            <strong>
              #{{ activeItemAction.item.item_no }} {{ activeItemAction.item.garment_type }} ·
              {{
                activeItemAction.kind === 'MARK_READY'
                  ? '标记洗好上架'
                  : activeItemAction.kind === 'MOVE_RACK'
                    ? '移库换架'
                    : activeItemAction.kind === 'REWASH'
                      ? '单件返洗'
                      : activeItemAction.kind === 'REPORT_ISSUE'
                        ? '报异常挂起'
                        : activeItemAction.kind === 'RESOLVE_ISSUE'
                          ? '店长处理异常'
                          : '补拍水印存证照'
              }}
            </strong>
            <button type="button" class="btn btn-outline btn-sm" @click="activeItemAction = null">
              取消
            </button>
          </div>

          <template v-if="activeItemAction.kind === 'MARK_READY' || activeItemAction.kind === 'MOVE_RACK'">
            <label class="field-label">
              {{ activeItemAction.kind === 'MARK_READY' ? '挂放位置 / 货架号（选填，如 A-12）' : '新挂放位置 / 货架号（必填，如 K-05）' }}
            </label>
            <input v-model="rackInput" class="input" placeholder="例如：A-12" />
          </template>

          <template v-else-if="activeItemAction.kind === 'REWASH'">
            <label class="field-label">返洗原因（必填）</label>
            <input v-model="reasonInput" class="input" placeholder="例如：左袖油点仍有残留" />
          </template>

          <template v-else-if="activeItemAction.kind === 'REPORT_ISSUE'">
            <div class="chip-row" style="margin-bottom: 10px;">
              <button
                type="button"
                class="chip"
                :class="{ active: issueKind === 'DAMAGED' }"
                @click="issueKind = 'DAMAGED'"
              >
                疑似新损伤
              </button>
              <button
                type="button"
                class="chip"
                :class="{ active: issueKind === 'MISSING' }"
                @click="issueKind = 'MISSING'"
              >
                暂未找到 / 丢失
              </button>
            </div>
            <label class="field-label">异常说明（必填）</label>
            <input v-model="reasonInput" class="input" placeholder="请说明具体情况" />
          </template>

          <template v-else-if="activeItemAction.kind === 'RESOLVE_ISSUE'">
            <div class="chip-row" style="margin-bottom: 10px;">
              <button
                type="button"
                class="chip"
                :class="{ active: resolveAction === 'RESUME' }"
                @click="resolveAction = 'RESUME'"
              >
                解除异常并恢复原进度
              </button>
              <button
                type="button"
                class="chip"
                :class="{ active: resolveAction === 'CLOSE_EXCEPTION' }"
                @click="resolveAction = 'CLOSE_EXCEPTION'"
              >
                异常结案（不再交付此件）
              </button>
            </div>
            <template v-if="resolveAction === 'CLOSE_EXCEPTION'">
              <label class="field-label">结案结果类型</label>
              <input v-model="resolutionKind" class="input" style="margin-bottom: 8px;" />
            </template>
            <label class="field-label">处理说明（必填）</label>
            <input v-model="reasonInput" class="input" placeholder="例如：已找到衣物，恢复洗涤" />
          </template>

          <template v-else-if="activeItemAction.kind === 'ADD_PHOTO'">
            <WatermarkCameraBox
              :customer-name="detail.customer_name"
              :phone="detail.phone"
              :default-detail="`${activeItemAction.item.garment_type}${activeItemAction.item.note ? '，' + activeItemAction.item.note : ''}`"
              :photos="pendingPhotos"
              @update:photos="pendingPhotos = $event"
            />
          </template>

          <button
            type="button"
            class="btn btn-primary btn-block"
            style="margin-top: 12px;"
            :disabled="busy"
            @click="submitItemAction"
          >
            {{ busy ? '提交中...' : '确认提交' }}
          </button>
        </div>

        <!-- Reissue modal inline -->
        <div v-if="reissueModal" class="card" style="border-color: var(--accent-amber);">
          <div class="row-between" style="margin-bottom: 8px;">
            <strong>店长重发取衣码</strong>
            <button type="button" class="btn btn-outline btn-sm" @click="reissueModal = false">取消</button>
          </div>
          <label class="field-label">柜台核实原因（必填）</label>
          <input v-model="reissueReason" class="input" placeholder="例如：顾客丢小票，已核实手机号" />
          <button
            type="button"
            class="btn btn-amber btn-block"
            style="margin-top: 10px;"
            :disabled="busy || !reissueReason.trim()"
            @click="submitReissue"
          >
            作废旧码并生成新取衣码
          </button>
        </div>

        <!-- Timeline -->
        <div class="card">
          <h3 class="section-title">操作留痕（共 {{ detail.timeline.length }} 步）</h3>
          <div v-for="step in detail.timeline" :key="step.order_version" class="timeline-row">
            <div class="row-between">
              <strong>v{{ step.order_version }} · {{ ACTION_LABELS[step.action] || step.action }}</strong>
              <span class="muted tabular-nums">{{ formatShanghaiDateTime(step.occurred_at) }}</span>
            </div>
            <div class="muted">
              经手：{{ step.actor_name }} · 涉及件号：#{{ step.item_nos.join(', #') }}
              <span v-if="step.reason"> · 原因：{{ step.reason }}</span>
            </div>
          </div>
        </div>
      </template>

      <!-- Photo Lightbox -->
      <div v-if="viewingPhoto && detail" class="modal-backdrop" @click.self="viewingPhoto = null">
        <div class="modal-panel">
          <div class="row-between" style="margin-bottom: 10px;">
            <strong>存证水印照片（仅店员可见）</strong>
            <button type="button" class="btn btn-outline btn-sm" @click="viewingPhoto = null">
              <X :size="16" /> 关闭
            </button>
          </div>
          <img :src="viewingPhoto.file_url" alt="水印存证照" style="width: 100%; border-radius: 10px;" />
          <div class="banner banner-blue" style="margin-top: 10px; font-size: 13px;">
            {{ viewingPhoto.watermark_text }}
          </div>
          <div class="row-gap" style="margin-top: 10px;">
            <a :href="viewingPhoto.file_url" download class="btn btn-primary" style="flex: 1; text-decoration: none;">
              下载照片
            </a>
            <button
              v-if="!isTerminal()"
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
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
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
