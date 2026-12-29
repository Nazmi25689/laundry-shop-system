<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { CheckCircle2, RefreshCw } from 'lucide-vue-next';
import { api, type OrderSummary } from '../api/client';
import {
  formatFenToYuan,
  formatShanghaiDate,
  formatShanghaiDateTime,
  getPhoneTail4,
  getTodayStoreDate,
} from '../utils/money';
import StatusPill from '../components/StatusPill.vue';
import OrderDetailModal from '../components/OrderDetailModal.vue';

type QueueTab = 'today' | 'all';
type StatusFilter = 'all' | 'open' | 'settled';

const route = useRoute();
const router = useRouter();
const todayStr = getTodayStoreDate();

const activeTab = ref<QueueTab>('today');
const statusFilter = ref<StatusFilter>('all');
const todayOrders = ref<OrderSummary[]>([]);
const openOrders = ref<OrderSummary[]>([]);
const settledOrders = ref<OrderSummary[]>([]);
const loading = ref(false);
const errorMsg = ref('');
const infoMsg = ref('');
const selectedOrderId = ref<string | null>(null);
const busyOrderId = ref<string | null>(null);

function isSettled(o: OrderSummary): boolean {
  return o.status === 'PICKED_UP' || o.status === 'EXCEPTION_CLOSED';
}

function getTail(o: OrderSummary): string {
  return o.phone_tail || getPhoneTail4(o.phone) || '0000';
}

function isPastExpected(o: OrderSummary): boolean {
  if (isSettled(o)) return false;
  return o.overdue_days > 0 || o.expected_pickup_date < todayStr;
}

function syncFromRoute() {
  const t = String(route.query.tab || '');
  if (t === 'today' || t === 'all') {
    activeTab.value = t;
  } else if (t === 'completed') {
    activeTab.value = 'all';
    statusFilter.value = 'settled';
  } else if (t === 'ready' || t === 'overdue') {
    activeTab.value = 'all';
    statusFilter.value = 'open';
  }

  const st = String(route.query.status || '');
  if (st === 'all' || st === 'open' || st === 'settled') {
    statusFilter.value = st;
  }
}

async function loadAll() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const [todayRes, openRes, settledRes] = await Promise.all([
      api.listOrders('today'),
      api.listOrders('all'),
      api.listOrders('completed'),
    ]);
    todayOrders.value = [...todayRes.orders].sort((a, b) => {
      const aDone = isSettled(a) ? 1 : 0;
      const bDone = isSettled(b) ? 1 : 0;
      if (aDone !== bDone) return aDone - bDone;
      return getTail(a).localeCompare(getTail(b));
    });
    openOrders.value = openRes.orders;
    settledOrders.value = settledRes.orders;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '加载订单列表失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  syncFromRoute();
  loadAll();
});

watch(
  () => [route.query.tab, route.query.status],
  () => {
    syncFromRoute();
  },
);

function switchTab(tab: QueueTab) {
  activeTab.value = tab;
  router.replace({
    path: '/staff/queue',
    query: tab === 'all' && statusFilter.value !== 'all' ? { tab, status: statusFilter.value } : { tab },
  });
}

function setStatusFilter(filter: StatusFilter) {
  statusFilter.value = filter;
  router.replace({
    path: '/staff/queue',
    query: filter === 'all' ? { tab: 'all' } : { tab: 'all', status: filter },
  });
}

const allCombinedOrders = computed(() => [...openOrders.value, ...settledOrders.value]);

const filteredAllOrders = computed(() => {
  if (statusFilter.value === 'open') return openOrders.value;
  if (statusFilter.value === 'settled') return settledOrders.value;
  return allCombinedOrders.value;
});

// All orders sorted by day (newest day first), and within each day sorted by phone tail ascending
const groupedAllOrders = computed(() => {
  const map = new Map<string, OrderSummary[]>();
  for (const o of filteredAllOrders.value) {
    const key = formatShanghaiDate(o.received_at);
    const list = map.get(key);
    if (list) list.push(o);
    else map.set(key, [o]);
  }

  return Array.from(map.entries())
    .sort(([dateA], [dateB]) => dateB.localeCompare(dateA))
    .map(([dateKey, items]) => ({
      dateKey,
      label: dateKey === todayStr ? `${dateKey}（今天）` : dateKey,
      items: [...items].sort((a, b) => {
        const aDone = isSettled(a) ? 1 : 0;
        const bDone = isSettled(b) ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return getTail(a).localeCompare(getTail(b));
      }),
    }));
});

async function settleOrder(order: OrderSummary) {
  if (isSettled(order)) return;
  busyOrderId.value = order.id;
  errorMsg.value = '';
  infoMsg.value = '';
  try {
    const detail = await api.getOrderDetail(order.id);
    const deliverable = detail.items.filter((i) => i.status !== 'EXCEPTION_CLOSED');
    if (
      !window.confirm(
        `确认尾号 ${getTail(order)}（${order.customer_name}）的 ${deliverable.length} 件衣物已取走并结单吗？`,
      )
    ) {
      busyOrderId.value = null;
      return;
    }
    await api.confirmPickupDirect(detail.id, {
      version: detail.version,
      item_ids: deliverable.map((i) => i.id),
    });
    infoMsg.value = `尾号 ${getTail(order)}（${order.customer_name}）已结单`;
    await loadAll();
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '结单失败';
  } finally {
    busyOrderId.value = null;
  }
}
</script>

<template>
  <div class="page-pad">
    <div class="queue-tabs">
      <button
        type="button"
        class="q-tab"
        :class="{ active: activeTab === 'today' }"
        @click="switchTab('today')"
      >
        <span>今日订单</span>
        <span class="q-badge tabular-nums">{{ todayOrders.length }}</span>
      </button>
      <button
        type="button"
        class="q-tab"
        :class="{ active: activeTab === 'all' }"
        @click="switchTab('all')"
      >
        <span>全部订单</span>
        <span class="q-badge tabular-nums">{{ allCombinedOrders.length }}</span>
      </button>
    </div>

    <!-- Status Filter Pills for 全部订单 -->
    <div v-if="activeTab === 'all'" class="filter-bar">
      <div class="chip-row">
        <button
          type="button"
          class="chip"
          :class="{ active: statusFilter === 'all' }"
          @click="setStatusFilter('all')"
        >
          全部（{{ allCombinedOrders.length }}）
        </button>
        <button
          type="button"
          class="chip"
          :class="{ active: statusFilter === 'open' }"
          @click="setStatusFilter('open')"
        >
          未结单（{{ openOrders.length }}）
        </button>
        <button
          type="button"
          class="chip"
          :class="{ active: statusFilter === 'settled' }"
          @click="setStatusFilter('settled')"
        >
          已结单（{{ settledOrders.length }}）
        </button>
      </div>
      <button type="button" class="btn btn-outline btn-sm" :disabled="loading" @click="loadAll">
        <RefreshCw :size="14" /> 刷新
      </button>
    </div>

    <div v-else class="row-between" style="margin: 12px 0; gap: 8px; flex-wrap: wrap;">
      <span class="muted">今天收进来的订单（未结单按手机尾号从小到大排）</span>
      <button type="button" class="btn btn-outline btn-sm" :disabled="loading" @click="loadAll">
        <RefreshCw :size="14" /> 刷新
      </button>
    </div>

    <div v-if="infoMsg" class="banner banner-emerald" style="margin-bottom: 10px;">
      {{ infoMsg }}
    </div>
    <div v-if="errorMsg" class="banner banner-rose" style="margin-bottom: 10px;">
      {{ errorMsg }}
    </div>

    <div v-if="loading && allCombinedOrders.length === 0 && todayOrders.length === 0" class="card">
      加载中...
    </div>

    <!-- Tab 1: 今日订单 -->
    <template v-else-if="activeTab === 'today'">
      <div v-if="todayOrders.length === 0" class="card" style="text-align: center; padding: 28px 16px;">
        <div style="font-weight: 700; margin-bottom: 6px;">今天暂无订单</div>
        <button type="button" class="btn btn-primary btn-sm" @click="router.push('/staff/intake')">
          去收衣开单
        </button>
      </div>

      <div v-else class="orders-grid">
          <div
            v-for="o in todayOrders"
            :key="o.id"
            class="card order-card"
            :class="{ 'overdue-card': isPastExpected(o), 'settled-card': isSettled(o) }"
            @click="selectedOrderId = o.id"
          >
            <StatusPill :status="o.status" :overdue="isPastExpected(o)" corner />

            <div class="row-gap card-head-row" style="flex-wrap: wrap;">
              <span class="tail-hero tabular-nums">{{ getTail(o) }}</span>
              <div>
                <strong style="font-size: 17px;">{{ o.customer_name }}</strong>
                <div class="muted tabular-nums" style="font-size: 13px;">{{ o.phone }}</div>
              </div>
            </div>

            <div class="order-meta-row">
              <span>共 {{ o.item_count }} 件 · 单号 {{ o.order_no }}</span>
              <span class="amount-wrap">应收 <strong class="amount-hero tabular-nums">¥{{ formatFenToYuan(o.amount_fen) }}</strong></span>
            </div>

            <div class="row-gap" style="flex-wrap: wrap; margin-top: 8px;">
              <span v-if="isSettled(o) && o.picked_up_at" class="muted tabular-nums">
                结单：{{ formatShanghaiDateTime(o.picked_up_at) }}
              </span>
              <span v-else class="muted tabular-nums">预计 {{ o.expected_pickup_date }}</span>
            </div>

          <div class="order-card-actions" @click.stop>
            <button type="button" class="btn btn-outline btn-sm" @click="selectedOrderId = o.id">
              详情 / 水印照
            </button>
            <button
              v-if="!isSettled(o)"
              type="button"
              class="btn btn-outline btn-sm"
              :disabled="busyOrderId === o.id"
              @click="settleOrder(o)"
            >
              <CheckCircle2 :size="15" /> 一键结单
            </button>
          </div>
        </div>
      </div>
    </template>

    <!-- Tab 2: 全部订单（按天倒序分组，可切换未结单 / 已结单） -->
    <template v-else>
      <div v-if="groupedAllOrders.length === 0" class="card" style="text-align: center; padding: 28px 16px;">
        <div style="font-weight: 700; margin-bottom: 6px;">当前筛选下暂无订单</div>
      </div>

      <div v-for="group in groupedAllOrders" :key="group.dateKey" class="date-group">
        <div class="date-divider">
          <span class="date-divider-label tabular-nums">{{ group.label }}</span>
          <span class="date-divider-line" />
          <span class="date-divider-count tabular-nums">{{ group.items.length }} 单</span>
        </div>

        <div class="orders-grid">
          <div
            v-for="o in group.items"
            :key="o.id"
            class="card order-card"
            :class="{ 'overdue-card': isPastExpected(o), 'settled-card': isSettled(o) }"
            @click="selectedOrderId = o.id"
          >
            <StatusPill :status="o.status" :overdue="isPastExpected(o)" corner />

            <div class="row-gap card-head-row" style="flex-wrap: wrap;">
              <span class="tail-hero tabular-nums">{{ getTail(o) }}</span>
              <div>
                <strong style="font-size: 17px;">{{ o.customer_name }}</strong>
                <div class="muted tabular-nums" style="font-size: 13px;">{{ o.phone }}</div>
              </div>
            </div>

            <div class="order-meta-row">
              <span>共 {{ o.item_count }} 件 · 单号 {{ o.order_no }}</span>
              <span class="amount-wrap">应收 <strong class="amount-hero tabular-nums">¥{{ formatFenToYuan(o.amount_fen) }}</strong></span>
            </div>

            <div class="row-gap" style="flex-wrap: wrap; margin-top: 8px;">
              <span v-if="isSettled(o) && o.picked_up_at" class="muted tabular-nums">
                结单：{{ formatShanghaiDateTime(o.picked_up_at) }}
              </span>
              <span v-else class="muted tabular-nums">预计 {{ o.expected_pickup_date }}</span>
            </div>

            <div class="order-card-actions" @click.stop>
              <button type="button" class="btn btn-outline btn-sm" @click="selectedOrderId = o.id">
                详情 / 水印照
              </button>
              <button
                v-if="!isSettled(o)"
                type="button"
                class="btn btn-outline btn-sm"
                :disabled="busyOrderId === o.id"
                @click="settleOrder(o)"
              >
                <CheckCircle2 :size="15" /> 一键结单
              </button>
            </div>
          </div>
        </div>
      </div>
    </template>

    <OrderDetailModal
      v-if="selectedOrderId"
      :order-id="selectedOrderId"
      @close="selectedOrderId = null"
      @updated="loadAll"
    />
  </div>
</template>

<style scoped>
.queue-tabs {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 8px;
  background: #FFFFFF;
  border: 1px solid var(--border-line);
  border-radius: 14px;
  padding: 6px;
}

.q-tab {
  min-height: 46px;
  border-radius: 10px;
  font-size: 16px;
  font-weight: 700;
  color: var(--ink-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  padding: 0 8px;
}

.q-tab.active {
  background: var(--brand-blue);
  color: #FFFFFF;
}

.q-badge {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 12px;
  background: rgba(20, 34, 54, 0.1);
}

.q-tab.active .q-badge {
  background: rgba(255, 255, 255, 0.24);
  color: #FFFFFF;
}

.filter-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
  margin: 12px 0;
}

.tail-hero {
  background: #132238;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 18px;
  padding: 4px 11px;
  border-radius: 9px;
  letter-spacing: 0.5px;
}

.date-group + .date-group {
  margin-top: 20px;
}

.date-divider {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
}

.date-divider-label {
  font-size: 14px;
  font-weight: 800;
  color: var(--ink-primary);
  background: #E7EEF8;
  padding: 3px 10px;
  border-radius: 999px;
  white-space: nowrap;
}

.date-divider-line {
  flex: 1;
  height: 1px;
  background: var(--border-line);
}

.date-divider-count {
  font-size: 13px;
  font-weight: 700;
  color: var(--ink-muted);
  white-space: nowrap;
}

.orders-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
}

@media (min-width: 820px) {
  .orders-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.order-card {
  margin-top: 0 !important;
  cursor: pointer;
  position: relative;
  overflow: hidden;
}

.card-head-row {
  padding-right: 128px;
}

.order-card.overdue-card {
  border-color: #F2A85A;
  background: #FFF9F2;
}

.order-card.settled-card {
  background: #FAFBFD;
}

.order-meta-row {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: 8px;
  margin-top: 8px;
  font-size: 14px;
  color: var(--ink-secondary);
}

.amount-wrap {
  white-space: nowrap;
}

.amount-hero {
  font-size: 20px;
  font-weight: 800;
  color: var(--ink-primary);
  margin-left: 3px;
}

.order-card-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border-line);
}
</style>
