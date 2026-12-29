<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { Search } from 'lucide-vue-next';
import { api, type OrderSummary } from '../api/client';
import { formatFenToYuan } from '../utils/money';
import StatusPill from '../components/StatusPill.vue';
import OrderDetailModal from '../components/OrderDetailModal.vue';

const router = useRouter();
const mode = ref<'phone' | 'order_no'>('phone');
const query = ref('');
const loading = ref(false);
const errorMsg = ref('');
const searched = ref(false);
const customerName = ref<string | null>(null);
const results = ref<OrderSummary[]>([]);
const selectedOrderId = ref<string | null>(null);

async function onSearch() {
  errorMsg.value = '';
  searched.value = false;
  if (!query.value.trim()) {
    errorMsg.value = mode.value === 'phone' ? '请输入完整手机号' : '请输入订单号';
    return;
  }

  loading.value = true;
  try {
    const res = await api.searchOrders(
      mode.value === 'phone'
        ? { phone: query.value.trim() }
        : { order_no: query.value.trim() },
    );
    customerName.value = res.customer_profile?.name || null;
    results.value = res.orders;
    searched.value = true;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '搜索失败';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <div class="page-pad">
    <section class="card">
      <h2 class="section-title">跨日期找单</h2>
      <div class="chip-row" style="margin-bottom: 10px;">
        <button
          type="button"
          class="chip"
          :class="{ active: mode === 'phone' }"
          @click="mode = 'phone'; query = ''; results = []; searched = false"
        >
          按完整手机号
        </button>
        <button
          type="button"
          class="chip"
          :class="{ active: mode === 'order_no' }"
          @click="mode = 'order_no'; query = ''; results = []; searched = false"
        >
          按订单号
        </button>
      </div>

      <form class="row-gap" @submit.prevent="onSearch">
        <input
          v-model="query"
          class="input tabular-nums"
          :placeholder="mode === 'phone' ? '输入顾客完整手机号' : '输入 12 位订单号'"
        />
        <button type="submit" class="btn btn-primary" style="flex-shrink: 0;" :disabled="loading">
          <Search :size="17" /> 搜索
        </button>
      </form>
    </section>

    <div v-if="errorMsg" class="banner banner-rose" style="margin-top: 12px;">
      {{ errorMsg }}
    </div>

    <div v-if="searched && customerName" class="banner banner-blue" style="margin-top: 12px;">
      老客档案：{{ customerName }} · 共查到 {{ results.length }} 笔订单
    </div>

    <div v-if="searched && results.length === 0" class="card" style="margin-top: 12px; text-align: center;">
      未找到匹配订单
    </div>

    <div
      v-for="o in results"
      :key="o.id"
      class="card"
      style="margin-top: 10px; cursor: pointer;"
      @click="selectedOrderId = o.id"
    >
      <div class="row-between">
        <div>
          <strong>{{ o.customer_name }}</strong>
          <span class="muted tabular-nums" style="margin-left: 8px;">{{ o.order_no }}</span>
        </div>
        <StatusPill :status="o.status" />
      </div>
      <div class="row-between" style="margin-top: 6px; font-size: 14px; color: var(--ink-secondary);">
        <span>{{ o.item_count }} 件（已好 {{ o.ready_count }}/{{ o.deliverable_count }}）</span>
        <span class="tabular-nums">应收 ¥{{ formatFenToYuan(o.amount_fen) }}</span>
      </div>
    </div>

    <OrderDetailModal
      v-if="selectedOrderId"
      :order-id="selectedOrderId"
      @close="selectedOrderId = null"
      @updated="onSearch"
      @go-pickup="() => { selectedOrderId = null; router.push('/staff/pickup'); }"
    />
  </div>
</template>
