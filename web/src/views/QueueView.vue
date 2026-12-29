<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ChevronDown, ChevronUp, RefreshCw } from 'lucide-vue-next';
import { api, type OrderSummary } from '../api/client';
import { formatFenToYuan } from '../utils/money';
import StatusPill from '../components/StatusPill.vue';
import OrderDetailModal from '../components/OrderDetailModal.vue';

const router = useRouter();

const activeTab = ref<'today' | 'ready' | 'overdue'>('today');
const orders = ref<OrderSummary[]>([]);
const carryOverOrders = ref<OrderSummary[]>([]);
const showCarryOver = ref(false);
const counts = ref({ today: 0, ready: 0, overdue: 0 });
const loading = ref(false);
const errorMsg = ref('');
const selectedOrderId = ref<string | null>(null);
const busyOrderId = ref<string | null>(null);

async function loadAll() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const [todayRes, readyRes, overdueRes, carryRes] = await Promise.all([
      api.listOrders('today', false),
      api.listOrders('ready', false),
      api.listOrders('overdue', false),
      api.listOrders('today', true),
    ]);
    counts.value = {
      today: todayRes.total,
      ready: readyRes.total,
      overdue: overdueRes.total,
    };
    carryOverOrders.value = carryRes.orders;
    if (activeTab.value === 'today') orders.value = todayRes.orders;
    else if (activeTab.value === 'ready') orders.value = readyRes.orders;
    else orders.value = overdueRes.orders;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '加载订单列表失败';
  } finally {
    loading.value = false;
  }
}

onMounted(loadAll);

function switchTab(tab: 'today' | 'ready' | 'overdue') {
  activeTab.value = tab;
  loadAll();
}

async function quickAction(order: OrderSummary) {
  busyOrderId.value = order.id;
  errorMsg.value = '';
  try {
    if (order.allowed_actions.start_wash_item_ids.length > 0) {
      await api.transitionItems(order.id, {
        action: 'START_WASH',
        item_ids: order.allowed_actions.start_wash_item_ids,
        version: order.version,
      });
      await loadAll();
    } else if (order.allowed_actions.mark_ready_item_ids.length > 0) {
      const rack = window.prompt('输入挂放位置/货架号（可直接留空确定，如 A-12）：', '');
      if (rack === null) {
        busyOrderId.value = null;
        return;
      }
      await api.transitionItems(order.id, {
        action: 'MARK_READY',
        item_ids: order.allowed_actions.mark_ready_item_ids,
        version: order.version,
        rack_no: rack.trim() || undefined,
      });
      await loadAll();
    } else if (order.allowed_actions.can_pickup) {
      router.push('/staff/pickup');
    }
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '操作失败';
  } finally {
    busyOrderId.value = null;
  }
}
</script>

<template>
  <div class="page-pad">
    <!-- Top 3 High-Contrast Queue Tabs (CleanCloud style) -->
    <div class="queue-tabs">
      <button
        type="button"
        class="q-tab"
        :class="{ active: activeTab === 'today' }"
        @click="switchTab('today')"
      >
        <span>今日收衣</span>
        <span class="q-badge tabular-nums">{{ counts.today }}</span>
      </button>
      <button
        type="button"
        class="q-tab"
        :class="{ active: activeTab === 'ready' }"
        @click="switchTab('ready')"
      >
        <span>待取衣</span>
        <span class="q-badge emerald tabular-nums">{{ counts.ready }}</span>
      </button>
      <button
        type="button"
        class="q-tab"
        :class="{ active: activeTab === 'overdue' }"
        @click="switchTab('overdue')"
      >
        <span>逾期未取</span>
        <span class="q-badge amber tabular-nums">{{ counts.overdue }}</span>
      </button>
    </div>

    <div class="row-between" style="margin: 10px 0;">
      <span class="muted">
        {{
          activeTab === 'today'
            ? '按今天门店自然日收衣登记'
            : activeTab === 'ready'
              ? '全部应交件已备齐，随时凭码取走'
              : '已洗好且超过约定取衣/备齐次日'
        }}
      </span>
      <button type="button" class="btn btn-outline btn-sm" :disabled="loading" @click="loadAll">
        <RefreshCw :size="14" /> 刷新
      </button>
    </div>

    <div v-if="errorMsg" class="banner banner-rose" style="margin-bottom: 10px;">
      {{ errorMsg }}
    </div>

    <!-- Orders list -->
    <div v-if="loading && orders.length === 0" class="card">加载中...</div>
    <div v-else-if="orders.length === 0" class="card" style="text-align: center; padding: 28px 16px;">
      <div style="font-weight: 700; margin-bottom: 6px;">当前视图暂无订单</div>
      <div class="muted" style="margin-bottom: 14px;">点底部蓝色「收衣」按钮即可 10 秒开新单</div>
      <button v-if="activeTab === 'today'" type="button" class="btn btn-primary btn-sm" @click="router.push('/staff/intake')">
        去收衣开单
      </button>
    </div>

    <div v-for="o in orders" :key="o.id" class="card order-card" @click="selectedOrderId = o.id">
      <div class="row-between">
        <div>
          <strong style="font-size: 17px;">{{ o.customer_name }}</strong>
          <span class="muted tabular-nums" style="margin-left: 8px;">{{ o.order_no }}</span>
        </div>
        <StatusPill :status="o.status" />
      </div>

      <div class="order-meta-row">
        <span>共 {{ o.item_count }} 件（已好 {{ o.ready_count }}/{{ o.deliverable_count }}）</span>
        <span class="tabular-nums">应收 ¥{{ formatFenToYuan(o.amount_fen) }}</span>
      </div>

      <div class="row-gap" style="flex-wrap: wrap; margin-top: 8px;">
        <span v-for="r in o.rack_nos" :key="r" class="pill pill-rack">架 {{ r }}</span>
        <span v-if="o.overdue_days > 0" class="pill pill-overdue">逾期 {{ o.overdue_days }} 天</span>
        <span class="muted tabular-nums">预计 {{ o.expected_pickup_date }}</span>
      </div>

      <div class="order-card-actions" @click.stop>
        <button type="button" class="btn btn-outline btn-sm" @click="selectedOrderId = o.id">
          详情 / 水印照
        </button>
        <button
          v-if="o.allowed_actions.start_wash_item_ids.length > 0"
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="busyOrderId === o.id"
          @click="quickAction(o)"
        >
          开始洗涤 {{ o.allowed_actions.start_wash_item_ids.length }} 件
        </button>
        <button
          v-else-if="o.allowed_actions.mark_ready_item_ids.length > 0"
          type="button"
          class="btn btn-success btn-sm"
          :disabled="busyOrderId === o.id"
          @click="quickAction(o)"
        >
          标记洗好 {{ o.allowed_actions.mark_ready_item_ids.length }} 件
        </button>
        <button
          v-else-if="o.allowed_actions.can_pickup"
          type="button"
          class="btn btn-success btn-sm"
          @click="router.push('/staff/pickup')"
        >
          去核销取衣
        </button>
      </div>
    </div>

    <!-- Collapsible Carry-Over Orders on Today tab -->
    <div v-if="activeTab === 'today' && carryOverOrders.length > 0" class="card" style="margin-top: 14px;">
      <button
        type="button"
        class="row-between"
        style="width: 100%; font-weight: 700;"
        @click="showCarryOver = !showCarryOver"
      >
        <span>往日未完成订单（{{ carryOverOrders.length }} 单）</span>
        <ChevronUp v-if="showCarryOver" :size="18" />
        <ChevronDown v-else :size="18" />
      </button>
      <div v-if="showCarryOver" style="margin-top: 10px;">
        <div
          v-for="co in carryOverOrders"
          :key="co.id"
          class="carry-row"
          @click="selectedOrderId = co.id"
        >
          <div class="row-between">
            <strong>{{ co.customer_name }} · {{ co.order_no }}</strong>
            <StatusPill :status="co.status" />
          </div>
          <div class="muted">预计取衣：{{ co.expected_pickup_date }} · 已好 {{ co.ready_count }}/{{ co.deliverable_count }} 件</div>
        </div>
      </div>
    </div>

    <OrderDetailModal
      v-if="selectedOrderId"
      :order-id="selectedOrderId"
      @close="selectedOrderId = null"
      @updated="loadAll"
      @go-pickup="() => { selectedOrderId = null; router.push('/staff/pickup'); }"
    />
  </div>
</template>

<style scoped>
.queue-tabs {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
  background: #FFFFFF;
  border: 1px solid var(--border-line);
  border-radius: 14px;
  padding: 6px;
}

.q-tab {
  min-height: 44px;
  border-radius: 10px;
  font-size: 14px;
  font-weight: 700;
  color: var(--ink-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
}

.q-tab.active {
  background: var(--brand-blue);
  color: #FFFFFF;
}

.q-badge {
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 12px;
  background: rgba(20, 34, 54, 0.1);
}

.q-tab.active .q-badge {
  background: rgba(255, 255, 255, 0.22);
  color: #FFFFFF;
}

.q-badge.emerald {
  background: var(--accent-emerald-soft);
  color: var(--accent-emerald);
}

.q-badge.amber {
  background: var(--accent-amber-soft);
  color: var(--accent-amber);
}

.order-card {
  cursor: pointer;
}

.order-meta-row {
  display: flex;
  justify-content: space-between;
  margin-top: 6px;
  font-size: 14px;
  color: var(--ink-secondary);
}

.order-card-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
  padding-top: 10px;
  border-top: 1px solid var(--border-line);
}

.carry-row {
  padding: 10px 0;
  border-top: 1px solid var(--border-line);
  cursor: pointer;
}
</style>
