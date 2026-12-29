<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import {
  ArrowLeft,
  BarChart3,
  ClipboardList,
  Home,
  PackageCheck,
  PlusCircle,
  Search,
} from 'lucide-vue-next';

const route = useRoute();
const router = useRouter();
</script>

<template>
  <div class="staff-shell">
    <!-- Unified Royal Blue Top Navigation Bar -->
    <header class="top-bar">
      <div class="top-bar-inner">
        <div class="row-gap">
          <button type="button" class="home-back-btn" @click="router.push('/')">
            <ArrowLeft :size="18" />
            <span>首页</span>
          </button>
          <span class="top-brand-title">洁净小铺</span>
        </div>

        <!-- Desktop horizontal quick tabs -->
        <nav class="desktop-nav">
          <button
            type="button"
            class="desk-tab"
            :class="{ active: route.path === '/staff/intake' }"
            @click="router.push('/staff/intake')"
          >
            <PlusCircle :size="17" /> 收衣开单
          </button>
          <button
            type="button"
            class="desk-tab"
            :class="{ active: route.path === '/staff/queue' }"
            @click="router.push('/staff/queue')"
          >
            <ClipboardList :size="17" /> 订单
          </button>
          <button
            type="button"
            class="desk-tab"
            :class="{ active: route.path === '/staff/pickup' }"
            @click="router.push('/staff/pickup')"
          >
            <PackageCheck :size="17" /> 取衣结单
          </button>
          <button
            type="button"
            class="desk-tab"
            :class="{ active: route.path === '/staff/bills' }"
            @click="router.push('/staff/bills')"
          >
            <BarChart3 :size="17" /> 账单数据
          </button>
          <button
            type="button"
            class="desk-tab"
            :class="{ active: route.path === '/staff/search' }"
            @click="router.push('/staff/search')"
          >
            <Search :size="17" /> 找单
          </button>
        </nav>
      </div>
    </header>

    <main>
      <router-view />
    </main>

    <!-- Mobile Bottom Thumb-Zone Bar -->
    <nav class="bottom-nav">
      <div class="bottom-nav-inner">
        <button type="button" class="nav-item" @click="router.push('/')">
          <Home :size="20" />
          <span>首页</span>
        </button>

        <button
          type="button"
          class="nav-item"
          :class="{ active: route.path === '/staff/queue' }"
          @click="router.push('/staff/queue')"
        >
          <ClipboardList :size="20" />
          <span>订单</span>
        </button>

        <button
          type="button"
          class="nav-item nav-intake"
          :class="{ active: route.path === '/staff/intake' }"
          @click="router.push('/staff/intake')"
        >
          <PlusCircle :size="20" />
          <span>收衣</span>
        </button>

        <button
          type="button"
          class="nav-item"
          :class="{ active: route.path === '/staff/pickup' }"
          @click="router.push('/staff/pickup')"
        >
          <PackageCheck :size="20" />
          <span>取衣</span>
        </button>

        <button
          type="button"
          class="nav-item"
          :class="{ active: route.path === '/staff/bills' }"
          @click="router.push('/staff/bills')"
        >
          <BarChart3 :size="20" />
          <span>账单</span>
        </button>
      </div>
    </nav>
  </div>
</template>

<style scoped>
.top-bar {
  position: sticky;
  top: 0;
  z-index: 25;
  background: #FFFFFF;
  color: #132238;
  border-bottom: 1px solid #DCE5F2;
  box-shadow: 0 2px 8px rgba(19, 34, 56, 0.04);
}

.top-bar-inner {
  max-width: 1080px;
  margin: 0 auto;
  padding: 10px 16px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.home-back-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 7px 12px;
  border-radius: 8px;
  background: #EFF4FA;
  border: 1px solid #D8E2EE;
  color: #132238;
  font-size: 14px;
  font-weight: 700;
}

.home-back-btn:hover {
  background: #E2ECF8;
}

.top-brand-title {
  font-size: 17px;
  font-weight: 800;
  color: #132238;
}

.desktop-nav {
  display: none;
  align-items: center;
  gap: 8px;
}

.desk-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  border-radius: 8px;
  color: #485E7A;
  font-size: 15px;
  font-weight: 700;
}

.desk-tab:hover {
  background: #EFF4FA;
  color: #132238;
}

.desk-tab.active {
  background: #1668E3;
  color: #FFFFFF;
}

@media (min-width: 820px) {
  .desktop-nav {
    display: flex;
  }
}

.bottom-nav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  background: #FFFFFF;
  border-top: 1px solid var(--border-line);
  box-shadow: var(--shadow-bar);
}

@media (min-width: 820px) {
  .bottom-nav {
    display: none;
  }
}

.bottom-nav-inner {
  height: 64px;
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  align-items: center;
  padding: 0 6px;
}

.nav-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-muted);
  height: 50px;
  border-radius: 10px;
}

.nav-item.active {
  color: var(--brand-blue);
}

.nav-intake {
  background: var(--brand-blue);
  color: #FFFFFF !important;
  height: 46px;
  margin: 0 3px;
}
</style>
