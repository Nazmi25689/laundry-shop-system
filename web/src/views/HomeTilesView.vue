<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertTriangle,
  ClipboardList,
  Clock,
  PackageCheck,
  RefreshCw,
  Shirt,
} from 'lucide-vue-next';
import { api, type OrderSummary } from '../api/client';
import { formatFenToYuan } from '../utils/money';
import DraggableWindow from '../components/DraggableWindow.vue';
import StatusPill from '../components/StatusPill.vue';
import OrderDetailModal from '../components/OrderDetailModal.vue';

const router = useRouter();
const searchInput = ref('');
const loading = ref(false);
const stats = ref({
  today: 0,
  ready: 0,
  overdue: 0,
  carryOver: 0,
});

// Floating draggable search results window (zero page jump, zero duplicate tile)
const searchWindowOpen = ref(false);
const searching = ref(false);
const searchResults = ref<OrderSummary[]>([]);
const searchError = ref('');
const activeOrderId = ref<string | null>(null);

async function loadStats() {
  loading.value = true;
  try {
    const [todayRes, readyRes, overdueRes, carryRes] = await Promise.all([
      api.listOrders('today', false),
      api.listOrders('ready', false),
      api.listOrders('overdue', false),
      api.listOrders('today', true),
    ]);
    stats.value = {
      today: todayRes.total,
      ready: readyRes.total,
      overdue: overdueRes.total,
      carryOver: carryRes.total,
    };
  } catch {
    // non-blocking
  } finally {
    loading.value = false;
  }
}

async function submitQuickSearch() {
  const kw = searchInput.value.trim();
  if (!kw) return;
  searchWindowOpen.value = true;
  searching.value = true;
  searchError.value = '';
  try {
    const res = await api.searchOrders({ keyword: kw });
    searchResults.value = res.orders;
  } catch (err) {
    searchError.value = err instanceof Error ? err.message : '搜索失败';
    searchResults.value = [];
  } finally {
    searching.value = false;
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
  if (e.key === 'F1') {
    e.preventDefault();
    router.push('/staff/intake');
  } else if (e.key === 'F2') {
    e.preventDefault();
    router.push('/staff/pickup');
  } else if (e.key === 'F3') {
    e.preventDefault();
    router.push({ path: '/staff/queue', query: { tab: 'today' } });
  } else if (e.key === 'F4') {
    e.preventDefault();
    router.push({ path: '/staff/queue', query: { tab: 'overdue' } });
  } else if (e.key === 'F5') {
    e.preventDefault();
    router.push({ path: '/staff/queue', query: { tab: 'today', carry: '1' } });
  }
}

onMounted(() => {
  loadStats();
  window.addEventListener('keydown', onKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <div class="launchpad-bg">
    <div class="launchpad-container">
      <!-- Top Bar: Brand + Quick Search (Only Search Entry!) + Top-Right Refresh -->
      <header class="lp-header">
        <div class="lp-brand">
          <div class="lp-logo-box">
            <Shirt :size="26" :stroke-width="2.2" />
          </div>
          <div>
            <div class="lp-brand-name">洁净小铺</div>
            <div class="lp-brand-sub">自营干洗工作台</div>
          </div>
        </div>

        <form class="lp-search-form" @submit.prevent="submitQuickSearch">
          <input
            v-model="searchInput"
            class="lp-search-input"
            placeholder="搜姓名 / 手机号 / 单号"
          />
          <button type="submit" class="lp-search-btn">确定</button>
        </form>

        <button
          type="button"
          class="lp-refresh-btn"
          :disabled="loading"
          @click="loadStats"
        >
          <RefreshCw :size="16" :class="{ spin: loading }" />
          <span>{{ loading ? '刷新中' : '刷新状态' }}</span>
        </button>
      </header>

      <!-- Ultra-Clean 5-Tile Zero-Duplicate Grid (White Base + Blue / Green / Orange) -->
      <main class="metro-grid">
        <!-- Left 2x2 Hero: 收衣 F1 (Cobalt Blue) -->
        <button type="button" class="tile tile-hero" @click="router.push('/staff/intake')">
          <div class="tile-hero-icon">
            <Shirt :size="72" :stroke-width="1.9" />
            <span class="hero-plus">+</span>
          </div>
          <div class="tile-title-lg">收衣 <span class="fkey">F1</span></div>
          <div class="tile-sub">开单 · 水印拍照 · 语音录入</div>
        </button>

        <!-- Row 1 Right-1: 自取核销 F2 (Emerald Green) -->
        <button type="button" class="tile tile-emerald" @click="router.push('/staff/pickup')">
          <PackageCheck :size="42" :stroke-width="2" />
          <div class="tile-title">自取核销 <span class="fkey">F2</span></div>
          <div class="tile-badge solid tabular-nums">{{ stats.ready }} 单可取</div>
        </button>

        <!-- Row 1 Right-2: 今日订单 F3 (Clean White) -->
        <button type="button" class="tile tile-neutral" @click="router.push({ path: '/staff/queue', query: { tab: 'today' } })">
          <div class="tile-icon-circle icon-slate"><ClipboardList :size="28" :stroke-width="2" /></div>
          <div class="tile-title">今日订单 <span class="fkey">F3</span></div>
          <div class="tile-badge neutral tabular-nums">{{ stats.today }} 单</div>
        </button>

        <!-- Row 2 Right-1: 逾期未取 F4 (Warm Orange / Soft Orange) -->
        <button
          type="button"
          class="tile"
          :class="stats.overdue > 0 ? 'tile-orange' : 'tile-orange-soft'"
          @click="router.push({ path: '/staff/queue', query: { tab: 'overdue' } })"
        >
          <div v-if="stats.overdue === 0" class="tile-icon-circle icon-orange"><Clock :size="28" :stroke-width="2" /></div>
          <Clock v-else :size="42" :stroke-width="2" />
          <div class="tile-title">逾期未取 <span class="fkey">F4</span></div>
          <div class="tile-badge tabular-nums" :class="stats.overdue > 0 ? 'solid' : 'orange'">{{ stats.overdue }} 单逾期</div>
        </button>

        <!-- Row 2 Right-2: 往日 / 异常 F5 (Soft Orange) -->
        <button
          type="button"
          class="tile tile-orange-soft"
          @click="router.push({ path: '/staff/queue', query: { tab: 'today', carry: '1' } })"
        >
          <div class="tile-icon-circle icon-orange"><AlertTriangle :size="28" :stroke-width="2" /></div>
          <div class="tile-title">往日 / 异常 <span class="fkey">F5</span></div>
          <div class="tile-badge orange tabular-nums">{{ stats.carryOver }} 单待处理</div>
        </button>
      </main>

      <footer class="lp-footer">
        <span>店名：洁净小铺</span>
        <span>电脑 / 手机自适应 · 弹窗支持拖动</span>
      </footer>
    </div>

    <!-- Draggable Search Results Floating Window -->
    <DraggableWindow
      v-if="searchWindowOpen"
      title="找单结果"
      :subtitle="`关键词：${searchInput}`"
      :width="560"
      @close="searchWindowOpen = false"
    >
      <div v-if="searching" class="muted" style="padding: 16px; text-align: center;">正在搜索...</div>
      <div v-else-if="searchError" class="banner banner-rose">{{ searchError }}</div>
      <div v-else-if="searchResults.length === 0" class="muted" style="padding: 20px; text-align: center;">
        没有找到匹配订单，可以换姓名或手机尾号试试
      </div>
      <div v-else style="display: flex; flex-direction: column; gap: 10px;">
        <div
          v-for="o in searchResults"
          :key="o.id"
          class="card"
          style="margin-top: 0; cursor: pointer;"
          @click="activeOrderId = o.id"
        >
          <div class="row-between">
            <div>
              <strong>{{ o.customer_name }}</strong>
              <span class="muted tabular-nums" style="margin-left: 8px;">{{ o.phone }}</span>
            </div>
            <StatusPill :status="o.status" />
          </div>
          <div class="row-between" style="margin-top: 6px; font-size: 13px; color: var(--ink-secondary);">
            <span class="tabular-nums">{{ o.order_no }} · {{ o.item_count }} 件</span>
            <span class="tabular-nums">应收 ¥{{ formatFenToYuan(o.amount_fen) }}</span>
          </div>
        </div>
      </div>
    </DraggableWindow>

    <OrderDetailModal
      v-if="activeOrderId"
      :order-id="activeOrderId"
      @close="activeOrderId = null"
      @updated="() => { loadStats(); submitQuickSearch(); }"
    />
  </div>
</template>

<style scoped>
.launchpad-bg {
  min-height: 100dvh;
  background: #F6F8FB;
  color: #132238;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: 24px 16px;
}

.launchpad-container {
  width: 100%;
  max-width: 980px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.lp-header {
  background: #FFFFFF;
  border: 1px solid #E2E9F3;
  border-radius: 14px;
  padding: 12px 16px;
  box-shadow: 0 2px 10px rgba(19, 34, 56, 0.04);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  flex-wrap: wrap;
}

.lp-brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.lp-logo-box {
  width: 42px;
  height: 42px;
  border-radius: 11px;
  background: #1668E3;
  color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
}

.lp-brand-name {
  font-size: 19px;
  font-weight: 800;
  color: #132238;
}

.lp-brand-sub {
  font-size: 12px;
  color: #6B7E97;
}

.lp-search-form {
  display: flex;
  flex: 1;
  min-width: 220px;
  max-width: 440px;
  height: 42px;
}

.lp-search-input {
  flex: 1;
  background: #F6F8FB;
  border: 1.5px solid #D6E0EE;
  border-right: none;
  border-radius: 8px 0 0 8px;
  padding: 0 14px;
  color: #132238;
  font-size: 15px;
}

.lp-search-input::placeholder {
  color: #8496AE;
}

.lp-search-input:focus {
  outline: none;
  background: #FFFFFF;
  border-color: #1668E3;
}

.lp-search-btn {
  padding: 0 20px;
  border-radius: 0 8px 8px 0;
  background: #E87A08;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 15px;
  transition: background-color 0.15s ease;
}

.lp-search-btn:hover {
  background: #CF6B04;
}

.lp-refresh-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 40px;
  padding: 0 14px;
  border-radius: 10px;
  background: #F1F5FA;
  border: 1px solid #DCE5F2;
  color: #2C405A;
  font-size: 14px;
  font-weight: 700;
}

.lp-refresh-btn:hover:not(:disabled) {
  background: #E4ECF7;
}

/* Balanced 4-col x 2-row Grid (5 clean tiles total) */
.metro-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-auto-rows: minmax(174px, auto);
  gap: 14px;
}

.tile {
  border-radius: 16px;
  padding: 20px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  border: 1.5px solid transparent;
  box-shadow: 0 2px 8px rgba(19, 34, 56, 0.05);
  transition: transform 0.12s ease, box-shadow 0.15s ease;
}

.tile:hover {
  transform: translateY(-2px);
  box-shadow: 0 10px 24px rgba(19, 34, 56, 0.1);
}

.tile:active {
  transform: scale(0.985);
}

.tile-hero {
  grid-column: span 2;
  grid-row: span 2;
  background: #1668E3;
  color: #FFFFFF;
}

.tile-emerald {
  background: #0E8A5F;
  color: #FFFFFF;
}

.tile-orange {
  background: #E87A08;
  color: #FFFFFF;
}

.tile-orange-soft {
  background: #FFF5E8;
  border-color: #F7D8B2;
  color: #132238;
}

.tile-neutral {
  background: #FFFFFF;
  border-color: #DCE5F2;
  color: #132238;
}

.tile-icon-circle {
  width: 54px;
  height: 54px;
  border-radius: 14px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.icon-orange { background: #FDE5C6; color: #D96B0B; }
.icon-slate { background: #EEF3F9; color: #364B66; }

.tile-hero-icon {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.hero-plus {
  position: absolute;
  right: -6px;
  bottom: -4px;
  width: 30px;
  height: 30px;
  border-radius: 999px;
  background: #FFFFFF;
  color: #1668E3;
  font-size: 22px;
  font-weight: 900;
  line-height: 28px;
}

.tile-title-lg {
  font-size: 30px;
  font-weight: 800;
}

.tile-sub {
  font-size: 14px;
  color: rgba(255, 255, 255, 0.9);
}

.tile-title {
  font-size: 18px;
  font-weight: 800;
}

.tile-badge {
  font-size: 13px;
  font-weight: 700;
  padding: 3px 12px;
  border-radius: 999px;
}

.tile-badge.solid {
  background: rgba(255, 255, 255, 0.22);
  color: #FFFFFF;
}

.tile-badge.neutral {
  background: #EEF3F9;
  color: #485E7A;
}

.tile-badge.orange {
  background: #FDE5C6;
  color: #B85504;
}

.fkey {
  font-size: 13px;
  font-weight: 700;
  opacity: 0.65;
  margin-left: 2px;
}

.lp-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid #E2E9F3;
  font-size: 13px;
  color: #7286A0;
}

.spin {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

@media (max-width: 820px) {
  .launchpad-bg {
    justify-content: flex-start;
    padding: 12px 12px 24px;
  }

  .lp-search-form {
    order: 3;
    max-width: none;
    width: 100%;
  }

  .metro-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: minmax(136px, auto);
    gap: 10px;
  }

  .tile-hero {
    grid-column: span 2;
    grid-row: span 1;
    min-height: 164px;
  }

  .fkey {
    display: none;
  }
}
</style>
