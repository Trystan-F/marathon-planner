<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import PaceText from '../components/PaceText.vue';
import { formatDuration, formatKm, formatUkDate } from '../domain/format';
import { compareSplits, verdictLabel } from '../domain/splitCompare';
import { usePlanner } from '../stores/planner';

const route = useRoute();
const planner = usePlanner();
const activity = computed(() => planner.data.activities.find((item) => item.id === route.params.id));
const link = computed(() => planner.data.activityApplications.find((item) => item.activityId === activity.value?.id && !item.undone));
const session = computed(() => planner.data.sessions.find((item) => item.id === link.value?.sessionId));
const comparison = computed(() => (session.value ? compareSplits(session.value.steps, activity.value?.splits ?? []) : null));

const facts = computed(() => {
  const current = activity.value;
  if (!current) return [];
  const rows: { label: string; value: string; paceSeconds?: number }[] = [];
  if (current.distanceMetres != null) rows.push({ label: 'Distance', value: `${formatKm(current.distanceMetres)} km` });
  if (current.durationSeconds != null) rows.push({ label: 'Time', value: formatDuration(current.durationSeconds) });
  if (current.avgPaceSecPerKm != null) rows.push({ label: 'Pace', value: '', paceSeconds: current.avgPaceSecPerKm });
  if (current.averageHr != null) rows.push({ label: 'Avg HR', value: String(current.averageHr) });
  if (current.maxHr != null) rows.push({ label: 'Max HR', value: String(current.maxHr) });
  if (current.cadenceSpm != null) rows.push({ label: 'Cadence', value: String(current.cadenceSpm) });
  if (current.elevationGainMetres != null) rows.push({ label: 'Ascent', value: `${current.elevationGainMetres} m` });
  if (current.trainingEffect != null) rows.push({ label: 'Effect', value: String(current.trainingEffect) });
  if (current.trainingLoad != null) rows.push({ label: 'Training load', value: String(current.trainingLoad) });
  if (current.vo2Max != null) rows.push({ label: 'VO2 max', value: String(current.vo2Max) });
  if (current.recoveryPct != null) rows.push({ label: 'Recovery', value: `${current.recoveryPct}%` });
  if (current.hrvMs != null) rows.push({ label: 'HRV', value: `${current.hrvMs} ms` });
  if (current.restingHr != null) rows.push({ label: 'Resting HR', value: String(current.restingHr) });
  if (current.strain != null) rows.push({ label: 'Strain', value: String(current.strain) });
  if (current.sleepMinutes != null) rows.push({ label: 'Asleep', value: formatDuration(current.sleepMinutes * 60) });
  if (current.sleepPerformancePct != null) rows.push({ label: 'Sleep', value: `${current.sleepPerformancePct}%` });
  return rows;
});
</script>

<template>
  <article v-if="activity" class="stack">
    <p class="kicker">{{ activity.source }} · {{ activity.sport }}</p>
    <h1>{{ activity.name }}</h1>
    <p class="lede">{{ formatUkDate(activity.date) }}</p>
    <section class="card facts">
      <div v-for="fact in facts" :key="fact.label">
        <span>{{ fact.label }}</span>
        <strong><PaceText v-if="fact.paceSeconds != null" :seconds="fact.paceSeconds" /><template v-else>{{ fact.value }}</template></strong>
      </div>
    </section>
    <section v-if="comparison && session" class="card stack">
      <h2>Planned steps</h2>
      <p class="fine">{{ comparison.note }}</p>
      <article v-for="(row, index) in comparison.rows" :key="`${row.label}-${index}`">
        <p><strong>{{ row.label }}</strong><template v-if="row.plannedMetres != null"> · {{ formatKm(row.plannedMetres) }} km</template></p>
        <p class="fine">
          Target
          <PaceText v-if="row.pace" :fast="row.pace.fastSecPerKm" :slow="row.pace.slowSecPerKm" />
          <template v-else>open</template>
        </p>
        <p v-if="row.split" class="fine">
          Lap {{ row.split.index }} · {{ formatKm(row.split.distanceMetres, 2) }} km in {{ formatDuration(row.split.elapsedSeconds) }}
          <template v-if="row.split.paceSecPerKm"> · <PaceText :seconds="row.split.paceSecPerKm" /></template>
          <template v-if="row.split.averageHr"> · HR {{ row.split.averageHr }}</template>
        </p>
        <p class="fine">{{ row.split ? verdictLabel(row.verdict) : 'No lap recorded.' }}</p>
      </article>
    </section>
    <section v-if="activity.splits?.length && !session" class="card stack">
      <h2>Splits</h2>
      <p v-for="split in activity.splits" :key="split.index" class="fine">
        {{ split.index }}. {{ formatKm(split.distanceMetres, 2) }} km in {{ formatDuration(split.elapsedSeconds) }}
        <template v-if="split.paceSecPerKm"> · <PaceText :seconds="split.paceSecPerKm" /></template>
        <template v-if="split.averageHr"> · HR {{ split.averageHr }}</template>
      </p>
    </section>
    <section v-if="activity.source === 'garmin' && activity.kind === 'run'" class="card stack">
      <h2>Shoe</h2>
      <label class="field">
        <span>Pair</span>
        <select :value="activity.shoeId ?? ''" @change="activity.shoeId = ($event.target as HTMLSelectElement).value || undefined">
          <option value="">Unassigned</option>
          <option v-for="shoe in planner.data.shoes" :key="shoe.id" :value="shoe.id">{{ shoe.name }}</option>
        </select>
      </label>
    </section>
    <section v-if="link" class="card stack">
      <h2>On the plan</h2>
      <p v-if="session">Linked to {{ session.type }} on {{ formatUkDate(session.date) }}. Planned distance was not changed.</p>
      <button type="button" class="btn btn-secondary" @click="planner.undoActivityMatch(link.id)">Undo this link</button>
    </section>
    <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'stats' }">Back to stats</RouterLink>
  </article>
  <section v-else class="card">
    <h1>Activity not found</h1>
    <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'stats' }">Back to stats</RouterLink>
  </section>
</template>
