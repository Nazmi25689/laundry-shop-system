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

        <!-- Row 1 Middle-Left: 今日订单 / 洗护流转 -->
        <button type="button" class="tile tile-blue" @click="router.push({ path: '/staff/queue', query: { tab: 'today' } })">
          <ClipboardList :size="40" :stroke-width="2" />
          <div class="tile-title">今日订单 <span class="fkey">F3</span></div>
          <div class="tile-badge tabular-nums">{{ stats.today }} 单</div>
        </button>

        <!-- Row 1 Middle-Right: 一键取衣 -->
        <button type="button" class="tile tile-cyan" @click="router.push('/staff/pickup')">
          <PackageCheck :size="40" :stroke-width="2" />
          <div class="tile-title">自取核销 <span class="fkey">F2</span></div>
          <div class="tile-badge tabular-nums">{{ stats.ready }} 单可取</div>
        </button>

        <!-- Row 1 Far-Right: 洗好上架 -->
        <button type="button" class="tile tile-blue" @click="router.push({ path: '/staff/queue', query: { tab: 'ready' } })">
          <Archive :size="40" :stroke-width="2" />
          <div class="tile-title">待取上架 <span class="fkey">F4</span></div>
          <div class="tile-badge tabular-nums">货架管理 / 返洗</div>
        </button>

        <!-- Row 2 Middle-Left (Cyan Highlight Border like reference): 拍照水印快收 -->
        <button type="button" class="tile tile-highlight" @click="router.push('/staff/intake')">
          <Camera :size="40" :stroke-width="2" />
          <div class="tile-title">拍照水印留档</div>
          <div class="tile-badge">左下角自动生成时间/姓名/电话/详情</div>
        </button>

        <!-- Row 2 Middle-Right: 逾期提醒 -->
        <button
          type="button"
          class="tile"
          :class="stats.overdue > 0 ? 'tile-amber' : 'tile-blue-soft'"
          @click="router.push({ path: '/staff/queue', query: { tab: 'overdue' } })"
        >
          <Clock :size="40" :stroke-width="2" />
          <div class="tile-title">逾期未取 <span class="fkey">F5</span></div>
          <div class="tile-badge tabular-nums">{{ stats.overdue }} 单逾期</div>
        </button>

        <!-- Row 2 Far-Right Split Stack (two half-height tiles like reference) -->
        <div class="tile-stack">
          <button
            type="button"
            class="tile tile-half"
            @click="router.push({ path: '/staff/queue', query: { tab: 'today', carry: '1' } })"
          >
            <AlertTriangle :size="24" />
            <div class="tile-half-text">
              <strong>往日 / 异常</strong>
              <span class="tabular-nums">{{ stats.carryOver }} 单待处理</span>
            </div>
          </button>

          <button type="button" class="tile tile-half" :disabled="loading" @click="loadStats">
            <RefreshCw :size="24" :class="{ spin: loading }" />
            <div class="tile-half-text">
              <strong>{{ loading ? '同步中...' : '刷新状态' }}</strong>
              <span>实时同步数量</span>
            </div>
          </button>
        </div>

        <!-- Bottom-Left Wide Tile (2 cols wide like reference's 设置 F5): 跨日找单 F6 -->
        <button type="button" class="tile tile-wide" @click="router.push('/staff/search')">
          <Search :size="30" />
          <div class="tile-wide-text">
            <strong>跨日期找单 <span class="fkey">F6</span></strong>
            <span>按姓名、手机号、尾号或单号一键查历史订单与水印照片</span>
          </div>
        </button>

        <!-- Bottom-Right Wide Accent Tile: AI 语音备注说明/入口 -->
        <button type="button" class="tile tile-wide-right" @click="router.push('/staff/intake')">
          <Sparkles :size="28" />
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
  background: linear-gradient(135deg, #0639C4 0%, #0D58E3 48%, #0432B3 100%);
  color: #FFFFFF;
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

/* Top Bar */
.lp-header {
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
  width: 48px;
  height: 48px;
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.16);
  border: 1px solid rgba(255, 255, 255, 0.28);
  display: flex;
  align-items: center;
  justify-content: center;
}

.lp-brand-name {
  font-size: 20px;
  font-weight: 800;
  letter-spacing: 0.5px;
}

.lp-brand-sub {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.78);
}

.lp-search-form {
  display: flex;
  flex: 1;
  min-width: 240px;
  max-width: 440px;
  height: 44px;
}

.lp-search-input {
  flex: 1;
  background: rgba(255, 255, 255, 0.14);
  border: 1px solid rgba(255, 255, 255, 0.36);
  border-right: none;
  border-radius: 8px 0 0 8px;
  padding: 0 14px;
  color: #FFFFFF;
  font-size: 15px;
}

.lp-search-input::placeholder {
  color: rgba(255, 255, 255, 0.72);
}

.lp-search-input:focus {
  outline: none;
  background: rgba(255, 255, 255, 0.22);
}

.lp-search-btn {
  padding: 0 22px;
  border-radius: 0 8px 8px 0;
  background: #FF9400;
  color: #FFFFFF;
  font-weight: 800;
  font-size: 15px;
  transition: background-color 0.15s ease;
}

.lp-search-btn:hover {
  background: #E58300;
}

.lp-pills {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.lp-pill {
  background: #1496FF;
  color: #FFFFFF;
  padding: 7px 14px;
  border-radius: 999px;
  font-size: 13px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-shadow: 0 2px 8px rgba(0, 20, 80, 0.18);
}

.lp-pill.warn {
  background: #FF8800;
}

/* Metro Grid (Desktop 5-col asymmetric matching screenshot!) */
.metro-grid {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  grid-auto-rows: minmax(146px, auto);
  gap: 12px;
}

.tile {
  border-radius: 8px;
  padding: 18px;
  color: #FFFFFF;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  text-align: center;
  border: 1px solid rgba(255, 255, 255, 0.16);
  transition: transform 0.12s ease, background-color 0.15s ease, box-shadow 0.15s ease;
}

.tile:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(0, 20, 80, 0.28);
}

.tile:active {
  transform: scale(0.985);
}

/* Giant Left 2x2 Hero Tile (收衣 F1) */
.tile-hero {
  grid-column: span 2;
  grid-row: span 2;
  background: linear-gradient(150deg, #1A84FF 0%, #0E60E8 100%);
  border: 1.5px solid rgba(130, 212, 255, 0.55);
}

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
  color: #0E60E8;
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
  color: rgba(255, 255, 255, 0.88);
}

.tile-blue {
  background: rgba(66, 128, 240, 0.45);
}

.tile-blue-soft {
  background: rgba(74, 134, 244, 0.42);
}

.tile-cyan {
  background: linear-gradient(145deg, #167EF5 0%, #0F65D8 100%);
}

.tile-highlight {
  background: rgba(34, 118, 246, 0.62);
  border: 2px solid #53D8FF;
  box-shadow: 0 0 18px rgba(83, 216, 255, 0.25);
}

.tile-amber {
  background: linear-gradient(145deg, #F0820A 0%, #CC5F06 100%);
  border-color: rgba(255, 224, 178, 0.55);
}

.tile-title {
  font-size: 17px;
  font-weight: 800;
}

.tile-badge {
  font-size: 13px;
  color: rgba(255, 255, 255, 0.88);
  background: rgba(0, 18, 64, 0.22);
  padding: 2px 10px;
  border-radius: 999px;
}

.fkey {
  font-size: 13px;
  font-weight: 700;
  opacity: 0.82;
  margin-left: 2px;
}

/* Stacked right-side half tiles */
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
  background: rgba(88, 122, 232, 0.48);
}

.tile-half-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: 15px;
}

.tile-half-text span {
  font-size: 12px;
  color: rgba(255, 255, 255, 0.82);
}

/* Bottom Wide Tiles */
.tile-wide {
  grid-column: span 2;
  min-height: 82px;
  flex-direction: row;
  justify-content: flex-start;
  gap: 14px;
  text-align: left;
  padding: 16px 22px;
  background: rgba(94, 108, 228, 0.54);
}

.tile-wide-right {
  grid-column: span 3;
  min-height: 82px;
  flex-direction: row;
  justify-content: flex-start;
  gap: 14px;
  text-align: left;
  padding: 16px 22px;
  background: rgba(30, 114, 240, 0.52);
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
  color: rgba(255, 255, 255, 0.86);
}

.lp-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.16);
  font-size: 13px;
  color: rgba(255, 255, 255, 0.78);
}

.spin {
  animation: spin 0.9s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* Mobile & Tablet Responsive Adaptation */
@media (max-width: 860px) {
  .launchpad-bg {
    justify-content: flex-start;
    padding: 14px 12px 24px;
  }

  .lp-search-form {
    order: 3;
    max-width: none;
    width: 100%;
  }

  .metro-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-auto-rows: minmax(118px, auto);
    gap: 10px;
  }

  .tile-hero {
    grid-column: span 2;
    grid-row: span 1;
    min-height: 158px;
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
