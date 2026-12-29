<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  AlertTriangle,
  Archive,
  Camera,
  ClipboardList,
  Clock,
  PackageCheck,
  RefreshCw,
  Search,
  Shirt,
  Sparkles,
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
      <!-- Top Bar (Logo + Search with Orange Confirm Button + Live Status Pills) -->
      <header class="lp-header">
        <div class="lp-brand">
          <div class="lp-logo-box">
            <Shirt :size="30" :stroke-width="2.2" />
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
            placeholder="输入顾客姓名 / 手机号 / 尾号 / 单号"
          />
          <button type="submit" class="lp-search-btn">确定</button>
        </form>

        <div class="lp-pills">
          <button type="button" class="lp-pill" @click="router.push({ path: '/staff/queue', query: { tab: 'today' } })">
            今日收衣 <strong class="tabular-nums">{{ stats.today }}</strong>
          </button>
          <button type="button" class="lp-pill" @click="router.push('/staff/pickup')">
            待取衣 <strong class="tabular-nums">{{ stats.ready }}</strong>
          </button>
          <button type="button" class="lp-pill" :class="{ warn: stats.overdue > 0 }" @click="router.push({ path: '/staff/queue', query: { tab: 'overdue' } })">
            逾期 <strong class="tabular-nums">{{ stats.overdue }}</strong>
          </button>
        </div>
      </header>

      <!-- Metro Big-Tile Asymmetric Grid (matching reference layout) -->
      <main class="metro-grid">
        <!-- Left Big Hero 2x2 Tile: 收衣 F1 -->
        <button type="button" class="tile tile-hero" @click="router.push('/staff/intake')">
          <div class="tile-hero-icon">
            <Shirt :size="68" :stroke-width="1.9" />
            <span class="hero-plus">+</span>
          </div>
          <div class="tile-title-lg">收衣 <span class="fkey">F1</span></div>
          <div class="tile-sub">拍照自动打水印 · 语音记详情 · AI 备注归类</div>
        </button>

        <!-- Row 1 Middle-Left: 今日订单 (Clean White/Slate) -->
        <button type="button" class="tile tile-neutral" @click="router.push({ path: '/staff/queue', query: { tab: 'today' } })">
          <div class="tile-icon-circle icon-slate"><ClipboardList :size="28" :stroke-width="2" /></div>
          <div class="tile-title">今日订单 <span class="fkey">F3</span></div>
          <div class="tile-badge neutral tabular-nums">{{ stats.today }} 单</div>
        </button>

        <!-- Row 1 Middle-Right: 自取核销 (Solid Emerald Green — 交付取衣主色) -->
        <button type="button" class="tile tile-emerald" @click="router.push('/staff/pickup')">
          <PackageCheck :size="40" :stroke-width="2" />
          <div class="tile-title">自取核销 <span class="fkey">F2</span></div>
          <div class="tile-badge solid tabular-nums">{{ stats.ready }} 单可取</div>
        </button>

        <!-- Row 1 Far-Right: 待取上架 (Soft Emerald Tint — 同属取衣上架组) -->
        <button type="button" class="tile tile-emerald-soft" @click="router.push({ path: '/staff/queue', query: { tab: 'ready' } })">
          <div class="tile-icon-circle icon-emerald"><Archive :size="28" :stroke-width="2" /></div>
          <div class="tile-title">待取上架 <span class="fkey">F4</span></div>
          <div class="tile-badge emerald">货架管理 / 返洗</div>
        </button>

        <!-- Row 2 Middle-Left: 拍照水印留档 (Soft Blue Tint — 同属收衣录入组) -->
        <button type="button" class="tile tile-blue-soft" @click="router.push('/staff/intake')">
          <div class="tile-icon-circle icon-blue"><Camera :size="28" :stroke-width="2" /></div>
          <div class="tile-title">拍照水印留档</div>
          <div class="tile-badge blue">左下角自动打时间/姓名/电话</div>
        </button>

        <!-- Row 2 Middle-Right: 逾期提醒 (Warm Orange — 提醒组) -->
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

        <!-- Row 2 Far-Right Split Stack -->
        <div class="tile-stack">
          <button
            type="button"
            class="tile tile-half tile-orange-soft"
            @click="router.push({ path: '/staff/queue', query: { tab: 'today', carry: '1' } })"
          >
            <AlertTriangle :size="22" style="color: #D96B0B; flex-shrink: 0;" />
            <div class="tile-half-text">
              <strong>往日 / 异常</strong>
              <span class="tabular-nums">{{ stats.carryOver }} 单待处理</span>
            </div>
          </button>

          <button type="button" class="tile tile-half tile-neutral" :disabled="loading" @click="loadStats">
            <RefreshCw :size="22" :class="{ spin: loading }" style="color: #485E7A; flex-shrink: 0;" />
            <div class="tile-half-text">
              <strong>{{ loading ? '同步中...' : '刷新状态' }}</strong>
              <span>实时同步数量</span>
            </div>
          </button>
        </div>

        <!-- Bottom-Left Wide Tile: 跨日找单 F6 (Clean White/Slate) -->
        <button type="button" class="tile tile-wide tile-neutral" @click="router.push('/staff/search')">
          <div class="tile-icon-circle icon-slate"><Search :size="24" /></div>
          <div class="tile-wide-text">
            <strong>跨日期找单 <span class="fkey">F6</span></strong>
            <span>按姓名、手机号、尾号或单号一键查历史订单与水印照片</span>
          </div>
        </button>

        <!-- Bottom-Right Wide Tile: 语音 + AI 备注 (Soft Blue Tint) -->
        <button type="button" class="tile tile-wide-right tile-blue-soft" @click="router.push('/staff/intake')">
          <div class="tile-icon-circle icon-blue"><Sparkles :size="24" /></div>
          <div class="tile-wide-text">
            <strong>语音记衣物详情 + AI 备注归类</strong>
            <span>说话就能自动整理污渍与附件，不用在手机上慢慢打字</span>
          </div>
        </button>
      </main>

      <!-- Clean Footer Strip (matching reference bottom bar) -->
      <footer class="lp-footer">
        <span>店名：洁净小铺（自家干洗店）</span>
        <span>电脑 / 手机自适应大磁贴模式 · 无需登录即开即用</span>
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
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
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
  width: 44px;
  height: 44px;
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
  min-width: 240px;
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

.lp-pills {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.lp-pill {
  background: #EFF4FA;
  color: #2C405A;
  border: 1px solid #DCE5F2;
  padding: 6px 13px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.lp-pill.warn {
  background: #FFF3E2;
  color: #C75D05;
  border-color: #F8D3A8;
}

/* Metro Grid (White base + 3 controlled functional color families: Blue, Green, Orange) */
.metro-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-auto-rows: minmax(146px, auto);
  gap: 12px;
}

.tile {
  border-radius: 14px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 9px;
  text-align: center;
  border: 1.5px solid transparent;
  box-shadow: 0 2px 8px rgba(19, 34, 56, 0.05);
  transition: transform 0.12s ease, box-shadow 0.15s ease, border-color 0.15s ease;
}

.tile:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 20px rgba(19, 34, 56, 0.1);
}

.tile:active {
  transform: scale(0.985);
}

/* Family 1: Cobalt Blue (收衣录入) */
.tile-hero {
  grid-column: span 2;
  grid-row: span 2;
  background: #1668E3;
  color: #FFFFFF;
}

.tile-blue-soft {
  background: #EEF4FE;
  border-color: #CFE0FC;
  color: #132238;
}

/* Family 2: Emerald Green (取衣与上架) */
.tile-emerald {
  background: #0E8A5F;
  color: #FFFFFF;
}

.tile-emerald-soft {
  background: #EAF7F1;
  border-color: #C2E8D8;
  color: #132238;
}

/* Family 3: Warm Orange (逾期与异常提醒) */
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

.icon-blue { background: #DCEAFE; color: #1668E3; }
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
  font-size: 26px;
  font-weight: 800;
}

.tile-sub {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.9);
}

.tile-title {
  font-size: 17px;
  font-weight: 800;
}

.tile-badge {
  font-size: 12px;
  font-weight: 700;
  padding: 2px 10px;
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

.tile-badge.blue {
  background: #DCEAFE;
  color: #0E50B8;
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

.tile-stack {
  display: grid;
  grid-template-rows: 1fr 1fr;
  gap: 10px;
}

.tile-half {
  flex-direction: row;
  justify-content: flex-start;
  padding: 12px 14px;
  text-align: left;
}

.tile-half-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 15px;
}

.tile-half-text span {
  font-size: 12px;
  color: #6B7E97;
}

.tile-wide {
  grid-column: span 2;
  min-height: 82px;
  flex-direction: row;
  justify-content: flex-start;
  gap: 14px;
  text-align: left;
  padding: 16px 20px;
}

.tile-wide-right {
  grid-column: span 3;
  min-height: 82px;
  flex-direction: row;
  justify-content: flex-start;
  gap: 14px;
  text-align: left;
  padding: 16px 20px;
}

.tile-wide-text {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.tile-wide-text strong {
  font-size: 16px;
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

@media (max-width: 860px) {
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
    grid-auto-rows: minmax(120px, auto);
    gap: 10px;
  }

  .tile-hero {
    grid-column: span 2;
    grid-row: span 1;
    min-height: 152px;
  }

  .tile-stack {
    grid-column: span 2;
    grid-template-rows: none;
    grid-template-columns: 1fr 1fr;
  }

  .tile-wide,
  .tile-wide-right {
    grid-column: span 2;
  }

  .fkey {
    display: none;
  }
}
</style>
