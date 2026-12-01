<script setup lang="ts">
import { computed } from 'vue';
import MileageChart from '../components/MileageChart.vue';
import { toEngineInput } from '../domain/adapt';
import { formatDuration, formatKm, formatPace, formatUkDate } from '../domain/format';
import { HR_CAVEAT, PHASE_LABEL } from '../domain/labels';
import { paceSecondsPerKm } from '../domain/pace';
import { comparableEasyRuns } from '../domain/readiness';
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

const easy = computed(() => comparableEasyRuns(toEngineInput(planner.data, planner.today), HR_CAVEAT));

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
      <p>{{ planner.readiness.detail }}</p>
    </header>

    <section class="card stack">
      <h2>Missing evidence</h2>
      <ul v-if="planner.readiness.missing.length">
        <li v-for="item in planner.readiness.missing" :key="item">{{ item }}</li>
      </ul>
      <p v-else class="fine">The main fields the readiness note looks at are filled in.</p>
    </section>

    <section class="card stack">
      <h2>Planned and actual running</h2>
      <div class="legend">
        <span><i class="swatch planned" /> Planned</span>
        <span><i class="swatch actual" /> Run</span>
      </div>
      <MileageChart v-if="planner.data.logs.length || planner.data.sessions.length" :weeks="weeks" />
      <p v-if="planner.data.logs.length === 0" class="fine">No runs logged yet. The bars will show actual mileage after the first log. Hiking stays off this chart.</p>
      <article v-for="week in weeks" :key="week.id" class="fine">
        <strong>{{ week.label }}</strong> · {{ PHASE_LABEL[week.phase] }} · planned {{ formatKm(week.planned) }} km · run {{ formatKm(week.actual) }} km · cross {{ formatKm(week.cross) }} km · {{ week.runs }}/{{ week.target }} runs
      </article>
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
      <h2>Easy pace and heart rate</h2>
      <p class="hr-caveat">{{ HR_CAVEAT }}</p>
      <p v-if="easy.length === 0" class="fine">No easy or long run with a duration yet.</p>
      <article v-for="run in easy" :key="run.date + run.paceLabel">
        <p>{{ formatUkDate(run.date) }} · {{ run.paceLabel }} · HR {{ run.averageHR ?? 'not recorded' }} · RPE {{ run.rpe ?? 'not recorded' }}</p>
      </article>
    </section>

    <section class="card stack">
      <h2>Quality reps</h2>
      <p v-if="quality.length === 0" class="fine">Rep splits show up here when you log them. Downhill starts and road crossings belong in the rep note.</p>
      <article v-for="log in quality" :key="log.id">
        <h3>{{ formatUkDate(log.date) }}</h3>
        <p v-for="(rep, index) in log.reps" :key="index" class="fine">
          {{ index + 1 }}. {{ formatKm(rep.metres, 2) }} km in {{ formatDuration(rep.seconds) }}
          <template v-if="paceSecondsPerKm(rep.seconds, rep.metres)"> · {{ formatPace(paceSecondsPerKm(rep.seconds, rep.metres) ?? 0) }}/km</template>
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
