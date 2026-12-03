<script setup lang="ts">
import { computed } from 'vue';
import { formatKmh, formatKmhRange, formatPace, formatPaceRangeLabel } from '../domain/format';

const props = defineProps<{
  seconds?: number | null;
  fast?: number | null;
  slow?: number | null;
}>();

const pace = computed(() => {
  if (props.fast != null && props.slow != null) return formatPaceRangeLabel(props.fast, props.slow);
  if (props.seconds != null && Number.isFinite(props.seconds)) return `${formatPace(props.seconds)}/km`;
  return '—';
});

const speed = computed(() => {
  if (props.fast != null && props.slow != null) return formatKmhRange(props.fast, props.slow);
  if (props.seconds != null) return formatKmh(props.seconds);
  return null;
});
</script>

<template>
  <span class="pace-pair">
    <span class="pace-min">{{ pace }}</span>
    <span v-if="speed" class="pace-kmh">{{ speed }}</span>
  </span>
</template>
