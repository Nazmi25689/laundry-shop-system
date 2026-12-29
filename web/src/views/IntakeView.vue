<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  CheckCircle2,
  Copy,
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
const DAMAGE_CHIPS = ['已确认无旧损', '原有缺扣', '袖口磨损', '原有污渍', '开线/勾丝'];
const ACCESSORY_CHIPS = ['腰带随衣', '腰带顾客已带走', '帽子毛领随衣', '无附件'];

const router = useRouter();
const todayStr = getTodayStoreDate();

const phone = ref('');
const customerName = ref('');
const customerHint = ref('');
const amountYuan = ref('');
const expectedPickupDate = ref(addDaysToIsoDate(todayStr, 3));
const orderNote = ref('');
const items = ref<DraftGarmentItem[]>([]);

// Idempotency token stays fixed across retries for the same draft
const createRequestId = ref(generateRequestUuid());
const draftUnsavedWarning = ref('');
const duplicateOrderId = ref('');

// 4A AI note-tags state
const aiInputText = ref('');
const aiListening = ref(false);
const aiSpeechHint = ref('');
const aiBusy = ref(false);
const aiDraft = ref<AiNoteTagResponse | null>(null);
let aiSpeechCtrl: SpeechController | null = null;

// Submission & success modal
const submitting = ref(false);
const submitProgress = ref('');
const errorMsg = ref('');
const createdReceipt = ref<{
  id: string;
  order_no: string;
  pickup_code: string;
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
      items.value.splice(i, 1);
      return;
    }
  }
}

function removeItemAt(idx: number) {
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
      customerHint.value = `老客档案：${res.customer_profile.name}（历史 ${res.total} 单，本单可改称呼）`;
    } else {
      customerHint.value = '新顾客，提交后将自动建档';
    }
  } catch {
    // non-blocking helper
  }
}

function buildItemDefaultWatermarkDetail(item: DraftGarmentItem): string {
  const parts = [
    item.color ? `${item.color}${item.garment_type}` : item.garment_type,
    item.service_type,
    item.existing_damage,
    item.accessories,
    item.note,
  ].filter(Boolean);
  return parts.join('，');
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
        aiSpeechHint.value = '语音已转文字，可点「AI 按件归类草稿」';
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
    errorMsg.value = '请先点选至少一件衣物，再用 AI 按件归类备注';
    return;
  }
  if (!aiInputText.value.trim()) {
    errorMsg.value = '请先输入或语音口述衣物备注';
    return;
  }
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
    errorMsg.value = err instanceof Error ? err.message : 'AI 归类失败，请直接手工填写';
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
    const merged = [target.note, ...s.tags].filter(Boolean).join('；');
    target.note = merged;
  }
  if (s.existing_damage.length > 0) {
    target.existing_damage = [target.existing_damage, ...s.existing_damage]
      .filter((x) => x && x !== '已确认无旧损')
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
    errorMsg.value = '请填写完整手机号';
    return;
  }
  if (items.value.length === 0) {
    errorMsg.value = '请至少选择一件衣物';
    return;
  }
  if (parsedFen.value === null) {
    errorMsg.value = '请输入正确的整单应收金额（最多两位小数，如 39.90）';
    return;
  }
  if (expectedPickupDate.value < todayStr) {
    errorMsg.value = '预计取衣日期不能早于今天';
    return;
  }

  submitting.value = true;
  submitProgress.value = '正在提交收衣单...';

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

    // Upload all snapped watermarked photos to their exact created item_id
    let uploadedCount = 0;
    const totalPhotos = items.value.reduce((acc, it) => acc + it.photos.length, 0);
    if (totalPhotos > 0) {
      for (let i = 0; i < items.value.length; i++) {
        const draftItem = items.value[i];
        const createdItem = res.items[i];
        if (!createdItem) continue;
        for (const photo of draftItem.photos) {
          uploadedCount++;
          submitProgress.value = `正在上传水印存证照 (${uploadedCount}/${totalPhotos})...`;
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
      pickup_code: res.pickup_code,
      customer_name: res.customer_name,
      item_count: res.items.length,
      amount_fen: res.amount_fen,
      uploaded_photo_count: uploadedCount,
    };
  } catch (err) {
    if (err instanceof ApiClientError && err.code === 'DUPLICATE_CREATE') {
      errorMsg.value = '该收衣草稿已经开过单，系统已自动防止重复开单。';
      duplicateOrderId.value = String(err.details?.order_id || '');
    } else if (err instanceof ApiClientError && err.code === 'NETWORK_ERROR') {
      draftUnsavedWarning.value = '网络异常，当前草稿【尚未开单】，内容已为您保留，恢复网络后直接点“确认开单”重试即可。';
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
  aiInputText.value = '';
  aiDraft.value = null;
  errorMsg.value = '';
  draftUnsavedWarning.value = '';
  duplicateOrderId.value = '';
  createRequestId.value = generateRequestUuid();
  createdReceipt.value = null;
}

function copyText(val: string) {
  navigator.clipboard?.writeText(val);
}
</script>

<template>
  <div class="page-pad" style="padding-bottom: 184px;">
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
          去队列查看已开订单
        </button>
      </div>
    </div>

    <!-- Step 1: Customer Info -->
    <section class="card">
      <h2 class="section-title">1. 顾客信息（先输手机号查老客）</h2>
      <div class="row-gap" style="margin-bottom: 10px;">
        <input
          v-model="phone"
          class="input tabular-nums"
          type="tel"
          placeholder="输入完整手机号，如 13800138001"
          @blur="lookupCustomerByPhone"
        />
        <button type="button" class="btn btn-soft" style="flex-shrink: 0;" @click="lookupCustomerByPhone">
          <Search :size="17" /> 查老客
        </button>
      </div>
      <div v-if="customerHint" class="muted" style="margin-bottom: 10px; color: var(--brand-blue-dark); font-weight: 600;">
        {{ customerHint }}
      </div>
      <div>
        <label class="field-label">取衣人姓名 / 称呼（自动印在拍照水印左下角）</label>
        <input v-model="customerName" class="input" placeholder="例如：张阿姨 / 李先生" />
      </div>
    </section>

    <!-- Step 2: CleanCloud + YiXiaoMan 3-column Garment Grid -->
    <section class="card">
      <h2 class="section-title">
        <span>2. 点选衣物加件</span>
        <span class="pill pill-received">已选 {{ items.length }} 件</span>
      </h2>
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
    </section>

    <!-- Step 3: Per-item details + Watermark Camera -->
    <section v-if="items.length > 0" class="card">
      <h2 class="section-title">3. 逐件核对、拍照水印与附件</h2>
      <div class="muted" style="margin-bottom: 10px;">
        收衣提醒：检查衣袋、核对原有破损与附件归属；拍照会自动在左下角印上时间、姓名、电话与衣物详情。
      </div>

      <div v-for="(item, idx) in items" :key="item.localId" class="draft-item">
        <div class="row-between" style="margin-bottom: 8px;">
          <strong style="font-size: 16px;">#{{ idx + 1 }} {{ item.garment_type }}</strong>
          <button type="button" class="btn btn-outline btn-sm" style="color: var(--accent-rose);" @click="removeItemAt(idx)">
            <Trash2 :size="14" /> 移除
          </button>
        </div>

        <div class="chip-row" style="margin-bottom: 8px;">
          <button
            v-for="srv in SERVICE_CHIPS"
            :key="srv"
            type="button"
            class="chip"
            :class="{ active: item.service_type === srv }"
            @click="item.service_type = srv"
          >
            {{ srv }}
          </button>
        </div>

        <div class="chip-row" style="margin-bottom: 8px;">
          <button
            v-for="c in COLOR_CHIPS"
            :key="c"
            type="button"
            class="chip"
            :class="{ active: item.color === c }"
            @click="item.color = item.color === c ? '' : c"
          >
            {{ c }}
          </button>
        </div>

        <div style="margin-bottom: 8px;">
          <label class="field-label">原有破损 / 缺损核对</label>
          <div class="chip-row" style="margin-bottom: 6px;">
            <button
              v-for="d in DAMAGE_CHIPS"
              :key="d"
              type="button"
              class="chip"
              :class="{ active: item.existing_damage === d }"
              @click="item.existing_damage = d"
            >
              {{ d }}
            </button>
          </div>
          <input v-model="item.existing_damage" class="input" placeholder="或手动输入原有破损（如：左袖少一颗扣子）" />
        </div>

        <div style="margin-bottom: 8px;">
          <label class="field-label">附件及归属（随衣 / 顾客已带走）</label>
          <div class="chip-row" style="margin-bottom: 6px;">
            <button
              v-for="a in ACCESSORY_CHIPS"
              :key="a"
              type="button"
              class="chip"
              :class="{ active: item.accessories === a }"
              @click="item.accessories = a"
            >
              {{ a }}
            </button>
          </div>
          <input v-model="item.accessories" class="input" placeholder="如：腰带顾客已带走 / 帽子随衣" />
        </div>

        <div class="two-col">
          <div>
            <label class="field-label">污渍 / 洗护备注</label>
            <input v-model="item.note" class="input" placeholder="如：左袖油点" />
          </div>
          <div>
            <label class="field-label">店内号牌（选填）</label>
            <input v-model="item.tag_no" class="input" placeholder="沿用现有水洗标号" />
          </div>
        </div>

        <!-- Bottom-left Watermark Camera + Voice Detail -->
        <WatermarkCameraBox
          :customer-name="customerName"
          :phone="phone"
          :default-detail="buildItemDefaultWatermarkDetail(item)"
          :photos="item.photos"
          @update:photos="item.photos = $event"
          @detail-change="(val) => { if (!item.note && val) item.note = val; }"
        />
      </div>
    </section>

    <!-- Step 4: 4A AI Note-Tags Helper -->
    <section v-if="items.length > 0" class="card">
      <h2 class="section-title">
        <span class="row-gap"><Sparkles :size="18" style="color: var(--brand-blue);" /> 4. AI 按件备注归类助手（草稿需确认）</span>
      </h2>
      <div class="muted" style="margin-bottom: 8px;">
        一次性打字或语音说出多件衣服的污渍和附件，AI 自动拆分成每件的建议草稿，点采纳才会写入。
      </div>
      <div class="row-gap" style="align-items: stretch;">
        <textarea
          v-model="aiInputText"
          class="textarea"
          style="min-height: 68px;"
          placeholder="例如：外套左袖油点，原来少一颗扣子。围巾没破，腰带他带走了。"
        />
        <button
          type="button"
          class="btn"
          :class="aiListening ? 'btn-danger' : 'btn-soft'"
          style="flex-direction: column; min-width: 66px; font-size: 13px;"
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
        class="btn btn-soft btn-block"
        style="margin-top: 10px;"
        :disabled="aiBusy"
        @click="runAiNoteTags"
      >
        <Sparkles :size="17" /> {{ aiBusy ? '整理中...' : '生成按件归类草稿' }}
      </button>

      <div v-if="aiDraft" style="margin-top: 12px;">
        <div v-if="aiDraft.warning" class="banner banner-amber" style="margin-bottom: 8px;">
          {{ aiDraft.warning }}
        </div>
        <div v-for="s in aiDraft.suggestions" :key="s.temp_item_no" class="ai-card">
          <div class="row-between">
            <strong>第 {{ s.temp_item_no }} 件建议</strong>
            <button type="button" class="btn btn-primary btn-sm" @click="applyAiSuggestion(s.temp_item_no)">
              采纳到第 {{ s.temp_item_no }} 件
            </button>
          </div>
          <div class="muted" style="margin-top: 4px; color: var(--ink-primary);">
            <span v-if="s.tags.length">污渍/备注：{{ s.tags.join('、') }}；</span>
            <span v-if="s.existing_damage.length">原有破损：{{ s.existing_damage.join('、') }}；</span>
            <span v-if="s.accessories.length">附件：{{ s.accessories.join('、') }}</span>
          </div>
        </div>
        <div v-for="(q, i) in aiDraft.needs_confirmation" :key="i" class="banner banner-amber" style="margin-top: 8px;">
          <span><strong>待店员确认（{{ q.topic }}）：</strong>{{ q.question }}</span>
        </div>
      </div>
    </section>

    <!-- Step 5: Date & Note -->
    <section class="card">
      <h2 class="section-title">5. 约定日期与应收金额</h2>
      <div class="two-col">
        <div>
          <label class="field-label">整单应收金额（元）</label>
          <input
            v-model="amountYuan"
            class="input tabular-nums"
            inputmode="decimal"
            placeholder="例如：39.90"
          />
          <div class="muted" style="margin-top: 4px;">仅记应收，收款与储值仍在旧系统</div>
        </div>
        <div>
          <label class="field-label">预计取衣日期</label>
          <input v-model="expectedPickupDate" type="date" class="input tabular-nums" :min="todayStr" />
        </div>
      </div>
      <div style="margin-top: 10px;">
        <label class="field-label">整单备注（仅店内可见，选填）</label>
        <input v-model="orderNote" class="input" placeholder="例如：加急周六前洗好" />
      </div>
    </section>

    <!-- Fixed Submit Bar -->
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
        <button
          type="button"
          class="btn btn-primary"
          style="min-width: 158px;"
          :disabled="submitting"
          @click="submitOrder"
        >
          {{ submitting ? (submitProgress || '开单中...') : '确认开单' }}
        </button>
      </div>
    </div>

    <!-- Created Receipt Modal -->
    <div v-if="createdReceipt" class="modal-backdrop">
      <div class="modal-panel">
        <div style="text-align: center; padding: 8px 0 12px;">
          <CheckCircle2 :size="48" style="color: var(--accent-emerald);" />
          <h2 style="margin: 8px 0 4px;">收衣开单成功！</h2>
          <p class="muted" style="margin: 0;">请当面把下方订单号与取衣码告知顾客</p>
        </div>

        <div class="card" style="border-color: var(--brand-blue); text-align: center;">
          <div class="muted">取衣码（仅本次显示，关闭后不可再查明文）</div>
          <div class="tabular-nums" style="font-size: 38px; font-weight: 800; letter-spacing: 6px; color: var(--brand-blue); margin: 6px 0;">
            {{ createdReceipt.pickup_code }}
          </div>
          <div class="row-between" style="padding-top: 10px; border-top: 1px solid var(--border-line);">
            <span class="muted">订单号</span>
            <strong class="tabular-nums">{{ createdReceipt.order_no }}</strong>
          </div>
          <div class="row-between" style="margin-top: 6px;">
            <span class="muted">顾客 / 件数 / 应收</span>
            <strong>{{ createdReceipt.customer_name }} · {{ createdReceipt.item_count }}件 · ¥{{ formatFenToYuan(createdReceipt.amount_fen) }}</strong>
          </div>
          <div v-if="createdReceipt.uploaded_photo_count > 0" class="banner banner-emerald" style="margin-top: 10px;">
            已安全归档 {{ createdReceipt.uploaded_photo_count }} 张带左下角水印的存证照片（仅店员端可见）
          </div>
        </div>

        <div class="row-gap" style="margin-top: 12px;">
          <button
            type="button"
            class="btn btn-soft"
            style="flex: 1;"
            @click="copyText(`订单号：${createdReceipt.order_no}，取衣码：${createdReceipt.pickup_code}`)"
          >
            <Copy :size="16" /> 复制单号与取衣码
          </button>
        </div>

        <div class="row-gap" style="margin-top: 10px;">
          <button type="button" class="btn btn-outline" style="flex: 1;" @click="router.push('/staff/queue')">
            查看队列
          </button>
          <button type="button" class="btn btn-primary" style="flex: 1;" @click="resetForNextOrder">
            继续收下一单
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.garment-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 10px;
}

.garment-tile {
  border: 1.5px solid var(--border-line);
  border-radius: 12px;
  padding: 10px 6px;
  background: #FFFFFF;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  cursor: pointer;
  user-select: none;
}

.garment-tile.selected {
  border-color: var(--brand-blue);
  background: #F6F9FF;
}

.garment-badge {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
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
  margin-top: 2px;
}

.step-btn {
  width: 26px;
  height: 26px;
  border-radius: 8px;
  background: var(--brand-blue);
  color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
}

.draft-item {
  padding: 12px;
  border: 1px solid var(--border-line);
  border-radius: 12px;
  background: #FAFBFD;
  margin-top: 10px;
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
  bottom: 66px;
  z-index: 30;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

.intake-sticky-inner {
  pointer-events: auto;
  width: 100%;
  max-width: 520px;
  background: #FFFFFF;
  border-top: 1px solid var(--border-line);
  padding: 10px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  box-shadow: var(--shadow-bar);
}
</style>
