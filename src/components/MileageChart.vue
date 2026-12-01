<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{
  weeks: { id: string; label: string; planned: number; actual: number }[];
}>();

const max = computed(() => Math.max(1, ...props.weeks.flatMap((week) => [week.planned, week.actual])));
const width = computed(() => Math.max(props.weeks.length, 1) * 28);
</script>

<template>
  <svg class="chart" :viewBox="`0 0 ${width} 110`" role="img" aria-hidden="true">
    <g v-for="(week, index) in weeks" :key="week.id">
      <rect
        :x="index * 28 + 4"
        :y="100 - (week.planned / max) * 96"
        width="8"
        :height="Math.max((week.planned / max) * 96, 0)"
        fill="#c8bfb0"
        rx="2"
      />
      <rect
        :x="index * 28 + 14"
        :y="100 - (week.actual / max) * 96"
        width="8"
        :height="Math.max((week.actual / max) * 96, 0)"
        fill="#1b5e40"
        rx="2"
      />
    </g>
  </svg>
</template>
