<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import ProposalCard from '../components/ProposalCard.vue';
import { evaluate, toEngineInput } from '../domain/adapt';
import { addDays, weekStartMonday } from '../domain/dates';
import { fuelPractice } from '../domain/fuel';
import { formatKm, formatUkDate } from '../domain/format';
import { sportLoads } from '../domain/sportLoad';
import { summariseWeek, weekTarget } from '../domain/schedule';
import { usePlanner } from '../stores/planner';

const planner = usePlanner();
const start = computed(() => weekStartMonday(planner.today));
const end = computed(() => addDays(start.value, 6));
const nextStart = computed(() => addDays(start.value, 7));
const week = computed(() => planner.data.weeks.find((item) => item.weekStart === start.value));
const summary = computed(() =>
  summariseWeek(
    start.value,
    planner.data.sessions,
    planner.data.logs,
    planner.data.crossTraining,
    weekTarget(week.value, planner.data.profile.preferredRunsPerWeek),
    planner.data.profile.minimumRunsPerWeek,
  ),
);
const load = computed(() =>
  planner.data.activities
    .filter((item) => item.source === 'garmin' && item.date >= start.value && item.date <= end.value)
    .reduce((sum, item) => sum + (item.trainingLoad ?? 0), 0),
);
const recovery = computed(() => {
  const rows = planner.data.activities.filter((item) => item.kind === 'cycle' && item.recoveryPct != null && item.date >= start.value && item.date <= end.value);
  if (rows.length === 0) return null;
  return Math.round(rows.reduce((sum, item) => sum + (item.recoveryPct ?? 0), 0) / rows.length);
});
const sleep = computed(() => {
  const rows = planner.data.activities.filter((item) => item.kind === 'sleep' && item.sleepMinutes != null && item.date >= start.value && item.date <= end.value);
  if (rows.length === 0) return null;
  return Math.round(rows.reduce((sum, item) => sum + (item.sleepMinutes ?? 0), 0) / rows.length);
});
const sport = computed(() => sportLoads(planner.data.activities).filter((item) => item.date >= start.value && item.date <= end.value));
const practice = computed(() => fuelPractice(planner.data.logs));
const suggestion = computed(() => {
  const nextEnd = addDays(nextStart.value, 6);
  return (
    evaluate(toEngineInput(planner.data, planner.today)).find((item) =>
      item.changes.some((change) => change.after.date >= nextStart.value && change.after.date <= nextEnd),
    ) ?? null
  );
});
</script>

<template>
  <div class="stack">
    <header>
      <p class="kicker">Week of {{ formatUkDate(start) }}</p>
      <h1>Weekly review</h1>
    </header>
    <section class="card stack">
      <h2>Running</h2>
      <p>{{ formatKm(summary.actualRunningMetres) }} km done of {{ formatKm(summary.plannedMetres) }} km planned.</p>
      <p class="fine">{{ summary.completedRunCount }} of {{ summary.targetRuns }} runs. Optional runs that you skipped are not failures.</p>
      <p class="fine">Garmin training load this week: {{ load > 0 ? Math.round(load) : 'none yet' }}.</p>
    </section>
    <section class="card stack">
      <h2>Recovery and other sport</h2>
      <p>Average WHOOP recovery {{ recovery == null ? '—' : `${recovery}%` }}. Average sleep {{ sleep == null ? '—' : `${sleep} min` }}.</p>
      <p v-if="sport.length === 0 && planner.data.crossTraining.length === 0" class="fine">No padel, tennis or other cross-training in this week.</p>
      <p v-for="item in sport" :key="item.id" class="fine">{{ item.name }}<template v-if="item.strain != null"> · strain {{ item.strain }}</template></p>
    </section>
    <section class="card stack">
      <h2>Fuel that sat well</h2>
      <p>{{ practice.headline }}</p>
      <p class="fine">{{ practice.detail }}</p>
    </section>
    <ProposalCard v-if="suggestion" :proposal="suggestion" @apply="planner.apply(suggestion)" @dismiss="planner.dismiss(suggestion.id)" />
    <section v-else class="card stack">
      <h2>Next week</h2>
      <p>No change is proposed. Keep the two priority runs and leave the optional one optional.</p>
    </section>
    <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'calendar' }">Back to the plan</RouterLink>
  </div>
</template>
