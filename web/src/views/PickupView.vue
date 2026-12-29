<script setup lang="ts">
import { ref } from 'vue';
import { CheckCircle2, PackageCheck, Search, AlertTriangle } from 'lucide-vue-next';
import { api, type PickupPreview } from '../api/client';
import { formatShanghaiDateTime } from '../utils/money';
import StatusPill from '../components/StatusPill.vue';

const codeInput = ref('');
const loading = ref(false);
const confirming = ref(false);
const errorMsg = ref('');
const preview = ref<PickupPreview | null>(null);
const doneResult = ref<{
  order_no: string;
  picked_up_count: number;
  picked_up_at: string;
} | null>(null);

async function doPreview() {
  errorMsg.value = '';
  doneResult.value = null;
  preview.value = null;

  const cleaned = codeInput.value.trim();
  if (!/^\d{6}$/.test(cleaned)) {
    errorMsg.value = '请输入 6 位数字取衣码';
    return;
  }

  loading.value = true;
  try {
    preview.value = await api.previewPickup(cleaned);
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '取衣码无效或已核销';
  } finally {
    loading.value = false;
  }
}

async function doConfirmPickup() {
  if (!preview.value) return;
  confirming.value = true;
  errorMsg.value = '';
  try {
    const res = await api.confirmPickup(preview.value.order_id, {
      pickup_code: codeInput.value.trim(),
      version: preview.value.version,
      item_ids: preview.value.deliverable_items.map((i) => i.id),
    });
    doneResult.value = {
      order_no: res.order_no,
      picked_up_count: res.picked_up_count,
      picked_up_at: res.picked_up_at,
    };
    preview.value = null;
    codeInput.value = '';
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '核销失败，请重新预览后重试';
  } finally {
    confirming.value = false;
  }
}
</script>

<template>
  <div class="page-pad">
    <section class="card">
      <h2 class="section-title">
        <span class="row-gap"><PackageCheck :size="20" style="color: var(--brand-blue);" /> 取衣核销</span>
      </h2>
      <div class="muted" style="margin-bottom: 10px;">
        输入顾客出示的 6 位取衣码，核对货架号、衣物和附件后再点确认交付。
      </div>

      <form class="row-gap" @submit.prevent="doPreview">
        <input
          v-model="codeInput"
          class="input tabular-nums code-input"
          inputmode="numeric"
          maxlength="6"
          placeholder="输入 6 位取衣码"
        />
        <button type="submit" class="btn btn-primary" style="flex-shrink: 0;" :disabled="loading">
          <Search :size="18" /> {{ loading ? '查询中' : '核对' }}
        </button>
      </form>
    </section>

    <div v-if="errorMsg" class="banner banner-rose" style="margin-top: 12px;">
      {{ errorMsg }}
    </div>

    <!-- Done Banner -->
    <div v-if="doneResult" class="card" style="border-color: var(--accent-emerald); text-align: center; margin-top: 12px;">
      <CheckCircle2 :size="44" style="color: var(--accent-emerald);" />
      <h3 style="margin: 8px 0 4px;">交付核销成功！</h3>
      <div class="muted">
        订单 <strong class="tabular-nums">{{ doneResult.order_no }}</strong> · 实交 {{ doneResult.picked_up_count }} 件
      </div>
      <div class="muted tabular-nums" style="margin-top: 4px;">
        核销时间：{{ formatShanghaiDateTime(doneResult.picked_up_at) }}（旧取衣码已作废）
      </div>
    </div>

    <!-- Preview Card -->
    <section v-if="preview" class="card" style="margin-top: 12px; border-color: var(--brand-blue);">
      <div class="row-between">
        <div>
          <div style="font-size: 20px; font-weight: 800;">
            {{ preview.customer_name }}
            <span class="muted tabular-nums" style="font-size: 14px; font-weight: 600;">
              (尾号 {{ preview.phone_last4 }})
            </span>
          </div>
          <div class="muted tabular-nums">订单号：{{ preview.order_no }}</div>
        </div>
        <StatusPill :status="preview.status" />
      </div>

      <div v-if="preview.overdue_days > 0" class="banner banner-amber" style="margin-top: 10px;">
        该单已逾期 {{ preview.overdue_days }} 天，仍可正常核销取走。
      </div>

      <div v-if="!preview.can_pickup" class="banner banner-rose" style="margin-top: 10px;">
        <AlertTriangle :size="18" style="flex-shrink: 0;" />
        <span>当前不可核销：订单存在未洗好衣物或待处理异常，请先在队列中完成处理。</span>
      </div>

      <div v-if="preview.exception_closed_count > 0" class="banner banner-blue" style="margin-top: 10px;">
        本单另有 {{ preview.exception_closed_count }} 件已单独异常结案，本次仅核对下方应交件。
      </div>

      <!-- High-contrast Rack & Garment Checklist -->
      <div style="margin-top: 14px;">
        <div class="field-label">请逐件核对实物、货架号与附件（共 {{ preview.deliverable_items.length }} 件）</div>
        <div v-for="item in preview.deliverable_items" :key="item.id" class="pickup-item">
          <div class="row-between">
            <div class="row-gap">
              <span class="rack-hero">{{ item.rack_no || '无架号' }}</span>
              <div>
                <strong style="font-size: 17px;">#{{ item.item_no }} {{ item.garment_type }}</strong>
                <span v-if="item.color" class="muted" style="margin-left: 6px;">{{ item.color }}</span>
              </div>
            </div>
            <StatusPill :status="item.issue_kind ? 'ON_HOLD' : item.status" />
          </div>
          <div v-if="item.accessories" class="acc-warn">
            附件核对：{{ item.accessories }}
          </div>
          <div v-if="item.existing_damage" class="muted" style="margin-top: 4px;">
            收衣旧损记录：{{ item.existing_damage }}
          </div>
        </div>
      </div>

      <button
        type="button"
        class="btn btn-success btn-block"
        style="margin-top: 16px; min-height: 54px; font-size: 18px;"
        :disabled="!preview.can_pickup || confirming"
        @click="doConfirmPickup"
      >
        <CheckCircle2 :size="20" />
        {{ confirming ? '核销中...' : `确认交付 ${preview.deliverable_items.length} 件` }}
      </button>
    </section>
  </div>
</template>

<style scoped>
.code-input {
  font-size: 22px;
  font-weight: 800;
  letter-spacing: 4px;
  text-align: center;
}

.code-input::placeholder {
  font-size: 15px;
  font-weight: 500;
  letter-spacing: 0;
  color: var(--ink-muted);
}

.pickup-item {
  padding: 12px;
  border: 1.5px solid var(--border-line);
  border-radius: 12px;
  background: #FAFBFD;
  margin-top: 8px;
}

.rack-hero {
  background: #142236;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 16px;
  padding: 4px 10px;
  border-radius: 8px;
  font-variant-numeric: tabular-nums;
}

.acc-warn {
  margin-top: 8px;
  padding: 6px 10px;
  border-radius: 8px;
  background: var(--accent-amber-soft);
  color: #8A3F04;
  font-size: 14px;
  font-weight: 700;
}
</style>
