<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertTriangle,
  Archive,
  ClipboardList,
  Clock,
  PackageCheck,
  RefreshCw,
  Search,
  Shirt,
} from 'lucide-vue-next';
import { api } from '../api/client';

const router = useRouter();
const searchInput = ref('');
const loading = ref(false);
const stats = ref({
  today: 0,
  ready: 0,
  overdue: 0,
  carryOver: 0,
});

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

function submitQuickSearch() {
  const q = searchInput.value.trim();
  router.push(q ? { path: '/staff/search', query: { q } } : '/staff/search');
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
    router.push({ path: '/staff/queue', query: { tab: 'ready' } });
  } else if (e.key === 'F5') {
    e.preventDefault();
    router.push({ path: '/staff/queue', query: { tab: 'overdue' } });
  } else if (e.key === 'F6') {
    e.preventDefault();
    router.push('/staff/search');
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
      <!-- Clean White Top Bar: Logo + Search + Top-Right Refresh -->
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

      <!-- Zero-Duplicate 4-Col Metro Grid (White base + Blue / Green / Orange) -->
      <main class="metro-grid">
        <!-- Left 2x2 Hero Tile: 收衣 F1 (Cobalt Blue) -->
        <button type="button" class="tile tile-hero" @click="router.push('/staff/intake')">
          <div class="tile-hero-icon">
            <Shirt :size="68" :stroke-width="1.9" />
            <span class="hero-plus">+</span>
          </div>
          <div class="tile-title-lg">收衣 <span class="fkey">F1</span></div>
          <div class="tile-sub">拍照自动打水印 · 语音记详情 · AI 备注归类</div>
        </button>

        <!-- Row 1 Right-1: 自取核销 F2 (Solid Emerald Green) -->
        <button type="button" class="tile tile-emerald" @click="router.push('/staff/pickup')">
          <PackageCheck :size="40" :stroke-width="2" />
          <div class="tile-title">自取核销 <span class="fkey">F2</span></div>
          <div class="tile-badge solid tabular-nums">{{ stats.ready }} 单可取</div>
        </button>

        <!-- Row 1 Right-2: 今日订单 F3 (Clean White/Slate) -->
        <button type="button" class="tile tile-neutral" @click="router.push({ path: '/staff/queue', query: { tab: 'today' } })">
          <div class="tile-icon-circle icon-slate"><ClipboardList :size="28" :stroke-width="2" /></div>
          <div class="tile-title">今日订单 <span class="fkey">F3</span></div>
          <div class="tile-badge neutral tabular-nums">{{ stats.today }} 单</div>
        </button>

        <!-- Row 2 Right-1: 待取上架 F4 (Soft Emerald) -->
        <button type="button" class="tile tile-emerald-soft" @click="router.push({ path: '/staff/queue', query: { tab: 'ready' } })">
          <div class="tile-icon-circle icon-emerald"><Archive :size="28" :stroke-width="2" /></div>
          <div class="tile-title">待取上架 <span class="fkey">F4</span></div>
          <div class="tile-badge emerald">货架管理 / 返洗</div>
        </button>

        <!-- Row 2 Right-2: 逾期未取 F5 (Warm Orange / Soft Orange) -->
        <button
          type="button"
          class="tile"
          :class="stats.overdue > 0 ? 'tile-orange' : 'tile-orange-soft'"
          @click="router.push({ path: '/staff/queue', query: { tab: 'overdue' } })"
        >
          <div v-if="stats.overdue === 0" class="tile-icon-circle icon-orange"><Clock :size="28" :stroke-width="2" /></div>
          <Clock v-else :size="40" :stroke-width="2" />
          <div class="tile-title">逾期未取 <span class="fkey">F5</span></div>
          <div class="tile-badge tabular-nums" :class="stats.overdue > 0 ? 'solid' : 'orange'">{{ stats.overdue }} 单逾期</div>
        </button>

        <!-- Bottom Row Left: 跨日期找单 F6 (Clean White) -->
        <button type="button" class="tile tile-wide tile-neutral" @click="router.push('/staff/search')">
          <div class="tile-icon-circle icon-slate"><Search :size="24" /></div>
          <div class="tile-wide-text">
            <strong>跨日期找单 <span class="fkey">F6</span></strong>
            <span>按姓名、手机号、尾号或单号查历史订单与水印照</span>
          </div>
        </button>

        <!-- Bottom Row Right: 往日 / 异常 (Soft Orange) -->
        <button
          type="button"
          class="tile tile-wide tile-orange-soft"
          @click="router.push({ path: '/staff/queue', query: { tab: 'today', carry: '1' } })"
        >
          <div class="tile-icon-circle icon-orange"><AlertTriangle :size="24" /></div>
          <div class="tile-wide-text">
            <strong>往日未完成 / 异常</strong>
            <span class="tabular-nums">{{ stats.carryOver }} 单待处理 · 查看往日洗护与异常挂起</span>
          </div>
        </button>
      </main>

      <footer class="lp-footer">
        <span>店名：洁净小铺（自家干洗店）</span>
        <span>电脑 / 手机自适应 · 免登录即开即用</span>
      </footer>
    </div>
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
  padding: 20px 16px;
}

.launchpad-container {
  width: 100%;
  max-width: 1040px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* White Base Header */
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
  transition: background-color 0.15s ease;
}

.lp-refresh-btn:hover:not(:disabled) {
  background: #E4ECF7;
}

/* 4-Col Balanced Metro Grid */
.metro-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  grid-auto-rows: minmax(154px, auto);
  gap: 14px;
}

.tile {
  border-radius: 14px;
  padding: 18px;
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
  box-shadow: 0 8px 20px rgba(19, 34, 56, 0.1);
}

.tile:active {
  transform: scale(0.985);
}

/* Color 1: Cobalt Blue (收衣主入口) */
.tile-hero {
  grid-column: span 2;
  grid-row: span 2;
  background: #1668E3;
  color: #FFFFFF;
}

/* Color 2: Emerald Green (取衣与上架) */
.tile-emerald {
  background: #0E8A5F;
  color: #FFFFFF;
}

.tile-emerald-soft {
  background: #EAF7F1;
  border-color: #C2E8D8;
  color: #132238;
}

/* Color 3: Warm Orange (逾期与异常提醒) */
.tile-orange {
  background: #E87A08;
  color: #FFFFFF;
}

.tile-orange-soft {
  background: #FFF5E8;
  border-color: #F7D8B2;
  color: #132238;
}

/* Neutral White Card (日常列表与找单) */
.tile-neutral {
  background: #FFFFFF;
  border-color: #DCE5F2;
  color: #132238;
}

.tile-icon-circle {
  width: 52px;
  height: 52px;
  border-radius: 13px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.icon-emerald { background: #D1F0E2; color: #0E8A5F; }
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
  width: 28px;
  height: 28px;
  border-radius: 999px;
  background: #FFFFFF;
  color: #1668E3;
  font-size: 22px;
  font-weight: 900;
  line-height: 26px;
}

.tile-title-lg {
  font-size: 28px;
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
  padding: 2px 11px;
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

.tile-badge.emerald {
  background: #D1F0E2;
  color: #0A6E4B;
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

.tile-wide {
  grid-column: span 2;
  min-height: 92px;
  flex-direction: row;
  justify-content: flex-start;
  gap: 14px;
  text-align: left;
  padding: 16px 22px;
}

.tile-wide-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.tile-wide-text strong {
  font-size: 17px;
}

.tile-wide-text span {
  font-size: 13px;
  color: #5B6F88;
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
    grid-auto-rows: minmax(124px, auto);
    gap: 10px;
  }

  .tile-hero {
    grid-column: span 2;
    grid-row: span 1;
    min-height: 154px;
  }

  .tile-wide {
    grid-column: span 2;
    min-height: 78px;
    padding: 14px 16px;
  }

  .fkey {
    display: none;
  }
}
</style>
