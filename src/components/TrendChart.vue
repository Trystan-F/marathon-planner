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
  series: { label: string; values: (number | null)[]; kind?: 'line' | 'bar'; colour?: string }[];
  invert?: boolean;
  unit?: string;
  formatValue?: (value: number) => string;
}>();

const canvas = ref<HTMLCanvasElement | null>(null);
const note = ref('Tap a point to read it.');
let chart: Chart | null = null;

const fallback = ['#4db2ff', '#ffb020', '#c4a1ff', '#5ee7e0', '#3ddc84'];

function colourOf(index: number): string {
  return props.series[index]?.colour ?? fallback[index % fallback.length] ?? '#4db2ff';
}

function wash(colour: string, chart: Chart): CanvasGradient | string {
  const area = chart.chartArea;
  if (!area) return `${colour}66`;
  const gradient = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
  gradient.addColorStop(0, `${colour}99`);
  gradient.addColorStop(1, `${colour}14`);
  return gradient;
}

function present(value: number): string {
  const custom = props.formatValue?.(value);
  if (custom) return custom;
  return `${value}${props.unit ? ` ${props.unit}` : ''}`;
}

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
        borderColor: colourOf(index),
        backgroundColor: (context: { chart: Chart }) => wash(colourOf(index), context.chart),
        fill: series.kind === 'bar' ? false : 'origin',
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
            return `${series.label} ${present(value)}`;
          })
          .filter((item): item is string => item != null);
        note.value = bits.length > 0 ? `${label}: ${bits.join(' · ')}` : `${label}: no value`;
      },
      plugins: {
        legend: { labels: { color: '#d5dee8', boxWidth: 12, font: { size: 12 } } },
        tooltip: {
          enabled: true,
          callbacks: {
            label: (item) => {
              const value = item.parsed.y;
              if (value == null || Number.isNaN(value)) return `${item.dataset.label ?? ''}: —`;
              return `${item.dataset.label ?? ''}: ${present(value)}`;
            },
          },
        },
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
watch(() => [props.labels.join('|'), props.invert, props.unit, Boolean(props.formatValue), JSON.stringify(props.series)], draw);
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
