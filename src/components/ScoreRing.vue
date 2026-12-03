<script setup lang="ts">
import { computed, useId } from 'vue';

const props = defineProps<{
  label: string;
  value: string;
  percent: number | null;
  tone: 'green' | 'yellow' | 'red' | 'blue' | 'strain' | 'sleep' | 'hrv' | 'week' | 'race' | 'muted';
}>();

const gradientId = `ring-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
const dash = computed(() => {
  const length = 2 * Math.PI * 46;
  const pct = Math.max(0, Math.min(100, props.percent ?? 0));
  return `${(pct / 100) * length} ${length}`;
});

const stops = computed(() => {
  switch (props.tone) {
    case 'green':
      return ['#b6ffd6', '#1faf62'];
    case 'yellow':
      return ['#ffe7a3', '#d39a12'];
    case 'red':
      return ['#ffc1c7', '#e23b4a'];
    case 'sleep':
      return ['#ead7ff', '#8b5cff'];
    case 'hrv':
      return ['#c8fff8', '#14b8b4'];
    case 'week':
      return ['#ffe0a8', '#f08a12'];
    case 'race':
      return ['#ffd0ff', '#d946ef'];
    case 'muted':
      return ['#4b5568', '#2a3140'];
    default:
      return ['#c5e8ff', '#1f7cff'];
  }
});
</script>

<template>
  <div class="ring" :data-tone="tone">
    <svg viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <linearGradient :id="gradientId" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" :stop-color="stops[0]" />
          <stop offset="100%" :stop-color="stops[1]" />
        </linearGradient>
      </defs>
      <circle class="ring-track" cx="60" cy="60" r="46" />
      <circle class="ring-arc" cx="60" cy="60" r="46" :stroke="`url(#${gradientId})`" :stroke-dasharray="dash" />
    </svg>
    <div class="ring-copy">
      <span class="ring-value">{{ value }}</span>
      <span class="ring-label">{{ label }}</span>
    </div>
  </div>
</template>
