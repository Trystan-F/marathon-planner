<script setup lang="ts">
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartConfiguration,
} from 'chart.js';
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';

Chart.register(BarController, BarElement, CategoryScale, Filler, Legend, LinearScale, LineController, LineElement, PointElement, Tooltip);

const props = defineProps<{
  labels: string[];
  series: { label: string; values: (number | null)[]; kind?: 'line' | 'bar' }[];
  invert?: boolean;
  unit?: string;
}>();

const canvas = ref<HTMLCanvasElement | null>(null);
const note = ref('Tap a point to read it.');
let chart: Chart | null = null;

const colours = ['#7cb3ff', '#dbeafe', '#60a5fa'];

function draw(): void {
  const node = canvas.value;
  if (!node) return;
  chart?.destroy();
  const bars = props.series.length > 0 && props.series.every((series) => series.kind === 'bar');
  const config: ChartConfiguration = {
    type: bars ? 'bar' : 'line',
    data: {
      labels: props.labels,
      datasets: props.series.map((series, index) => ({
        type: series.kind === 'bar' ? 'bar' : 'line',
        label: series.label,
        data: series.values,
        borderColor: colours[index % colours.length],
        backgroundColor: index === 0 ? 'rgba(124, 179, 255, 0.45)' : 'rgba(219, 234, 254, 0.35)',
        tension: 0.25,
        spanGaps: true,
        pointRadius: 3,
        pointHitRadius: 18,
      })),
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'nearest', intersect: false },
      onClick: (_event, elements) => {
        const hit = elements[0];
        if (!hit) return;
        const label = props.labels[hit.index] ?? '';
        const bits = props.series
          .map((series) => {
            const value = series.values[hit.index];
            if (value == null) return null;
            return `${series.label} ${value}${props.unit ? ` ${props.unit}` : ''}`;
          })
          .filter((item): item is string => item != null);
        note.value = bits.length > 0 ? `${label}: ${bits.join(' · ')}` : `${label}: no value`;
      },
      plugins: {
        legend: { labels: { color: '#d5dee8', boxWidth: 12, font: { size: 12 } } },
        tooltip: { enabled: true },
      },
      scales: {
        x: {
          ticks: { color: '#a8b3c2', maxRotation: 0, autoSkip: true, maxTicksLimit: 6 },
          grid: { color: '#2e3846' },
        },
        y: {
          reverse: props.invert === true,
          ticks: { color: '#a8b3c2' },
          grid: { color: '#2e3846' },
        },
      },
    },
  };
  chart = new Chart(node, config);
}

onMounted(draw);
watch(() => [props.labels.join('|'), props.invert, props.unit, JSON.stringify(props.series)], draw);
onBeforeUnmount(() => {
  chart?.destroy();
});
</script>

<template>
  <div class="chart-box">
    <canvas ref="canvas" />
  </div>
  <p class="fine">{{ note }}</p>
</template>
