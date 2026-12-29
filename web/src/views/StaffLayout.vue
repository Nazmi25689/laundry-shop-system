<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import { ClipboardList, ExternalLink, LogOut, PackageCheck, PlusCircle, Search } from 'lucide-vue-next';
import { authState, logoutStaff } from '../stores/auth';

const route = useRoute();
const router = useRouter();

async function onLogout() {
  await logoutStaff();
  router.replace('/login');
}
</script>

<template>
  <div class="staff-shell">
    <header class="top-bar">
      <div>
        <strong style="font-size: 16px;">洁净小铺 · 门店工作台</strong>
        <div class="muted" style="font-size: 12px;">
          {{ authState.staff?.display_name }}（{{ authState.staff?.role === 'MANAGER' ? '店长' : '店员' }}）
        </div>
      </div>
      <div class="row-gap">
        <button type="button" class="btn btn-outline btn-sm" @click="router.push('/track')">
          <ExternalLink :size="14" /> 顾客查单
        </button>
        <button type="button" class="btn btn-outline btn-sm" @click="onLogout">
          <LogOut :size="14" />
        </button>
      </div>
    </header>

    <main>
      <router-view />
    </main>

    <!-- Bottom Thumb-Zone Navigation (YiXiaoMan style) -->
    <nav class="bottom-nav">
      <div class="bottom-nav-inner">
        <button
          type="button"
          class="nav-item"
          :class="{ active: route.path === '/staff/queue' }"
          @click="router.push('/staff/queue')"
        >
          <ClipboardList :size="22" />
          <span>队列</span>
        </button>

        <button
          type="button"
          class="nav-item nav-intake"
          :class="{ active: route.path === '/staff/intake' }"
          @click="router.push('/staff/intake')"
        >
          <PlusCircle :size="22" />
          <span>收衣开单</span>
        </button>

        <button
          type="button"
          class="nav-item"
          :class="{ active: route.path === '/staff/pickup' }"
          @click="router.push('/staff/pickup')"
        >
          <PackageCheck :size="22" />
          <span>取衣核销</span>
        </button>

        <button
          type="button"
          class="nav-item"
          :class="{ active: route.path === '/staff/search' }"
          @click="router.push('/staff/search')"
        >
          <Search :size="22" />
          <span>找单</span>
        </button>
      </div>
    </nav>
  </div>
</template>

<style scoped>
.top-bar {
  position: sticky;
  top: 0;
  z-index: 20;
  background: #FFFFFF;
  border-bottom: 1px solid var(--border-line);
  padding: 10px 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.bottom-nav {
  position: fixed;
  left: 0;
  right: 0;
  bottom: 0;
  z-index: 40;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

.bottom-nav-inner {
  pointer-events: auto;
  width: 100%;
  max-width: 520px;
  height: 66px;
  background: #FFFFFF;
  border-top: 1px solid var(--border-line);
  display: grid;
  grid-template-columns: 1fr 1.25fr 1fr 1fr;
  align-items: center;
  padding: 0 8px;
  box-shadow: var(--shadow-bar);
}

.nav-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  font-size: 12px;
  font-weight: 700;
  color: var(--ink-muted);
  height: 52px;
  border-radius: 12px;
}

.nav-item.active {
  color: var(--brand-blue);
}

.nav-intake {
  background: var(--brand-blue);
  color: #FFFFFF !important;
  height: 48px;
  flex-direction: row;
  gap: 5px;
  font-size: 14px;
  margin: 0 4px;
}
</style>
