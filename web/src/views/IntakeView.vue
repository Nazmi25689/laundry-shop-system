<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  Camera,
  CheckCircle2,
  Mic,
  MicOff,
  Minus,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-vue-next';
import { api, ApiClientError, type AiNoteTagResponse } from '../api/client';
import {
  addDaysToIsoDate,
  formatFenToYuan,
  generateRequestUuid,
  getTodayStoreDate,
  parseYuanToFen,
} from '../utils/money';
import { startChineseSpeech, type SpeechController } from '../utils/speech';
import DraggableWindow from '../components/DraggableWindow.vue';
import WatermarkCameraBox, { type PendingWatermarkPhoto } from '../components/WatermarkCameraBox.vue';

interface DraftGarmentItem {
  localId: string;
  garment_type: string;
  color: string;
  service_type: string;
  existing_damage: string;
  accessories: string;
  tag_no: string;
  note: string;
  photos: PendingWatermarkPhoto[];
}

const GARMENT_PRESETS = [
  { name: '外套', badge: '外', bg: '#E9F1FE', fg: '#1050B5' },
  { name: '羽绒服', badge: '羽', bg: '#E6F4FA', fg: '#0B6A94' },
  { name: '西装', badge: '西', bg: '#EDF2F8', fg: '#1E293B' },
  { name: '大衣', badge: '大', bg: '#FEF3E6', fg: '#B45309' },
  { name: '衬衫', badge: '衬', bg: '#E6F6EF', fg: '#0E8A5F' },
  { name: '毛衣', badge: '毛', bg: '#FDECEF', fg: '#BE123C' },
  { name: '裤子', badge: '裤', bg: '#EEF2FF', fg: '#3730A3' },
  { name: '裙子', badge: '裙', bg: '#FDF2F8', fg: '#9D174D' },
  { name: '围巾', badge: '围', bg: '#FFF7ED', fg: '#C2410C' },
  { name: '床品', badge: '床', bg: '#ECFEFF', fg: '#0E7490' },
  { name: '洗鞋', badge: '鞋', bg: '#F0FDF4', fg: '#15803D' },
  { name: '其他', badge: '其', bg: '#F1F5F9', fg: '#475569' },
];

const COLOR_CHIPS = ['黑色', '白色', '米色', '藏青', '灰色', '棕色', '红色'];
const SERVICE_CHIPS = ['干洗', '水洗', '精洗', '熨烫'];
const DAMAGE_CHIPS = ['无旧损', '原有缺扣', '袖口磨损', '原有污渍', '开线/勾丝'];
const ACCESSORY_CHIPS = ['无附件', '腰带随衣', '腰带顾客已带走', '帽子毛领随衣'];

const router = useRouter();
const todayStr = getTodayStoreDate();

const phone = ref('');
const customerName = ref('');
const customerHint = ref('');
const amountYuan = ref('');
const expectedPickupDate = ref(addDaysToIsoDate(todayStr, 3));
const orderNote = ref('');
const items = ref<DraftGarmentItem[]>([]);

const createRequestId = ref(generateRequestUuid());
const draftUnsavedWarning = ref('');
const duplicateOrderId = ref('');

// Draggable Window 1: Per-item detail + Watermark Camera
const editingItemIndex = ref<number | null>(null);
const editingItem = computed(() =>
  editingItemIndex.value !== null ? items.value[editingItemIndex.value] ?? null : null,
);

// Draggable Window 2: 4A AI Note-Tags
const aiWindowOpen = ref(false);
const aiInputText = ref('');
const aiListening = ref(false);
const aiSpeechHint = ref('');
const aiBusy = ref(false);
const aiDraft = ref<AiNoteTagResponse | null>(null);
let aiSpeechCtrl: SpeechController | null = null;

// Submission & success window
const submitting = ref(false);
const submitProgress = ref('');
const errorMsg = ref('');
const createdReceipt = ref<{
  id: string;
  order_no: string;
  customer_name: string;
  item_count: number;
  amount_fen: number;
  uploaded_photo_count: number;
} | null>(null);

const countByType = computed(() => {
  const map: Record<string, number> = {};
  for (const it of items.value) {
    map[it.garment_type] = (map[it.garment_type] || 0) + 1;
  }
  return map;
});

const parsedFen = computed(() => parseYuanToFen(amountYuan.value));

function addGarment(typeName: string) {
  items.value.push({
    localId: `${Date.now()}-${Math.random().toString(16).slice(2, 7)}`,
    garment_type: typeName,
    color: '',
    service_type: '干洗',
    existing_damage: '',
    accessories: '',
    tag_no: '',
    note: '',
    photos: [],
  });
}

function decrementGarment(typeName: string) {
  for (let i = items.value.length - 1; i >= 0; i--) {
    if (items.value[i].garment_type === typeName) {
      if (editingItemIndex.value === i) editingItemIndex.value = null;
      items.value.splice(i, 1);
      return;
    }
  }
}

function removeItemAt(idx: number) {
  if (editingItemIndex.value === idx) editingItemIndex.value = null;
  items.value.splice(idx, 1);
}

async function lookupCustomerByPhone() {
  const cleaned = phone.value.trim().replace(/[\s\-()]/g, '');
  if (cleaned.length < 7) return;
  try {
    const res = await api.searchOrders({ phone: cleaned });
    if (res.customer_profile) {
      if (!customerName.value.trim()) {
        customerName.value = res.customer_profile.name;
      }
      customerHint.value = `老客：${res.customer_profile.name}（历史 ${res.total} 单）`;
    } else {
      customerHint.value = '新顾客，开单自动建档';
    }
  } catch {
    // non-blocking
  }
}

function buildItemDefaultWatermarkDetail(item: DraftGarmentItem): string {
  return [
    item.color ? `${item.color}${item.garment_type}` : item.garment_type,
    item.service_type,
    item.existing_damage,
    item.accessories,
    item.note,
  ]
    .filter(Boolean)
    .join('，');
}

function summarizeItem(item: DraftGarmentItem): string {
  const parts = [item.color, item.service_type, item.existing_damage, item.accessories, item.note].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : '点右侧补充细节或拍照打水印';
}

function toggleAiVoice() {
  if (aiListening.value) {
    aiSpeechCtrl?.stop();
    aiListening.value = false;
    return;
  }
  aiListening.value = true;
  aiSpeechHint.value = '正在听您口述整单备注...';
  aiSpeechCtrl = startChineseSpeech({
    onTranscript(finalChunk, interimText) {
      if (interimText) aiSpeechHint.value = `识别中：${interimText}`;
      if (finalChunk) {
        const sep = aiInputText.value.trim() ? '，' : '';
        aiInputText.value = `${aiInputText.value.trim()}${sep}${finalChunk.trim()}`;
        aiSpeechHint.value = '语音已填入，可点「生成归类草稿」';
      }
    },
    onError(msg) {
      aiSpeechHint.value = msg;
      aiListening.value = false;
    },
    onEnd() {
      aiListening.value = false;
    },
  });
}

async function runAiNoteTags() {
  if (items.value.length === 0) {
    errorMsg.value = '请先点选至少一件衣物';
    return;
  }
  if (!aiInputText.value.trim()) return;
  aiBusy.value = true;
  errorMsg.value = '';
  try {
    aiDraft.value = await api.aiNoteTags(
      items.value.map((it, idx) => ({
        temp_item_no: idx + 1,
        garment_type: `${it.color}${it.garment_type}`,
      })),
      aiInputText.value.trim(),
    );
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : 'AI 归类失败';
  } finally {
    aiBusy.value = false;
  }
}

function applyAiSuggestion(tempItemNo: number) {
  if (!aiDraft.value) return;
  const s = aiDraft.value.suggestions.find((x) => x.temp_item_no === tempItemNo);
  const target = items.value[tempItemNo - 1];
  if (!s || !target) return;

  if (s.tags.length > 0) {
    target.note = [target.note, ...s.tags].filter(Boolean).join('；');
  }
  if (s.existing_damage.length > 0) {
    target.existing_damage = [target.existing_damage, ...s.existing_damage]
      .filter((x) => x && x !== '无旧损')
      .join('；');
  }
  if (s.accessories.length > 0) {
    target.accessories = [target.accessories, ...s.accessories].filter(Boolean).join('；');
  }
}

async function submitOrder() {
  errorMsg.value = '';
  duplicateOrderId.value = '';

  if (!customerName.value.trim()) {
    errorMsg.value = '请填写取衣人姓名';
    return;
  }
  if (!phone.value.trim()) {
    errorMsg.value = '请填写顾客手机号';
    return;
  }
  if (items.value.length === 0) {
    errorMsg.value = '请至少点选一件衣物';
    return;
  }
  if (parsedFen.value === null) {
    errorMsg.value = '请输入正确的整单应收金额（如 39.90）';
    return;
  }
  if (expectedPickupDate.value < todayStr) {
    errorMsg.value = '预计取衣日期不能早于今天';
    return;
  }

  submitting.value = true;
  submitProgress.value = '开单中...';

  try {
    const res = await api.createOrder({
      customer_name: customerName.value.trim(),
      phone: phone.value.trim(),
      amount_fen: parsedFen.value,
      expected_pickup_date: expectedPickupDate.value,
      note: orderNote.value.trim() || undefined,
      create_request_id: createRequestId.value,
      items: items.value.map((it) => ({
        garment_type: it.garment_type,
        quantity: 1,
        color: it.color.trim() || undefined,
        service_type: it.service_type.trim() || undefined,
        existing_damage: it.existing_damage.trim() || undefined,
        accessories: it.accessories.trim() || undefined,
        tag_no: it.tag_no.trim() || undefined,
        note: it.note.trim() || undefined,
      })),
    });

    let uploadedCount = 0;
    const totalPhotos = items.value.reduce((acc, it) => acc + it.photos.length, 0);
    if (totalPhotos > 0) {
      for (let i = 0; i < items.value.length; i++) {
        const draftItem = items.value[i];
        const createdItem = res.items[i];
        if (!createdItem) continue;
        for (const photo of draftItem.photos) {
          uploadedCount++;
          submitProgress.value = `上传水印照 (${uploadedCount}/${totalPhotos})...`;
          await api.uploadItemPhoto(res.id, createdItem.id, {
            image_base64: photo.watermarkedDataUrl,
            garment_detail: photo.garmentDetail,
            watermark_text: photo.watermarkText,
            taken_at: photo.takenAtIso,
          });
        }
      }
    }

    draftUnsavedWarning.value = '';
    createdReceipt.value = {
      id: res.id,
      order_no: res.order_no,
      customer_name: res.customer_name,
      item_count: res.items.length,
      amount_fen: res.amount_fen,
      uploaded_photo_count: uploadedCount,
    };
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'DUPLICATE_CREATE') {
      errorMsg.value = '该收衣单已提交过，已自动防止重复开单。';
      duplicateOrderId.value = String(err.details?.order_id || '');
    } else if (err instanceof ApiClientError && err.code === 'NETWORK_ERROR') {
      draftUnsavedWarning.value = '网络异常，当前草稿尚未开单，恢复网络后直接点“确认开单”重试即可。';
      errorMsg.value = err.message;
    } else {
      errorMsg.value = err instanceof Error ? err.message : '开单失败，请检查输入';
    }
  } finally {
    submitting.value = false;
    submitProgress.value = '';
  }
}

function resetForNextOrder() {
  phone.value = '';
  customerName.value = '';
  customerHint.value = '';
  amountYuan.value = '';
  expectedPickupDate.value = addDaysToIsoDate(todayStr, 3);
  orderNote.value = '';
  items.value = [];
  editingItemIndex.value = null;
  aiWindowOpen.value = false;
  aiInputText.value = '';
  aiDraft.value = null;
  errorMsg.value = '';
  draftUnsavedWarning.value = '';
  duplicateOrderId.value = '';
  createRequestId.value = generateRequestUuid();
  createdReceipt.value = null;
}
</script>

<template>
  <div class="page-pad" style="padding-bottom: 148px;">
    <div v-if="draftUnsavedWarning" class="banner banner-amber" style="margin-bottom: 12px;">
      {{ draftUnsavedWarning }}
    </div>
    <div v-if="errorMsg" class="banner banner-rose" style="margin-bottom: 12px;">
      <div>
        <div>{{ errorMsg }}</div>
        <button
          v-if="duplicateOrderId"
          type="button"
          class="btn btn-outline btn-sm"
          style="margin-top: 8px;"
          @click="router.push('/staff/queue')"
        >
          查看订单队列
        </button>
      </div>
    </div>

    <!-- Compact Card 1: Customer Info -->
    <section class="card">
      <div class="two-col">
        <div>
          <label class="field-label">顾客手机号</label>
          <div class="row-gap">
            <input
              v-model="phone"
              class="input tabular-nums"
              type="tel"
              placeholder="输入顾客手机号"
              @blur="lookupCustomerByPhone"
            />
            <button type="button" class="btn btn-soft btn-sm" style="height: 46px; flex-shrink: 0;" @click="lookupCustomerByPhone">
              <Search :size="16" />
            </button>
          </div>
          <div v-if="customerHint" class="muted" style="margin-top: 4px; color: var(--brand-blue-dark);">
            {{ customerHint }}
          </div>
        </div>

        <div>
          <label class="field-label">取衣人姓名</label>
          <input v-model="customerName" class="input" placeholder="如：张阿姨" />
        </div>
      </div>
    </section>

    <!-- Compact Card 2: Garment Picker + Lightweight 1-line Item Summary -->
    <section class="card">
      <div class="section-title">
        <span>点选衣物</span>
        <span class="pill pill-received">已选 {{ items.length }} 件</span>
      </div>

      <div class="garment-grid">
        <div
          v-for="preset in GARMENT_PRESETS"
          :key="preset.name"
          class="garment-tile"
          :class="{ selected: (countByType[preset.name] || 0) > 0 }"
          @click="addGarment(preset.name)"
        >
          <div class="garment-badge" :style="{ background: preset.bg, color: preset.fg }">
            {{ preset.badge }}
          </div>
          <div class="garment-name">{{ preset.name }}</div>
          <div v-if="(countByType[preset.name] || 0) > 0" class="tile-stepper" @click.stop>
            <button type="button" class="step-btn" @click="decrementGarment(preset.name)">
              <Minus :size="14" />
            </button>
            <span class="tabular-nums" style="font-weight: 800; font-size: 14px;">
              {{ countByType[preset.name] }}
            </span>
            <button type="button" class="step-btn" @click="addGarment(preset.name)">
              <Plus :size="14" />
            </button>
          </div>
        </div>
      </div>

      <!-- Compact 1-line item rows (details & watermark camera open in a DraggableWindow!) -->
      <div v-if="items.length > 0" class="compact-item-list">
        <div v-for="(item, idx) in items" :key="item.localId" class="compact-item-row">
          <div class="compact-item-info" @click="editingItemIndex = idx">
            <div class="row-gap" style="flex-wrap: wrap;">
              <strong>#{{ idx + 1 }} {{ item.garment_type }}</strong>
              <span v-if="item.photos.length > 0" class="pill pill-ready">
                已拍 {{ item.photos.length }} 张水印照
              </span>
            </div>
            <div class="muted compact-summary">{{ summarizeItem(item) }}</div>
          </div>
          <div class="row-gap" style="flex-shrink: 0;">
            <button type="button" class="btn btn-soft btn-sm" @click="editingItemIndex = idx">
              <Camera :size="15" /> 拍照 / 细节
            </button>
            <button type="button" class="btn btn-outline btn-sm" style="color: var(--accent-rose); padding: 0 9px;" @click="removeItemAt(idx)">
              <Trash2 :size="15" />
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Compact Card 3: Amount & Pickup Date -->
    <section class="card">
      <div class="two-col">
        <div>
          <label class="field-label">整单应收（元）</label>
          <input
            v-model="amountYuan"
            class="input tabular-nums"
            inputmode="decimal"
            placeholder="如：39.90"
          />
        </div>
        <div>
          <label class="field-label">预计取衣日</label>
          <input v-model="expectedPickupDate" type="date" class="input tabular-nums" :min="todayStr" />
        </div>
      </div>
    </section>

    <!-- Fixed Bottom Submit Bar (with Draggable AI Window trigger) -->
    <div class="intake-sticky-bar">
      <div class="intake-sticky-inner">
        <div>
          <div style="font-size: 13px; color: var(--ink-secondary);">
            共 <strong>{{ items.length }}</strong> 件 · 应收
          </div>
          <div class="tabular-nums" style="font-size: 22px; font-weight: 800; color: var(--ink-primary);">
            ¥{{ parsedFen !== null ? formatFenToYuan(parsedFen) : '0.00' }}
          </div>
        </div>
        <div class="row-gap">
          <button
            v-if="items.length > 0"
            type="button"
            class="btn btn-soft"
            @click="aiWindowOpen = true"
          >
            <Sparkles :size="17" /> AI 备注
          </button>
          <button
            type="button"
            class="btn btn-primary"
            style="min-width: 132px;"
            :disabled="submitting"
            @click="submitOrder"
          >
            {{ submitting ? (submitProgress || '开单中...') : '确认开单' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Draggable Floating Window 1: Single Garment Details + Bottom-Left Watermark Camera -->
    <DraggableWindow
      v-if="editingItem && editingItemIndex !== null"
      :title="`#${editingItemIndex + 1} ${editingItem.garment_type} · 细节与水印拍照`"
      subtitle="可按住顶栏拖动"
      :width="560"
      @close="editingItemIndex = null"
    >
      <div style="display: flex; flex-direction: column; gap: 12px;">
        <WatermarkCameraBox
          :customer-name="customerName"
          :phone="phone"
          :default-detail="buildItemDefaultWatermarkDetail(editingItem)"
          :photos="editingItem.photos"
          @update:photos="editingItem.photos = $event"
          @detail-change="(val) => { if (editingItem && !editingItem.note && val) editingItem.note = val; }"
        />

        <div>
          <label class="field-label">洗护方式</label>
          <div class="chip-row">
            <button
              v-for="srv in SERVICE_CHIPS"
              :key="srv"
              type="button"
              class="chip"
              :class="{ active: editingItem.service_type === srv }"
              @click="editingItem.service_type = srv"
            >
              {{ srv }}
            </button>
          </div>
        </div>

        <div>
          <label class="field-label">颜色</label>
          <div class="chip-row">
            <button
              v-for="c in COLOR_CHIPS"
              :key="c"
              type="button"
              class="chip"
              :class="{ active: editingItem.color === c }"
              @click="editingItem.color = editingItem.color === c ? '' : c"
            >
              {{ c }}
            </button>
          </div>
        </div>

        <div>
          <label class="field-label">原有破损 / 缺损</label>
          <div class="chip-row" style="margin-bottom: 6px;">
            <button
              v-for="d in DAMAGE_CHIPS"
              :key="d"
              type="button"
              class="chip"
              :class="{ active: editingItem.existing_damage === d }"
              @click="editingItem.existing_damage = d"
            >
              {{ d }}
            </button>
          </div>
          <input v-model="editingItem.existing_damage" class="input" placeholder="或手写原有破损" />
        </div>

        <div>
          <label class="field-label">附件及归属</label>
          <div class="chip-row" style="margin-bottom: 6px;">
            <button
              v-for="a in ACCESSORY_CHIPS"
              :key="a"
              type="button"
              class="chip"
              :class="{ active: editingItem.accessories === a }"
              @click="editingItem.accessories = a"
            >
              {{ a }}
            </button>
          </div>
          <input v-model="editingItem.accessories" class="input" placeholder="如：腰带顾客已带走" />
        </div>

        <div class="two-col">
          <div>
            <label class="field-label">污渍备注</label>
            <input v-model="editingItem.note" class="input" placeholder="如：左袖油点" />
          </div>
          <div>
            <label class="field-label">店内水洗标号</label>
            <input v-model="editingItem.tag_no" class="input" placeholder="选填水洗标号" />
          </div>
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-primary btn-block" @click="editingItemIndex = null">
          保存并返回收衣单
        </button>
      </template>
    </DraggableWindow>

    <!-- Draggable Floating Window 2: 4A AI Voice/Text Note-Tags -->
    <DraggableWindow
      v-if="aiWindowOpen"
      title="AI 按件备注归类"
      subtitle="草稿需人工点采纳 · 可拖动"
      :width="520"
      :offset-x="24"
      :offset-y="16"
      @close="aiWindowOpen = false"
    >
      <div class="muted" style="margin-bottom: 8px;">
        一次性打字或语音说出多件衣服的污渍和附件，AI 自动拆分到对应衣物。
      </div>
      <div class="row-gap" style="align-items: stretch;">
        <textarea
          v-model="aiInputText"
          class="textarea"
          style="min-height: 76px;"
          placeholder="例如：外套左袖油点，原来少一颗扣子。围巾没破，腰带他带走了。"
        />
        <button
          type="button"
          class="btn"
          :class="aiListening ? 'btn-danger' : 'btn-soft'"
          style="flex-direction: column; min-width: 64px; font-size: 13px;"
          @click="toggleAiVoice"
        >
          <MicOff v-if="aiListening" :size="18" />
          <Mic v-else :size="18" />
          <span>{{ aiListening ? '停止' : '语音' }}</span>
        </button>
      </div>
      <div v-if="aiSpeechHint" class="muted" style="margin-top: 6px; color: var(--brand-blue-dark);">
        {{ aiSpeechHint }}
      </div>
      <button
        type="button"
        class="btn btn-primary btn-block"
        style="margin-top: 10px;"
        :disabled="aiBusy"
        @click="runAiNoteTags"
      >
        <Sparkles :size="17" /> {{ aiBusy ? '整理中...' : '生成归类草稿' }}
      </button>

      <div v-if="aiDraft" style="margin-top: 12px;">
        <div v-if="aiDraft.warning" class="banner banner-amber" style="margin-bottom: 8px;">
          {{ aiDraft.warning }}
        </div>
        <div v-for="s in aiDraft.suggestions" :key="s.temp_item_no" class="ai-card">
          <div class="row-between">
            <strong>第 {{ s.temp_item_no }} 件建议</strong>
            <button type="button" class="btn btn-primary btn-sm" @click="applyAiSuggestion(s.temp_item_no)">
              采纳
            </button>
          </div>
          <div class="muted" style="margin-top: 4px; color: var(--ink-primary);">
            <span v-if="s.tags.length">污渍：{{ s.tags.join('、') }}；</span>
            <span v-if="s.existing_damage.length">旧损：{{ s.existing_damage.join('、') }}；</span>
            <span v-if="s.accessories.length">附件：{{ s.accessories.join('、') }}</span>
          </div>
        </div>
        <div v-for="(q, i) in aiDraft.needs_confirmation" :key="i" class="banner banner-amber" style="margin-top: 8px;">
          <span><strong>待确认（{{ q.topic }}）：</strong>{{ q.question }}</span>
        </div>
      </div>
    </DraggableWindow>

    <!-- Draggable Floating Window 3: Created Receipt -->
    <DraggableWindow
      v-if="createdReceipt"
      title="收衣开单成功"
      :width="440"
      @close="resetForNextOrder"
    >
      <div style="text-align: center; padding: 6px 0 12px;">
        <CheckCircle2 :size="44" style="color: var(--accent-emerald);" />
        <div style="font-size: 18px; font-weight: 800; margin-top: 6px;">
          {{ createdReceipt.customer_name }} · {{ createdReceipt.item_count }} 件
        </div>
        <div class="muted tabular-nums" style="margin-top: 4px;">
          单号 {{ createdReceipt.order_no }} · 应收 ¥{{ formatFenToYuan(createdReceipt.amount_fen) }}
        </div>
      </div>
      <div v-if="createdReceipt.uploaded_photo_count > 0" class="banner banner-emerald">
        已保存 {{ createdReceipt.uploaded_photo_count }} 张左下角水印存证照
      </div>
      <template #footer>
        <div class="row-gap">
          <button type="button" class="btn btn-outline" style="flex: 1;" @click="router.push('/staff/queue')">
            去队列
          </button>
          <button type="button" class="btn btn-primary" style="flex: 1;" @click="resetForNextOrder">
            继续收下一单
          </button>
        </div>
      </template>
    </DraggableWindow>
  </div>
</template>

<style scoped>
.garment-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 9px;
}

@media (min-width: 820px) {
  .garment-grid {
    grid-template-columns: repeat(6, 1fr);
  }
}

.garment-tile {
  border: 1.5px solid var(--border-line);
  border-radius: 12px;
  padding: 9px 6px;
  background: #FFFFFF;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  user-select: none;
}

.garment-tile.selected {
  border-color: var(--brand-blue);
  background: #F4F8FF;
}

.garment-badge {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 17px;
  font-weight: 800;
}

.garment-name {
  font-size: 14px;
  font-weight: 700;
}

.tile-stepper {
  display: flex;
  align-items: center;
  gap: 8px;
}

.step-btn {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  background: var(--brand-blue);
  color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
}

.compact-item-list {
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border-line);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.compact-item-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border: 1px solid var(--border-line);
  border-radius: 11px;
  background: #FAFBFD;
}

.compact-item-info {
  min-width: 0;
  flex: 1;
  cursor: pointer;
}

.compact-summary {
  margin-top: 2px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.ai-card {
  background: #F6F9FF;
  border: 1px solid #C5DCFC;
  border-radius: 10px;
  padding: 10px;
  margin-top: 8px;
}

.intake-sticky-bar {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 64px;
  z-index: 30;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

@media (min-width: 820px) {
  .intake-sticky-bar {
    bottom: 0;
  }
}

.intake-sticky-inner {
  pointer-events: auto;
  width: 100%;
  max-width: 1080px;
  background: #FFFFFF;
  border-top: 1px solid var(--border-line);
  padding: 12px 18px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-shadow: var(--shadow-bar);
}
</style>
