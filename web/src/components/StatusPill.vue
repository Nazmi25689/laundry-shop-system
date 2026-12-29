<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  status: string;
}>();

const config = computed(() => {
  switch (props.status) {
    case 'RECEIVED':
      return { label: '已收衣', cls: 'pill-received' };
    case 'WASHING':
      return { label: '洗涤中', cls: 'pill-washing' };
    case 'READY':
      return { label: '已洗好待取', cls: 'pill-ready' };
    case 'PICKED_UP':
      return { label: '已取走', cls: 'pill-picked' };
    case 'ON_HOLD':
      return { label: '异常挂起', cls: 'pill-hold' };
    case 'EXCEPTION_CLOSED':
      return { label: '异常结案', cls: 'pill-picked' };
    default:
      return { label: props.status, cls: 'pill-picked' };
  }
});
</script>

<template>
  <span class="pill" :class="config.cls">{{ config.label }}</span>
</template>
