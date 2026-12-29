<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { Search } from 'lucide-vue-next';
import { api, type OrderSummary } from '../api/client';
import { formatFenToYuan, getPhoneTail4 } from '../utils/money';
import StatusPill from '../components/StatusPill.vue';
import OrderDetailModal from '../components/OrderDetailModal.vue';

const route = useRoute();
const query = ref('');
const loading = ref(false);
const errorMsg = ref('');
const searched = ref(false);
const results = ref<OrderSummary[]>([]);
const selectedOrderId = ref<string | null>(null);

async function onSearch() {
  errorMsg.value = '';
  if (!query.value.trim()) {
    errorMsg.value = '请输入顾客姓名、手机号、尾号或订单号';
    return;
  }

  loading.value = true;
  try {
    const res = await api.searchOrders({ keyword: query.value.trim() });
    results.value = res.orders;
    searched.value = true;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '搜索失败';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  const initialQ = String(route.query.q || '').trim();
  if (initialQ) {
    query.value = initialQ;
    onSearch();
  }
});

watch(
  () => route.query.q,
  (val) => {
    const q = String(val || '').trim();
    if (q && q !== query.value) {
      query.value = q;
      onSearch();
    }
  },
);
</script>

<template>
  <div class="page-pad">
    <section class="card">
      <h2 class="section-title">跨日期找单</h2>
      <div class="muted" style="margin-bottom: 10px;">
        直接输姓名、手机尾号、完整手机号或订单号，马上查历史订单与收衣水印照片。
      </div>
      <form class="row-gap" @submit.prevent="onSearch">
        <input
          v-model="query"
          class="input"
          placeholder="例如：张阿姨 / 8103 / 13800138103 / DEMO00010003"
        />
        <button type="submit" class="btn btn-orange" style="flex-shrink: 0;" :disabled="loading">
          <Search :size="17" /> {{ loading ? '搜索中' : '搜索' }}
        </button>
      </form>
    </section>

    <div v-if="errorMsg" class="banner banner-rose" style="margin-top: 12px;">
      {{ errorMsg }}
    </div>

    <div v-if="searched" class="muted" style="margin: 12px 2px 4px;">
      共找到 <strong>{{ results.length }}</strong> 笔订单
    </div>

    <div v-if="searched && results.length === 0" class="card" style="margin-top: 8px; text-align: center; padding: 28px;">
      未找到匹配订单，可以换姓名或手机后 4 位试试
    </div>

    <div class="search-grid">
      <div
        v-for="o in results"
        :key="o.id"
        class="card search-card"
        @click="selectedOrderId = o.id"
      >
        <StatusPill :status="o.status" :overdue="o.overdue_days > 0" corner />
        <div class="row-gap" style="flex-wrap: wrap; padding-right: 128px;">
          <span class="pill pill-rack tabular-nums">{{ o.phone_tail || getPhoneTail4(o.phone) }}</span>
          <strong style="font-size: 17px;">{{ o.customer_name }}</strong>
          <span class="muted tabular-nums">{{ o.phone }}</span>
        </div>
        <div class="row-between" style="margin-top: 8px; font-size: 14px; color: var(--ink-secondary); align-items: baseline;">
          <span class="tabular-nums">单号 {{ o.order_no }} · {{ o.item_count }} 件</span>
          <span>应收 <strong class="tabular-nums" style="font-size: 20px; font-weight: 800; color: var(--ink-primary); margin-left: 3px;">¥{{ formatFenToYuan(o.amount_fen) }}</strong></span>
        </div>
      </div>
    </div>

    <OrderDetailModal
      v-if="selectedOrderId"
      :order-id="selectedOrderId"
      @close="selectedOrderId = null"
      @updated="onSearch"
    />
  </div>
</template>

<style scoped>
.search-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  margin-top: 8px;
}

@media (min-width: 820px) {
  .search-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.search-card {
  margin-top: 0 !important;
  cursor: pointer;
  position: relative;
  overflow: hidden;
}
</style>
