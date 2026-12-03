<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import MileageChart from '../components/MileageChart.vue';
import PaceText from '../components/PaceText.vue';
import { formatDuration, formatKm, formatUkDate } from '../domain/format';
import { HR_CAVEAT } from '../domain/labels';
import { paceSecondsPerKm } from '../domain/pace';
import { summariseWeek, weekTarget } from '../domain/schedule';
import { usePlanner } from '../stores/planner';

const planner = usePlanner();

const weeks = computed(() =>
  planner.data.weeks.map((week) => {
    const summary = summariseWeek(
      week.weekStart,
      planner.data.sessions,
      planner.data.logs,
      planner.data.crossTraining,
      weekTarget(week, planner.data.profile.preferredRunsPerWeek),
    );
    return {
      id: week.id,
      label: formatUkDate(week.weekStart),
      phase: week.phase,
      planned: summary.plannedMetres,
      actual: summary.actualRunningMetres,
      cross: summary.crossTrainingMetres,
      runs: summary.completedRunCount,
      target: summary.targetRuns,
    };
  }),
);

const longest = computed(() =>
  [...planner.data.logs].sort((a, b) => b.actualMetres - a.actualMetres)[0],
);

const quality = computed(() =>
  planner.data.logs.filter((log) => (log.reps?.length ?? 0) > 0),
);
</script>

<template>
  <div class="stack">
    <header>
      <p class="kicker">Progress</p>
      <h1>What you have actually done</h1>
      <p class="lede">{{ planner.readiness.headline }}</p>
    </header>

    <section class="card stack">
      <h2>Planned and actual running</h2>
      <div class="legend">
        <span><i class="swatch planned" /> Planned</span>
        <span><i class="swatch actual" /> Run</span>
      </div>
      <MileageChart v-if="planner.data.logs.length || planner.data.sessions.length" :weeks="weeks" />
      <p v-if="planner.data.logs.length === 0" class="fine">No runs logged yet. Hiking stays off this chart. Trends from Garmin and WHOOP files are in Stats.</p>
      <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'stats' }">Open stats</RouterLink>
    </section>

    <section class="card">
      <h2>Longest logged run</h2>
      <p v-if="longest">{{ formatKm(longest.actualMetres) }} km on {{ formatUkDate(longest.date) }} in {{ formatDuration(longest.elapsedSeconds) }}.</p>
      <p v-else>No long run is logged yet. The recent-history figure in settings is not a completed workout.</p>
    </section>

    <section class="card stack">
      <h2>Race results</h2>
      <p class="fine">Chip time and GPS time are stored separately. A GPS split is not an official result.</p>
      <table class="result-table">
        <thead>
          <tr><th>Race</th><th>Chip</th><th>GPS</th><th>Note</th></tr>
        </thead>
        <tbody>
          <tr v-for="result in planner.data.raceResults" :key="result.id">
            <td data-label="Race">{{ result.name }} · {{ formatUkDate(result.date) }}</td>
            <td data-label="Chip">{{ result.chipSeconds == null ? '—' : formatDuration(result.chipSeconds) }}</td>
            <td data-label="GPS">{{ result.gpsSeconds == null ? '—' : formatDuration(result.gpsSeconds) }}</td>
            <td data-label="Note">{{ result.notes }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="card stack">
      <p class="fine">{{ HR_CAVEAT }}</p>
    </section>

    <section class="card stack">
      <h2>Quality reps</h2>
      <p v-if="quality.length === 0" class="fine">Rep splits show up here when you log them. Downhill starts and road crossings belong in the rep note.</p>
      <article v-for="log in quality" :key="log.id">
        <h3>{{ formatUkDate(log.date) }}</h3>
        <p v-for="(rep, index) in log.reps" :key="index" class="fine">
          {{ index + 1 }}. {{ formatKm(rep.metres, 2) }} km in {{ formatDuration(rep.seconds) }}
          <template v-if="paceSecondsPerKm(rep.seconds, rep.metres) != null"> · <PaceText :seconds="paceSecondsPerKm(rep.seconds, rep.metres)" /></template>
          <template v-if="rep.notes"> · {{ rep.notes }}</template>
        </p>
      </article>
    </section>

    <section class="card stack">
      <h2>Cross-training</h2>
      <p v-if="planner.data.crossTraining.length === 0" class="fine">None logged. These kilometres are never added to running.</p>
      <p v-for="item in planner.data.crossTraining" :key="item.id">
        {{ formatUkDate(item.date) }} · {{ item.kind }} · {{ item.durationMinutes }} min · {{ item.intensity }}
        <template v-if="item.distanceMetres"> · {{ formatKm(item.distanceMetres) }} km not running</template>
      </p>
    </section>
  </div>
</template>
