<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  label: string;
  value: string;
  percent: number | null;
  tone: 'green' | 'yellow' | 'red' | 'blue' | 'muted';
}>();

const dash = computed(() => {
  const length = 2 * Math.PI * 46;
  const pct = Math.max(0, Math.min(100, props.percent ?? 0));
  return `${(pct / 100) * length} ${length}`;
});
</script>

<template>
  <div class="ring" :data-tone="tone">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <circle class="ring-track" cx="60" cy="60" r="46" />
      <circle class="ring-arc" cx="60" cy="60" r="46" :stroke-dasharray="dash" />
    </svg>
    <div class="ring-copy">
      <span class="ring-value">{{ value }}</span>
      <span class="ring-label">{{ label }}</span>
    </div>
  </div>
</template>
