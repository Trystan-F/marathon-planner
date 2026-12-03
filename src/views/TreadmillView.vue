<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { formatUkDate, weekdayLong } from '../domain/format';
import { RUN_LABEL } from '../domain/labels';
import { treadmillSteps } from '../domain/treadmill';
import { usePlanner } from '../stores/planner';

const route = useRoute();
const planner = usePlanner();
const incline = ref(false);
const wake = ref('');
const session = computed(() => planner.data.sessions.find((item) => item.id === route.params.id));
const steps = computed(() => (session.value ? treadmillSteps(session.value.steps) : []));

type Sentinal = { release: () => Promise<void> };
let lock: Sentinal | null = null;

onMounted(async () => {
  const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<Sentinal> } };
  if (!nav.wakeLock) {
    wake.value = 'This browser does not keep the screen awake. The steps still work offline.';
    return;
  }
  try {
    lock = await nav.wakeLock.request('screen');
    wake.value = 'Screen stays on while this page is open.';
  } catch {
    wake.value = 'The screen may sleep. The steps are still on this phone.';
  }
});

onUnmounted(() => {
  void lock?.release();
  lock = null;
});
</script>

<template>
  <article v-if="session" class="stack treadmill">
    <p class="kicker">Treadmill · {{ weekdayLong(session.date) }} {{ formatUkDate(session.date) }}</p>
    <h1 :class="`run-${session.type}`">{{ RUN_LABEL[session.type] }}</h1>
    <p class="fine">{{ wake }}</p>
    <button type="button" class="btn" :class="incline ? 'btn-primary' : 'btn-secondary'" :aria-pressed="incline" @click="incline = !incline">
      {{ incline ? '1% incline on' : 'Add 1% incline' }}
    </button>
    <p v-if="incline" class="fine">Set the treadmill to 1%. The km/h below does not change.</p>
    <ol class="tread-list">
      <li v-for="(step, index) in steps" :key="step.id" class="card tread-step">
        <p class="kicker">{{ index + 1 }} · {{ step.title }}</p>
        <p class="tread-detail">{{ step.detail }}</p>
        <p v-if="step.speed" class="tread-speed">{{ step.speed }}</p>
        <p v-if="step.pace" class="fine">{{ step.pace }}</p>
        <p v-else class="fine">No pace target. Use an easy effort.</p>
      </li>
    </ol>
    <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'session', params: { id: session.id } }">Back to the session</RouterLink>
  </article>
  <section v-else class="card">
    <h1>Session not found</h1>
    <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'calendar' }">Back to the plan</RouterLink>
  </section>
</template>
