<script setup lang="ts">
import { computed, ref, watch } from 'vue';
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
  X,
} from 'lucide-vue-next';
import { api, ApiClientError, type AiVoiceOrderResponse } from '../api/client';
import {
  addDaysToIsoDate,
  computeGarmentTagNo,
  formatFenToYuan,
  generateRequestUuid,
  getPhoneTail4,
  getTodayStoreDate,
  parseYuanToFen,
} from '../utils/money';
import { startChineseSpeech, type SpeechController } from '../utils/speech';
import DraggableWindow from '../components/DraggableWindow.vue';
import WatermarkCameraBox, { type PendingWatermarkPhoto } from '../components/WatermarkCameraBox.vue';

interface DraftGarmentItem {
  localId: string;
  garment_type: string;
  brand: string;
  service_type: string;
  tag_no: string;
  tagNoManual: boolean;
  note: string;
  photos: PendingWatermarkPhoto[];
}

const BRAND_STORAGE_KEY = 'laundry_custom_brands_v1';
const DEFAULT_BRANDS = ['波司登', '优衣库', '耐克', '阿迪达斯', '始祖鸟', '哥伦比亚', '雅戈尔', '报喜鸟'];

function loadSavedBrands(): string[] {
  try {
    const raw = window.localStorage.getItem(BRAND_STORAGE_KEY);
    if (!raw) return [...DEFAULT_BRANDS];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const cleaned = parsed
        .map((x) => String(x || '').trim())
        .filter((x) => x.length > 0 && x.length <= 32);
      return Array.from(new Set(cleaned));
    }
  } catch {
    // ignore storage errors
  }
  return [...DEFAULT_BRANDS];
}

function saveBrandsToStorage(brands: string[]) {
  try {
    window.localStorage.setItem(BRAND_STORAGE_KEY, JSON.stringify(brands));
  } catch {
    // ignore storage errors
  }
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

const SERVICE_CHIPS = ['干洗', '水洗', '精洗', '熨烫'];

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

// Customizable preset brands (persisted in localStorage)
const brandPresets = ref<string[]>(loadSavedBrands());
const managingBrands = ref(false);
const newBrandInput = ref('');

function addBrandPreset(rawName?: string) {
  const name = (rawName ?? newBrandInput.value).trim();
  if (!name || name.length > 32) return;
  if (!brandPresets.value.includes(name)) {
    brandPresets.value = [...brandPresets.value, name];
    saveBrandsToStorage(brandPresets.value);
  }
  if (rawName === undefined) {
    newBrandInput.value = '';
  }
  if (editingItem.value) {
    editingItem.value.brand = name;
  }
}

function removeBrandPreset(name: string) {
  brandPresets.value = brandPresets.value.filter((b) => b !== name);
  saveBrandsToStorage(brandPresets.value);
}

const currentPhoneTail = computed(() => getPhoneTail4(phone.value));

function syncAutoTagNos() {
  const total = items.value.length;
  items.value.forEach((it, idx) => {
    if (!it.tagNoManual) {
      it.tag_no = computeGarmentTagNo(phone.value, idx, total);
    }
  });
}

watch(phone, () => {
  syncAutoTagNos();
});

function onTagNoInput(item: DraftGarmentItem, val: string) {
  item.tag_no = val;
  item.tagNoManual = val.trim().length > 0;
}

// Draggable Window 1: Per-item detail + Watermark Camera
const editingItemIndex = ref<number | null>(null);
const editingItem = computed(() =>
  editingItemIndex.value !== null ? items.value[editingItemIndex.value] ?? null : null,
);

// Draggable Window 2: One-Sentence Voice Order Intake
const voiceWindowOpen = ref(false);
const voiceInputText = ref('');
const voiceListening = ref(false);
const voiceSpeechHint = ref('');
const voiceBusy = ref(false);
const voiceDraft = ref<AiVoiceOrderResponse | null>(null);
const voiceMatchedOldCustomer = ref('');
let voiceSpeechCtrl: SpeechController | null = null;

const VOICE_EXAMPLES = [
  '张阿姨 13800138103，两件波司登黑色羽绒服水洗，左袖油点，一件耐克外套干洗，一共80块，后天取',
  '尾号8101，一件优衣库大衣精洗，领口发黄，收45元，明天取',
];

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
    brand: '',
    service_type: '干洗',
    tag_no: '',
    tagNoManual: false,
    note: '',
    photos: [],
  });
  syncAutoTagNos();
}

function decrementGarment(typeName: string) {
  for (let i = items.value.length - 1; i >= 0; i--) {
    if (items.value[i].garment_type === typeName) {
      if (editingItemIndex.value === i) editingItemIndex.value = null;
      items.value.splice(i, 1);
      syncAutoTagNos();
      return;
    }
  }
}

function removeItemAt(idx: number) {
  if (editingItemIndex.value === idx) editingItemIndex.value = null;
  items.value.splice(idx, 1);
  syncAutoTagNos();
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
    item.brand ? `${item.brand}${item.garment_type}` : item.garment_type,
    item.service_type,
    item.tag_no ? `标号${item.tag_no}` : '',
    item.note,
  ]
    .filter(Boolean)
    .join('，');
}

function summarizeItem(item: DraftGarmentItem): string {
  const parts = [
    item.brand,
    item.service_type,
    item.note,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : '点右侧补充品牌、备注或拍照打水印';
}

function toggleVoiceOrderSpeech() {
  if (voiceListening.value) {
    voiceSpeechCtrl?.stop();
    voiceListening.value = false;
    return;
  }
  voiceListening.value = true;
  voiceSpeechHint.value = '正在听您口述整单（姓名/手机号、衣物品牌、备注、金额）...';
  voiceSpeechCtrl = startChineseSpeech({
    onTranscript(finalChunk, interimText) {
      if (interimText) voiceSpeechHint.value = `识别中：${interimText}`;
      if (finalChunk) {
        const sep = voiceInputText.value.trim() ? '，' : '';
        voiceInputText.value = `${voiceInputText.value.trim()}${sep}${finalChunk.trim()}`;
        voiceSpeechHint.value = '语音已填入，可点「智能解析成开单草稿」';
      }
    },
    onError(msg) {
      voiceSpeechHint.value = msg;
      voiceListening.value = false;
    },
    onEnd() {
      voiceListening.value = false;
    },
  });
}

async function runVoiceOrderParse() {
  if (!voiceInputText.value.trim()) return;
  voiceBusy.value = true;
  voiceMatchedOldCustomer.value = '';
  errorMsg.value = '';
  try {
    const res = await api.aiVoiceOrder(
      voiceInputText.value.trim(),
      brandPresets.value,
      todayStr,
    );

    if (!res.phone && (res.phone_tail || res.customer_name)) {
      const lookupKw = res.phone_tail || res.customer_name || '';
      try {
        const found = await api.searchOrders({ keyword: lookupKw });
        const uniquePhones = Array.from(new Set(found.orders.map((o) => o.phone)));
        if (uniquePhones.length === 1) {
          const hit = found.orders[0];
          res.phone = hit.phone;
          if (!res.customer_name) res.customer_name = hit.customer_name;
          res.missing_fields = res.missing_fields.filter(
            (f) => f !== '完整手机号' && (res.customer_name ? f !== '取衣人姓名' : true),
          );
          voiceMatchedOldCustomer.value = `已按「${lookupKw}」自动匹配老客：${hit.customer_name}（${hit.phone}）`;
        }
      } catch {
        // non-blocking
      }
    }

    voiceDraft.value = res;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '语音开单解析失败';
  } finally {
    voiceBusy.value = false;
  }
}

function applyVoiceOrderDraft() {
  if (!voiceDraft.value) return;
  const d = voiceDraft.value;

  if (d.phone) phone.value = d.phone;
  if (d.customer_name) customerName.value = d.customer_name;
  if (d.amount_yuan) amountYuan.value = d.amount_yuan;
  if (d.expected_pickup_date && d.expected_pickup_date >= todayStr) {
    expectedPickupDate.value = d.expected_pickup_date;
  }

  if (d.items.length > 0) {
    const expanded: DraftGarmentItem[] = [];
    for (const row of d.items) {
      const count = Math.max(1, Math.min(20, row.quantity || 1));
      for (let i = 0; i < count; i++) {
        expanded.push({
          localId: `${Date.now()}-${Math.random().toString(16).slice(2, 7)}-${i}`,
          garment_type: row.garment_type || '其他',
          brand: row.brand || '',
          service_type: row.service_type || '干洗',
          tag_no: '',
          tagNoManual: false,
          note: row.note || '',
          photos: [],
        });
      }
    }
    items.value = expanded;
    syncAutoTagNos();
  }

  if (phone.value.trim().length >= 7) {
    lookupCustomerByPhone();
  }

  voiceWindowOpen.value = false;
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
        brand: it.brand.trim() || undefined,
        service_type: it.service_type.trim() || undefined,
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
  voiceWindowOpen.value = false;
  voiceInputText.value = '';
  voiceDraft.value = null;
  voiceMatchedOldCustomer.value = '';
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

    <!-- Top Compact AI One-Sentence Voice Intake Card (Only Entry, Zero Duplication) -->
    <section class="card voice-intake-bar">
      <div class="row-gap" style="min-width: 0;">
        <div class="voice-icon-pill">
          <Mic :size="20" />
        </div>
        <div style="min-width: 0;">
          <div style="font-weight: 800; font-size: 16px;">一句话语音开单</div>
          <div class="muted" style="font-size: 13px;">
            说一句客户、衣物、品牌、备注和金额，自动填整张收衣单
          </div>
        </div>
      </div>
      <button
        type="button"
        class="btn btn-primary btn-sm"
        style="flex-shrink: 0;"
        @click="voiceWindowOpen = true"
      >
        <Sparkles :size="15" /> 语音开单
      </button>
    </section>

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
              <span v-if="item.tag_no" class="pill pill-rack tabular-nums">{{ item.tag_no }}</span>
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
            type="button"
            class="btn btn-primary"
            style="min-width: 152px;"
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
          <div class="row-between" style="margin-bottom: 6px;">
            <label class="field-label" style="margin: 0;">品牌</label>
            <button
              type="button"
              class="brand-manage-link"
              @click="managingBrands = !managingBrands"
            >
              {{ managingBrands ? '完成设置' : '设置常用品牌' }}
            </button>
          </div>
          <div v-if="brandPresets.length > 0" class="chip-row" style="margin-bottom: 6px;">
            <button
              v-for="b in brandPresets"
              :key="b"
              type="button"
              class="chip"
              :class="{ active: !managingBrands && editingItem.brand === b }"
              @click="managingBrands ? removeBrandPreset(b) : (editingItem.brand = editingItem.brand === b ? '' : b)"
            >
              <span>{{ b }}</span>
              <X v-if="managingBrands" :size="13" style="margin-left: 3px; color: var(--accent-rose);" />
            </button>
          </div>
          <div v-if="managingBrands" class="row-gap" style="margin-bottom: 8px;">
            <input
              v-model="newBrandInput"
              class="input"
              placeholder="输入要添加的常用品牌（如：鄂尔多斯）"
              @keydown.enter.prevent="addBrandPreset()"
            />
            <button type="button" class="btn btn-soft btn-sm" style="height: 46px; flex-shrink: 0;" @click="addBrandPreset()">
              <Plus :size="15" /> 添加
            </button>
          </div>
          <div class="row-gap">
            <input
              v-model="editingItem.brand"
              class="input"
              placeholder="手动输入品牌，或点上方常用品牌"
            />
            <button
              v-if="editingItem.brand.trim() && !brandPresets.includes(editingItem.brand.trim())"
              type="button"
              class="btn btn-soft btn-sm"
              style="height: 46px; flex-shrink: 0;"
              @click="addBrandPreset(editingItem.brand)"
            >
              + 存为常用
            </button>
          </div>
        </div>

        <div>
          <div class="row-between" style="margin-bottom: 6px;">
            <label class="field-label" style="margin: 0;">衣物标号（按手机尾号）</label>
            <span v-if="currentPhoneTail" class="muted tabular-nums" style="font-size: 12px;">
              尾号 {{ currentPhoneTail }} 自动生成
            </span>
          </div>
          <input
            :value="editingItem.tag_no"
            class="input tabular-nums"
            placeholder="填手机号后自动生成（如 8103 / 8103-1）"
            @input="onTagNoInput(editingItem, ($event.target as HTMLInputElement).value)"
          />
        </div>

        <div>
          <label class="field-label">备注</label>
          <textarea
            v-model="editingItem.note"
            class="textarea"
            style="min-height: 76px;"
            placeholder="颜色、污渍、破损、附件等统一写这里（选填）"
          />
        </div>
      </div>

      <template #footer>
        <button type="button" class="btn btn-primary btn-block" @click="editingItemIndex = null">
          保存并返回收衣单
        </button>
      </template>
    </DraggableWindow>

    <!-- Draggable Floating Window 2: One-Sentence Voice Order Intake -->
    <DraggableWindow
      v-if="voiceWindowOpen"
      title="一句话语音开单"
      subtitle="AI 预填草稿 · 人工核对后开单 · 可拖动"
      :width="540"
      :offset-x="20"
      :offset-y="14"
      @close="voiceWindowOpen = false"
    >
      <div class="muted" style="margin-bottom: 8px;">
        直接说一句完整的话（或点下方示例试一下），AI 自动拆分客户、尾号、衣物、品牌、备注和应收金额。
      </div>

      <div class="row-gap" style="align-items: stretch;">
        <textarea
          v-model="voiceInputText"
          class="textarea"
          style="min-height: 86px;"
          placeholder="例：张阿姨 13800138103，两件波司登黑色羽绒服水洗，左袖油点，一件耐克外套干洗，一共80块，后天取"
        />
        <button
          type="button"
          class="btn"
          :class="voiceListening ? 'btn-danger' : 'btn-primary'"
          style="flex-direction: column; min-width: 72px; font-size: 13px; gap: 4px;"
          @click="toggleVoiceOrderSpeech"
        >
          <MicOff v-if="voiceListening" :size="20" />
          <Mic v-else :size="20" />
          <span>{{ voiceListening ? '停止' : '说话' }}</span>
        </button>
      </div>

      <div v-if="voiceSpeechHint" class="muted" style="margin-top: 6px; color: var(--brand-blue-dark); font-weight: 600;">
        {{ voiceSpeechHint }}
      </div>

      <div style="margin-top: 8px;">
        <div class="muted" style="font-size: 12px; margin-bottom: 4px;">点一下试填示例：</div>
        <div class="chip-row">
          <button
            v-for="(ex, i) in VOICE_EXAMPLES"
            :key="i"
            type="button"
            class="chip"
            style="font-size: 12px; text-align: left;"
            @click="voiceInputText = ex; runVoiceOrderParse()"
          >
            示例 {{ i + 1 }}：{{ ex.slice(0, 22) }}…
          </button>
        </div>
      </div>

      <button
        type="button"
        class="btn btn-primary btn-block"
        style="margin-top: 10px;"
        :disabled="voiceBusy || !voiceInputText.trim()"
        @click="runVoiceOrderParse"
      >
        <Sparkles :size="17" /> {{ voiceBusy ? '解析中...' : '智能解析成开单草稿' }}
      </button>

      <div v-if="voiceDraft" style="margin-top: 12px;">
        <div v-if="voiceDraft.warning" class="banner banner-amber" style="margin-bottom: 8px;">
          {{ voiceDraft.warning }}
        </div>
        <div v-if="voiceMatchedOldCustomer" class="banner banner-emerald" style="margin-bottom: 8px;">
          {{ voiceMatchedOldCustomer }}
        </div>
        <div v-if="voiceDraft.missing_fields.length > 0" class="banner banner-amber" style="margin-bottom: 8px;">
          填入后还需手动补填：{{ voiceDraft.missing_fields.join('、') }}
        </div>

        <div class="ai-card">
          <div class="row-between" style="flex-wrap: wrap; gap: 6px;">
            <strong>解析草稿预览</strong>
            <span class="muted" style="font-size: 12px;">
              {{ voiceDraft.source === 'llm' ? '云端大模型解析' : '本地极速解析' }}
            </span>
          </div>

          <div class="voice-preview-grid">
            <div>
              <span class="muted">取衣人：</span>
              <strong>{{ voiceDraft.customer_name || '未识别' }}</strong>
            </div>
            <div>
              <span class="muted">手机号：</span>
              <strong class="tabular-nums">{{ voiceDraft.phone || (voiceDraft.phone_tail ? `尾号 ${voiceDraft.phone_tail}` : '未识别') }}</strong>
            </div>
            <div>
              <span class="muted">应收金额：</span>
              <strong class="tabular-nums">{{ voiceDraft.amount_yuan ? `¥${voiceDraft.amount_yuan}` : '未识别' }}</strong>
            </div>
            <div>
              <span class="muted">预计取衣：</span>
              <strong class="tabular-nums">{{ voiceDraft.expected_pickup_date || '默认 3 天后' }}</strong>
            </div>
          </div>

          <div v-if="voiceDraft.items.length > 0" style="margin-top: 8px; display: flex; flex-direction: column; gap: 6px;">
            <div v-for="(it, idx) in voiceDraft.items" :key="idx" class="voice-item-chip">
              <div class="row-between">
                <strong>{{ it.garment_type }} × {{ it.quantity }}</strong>
                <span class="pill pill-received">{{ it.service_type }}</span>
              </div>
              <div class="muted" style="font-size: 13px; margin-top: 2px;">
                <span v-if="it.brand">品牌：{{ it.brand }} · </span>
                <span>{{ it.note || '无额外备注' }}</span>
              </div>
            </div>
          </div>
          <div v-else class="muted" style="margin-top: 8px;">暂未识别出具体衣物，可在话里加上品类名（如羽绒服、大衣、外套）。</div>
        </div>
      </div>

      <template v-if="voiceDraft" #footer>
        <button type="button" class="btn btn-success btn-block" @click="applyVoiceOrderDraft">
          <CheckCircle2 :size="18" /> 一键填入收衣单（核对后再开单）
        </button>
      </template>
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
.voice-intake-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: #F4F8FF;
  border-color: #C5DCFC;
}

.voice-icon-pill {
  width: 40px;
  height: 40px;
  border-radius: 11px;
  background: var(--brand-blue);
  color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.voice-preview-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px 12px;
  margin-top: 8px;
  font-size: 14px;
}

.voice-item-chip {
  background: #FFFFFF;
  border: 1px solid #D4DFEE;
  border-radius: 8px;
  padding: 8px 10px;
}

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

.brand-manage-link {
  font-size: 13px;
  font-weight: 700;
  color: var(--brand-blue);
  padding: 2px 6px;
  border-radius: 6px;
}

.brand-manage-link:hover {
  background: var(--brand-blue-soft);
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
