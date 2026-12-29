<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { CheckCircle2, PackageCheck, RefreshCw, Search } from 'lucide-vue-next';
import { api, type OrderDetail, type OrderSummary } from '../api/client';
import { formatFenToYuan, formatShanghaiDateTime } from '../utils/money';
import StatusPill from '../components/StatusPill.vue';
import OrderDetailModal from '../components/OrderDetailModal.vue';

const keyword = ref('');
const readyOrders = ref<OrderSummary[]>([]);
const loading = ref(false);
const errorMsg = ref('');
const doneBanner = ref('');

// Expanded order detail for confirming pickup
const activeDetail = ref<OrderDetail | null>(null);
const loadingDetailId = ref<string | null>(null);
const confirming = ref(false);
const modalOrderId = ref<string | null>(null);

async function loadReady() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const res = await api.listOrders('ready', false);
    readyOrders.value = res.orders;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '加载待取订单失败';
  } finally {
    loading.value = false;
  }
}

onMounted(loadReady);

const filteredOrders = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return readyOrders.value;
  return readyOrders.value.filter(
    (o) =>
      o.customer_name.toLowerCase().includes(kw) ||
      o.phone.toLowerCase().includes(kw) ||
      o.order_no.toLowerCase().includes(kw) ||
      o.rack_nos.some((r) => r.toLowerCase().includes(kw)),
  );
});

async function selectForPickup(orderId: string) {
  if (activeDetail.value?.id === orderId) {
    activeDetail.value = null;
    return;
  }
  loadingDetailId.value = orderId;
  errorMsg.value = '';
  try {
    activeDetail.value = await api.getOrderDetail(orderId);
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '加载订单详情失败';
  } finally {
    loadingDetailId.value = null;
  }
}

async function confirmDirectPickup() {
  if (!activeDetail.value) return;
  const deliverable = activeDetail.value.items.filter((i) => i.status !== 'EXCEPTION_CLOSED');
  confirming.value = true;
  errorMsg.value = '';
  try {
    const res = await api.confirmPickupDirect(activeDetail.value.id, {
      version: activeDetail.value.version,
      item_ids: deliverable.map((i) => i.id),
    });
    doneBanner.value = `${activeDetail.value.customer_name}（${res.order_no}）已确认取走 ${res.picked_up_count} 件 · ${formatShanghaiDateTime(res.picked_up_at)}`;
    activeDetail.value = null;
    await loadReady();
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '确认取衣失败，请刷新重试';
  } finally {
    confirming.value = false;
  }
}
</script>

<template>
  <div class="page-pad">
    <section class="card">
      <div class="row-between" style="margin-bottom: 10px;">
        <h2 class="section-title" style="margin: 0;">
          <span class="row-gap"><PackageCheck :size="20" style="color: var(--brand-blue);" /> 自取核销（待取 {{ readyOrders.length }} 单）</span>
        </h2>
        <button type="button" class="btn btn-outline btn-sm" :disabled="loading" @click="loadReady">
          <RefreshCw :size="14" /> 刷新
        </button>
      </div>
      <div class="row-gap">
        <input
          v-model="keyword"
          class="input"
          placeholder="输姓名、手机号、尾号或货架号（如 A-12）快速筛选"
        />
        <button v-if="keyword" type="button" class="btn btn-outline" @click="keyword = ''">
          清空
        </button>
      </div>
    </section>

    <div v-if="doneBanner" class="banner banner-emerald" style="margin-top: 12px;">
      <CheckCircle2 :size="18" style="flex-shrink: 0;" />
      <span>{{ doneBanner }}</span>
    </div>

    <div v-if="errorMsg" class="banner banner-rose" style="margin-top: 12px;">
      {{ errorMsg }}
    </div>

    <div v-if="loading && readyOrders.length === 0" class="card" style="margin-top: 12px;">加载中...</div>

    <div v-else-if="filteredOrders.length === 0" class="card" style="margin-top: 12px; text-align: center; padding: 28px 16px;">
      <Search :size="32" style="color: var(--ink-muted);" />
      <div style="font-weight: 700; margin-top: 8px;">
        {{ readyOrders.length === 0 ? '目前没有待取订单' : '没有匹配的待取订单' }}
      </div>
      <div class="muted" style="margin-top: 4px;">如果衣服还在洗护中，请到「订单队列」标记洗好上架</div>
    </div>

    <div class="pickup-grid">
      <div
        v-for="o in filteredOrders"
        :key="o.id"
        class="card pickup-card"
        :class="{ expanded: activeDetail?.id === o.id }"
      >
        <div class="row-between" style="cursor: pointer;" @click="selectForPickup(o.id)">
          <div>
            <strong style="font-size: 19px;">{{ o.customer_name }}</strong>
            <span class="muted tabular-nums" style="margin-left: 8px;">{{ o.phone }}</span>
            <div class="muted tabular-nums" style="margin-top: 2px;">单号 {{ o.order_no }}</div>
          </div>
          <div style="text-align: right;">
            <div class="row-gap" style="justify-content: flex-end; flex-wrap: wrap;">
              <span v-for="r in o.rack_nos" :key="r" class="rack-hero">{{ r }}</span>
              <span v-if="o.rack_nos.length === 0" class="pill pill-ready">无架号</span>
            </div>
            <div v-if="o.overdue_days > 0" style="margin-top: 4px;">
              <span class="pill pill-overdue">逾期 {{ o.overdue_days }} 天</span>
            </div>
          </div>
        </div>

        <div class="row-between" style="margin-top: 10px; font-size: 14px; color: var(--ink-secondary);">
          <span>共 <strong>{{ o.deliverable_count }}</strong> 件待取</span>
          <span class="tabular-nums">应收 ¥{{ formatFenToYuan(o.amount_fen) }}</span>
        </div>

        <!-- Expanded Checklist for 1-Tap Confirm -->
        <div v-if="activeDetail?.id === o.id" class="pickup-expand">
          <div class="field-label" style="margin-bottom: 6px;">请核对衣物、货架号和附件：</div>
          <div
            v-for="item in activeDetail.items.filter((x) => x.status !== 'EXCEPTION_CLOSED')"
            :key="item.id"
            class="pickup-item-row"
          >
            <div class="row-between">
              <div class="row-gap">
                <span class="pill pill-rack">{{ item.rack_no || '无架号' }}</span>
                <strong>#{{ item.item_no }} {{ item.garment_type }}</strong>
                <span v-if="item.color" class="muted">{{ item.color }}</span>
              </div>
              <StatusPill :status="item.status" />
            </div>
            <div v-if="item.accessories" class="acc-warn">附件核对：{{ item.accessories }}</div>
            <div v-if="item.existing_damage" class="muted" style="margin-top: 4px;">收衣旧损：{{ item.existing_damage }}</div>
            <div v-if="item.photos && item.photos.length > 0" class="muted" style="margin-top: 4px; color: var(--brand-blue);">
              含 {{ item.photos.length }} 张收衣水印存证照（点「详情」可放大核对）
            </div>
          </div>

          <div class="row-gap" style="margin-top: 12px;">
            <button type="button" class="btn btn-outline" @click="modalOrderId = o.id">
              详情 / 看水印照
            </button>
            <button
              type="button"
              class="btn btn-success"
              style="flex: 1; min-height: 50px; font-size: 17px;"
              :disabled="confirming"
              @click="confirmDirectPickup"
            >
              <CheckCircle2 :size="20" />
              {{ confirming ? '核销中...' : `确认已取走（${o.deliverable_count} 件）` }}
            </button>
          </div>
        </div>

        <div v-else class="row-gap" style="margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border-line);">
          <button type="button" class="btn btn-outline btn-sm" @click="modalOrderId = o.id">
            详情 / 水印照
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            style="flex: 1;"
            :disabled="loadingDetailId === o.id"
            @click="selectForPickup(o.id)"
          >
            {{ loadingDetailId === o.id ? '加载中...' : '核对并确认取衣' }}
          </button>
        </div>
      </div>
    </div>

    <OrderDetailModal
      v-if="modalOrderId"
      :order-id="modalOrderId"
      @close="modalOrderId = null"
      @updated="loadReady"
    />
  </div>
</template>

<style scoped>
.pickup-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 12px;
  margin-top: 14px;
}

@media (min-width: 820px) {
  .pickup-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    align-items: start;
  }
}

.pickup-card {
  margin-top: 0 !important;
}

.pickup-card.expanded {
  border: 2px solid var(--brand-blue);
}

.rack-hero {
  background: #132238;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 16px;
  padding: 4px 10px;
  border-radius: 8px;
  font-variant-numeric: tabular-nums;
}

.pickup-expand {
  margin-top: 12px;
  padding-top: 12px;
  border-top: 1px dashed var(--border-line);
}

.pickup-item-row {
  padding: 10px;
  border: 1px solid var(--border-line);
  border-radius: 10px;
  background: #F8FAFD;
  margin-top: 8px;
}

.acc-warn {
  margin-top: 6px;
  padding: 5px 8px;
  border-radius: 6px;
  background: var(--accent-amber-soft);
  color: #8A3F04;
  font-size: 13px;
  font-weight: 700;
}
</style>
