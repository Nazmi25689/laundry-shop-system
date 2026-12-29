<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { CheckCircle2, PackageCheck, RefreshCw, Search } from 'lucide-vue-next';
import { api, type OrderDetail, type OrderSummary } from '../api/client';
import {
  computeGarmentTagNo,
  formatFenToYuan,
  formatShanghaiDateTime,
  getPhoneTail4,
  getTodayStoreDate,
} from '../utils/money';
import StatusPill from '../components/StatusPill.vue';
import OrderDetailModal from '../components/OrderDetailModal.vue';

const todayStr = getTodayStoreDate();
const keyword = ref('');
const openOrders = ref<OrderSummary[]>([]);
const loading = ref(false);
const errorMsg = ref('');
const doneBanner = ref('');

const activeDetail = ref<OrderDetail | null>(null);
const loadingDetailId = ref<string | null>(null);
const confirming = ref(false);
const modalOrderId = ref<string | null>(null);

function getTail(o: OrderSummary): string {
  return o.phone_tail || getPhoneTail4(o.phone) || '0000';
}

function isPastExpected(o: OrderSummary): boolean {
  return o.overdue_days > 0 || o.expected_pickup_date < todayStr;
}

async function loadOpenOrders() {
  loading.value = true;
  errorMsg.value = '';
  try {
    const res = await api.listOrders('all');
    openOrders.value = [...res.orders].sort((a, b) => getTail(a).localeCompare(getTail(b)));
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '加载未结单列表失败';
  } finally {
    loading.value = false;
  }
}

onMounted(loadOpenOrders);

const filteredOrders = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  if (!kw) return openOrders.value;
  return openOrders.value.filter(
    (o) =>
      getTail(o).includes(kw) ||
      o.customer_name.toLowerCase().includes(kw) ||
      o.phone.toLowerCase().includes(kw) ||
      o.order_no.toLowerCase().includes(kw) ||
      (o.tag_nos || []).some((t) => t.toLowerCase().includes(kw)),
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

async function confirmDirectSettle() {
  if (!activeDetail.value) return;
  const deliverable = activeDetail.value.items.filter((i) => i.status !== 'EXCEPTION_CLOSED');
  confirming.value = true;
  errorMsg.value = '';
  try {
    const res = await api.confirmPickupDirect(activeDetail.value.id, {
      version: activeDetail.value.version,
      item_ids: deliverable.map((i) => i.id),
    });
    const tail = getPhoneTail4(activeDetail.value.phone);
    doneBanner.value = `尾号 ${tail} · ${activeDetail.value.customer_name}（${res.order_no}）已结单取走 ${res.picked_up_count} 件 · ${formatShanghaiDateTime(res.picked_up_at)}`;
    activeDetail.value = null;
    await loadOpenOrders();
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '结单失败，请刷新重试';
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
          <span class="row-gap" style="flex-wrap: wrap;">
            <PackageCheck :size="20" style="color: var(--accent-emerald);" />
            <span>取衣结单（未结单 {{ openOrders.length }} 单 · 按尾号排序）</span>
          </span>
        </h2>
        <button type="button" class="btn btn-outline btn-sm" :disabled="loading" @click="loadOpenOrders">
          <RefreshCw :size="14" /> 刷新
        </button>
      </div>
      <div class="row-gap">
        <input
          v-model="keyword"
          class="input"
          placeholder="搜手机尾号 / 姓名 / 标号 / 单号"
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

    <div v-if="loading && openOrders.length === 0" class="card" style="margin-top: 12px;">加载中...</div>

    <div v-else-if="filteredOrders.length === 0" class="card" style="margin-top: 12px; text-align: center; padding: 28px 16px;">
      <Search :size="32" style="color: var(--ink-muted);" />
      <div style="font-weight: 700; margin-top: 8px;">
        {{ openOrders.length === 0 ? '目前没有未结单衣物' : '没有匹配的未结单衣物' }}
      </div>
    </div>

    <div class="pickup-grid">
      <div
        v-for="o in filteredOrders"
        :key="o.id"
        class="card pickup-card"
        :class="{ expanded: activeDetail?.id === o.id, 'overdue-card': isPastExpected(o) }"
      >
        <div class="row-between" style="cursor: pointer;" @click="selectForPickup(o.id)">
          <div>
            <strong style="font-size: 19px;">{{ o.customer_name }}</strong>
            <span class="muted tabular-nums" style="margin-left: 8px;">{{ o.phone }}</span>
            <div class="muted tabular-nums" style="margin-top: 2px;">单号 {{ o.order_no }}</div>
          </div>
          <div style="text-align: right;">
            <span class="rack-hero tabular-nums">尾号 {{ getTail(o) }}</span>
            <div v-if="isPastExpected(o)" style="margin-top: 4px;">
              <span class="pill pill-overdue">超预计取衣日</span>
            </div>
          </div>
        </div>

        <div class="row-between" style="margin-top: 10px; font-size: 14px; color: var(--ink-secondary); align-items: baseline;">
          <span>共 <strong>{{ o.item_count }}</strong> 件未结单</span>
          <span>应收 <strong class="tabular-nums" style="font-size: 20px; font-weight: 800; color: var(--ink-primary); margin-left: 3px;">¥{{ formatFenToYuan(o.amount_fen) }}</strong></span>
        </div>

        <!-- Expanded Checklist for 1-Tap Settle -->
        <div v-if="activeDetail?.id === o.id" class="pickup-expand">
          <div class="field-label" style="margin-bottom: 6px;">请核对衣物标号、品牌和备注：</div>
          <div
            v-for="(item, idx) in activeDetail.items.filter((x) => x.status !== 'EXCEPTION_CLOSED')"
            :key="item.id"
            class="pickup-item-row"
          >
            <div class="row-between">
              <div class="row-gap" style="flex-wrap: wrap;">
                <span class="pill pill-rack tabular-nums">
                  {{ item.tag_no || computeGarmentTagNo(activeDetail.phone, idx, activeDetail.items.length) }}
                </span>
                <strong style="font-size: 16px;">#{{ item.item_no }} {{ item.garment_type }}</strong>
                <span v-if="item.brand" class="item-attr-chip brand">{{ item.brand }}</span>
                <span v-if="item.service_type" class="item-attr-chip">{{ item.service_type }}</span>
              </div>
              <StatusPill :status="item.status" />
            </div>
            <div v-if="item.note" class="muted" style="margin-top: 4px; color: var(--ink-primary);">备注：{{ item.note }}</div>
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
              @click="confirmDirectSettle"
            >
              <CheckCircle2 :size="20" />
              {{ confirming ? '结单中...' : `确认结单取走（${o.item_count} 件）` }}
            </button>
          </div>
        </div>

        <div v-else class="row-gap" style="margin-top: 12px; padding-top: 10px; border-top: 1px solid var(--border-line);">
          <button type="button" class="btn btn-outline btn-sm" @click="modalOrderId = o.id">
            详情 / 水印照
          </button>
          <button
            type="button"
            class="btn btn-success btn-sm"
            style="flex: 1;"
            :disabled="loadingDetailId === o.id"
            @click="selectForPickup(o.id)"
          >
            {{ loadingDetailId === o.id ? '加载中...' : '核对并结单取衣' }}
          </button>
        </div>
      </div>
    </div>

    <OrderDetailModal
      v-if="modalOrderId"
      :order-id="modalOrderId"
      @close="modalOrderId = null"
      @updated="loadOpenOrders"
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

.pickup-card.overdue-card {
  border-color: #F2A85A;
  background: #FFF9F2;
}

.pickup-card.expanded {
  border: 2px solid var(--brand-blue);
}

.rack-hero {
  display: inline-block;
  background: #132238;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 16px;
  padding: 4px 10px;
  border-radius: 8px;
}

.item-attr-chip {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: 7px;
  background: #EEF3FA;
  color: #1E324F;
  font-size: 15px;
  font-weight: 700;
}

.item-attr-chip.brand {
  background: #E8EEFF;
  color: #2B3FB5;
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
