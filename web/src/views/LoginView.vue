<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { Search, ShieldCheck, Shirt } from 'lucide-vue-next';
import { loginStaff } from '../stores/auth';

const router = useRouter();
const username = ref('boss');
const password = ref('boss123456');
const busy = ref(false);
const errorMsg = ref('');

function fillDemo(user: 'boss' | 'clerk') {
  username.value = user;
  password.value = user === 'boss' ? 'boss123456' : 'clerk123456';
  errorMsg.value = '';
}

async function onSubmit() {
  busy.value = true;
  errorMsg.value = '';
  try {
    await loginStaff(username.value, password.value);
    router.replace('/staff/queue');
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : '登录失败，请检查账号密码';
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="login-wrap">
    <div class="login-brand">
      <div class="brand-badge">
        <Shirt :size="30" />
      </div>
      <h1>洁净小铺 · 门店端</h1>
      <p class="muted" style="font-size: 14px; margin: 4px 0 0;">
        手机一键收衣 · 自动水印拍照 · 扫码/验码取衣
      </p>
    </div>

    <form class="card" @submit.prevent="onSubmit">
      <div class="banner banner-blue" style="margin-bottom: 14px;">
        <ShieldCheck :size="18" style="flex-shrink: 0; margin-top: 2px;" />
        <span>演示环境请使用虚构测试资料。爸妈日常直接用「店长账号」登录即可，全功能无阻碍。</span>
      </div>

      <div v-if="errorMsg" class="banner banner-rose" style="margin-bottom: 12px;">
        {{ errorMsg }}
      </div>

      <div style="margin-bottom: 12px;">
        <label class="field-label">员工账号</label>
        <input v-model="username" class="input" autocomplete="username" placeholder="请输入账号" />
      </div>

      <div style="margin-bottom: 14px;">
        <label class="field-label">密码</label>
        <input
          v-model="password"
          type="password"
          class="input"
          autocomplete="current-password"
          placeholder="请输入密码"
        />
      </div>

      <button type="submit" class="btn btn-primary btn-block" :disabled="busy">
        {{ busy ? '登录中...' : '登录门店工作台' }}
      </button>

      <div class="demo-row">
        <span class="muted">演示快捷填入：</span>
        <button type="button" class="chip" :class="{ active: username === 'boss' }" @click="fillDemo('boss')">
          店长（boss）
        </button>
        <button type="button" class="chip" :class="{ active: username === 'clerk' }" @click="fillDemo('clerk')">
          店员（clerk）
        </button>
      </div>
    </form>

    <div class="card" style="margin-top: 14px;">
      <div class="row-between">
        <div>
          <strong style="font-size: 15px;">顾客免登录查单入口</strong>
          <div class="muted">凭订单号 + 手机尾号 / 取衣码查洗护进度</div>
        </div>
        <button type="button" class="btn btn-soft btn-sm" @click="router.push('/track')">
          <Search :size="15" /> 去查单
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.login-wrap {
  padding: 36px 16px 32px;
}

.login-brand {
  text-align: center;
  margin-bottom: 22px;
}

.login-brand h1 {
  margin: 12px 0 0;
  font-size: 24px;
  font-weight: 800;
}

.brand-badge {
  width: 64px;
  height: 64px;
  margin: 0 auto;
  border-radius: 18px;
  background: var(--brand-blue);
  color: #FFFFFF;
  display: flex;
  align-items: center;
  justify-content: center;
  box-shadow: 0 8px 20px rgba(22, 104, 227, 0.25);
}

.demo-row {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid var(--border-line);
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
</style>
