<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  status: string;
  corner?: boolean;
  overdue?: boolean;
}>();

const isSettled = computed(
  () => props.status === 'PICKED_UP' || props.status === 'EXCEPTION_CLOSED',
);

const label = computed(() => {
  if (isSettled.value) return '已结单';
  return props.overdue ? '未结单 · 超期' : '未结单';
});

const variantClass = computed(() => {
  if (isSettled.value) return 'status-settled';
  return props.overdue ? 'status-overdue' : 'status-open';
});
</script>

<template>
  <span
    :class="[
      corner ? 'corner-status-badge' : 'inline-status-badge',
      variantClass,
    ]"
  >
    {{ label }}
  </span>
</template>

<style scoped>
.inline-status-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 4px 12px;
  border-radius: 999px;
  font-size: 14px;
  font-weight: 800;
  white-space: nowrap;
  letter-spacing: 0.3px;
}

.corner-status-badge {
  position: absolute;
  top: 0;
  right: 0;
  padding: 9px 20px 10px 22px;
  border-bottom-left-radius: 16px;
  font-size: 16px;
  font-weight: 800;
  white-space: nowrap;
  letter-spacing: 0.5px;
  line-height: 1.2;
}

.status-open {
  background: #1668E3;
  color: #FFFFFF;
}

.status-overdue {
  background: #E87A08;
  color: #FFFFFF;
}

.status-settled {
  background: #4B5E75;
  color: #FFFFFF;
}
</style>
