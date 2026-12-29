<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { BarChart3, Mic, MicOff, RefreshCw, Sparkles } from 'lucide-vue-next';
import { api, type AiBillingQueryResponse, type BillingStatsResponse } from '../api/client';
import {
  formatFenToYuan,
  formatShanghaiDateTime,
  getPhoneTail4,
  getTodayStoreDate,
} from '../utils/money';
import { startChineseSpeech, type SpeechController } from '../utils/speech';
import DraggableWindow from '../components/DraggableWindow.vue';
import StatusPill from '../components/StatusPill.vue';
import OrderDetailModal from '../components/OrderDetailModal.vue';

type BillingRange = 'today' | 'week' | 'month' | 'all';

const todayStr = getTodayStoreDate();
const activeRange = ref<BillingRange>('month');
const stats = ref<BillingStatsResponse | null>(null);
const loading = ref(false);
const errorMsg = ref('');
const selectedOrderId = ref<string | null>(null);

// Draggable AI Billing Query Window
const aiBillOpen = ref(false);
const aiQuestion = ref('');
const aiListening = ref(false);
const aiSpeechHint = ref('');
const aiBusy = ref(false);
const aiError = ref('');
const aiAnswer = ref<AiBillingQueryResponse | null>(null);
let aiSpeechCtrl: SpeechController | null = null;

const QUICK_QUESTIONS = [
  '今天一共收了多少钱？还有多少未结单？',
  '本月总营收和已结单金额是多少？',
  '洗得最多的是什么衣服和品牌？',
  '哪些单已经超过预计取衣日了？',
  '最贵的一单是谁的？',
];

function toggleAiSpeech() {
  if (aiListening.value) {
    aiSpeechCtrl?.stop();
    aiListening.value = false;
    return;
  }
  aiListening.value = true;
  aiSpeechHint.value = '正在听您提问，例如“本月收了多少钱”或“尾号8103洗了几单”...';
  aiSpeechCtrl = startChineseSpeech({
    onTranscript(finalChunk, interimText) {
      if (interimText) aiSpeechHint.value = `识别中：${interimText}`;
      if (finalChunk) {
        aiQuestion.value = finalChunk.trim();
        aiSpeechHint.value = '识别完成，正在为您查账...';
        runAiBillingQuery();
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

async function runAiBillingQuery(presetQ?: string) {
  const q = (presetQ ?? aiQuestion.value).trim();
  if (!q) return;
  if (presetQ) aiQuestion.value = presetQ;
  aiBusy.value = true;
  aiError.value = '';
  try {
    aiAnswer.value = await api.aiBillingQuery(q, todayStr);
  } catch (err) {
    aiError.value = err instanceof Error ? err.message : 'AI 查账失败';
  } finally {
    aiBusy.value = false;
  }
}

const RANGE_TABS: Array<{ key: BillingRange; label: string }> = [
  { key: 'today', label: '今日' },
  { key: 'week', label: '近 7 天' },
  { key: 'month', label: '本月' },
  { key: 'all', label: '全部' },
];

async function loadBilling() {
  loading.value = true;
  errorMsg.value = '';
  try {
    stats.value = await api.getBillingStats(activeRange.value);
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '加载账单数据失败';
  } finally {
    loading.value = false;
  }
}

onMounted(loadBilling);

function switchRange(r: BillingRange) {
  activeRange.value = r;
  loadBilling();
}

const maxDailyAmountFen = computed(() => {
  if (!stats.value || stats.value.daily.length === 0) return 1;
  return Math.max(1, ...stats.value.daily.map((d) => d.total_amount_fen));
});

function barWidthPercent(fen: number): string {
  return `${Math.max(0, Math.min(100, Math.round((fen / maxDailyAmountFen.value) * 100)))}%`;
}
</script>

<template>
  <div class="page-pad">
    <!-- Compact AI Billing Assistant Bar (opens DraggableWindow) -->
    <section class="card ai-bill-bar" style="margin-bottom: 12px;">
      <div class="row-gap" style="min-width: 0;">
        <div class="ai-bill-icon">
          <Sparkles :size="20" />
        </div>
        <div style="min-width: 0;">
          <div style="font-weight: 800; font-size: 16px;">AI 查账助手</div>
          <div class="muted" style="font-size: 13px;">
            打字或语音直接问营收、未结单、超期单、品牌排行或某位客户账单
          </div>
        </div>
      </div>
      <button type="button" class="btn btn-primary btn-sm" style="flex-shrink: 0;" @click="aiBillOpen = true">
        <Sparkles :size="15" /> 问 AI 查账
      </button>
    </section>

    <!-- Top Range Selector -->
    <div class="bills-header">
      <div class="range-tabs">
        <button
          v-for="tab in RANGE_TABS"
          :key="tab.key"
          type="button"
          class="r-tab"
          :class="{ active: activeRange === tab.key }"
          @click="switchRange(tab.key)"
        >
          {{ tab.label }}
        </button>
      </div>
      <button type="button" class="btn btn-outline btn-sm" :disabled="loading" @click="loadBilling">
        <RefreshCw :size="14" /> 刷新
      </button>
    </div>

    <div v-if="errorMsg" class="banner banner-rose" style="margin-top: 12px;">
      {{ errorMsg }}
    </div>

    <div v-if="loading && !stats" class="card" style="margin-top: 12px;">加载账单数据中...</div>

    <template v-else-if="stats">
      <!-- 4 Key KPI Cards -->
      <div class="kpi-grid">
        <div class="card kpi-card kpi-blue">
          <div class="kpi-label">总应收金额</div>
          <div class="kpi-value tabular-nums">¥{{ formatFenToYuan(stats.summary.total_amount_fen) }}</div>
          <div class="kpi-sub tabular-nums">
            共 {{ stats.summary.total_orders }} 单 · {{ stats.summary.total_items }} 件衣物
          </div>
        </div>

        <div class="card kpi-card kpi-emerald">
          <div class="kpi-label">已结单金额</div>
          <div class="kpi-value tabular-nums">¥{{ formatFenToYuan(stats.summary.settled_amount_fen) }}</div>
          <div class="kpi-sub tabular-nums">已结 {{ stats.summary.settled_orders }} 单</div>
        </div>

        <div class="card kpi-card kpi-orange">
          <div class="kpi-label">未结单金额</div>
          <div class="kpi-value tabular-nums">¥{{ formatFenToYuan(stats.summary.open_amount_fen) }}</div>
          <div class="kpi-sub tabular-nums">未结 {{ stats.summary.open_orders }} 单</div>
        </div>

        <div class="card kpi-card">
          <div class="kpi-label">平均客单价</div>
          <div class="kpi-value tabular-nums">¥{{ formatFenToYuan(stats.summary.avg_order_fen) }}</div>
          <div class="kpi-sub">每单平均应收</div>
        </div>
      </div>

      <!-- Daily Trend Breakdown -->
      <section class="card" style="margin-top: 14px;">
        <h3 class="section-title">
          <span class="row-gap"><BarChart3 :size="18" style="color: var(--brand-blue);" /> 按天营收统计</span>
          <span class="muted" style="font-size: 13px; font-weight: 500;">绿条=已结单 · 蓝条=未结单</span>
        </h3>

        <div v-if="stats.daily.length === 0" class="muted" style="padding: 16px 0; text-align: center;">
          该时间段暂无账单记录
        </div>

        <div v-else class="daily-list">
          <div v-for="day in stats.daily" :key="day.date" class="daily-row">
            <div class="row-between" style="margin-bottom: 5px; gap: 8px; flex-wrap: wrap;">
              <div>
                <strong class="tabular-nums">{{ day.date === todayStr ? `${day.date}（今天）` : day.date }}</strong>
                <span class="muted tabular-nums" style="margin-left: 8px; font-size: 13px;">
                  {{ day.order_count }} 单 · {{ day.item_count }} 件
                </span>
              </div>
              <div class="tabular-nums" style="font-size: 14px;">
                <strong style="color: var(--ink-primary);">¥{{ formatFenToYuan(day.total_amount_fen) }}</strong>
                <span class="muted" style="margin-left: 8px; font-size: 12px;">
                  已结 ¥{{ formatFenToYuan(day.settled_amount_fen) }} / 未结 ¥{{ formatFenToYuan(day.open_amount_fen) }}
                </span>
              </div>
            </div>
            <div class="daily-bar-track">
              <div
                class="daily-bar-settled"
                :style="{ width: barWidthPercent(day.settled_amount_fen) }"
              />
              <div
                class="daily-bar-open"
                :style="{ width: barWidthPercent(day.open_amount_fen) }"
              />
            </div>
          </div>
        </div>
      </section>

      <!-- Top Garments & Brands -->
      <div class="two-col-cards">
        <section class="card" style="margin-top: 0;">
          <h3 class="section-title">热门衣物品类</h3>
          <div v-if="stats.top_garments.length === 0" class="muted">暂无数据</div>
          <div v-else class="rank-list">
            <div v-for="(g, i) in stats.top_garments" :key="g.name" class="rank-row">
              <div class="row-gap">
                <span class="rank-idx tabular-nums">{{ i + 1 }}</span>
                <strong>{{ g.name }}</strong>
              </div>
              <span class="pill pill-received tabular-nums">{{ g.count }} 件</span>
            </div>
          </div>
        </section>

        <section class="card" style="margin-top: 0;">
          <h3 class="section-title">常见品牌统计</h3>
          <div v-if="stats.top_brands.length === 0" class="muted">
            收衣时填写品牌后，这里会自动统计高频品牌
          </div>
          <div v-else class="rank-list">
            <div v-for="(b, i) in stats.top_brands" :key="b.name" class="rank-row">
              <div class="row-gap">
                <span class="rank-idx tabular-nums">{{ i + 1 }}</span>
                <strong>{{ b.name }}</strong>
              </div>
              <span class="pill pill-brand tabular-nums">{{ b.count }} 件</span>
            </div>
          </div>
        </section>
      </div>

      <!-- Clickable Bill Ledger -->
      <section class="card" style="margin-top: 14px;">
        <h3 class="section-title">
          <span>账单流水明细</span>
          <span class="muted tabular-nums" style="font-size: 13px; font-weight: 600;">
            共 {{ stats.orders.length }} 笔
          </span>
        </h3>

        <div v-if="stats.orders.length === 0" class="muted" style="padding: 16px 0; text-align: center;">
          当前时间段暂无账单
        </div>

        <div v-else class="ledger-list">
          <div
            v-for="o in stats.orders"
            :key="o.id"
            class="ledger-row"
            @click="selectedOrderId = o.id"
          >
            <div class="row-gap" style="min-width: 0;">
              <span class="pill pill-rack tabular-nums">{{ o.phone_tail || getPhoneTail4(o.phone) }}</span>
              <div style="min-width: 0;">
                <div style="font-weight: 700;">
                  {{ o.customer_name }}
                  <span class="muted tabular-nums" style="font-weight: 500; font-size: 13px; margin-left: 6px;">
                    {{ o.item_count }} 件
                  </span>
                </div>
                <div class="muted tabular-nums" style="font-size: 12px;">
                  {{ formatShanghaiDateTime(o.received_at) }} · {{ o.order_no }}
                </div>
              </div>
            </div>
            <div class="row-gap" style="flex-shrink: 0;">
              <strong class="tabular-nums" style="font-size: 16px;">¥{{ formatFenToYuan(o.amount_fen) }}</strong>
              <StatusPill :status="o.status" />
            </div>
          </div>
        </div>
      </section>
    </template>

    <!-- Draggable Floating Window: AI Billing Query -->
    <DraggableWindow
      v-if="aiBillOpen"
      title="AI 查账助手"
      subtitle="基于真实账单精确汇总 · 可拖动"
      :width="540"
      :offset-x="18"
      :offset-y="16"
      @close="aiBillOpen = false"
    >
      <div class="row-gap" style="align-items: stretch;">
        <input
          v-model="aiQuestion"
          class="input"
          placeholder="如：本月收了多少钱？尾号8103洗了几单？"
          @keydown.enter.prevent="runAiBillingQuery()"
        />
        <button
          type="button"
          class="btn"
          :class="aiListening ? 'btn-danger' : 'btn-soft'"
          style="flex-shrink: 0; padding: 0 12px;"
          @click="toggleAiSpeech"
        >
          <MicOff v-if="aiListening" :size="18" />
          <Mic v-else :size="18" />
        </button>
        <button
          type="button"
          class="btn btn-primary"
          style="flex-shrink: 0;"
          :disabled="aiBusy || !aiQuestion.trim()"
          @click="runAiBillingQuery()"
        >
          {{ aiBusy ? '查询中' : '查询' }}
        </button>
      </div>

      <div v-if="aiSpeechHint" class="muted" style="margin-top: 6px; color: var(--brand-blue-dark); font-weight: 600;">
        {{ aiSpeechHint }}
      </div>

      <div style="margin-top: 10px;">
        <div class="muted" style="font-size: 12px; margin-bottom: 5px;">快捷提问：</div>
        <div class="chip-row">
          <button
            v-for="q in QUICK_QUESTIONS"
            :key="q"
            type="button"
            class="chip"
            style="font-size: 13px;"
            @click="runAiBillingQuery(q)"
          >
            {{ q }}
          </button>
        </div>
      </div>

      <div v-if="aiError" class="banner banner-rose" style="margin-top: 12px;">
        {{ aiError }}
      </div>

      <div v-if="aiAnswer" class="ai-answer-box">
        <div class="row-between" style="margin-bottom: 6px;">
          <strong style="color: var(--brand-blue-dark);">统计范围：{{ aiAnswer.range_label }}</strong>
          <span class="muted" style="font-size: 12px;">
            {{ aiAnswer.source === 'llm' ? '大模型润色 · 精确账目' : '实时精确计算' }}
          </span>
        </div>

        <div class="ai-answer-text">{{ aiAnswer.answer }}</div>

        <div v-if="aiAnswer.metrics.length > 0" class="ai-metrics-grid">
          <div
            v-for="m in aiAnswer.metrics"
            :key="m.label"
            class="ai-metric-chip"
            :class="`tone-${m.tone || 'neutral'}`"
          >
            <span class="muted" style="font-size: 12px;">{{ m.label }}</span>
            <strong class="tabular-nums" style="font-size: 15px;">{{ m.value }}</strong>
          </div>
        </div>

        <div v-if="aiAnswer.matched_orders.length > 0" style="margin-top: 10px;">
          <div class="muted" style="font-size: 12px; margin-bottom: 4px;">
            相关订单（点开看详情）：
          </div>
          <div
            v-for="mo in aiAnswer.matched_orders"
            :key="mo.id"
            class="ai-order-mini"
            @click="selectedOrderId = mo.id"
          >
            <div class="row-gap" style="min-width: 0;">
              <span class="pill pill-rack tabular-nums">{{ mo.phone_tail }}</span>
              <strong>{{ mo.customer_name }}</strong>
              <span class="muted tabular-nums" style="font-size: 12px;">{{ mo.item_count }}件 · {{ mo.received_date }}</span>
            </div>
            <div class="row-gap" style="flex-shrink: 0;">
              <strong class="tabular-nums">¥{{ formatFenToYuan(mo.amount_fen) }}</strong>
              <StatusPill :status="mo.status" />
            </div>
          </div>
        </div>
      </div>
    </DraggableWindow>

    <OrderDetailModal
      v-if="selectedOrderId"
      :order-id="selectedOrderId"
      @close="selectedOrderId = null"
      @updated="loadBilling"
    />
  </div>
</template>

<style scoped>
.ai-bill-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  background: #F4F8FF;
  border-color: #C5DCFC;
}

.ai-bill-icon {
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

.ai-answer-box {
  margin-top: 12px;
  padding: 12px;
  border-radius: 12px;
  background: #F6F9FF;
  border: 1px solid #C5DCFC;
}

.ai-answer-text {
  font-size: 15px;
  font-weight: 700;
  color: var(--ink-primary);
  line-height: 1.55;
}

.ai-metrics-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
  margin-top: 10px;
}

.ai-metric-chip {
  background: #FFFFFF;
  border: 1px solid var(--border-line);
  border-radius: 9px;
  padding: 8px 10px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.ai-metric-chip.tone-blue { border-left: 3px solid var(--brand-blue); }
.ai-metric-chip.tone-emerald { border-left: 3px solid var(--accent-emerald); }
.ai-metric-chip.tone-orange { border-left: 3px solid var(--brand-orange); }

.ai-order-mini {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  margin-top: 6px;
  border-radius: 8px;
  background: #FFFFFF;
  border: 1px solid var(--border-line);
  cursor: pointer;
}

.ai-order-mini:hover {
  border-color: var(--brand-blue);
}

.bills-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.range-tabs {
  display: inline-grid;
  grid-template-columns: repeat(4, minmax(68px, 1fr));
  gap: 6px;
  background: #FFFFFF;
  border: 1px solid var(--border-line);
  border-radius: 12px;
  padding: 5px;
  flex: 1;
  max-width: 420px;
}

.r-tab {
  min-height: 38px;
  border-radius: 8px;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink-secondary);
}

.r-tab.active {
  background: var(--brand-blue);
  color: #FFFFFF;
}

.kpi-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  margin-top: 14px;
}

@media (min-width: 820px) {
  .kpi-grid {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.kpi-card {
  margin-top: 0 !important;
  border-top: 3px solid var(--border-line);
}

.kpi-card.kpi-blue {
  border-top-color: var(--brand-blue);
}

.kpi-card.kpi-emerald {
  border-top-color: var(--accent-emerald);
}

.kpi-card.kpi-orange {
  border-top-color: var(--brand-orange);
}

.kpi-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-secondary);
}

.kpi-value {
  font-size: 26px;
  font-weight: 800;
  color: var(--ink-primary);
  margin-top: 4px;
}

.kpi-sub {
  font-size: 12px;
  color: var(--ink-muted);
  margin-top: 4px;
}

.daily-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.daily-bar-track {
  height: 10px;
  background: #EEF3F9;
  border-radius: 999px;
  overflow: hidden;
  display: flex;
}

.daily-bar-settled {
  height: 100%;
  background: var(--accent-emerald);
  transition: width 0.25s ease;
}

.daily-bar-open {
  height: 100%;
  background: #6BA3F5;
  transition: width 0.25s ease;
}

.two-col-cards {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  margin-top: 14px;
}

@media (min-width: 820px) {
  .two-col-cards {
    grid-template-columns: 1fr 1fr;
  }
}

.rank-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.rank-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 0;
  border-top: 1px solid #EEF3F9;
}

.rank-row:first-child {
  border-top: none;
  padding-top: 0;
}

.rank-idx {
  width: 22px;
  height: 22px;
  border-radius: 6px;
  background: #EEF3F9;
  color: var(--ink-secondary);
  font-size: 12px;
  font-weight: 800;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.pill-brand {
  background: #EEF2FF;
  color: #3730A3;
}

.ledger-list {
  display: flex;
  flex-direction: column;
}

.ledger-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 11px 4px;
  border-top: 1px solid var(--border-line);
  cursor: pointer;
}

.ledger-row:first-child {
  border-top: none;
  padding-top: 4px;
}

.ledger-row:hover {
  background: #F8FAFD;
}
</style>
