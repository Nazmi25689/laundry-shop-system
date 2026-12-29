<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { AlertCircle, CheckCircle2, Clock, Search, Shirt, Sparkles } from 'lucide-vue-next';
import { api, type PublicOrderLookupResult } from '../api/client';
import { formatShanghaiDateTime } from '../utils/money';

type LookupMode = 'order_last4' | 'order_code' | 'phone_code';

const router = useRouter();
const mode = ref<LookupMode>('order_last4');
const orderNo = ref('');
const phoneLast4 = ref('');
const phone = ref('');
const pickupCode = ref('');
const loading = ref(false);
const errorMsg = ref('');
const result = ref<PublicOrderLookupResult | null>(null);

const STEPS = [
  { key: 'RECEIVED', label: '已收衣' },
  { key: 'WASHING', label: '洗涤中' },
  { key: 'READY', label: '已洗好可取' },
  { key: 'PICKED_UP', label: '已取走' },
];

const activeStepIndex = computed(() => {
  if (!result.value) return -1;
  switch (result.value.status) {
    case 'RECEIVED':
      return 0;
    case 'WASHING':
      return 1;
    case 'READY':
      return 2;
    case 'PICKED_UP':
      return 3;
    default:
      return -1;
  }
});

const heroClass = computed(() => {
  if (!result.value) return '';
  if (result.value.can_pickup) return 'hero-ready';
  if (result.value.status === 'PICKED_UP') return 'hero-done';
  if (result.value.status === 'ON_HOLD' || result.value.status === 'EXCEPTION_CLOSED') return 'hero-amber';
  return 'hero-progress';
});

async function onLookup() {
  errorMsg.value = '';
  result.value = null;
  loading.value = true;

  try {
    if (mode.value === 'order_last4') {
      result.value = await api.publicLookup({
        order_no: orderNo.value.trim(),
        phone_last4: phoneLast4.value.trim(),
      });
    } else if (mode.value === 'order_code') {
      result.value = await api.publicLookup({
        order_no: orderNo.value.trim(),
        pickup_code: pickupCode.value.trim(),
      });
    } else {
      result.value = await api.publicLookup({
        phone: phone.value.trim(),
        pickup_code: pickupCode.value.trim(),
      });
    }
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '未查到匹配订单，请核对信息';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="track-page">
    <!-- Clean DryPOS-style Top Bar -->
    <header class="track-header">
      <div class="row-gap">
        <div class="track-logo"><Shirt :size="20" /></div>
        <div>
          <strong style="font-size: 16px;">洁净小铺 · 洗衣进度查询</strong>
          <div class="muted" style="font-size: 12px;">免登录 · 实时查看是否可以来取衣</div>
        </div>
      </div>
      <button type="button" class="btn btn-outline btn-sm" @click="router.push('/login')">
        门店端
      </button>
    </header>

    <div class="track-body">
      <!-- Query Card -->
      <section class="card">
        <div class="mode-tabs">
          <button
            type="button"
            class="mode-btn"
            :class="{ active: mode === 'order_last4' }"
            @click="mode = 'order_last4'; errorMsg = ''"
          >
            订单号 + 尾号
          </button>
          <button
            type="button"
            class="mode-btn"
            :class="{ active: mode === 'order_code' }"
            @click="mode = 'order_code'; errorMsg = ''"
          >
            订单号 + 取衣码
          </button>
          <button
            type="button"
            class="mode-btn"
            :class="{ active: mode === 'phone_code' }"
            @click="mode = 'phone_code'; errorMsg = ''"
          >
            手机号 + 取衣码
          </button>
        </div>

        <form style="margin-top: 12px;" @submit.prevent="onLookup">
          <div v-if="mode !== 'phone_code'" style="margin-bottom: 10px;">
            <label class="field-label">订单号</label>
            <input v-model="orderNo" class="input tabular-nums" placeholder="输入小票上的 12 位订单号" />
          </div>

          <div v-if="mode === 'order_last4'" style="margin-bottom: 12px;">
            <label class="field-label">登记手机号后 4 位</label>
            <input
              v-model="phoneLast4"
              class="input tabular-nums"
              inputmode="numeric"
              maxlength="4"
              placeholder="例如：8001"
            />
          </div>

          <div v-if="mode === 'phone_code'" style="margin-bottom: 10px;">
            <label class="field-label">完整手机号</label>
            <input v-model="phone" class="input tabular-nums" type="tel" placeholder="例如：13800138001" />
          </div>

          <div v-if="mode !== 'order_last4'" style="margin-bottom: 12px;">
            <label class="field-label">6 位取衣码</label>
            <input
              v-model="pickupCode"
              class="input tabular-nums"
              inputmode="numeric"
              maxlength="6"
              placeholder="例如：042819"
            />
          </div>

          <button type="submit" class="btn btn-primary btn-block" :disabled="loading">
            <Search :size="18" /> {{ loading ? '查询中...' : '立即查询洗衣进度' }}
          </button>
        </form>
      </section>

      <div v-if="errorMsg" class="banner banner-rose" style="margin-top: 12px;">
        <AlertCircle :size="18" style="flex-shrink: 0;" />
        <span>{{ errorMsg }}</span>
      </div>

      <!-- DryPOS-inspired Result Showcase -->
      <template v-if="result">
        <!-- Hero Status Banner -->
        <section class="hero-banner" :class="heroClass">
          <div class="hero-top">
            <span class="hero-order-no tabular-nums">单号 {{ result.order_no }}</span>
            <span class="hero-pill">
              {{ result.can_pickup ? '可以来店取衣' : result.status_label }}
            </span>
          </div>
          <h2 class="hero-headline">
            <template v-if="result.can_pickup">您的衣物已全部洗好，欢迎到店凭取衣码领取</template>
            <template v-else-if="result.status === 'PICKED_UP'">本单衣物已取走，感谢光临</template>
            <template v-else-if="result.status === 'ON_HOLD'">本单有衣物需进一步确认，请联系门店</template>
            <template v-else-if="result.status === 'EXCEPTION_CLOSED'">本单已单独处理完成</template>
            <template v-else>正在加紧洗护中，已洗好 {{ result.ready_count }} / {{ result.deliverable_count }} 件</template>
          </h2>
          <div v-if="result.picked_up_at" class="hero-sub tabular-nums">
            取衣时间：{{ formatShanghaiDateTime(result.picked_up_at) }}
          </div>
        </section>

        <!-- 4-Step Glowing Progress Bar -->
        <section v-if="activeStepIndex >= 0" class="card" style="margin-top: 12px;">
          <div class="stepper">
            <div
              v-for="(step, idx) in STEPS"
              :key="step.key"
              class="step-node"
              :class="{ done: idx < activeStepIndex, current: idx === activeStepIndex }"
            >
              <div class="step-dot">
                <CheckCircle2 v-if="idx < activeStepIndex" :size="15" />
                <Sparkles v-else-if="idx === activeStepIndex" :size="14" />
                <span v-else>{{ idx + 1 }}</span>
              </div>
              <div class="step-label">{{ step.label }}</div>
            </div>
          </div>
        </section>

        <!-- 3 Summary Tiles -->
        <section class="summary-tiles">
          <div class="tile-card">
            <Clock :size="16" style="color: var(--brand-blue);" />
            <div class="muted">预计取衣日</div>
            <strong class="tabular-nums">{{ result.expected_pickup_date }}</strong>
          </div>
          <div class="tile-card">
            <CheckCircle2 :size="16" style="color: var(--accent-emerald);" />
            <div class="muted">备齐进度</div>
            <strong class="tabular-nums">{{ result.ready_count }}/{{ result.deliverable_count }} 件</strong>
          </div>
          <div class="tile-card">
            <Shirt :size="16" style="color: var(--ink-secondary);" />
            <div class="muted">衣物总数</div>
            <strong class="tabular-nums">{{ result.item_count }} 件</strong>
          </div>
        </section>

        <!-- Per-item Public Progress List -->
        <section class="card" style="margin-top: 12px;">
          <h3 class="section-title">逐件洗护状态</h3>
          <div v-for="item in result.items" :key="item.item_no" class="pub-item-row">
            <strong>#{{ item.item_no }} {{ item.garment_type }}</strong>
            <span
              class="pill"
              :class="
                item.status === 'READY'
                  ? 'pill-ready'
                  : item.status === 'ON_HOLD'
                    ? 'pill-hold'
                    : item.status === 'WASHING'
                      ? 'pill-washing'
                      : item.status === 'RECEIVED'
                        ? 'pill-received'
                        : 'pill-picked'
              "
            >
              {{ item.status_label }}
            </span>
          </div>
          <div class="muted" style="margin-top: 10px; font-size: 12px;">
            隐私保护提示：本页面仅展示洗护进度，不显示姓名、手机号、取衣码及店内照片。到店请凭收衣时的取衣码核销。
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<style scoped>
.track-page {
  min-height: 100dvh;
  background: var(--bg-canvas);
}

.track-header {
  background: #FFFFFF;
  border-bottom: 1px solid var(--border-line);
  padding: 12px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.track-logo {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--brand-blue);
  color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
}

.track-body {
  padding: 14px 14px 40px;
}

.mode-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 6px;
  background: var(--bg-subtle);
  padding: 4px;
  border-radius: 10px;
}

.mode-btn {
  padding: 8px 4px;
  border-radius: 8px;
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-secondary);
}

.mode-btn.active {
  background: #FFFFFF;
  color: var(--brand-blue);
  box-shadow: 0 1px 4px rgba(20, 34, 54, 0.08);
}

.hero-banner {
  margin-top: 14px;
  border-radius: 16px;
  padding: 18px 16px;
  color: #FFFFFF;
}

.hero-ready { background: #0E8A5F; }
.hero-progress { background: #1668E3; }
.hero-done { background: #334155; }
.hero-amber { background: #C95F08; }

.hero-top {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
}

.hero-order-no {
  font-size: 13px;
  opacity: 0.9;
  font-weight: 600;
}

.hero-pill {
  background: rgba(255, 255, 255, 0.22);
  padding: 3px 10px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 700;
}

.hero-headline {
  margin: 10px 0 0;
  font-size: 20px;
  line-height: 1.35;
}

.hero-sub {
  margin-top: 6px;
  font-size: 13px;
  opacity: 0.9;
}

.stepper {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}

.step-node {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  text-align: center;
}

.step-dot {
  width: 30px;
  height: 30px;
  border-radius: 999px;
  background: var(--bg-subtle);
  color: var(--ink-muted);
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  font-weight: 800;
}

.step-node.done .step-dot {
  background: var(--accent-emerald);
  color: #FFFFFF;
}

.step-node.current .step-dot {
  background: var(--brand-blue);
  color: #FFFFFF;
  box-shadow: 0 0 0 5px rgba(22, 104, 227, 0.2);
}

.step-label {
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-muted);
}

.step-node.done .step-label,
.step-node.current .step-label {
  color: var(--ink-primary);
}

.summary-tiles {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  margin-top: 12px;
}

.tile-card {
  background: #FFFFFF;
  border: 1px solid var(--border-line);
  border-radius: 12px;
  padding: 12px 10px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.pub-item-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 0;
  border-top: 1px solid var(--border-line);
}

.pub-item-row:first-of-type {
  border-top: none;
  padding-top: 4px;
}
</style>
