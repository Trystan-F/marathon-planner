<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { RouterLink } from 'vue-router';
import TrendChart from '../components/TrendChart.vue';
import PaceText from '../components/PaceText.vue';
import { fitnessSeries } from '../domain/fitness';
import { formatDuration, formatKm, formatPaceWithSpeed, formatUkDate, formatUkShort } from '../domain/format';
import { bestMarathonEstimate, effortsFrom, estimateCaveat, goalPaceLabel, latestVo2Estimate, predictionTrend } from '../domain/predict';
import {
  aligned,
  collectRuns,
  loadSeries,
  paceTrends,
  recoverySeries,
  seriesByDate,
  sleepSeries,
  strainSeries,
  summaryTiles,
  weeklyDistance,
  type ChartPoint,
  type RangeId,
} from '../domain/imports/stats';
import { RUN_LABEL } from '../domain/labels';
import { usePlanner } from '../stores/planner';

const planner = usePlanner();
const route = useRoute();
const range = ref<RangeId>('12w');
let pullStart = 0;
const notice = ref('');
const busy = ref(false);

const samples = computed(() =>
  collectRuns(
    planner.data.activities,
    planner.data.logs,
    planner.today,
    range.value,
    planner.data.profile.pacePresets.easy.pace.fastSecPerKm,
  ),
);
const tiles = computed(() => summaryTiles(samples.value, planner.today));
const weekly = computed(() => weeklyDistance(samples.value, planner.data.sessions, planner.today, range.value));
const paces = computed(() => paceTrends(samples.value));
const paceChart = computed(() => aligned(paces.value.easy, paces.value.tempo));
const heart = computed(() => seriesByDate(samples.value.filter((sample) => sample.averageHr != null), (sample) => sample.averageHr ?? null));
const efficiency = computed(() =>
  seriesByDate(
    samples.value.filter((sample) => sample.averageHr != null && sample.averageHr > 0),
    (sample) => Math.round((sample.paceSecPerKm / (sample.averageHr ?? 1)) * 100) / 100,
    2,
  ),
);
const longs = computed(() => samples.value.filter((sample) => sample.effort === 'long' || sample.metres >= 12_000));
const recovery = computed(() => recoverySeries(planner.data.activities, planner.today, range.value));
const sleep = computed(() => sleepSeries(planner.data.activities, planner.today, range.value));
const strain = computed(() => strainSeries(planner.data.activities, planner.today, range.value));
const load = computed(() => loadSeries(planner.data.activities, planner.today, range.value));
const fitness = computed(() => {
  const start = planner.data.weeks[0]?.weekStart ?? planner.today;
  const end = planner.today < start ? start : planner.today;
  return fitnessSeries(planner.data.activities, start, end);
});
const fitnessHasLoad = computed(() => fitness.value.some((point) => point.garminLoad > 0));
const strainOnly = computed(() => fitness.value.filter((point) => point.whoopStrain != null));
const taperNote = computed(() => {
  const taper = planner.data.weeks.filter((week) => week.phase === 'taper' || week.phase === 'race');
  const starts = taper[0] ? formatUkDate(taper[0].weekStart) : 'the last two weeks';
  return `Taper is marked from ${starts}. Race day is ${formatUkDate(planner.data.race.date)}. Form is fitness minus fatigue. A higher form number means the recent week has been lighter than the longer average. It is not a medical score.`;
});
const raceEfforts = computed(() => effortsFrom(planner.data.logs, planner.data.activities, planner.today));
const raceEstimate = computed(() => bestMarathonEstimate(raceEfforts.value));
const vo2Estimate = computed(() => latestVo2Estimate(planner.data.activities, planner.today));
const goalPaceText = computed(() => goalPaceLabel(planner.data.race.primaryGoalSeconds, planner.data.race.distanceMetres));
const predictPoints = computed(() =>
  predictionTrend(
    raceEfforts.value,
    planner.data.weeks.filter((week) => week.weekStart <= planner.today).map((week) => week.weekStart),
  ),
);

const loadNote = computed(() => {
  const hasLoad = load.value.points.some((point) => (point.values[0] ?? 0) > 0);
  if (load.value.label === 'Training load') {
    return hasLoad
      ? 'Each bar sums Garmin Training Load for that Monday-start week. The Today ring is the last 7 days. WHOOP strain is not added here.'
      : 'No Garmin Training Load in this range yet. The Today ring uses the last 7 days and leaves WHOOP strain out.';
  }
  if (load.value.label === 'Aerobic training effect') {
    return 'Garmin Training Load is missing in this range, so these bars are aerobic training effect instead.';
  }
  return 'Garmin Training Load is missing in this range, so these bars sum workout strain. WHOOP day strain stays on its own chart.';
});
const listed = computed(() =>
  [...planner.data.activities].filter((activity) => samples.value.some((sample) => sample.date >= activity.date) || activity.date <= planner.today).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 40),
);

watch(
  () => route.query.focus,
  async (focus) => {
    if (typeof focus !== 'string') return;
    await nextTick();
    document.getElementById(focus)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  { immediate: true },
);

function formatPredictMinutes(minutes: number): string {
  return formatDuration(minutes * 60);
}

function filled(points: ChartPoint[], index = 0): boolean {
  return points.some((point) => point.values[index] != null);
}

function onTouchStart(event: TouchEvent): void {
  pullStart = window.scrollY < 8 ? (event.touches[0]?.clientY ?? 0) : 0;
}

function onTouchEnd(event: TouchEvent): void {
  const end = event.changedTouches[0]?.clientY ?? 0;
  if (pullStart > 0 && end - pullStart > 72) void planner.syncConnections(true);
  pullStart = 0;
}

async function onFiles(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const chosen = [...(input.files ?? [])];
  if (chosen.length === 0) return;
  busy.value = true;
  try {
    const files = await Promise.all(
      chosen.map(async (file) => (/\.fit$/i.test(file.name) ? { name: file.name, bytes: await file.arrayBuffer() } : { name: file.name, text: await file.text() })),
    );
    const result = await planner.importActivityFiles(files);
    const parts = [`Added ${result.added}`, `updated ${result.updated}`, `already stored ${result.skipped}`];
    notice.value = [...parts, ...result.warnings].join('. ');
  } finally {
    busy.value = false;
    input.value = '';
  }
}
</script>

<template>
  <div class="stack" @touchstart.passive="onTouchStart" @touchend.passive="onTouchEnd">
    <header>
      <p class="kicker">Stats</p>
      <h1>Your data, on this phone</h1>
      <p class="lede">Files stay on this phone. Garmin runs and WHOOP recovery sync through your worker.</p>
      <button v-if="planner.data.sync.workerUrl" type="button" class="btn btn-primary" :disabled="planner.syncing" @click="planner.syncConnections(true)">{{ planner.syncing ? 'Syncing…' : 'Sync now' }}</button>
      <p v-if="planner.syncMessage" class="fine" role="status">{{ planner.syncMessage }}</p>
    </header>

    <section class="card stack">
      <h2>Import</h2>
      <p class="fine">Garmin activities CSV, Garmin .fit files, or WHOOP physiological_cycles, sleeps and workouts CSVs. Import the same file again and duplicates are skipped.</p>
      <label class="btn btn-primary file-btn">
        {{ busy ? 'Reading…' : 'Choose files' }}
        <input type="file" accept=".csv,.fit,text/csv" multiple :disabled="busy" @change="onFiles" />
      </label>
      <p v-if="notice" class="fine" role="status">{{ notice }}</p>
    </section>

    <section v-if="planner.activityMatches.length" class="card stack">
      <h2>Match a run to the plan</h2>
      <p class="fine">Same-day runs are offered first. A run on another day can be attached to a nearby missed or planned session. Nothing is attached until you confirm. The session stays on its date, and the missed distance is not added to another day.</p>
      <article v-for="match in planner.activityMatches" :key="match.activity.id + match.session.id" class="match">
        <p>
          <strong>{{ formatUkDate(match.activity.date) }}</strong>
          {{ match.activity.name }} · {{ formatKm(match.activity.distanceMetres ?? 0) }} km
          <template v-if="match.activity.avgPaceSecPerKm"> · <PaceText :seconds="match.activity.avgPaceSecPerKm" /></template>
        </p>
        <p v-if="match.dayGap === 0" class="fine">Plan: {{ RUN_LABEL[match.session.type] }} on the same day<template v-if="match.plannedMetres"> · {{ formatKm(match.plannedMetres) }} km planned</template></p>
        <p v-else class="fine">
          Plan: {{ RUN_LABEL[match.session.type] }} on {{ formatUkDate(match.session.date) }}, {{ Math.abs(match.dayGap) }} day{{ Math.abs(match.dayGap) === 1 ? '' : 's' }} {{ match.dayGap > 0 ? 'before' : 'after' }} this run<template v-if="match.plannedMetres"> · {{ formatKm(match.plannedMetres) }} km planned</template>.
          Confirming attaches this run to that session. It does not move the session.
        </p>
        <div class="cluster">
          <button type="button" class="btn btn-primary" @click="planner.confirmActivityMatch(match.activity.id, match.session.id)">Use this run</button>
          <button type="button" class="btn btn-secondary" @click="planner.dismissActivityMatch(match.activity.id, match.session.id)">Not this session</button>
        </div>
      </article>
    </section>

    <div class="segment" role="group" aria-label="Date range">
      <button type="button" :aria-pressed="range === '4w'" @click="range = '4w'">4 weeks</button>
      <button type="button" :aria-pressed="range === '12w'" @click="range = '12w'">12 weeks</button>
      <button type="button" :aria-pressed="range === 'all'" @click="range = 'all'">All</button>
    </div>

    <section class="tiles">
      <article v-for="tile in tiles" :key="tile.label" class="card tile">
        <p class="kicker">{{ tile.label }}</p>
        <p class="stat-sm">{{ tile.value }}</p>
        <p v-if="tile.speed" class="pace-kmh">{{ tile.speed }}</p>
        <p class="fine">{{ tile.hint }}</p>
      </article>
    </section>

    <section id="week" class="card stack">
      <h2>Weekly distance</h2>
      <TrendChart v-if="filled(weekly)" :labels="weekly.map((point) => point.label)" :series="[{ label: 'Plan', values: weekly.map((point) => point.values[0] ?? null), kind: 'bar', colour: '#ffb020' }, { label: 'Run', values: weekly.map((point) => point.values[1] ?? null), kind: 'bar', colour: '#4db2ff' }]" unit="km" />
      <p v-else class="fine">No running in this range yet.</p>
    </section>

    <section class="card stack">
      <h2>Long runs</h2>
      <TrendChart v-if="longs.length" :labels="longs.map((sample) => formatUkShort(sample.date))" :series="[{ label: 'Distance', values: longs.map((sample) => Math.round(sample.metres / 100) / 10), colour: '#ff9a6b' }]" unit="km" />
      <p v-else class="fine">No run of 12 km or more in this range.</p>
    </section>

    <section class="card stack">
      <h2>Easy and tempo pace</h2>
      <p class="fine">Lower on the chart is faster. Tempo is a named quality session, or quicker than your easy pace.</p>
      <TrendChart v-if="filled(paceChart)" :labels="paceChart.map((point) => point.label)" :series="[{ label: 'Easy', values: paceChart.map((point) => point.values[0] ?? null), colour: '#5eead4' }, { label: 'Tempo', values: paceChart.map((point) => point.values[1] ?? null), colour: '#8aa4ff' }]" invert :format-value="formatPaceWithSpeed" />
      <p v-else class="fine">Pace shows up once a run has distance and time.</p>
    </section>

    <section class="card stack">
      <h2>Heart rate</h2>
      <TrendChart v-if="filled(heart)" :labels="heart.map((point) => point.label)" :series="[{ label: 'Average HR', values: heart.map((point) => point.values[0] ?? null), colour: '#5ee7e0' }]" unit="bpm" />
      <p v-else class="fine">No heart rate in this range.</p>
    </section>

    <section class="card stack">
      <h2>Pace at heart rate</h2>
      <p class="fine">Seconds per kilometre for each heartbeat. Lower means quicker at the same heart rate. It is not a fitness test.</p>
      <TrendChart v-if="filled(efficiency)" :labels="efficiency.map((point) => point.label)" :series="[{ label: 'sec/km per bpm', values: efficiency.map((point) => point.values[0] ?? null), colour: '#8aa4ff' }]" invert />
      <p v-else class="fine">Needs both pace and average heart rate.</p>
    </section>

    <section id="recovery" class="card stack">
      <h2>HRV, resting HR, recovery</h2>
      <TrendChart v-if="filled(recovery) || filled(recovery, 1) || filled(recovery, 2)" :labels="recovery.map((point) => point.label)" :series="[{ label: 'HRV', values: recovery.map((point) => point.values[0] ?? null), colour: '#5ee7e0' }, { label: 'Resting HR', values: recovery.map((point) => point.values[1] ?? null), colour: '#7af0ea' }, { label: 'Recovery %', values: recovery.map((point) => point.values[2] ?? null), colour: '#3ddc84' }]" />
      <p v-else class="fine">Import WHOOP physiological_cycles.csv to see these.</p>
    </section>

    <section class="card stack">
      <h2>Sleep</h2>
      <TrendChart v-if="filled(sleep)" :labels="sleep.map((point) => point.label)" :series="[{ label: 'Hours asleep', values: sleep.map((point) => point.values[0] ?? null), colour: '#c4a1ff' }, { label: 'Performance %', values: sleep.map((point) => point.values[1] ?? null), colour: '#e4d4ff' }]" />
      <p v-else class="fine">Import sleeps.csv, or a cycles file that includes sleep.</p>
    </section>

    <section class="card stack">
      <h2>Strain and recovery</h2>
      <TrendChart v-if="filled(strain) || filled(strain, 1)" :labels="strain.map((point) => point.label)" :series="[{ label: 'Strain', values: strain.map((point) => point.values[0] ?? null), colour: '#4db2ff' }, { label: 'Recovery %', values: strain.map((point) => point.values[1] ?? null), colour: '#3ddc84' }]" />
      <p v-else class="fine">Day strain and recovery come from the WHOOP cycles file.</p>
    </section>

    <section id="load" class="card stack">
      <h2>{{ load.label }}</h2>
      <TrendChart v-if="filled(load.points)" :labels="load.points.map((point) => point.label)" :series="[{ label: load.label, values: load.points.map((point) => point.values[0] ?? null), kind: 'bar', colour: '#4db2ff' }]" />
      <p class="fine">{{ loadNote }}</p>
    </section>

    <section id="fitness" class="card stack">
      <h2>Fitness and fatigue</h2>
      <p class="fine">{{ taperNote }}</p>
      <p class="fine">Fitness uses Garmin Training Load only, averaged over 42 days. Fatigue uses the same load over 7 days. WHOOP strain is a different scale and stays off this average.</p>
      <TrendChart
        v-if="fitnessHasLoad"
        :labels="fitness.map((point) => formatUkShort(point.date))"
        :series="[
          { label: 'Fitness', values: fitness.map((point) => point.fitness), colour: '#ffb020' },
          { label: 'Fatigue', values: fitness.map((point) => point.fatigue), colour: '#4db2ff' },
          { label: 'Form', values: fitness.map((point) => point.form), colour: '#3ddc84' },
        ]"
      />
      <p v-else class="fine">Garmin Training Load will draw this once a run has been synced or imported.</p>
      <p v-if="strainOnly.length" class="fine">{{ strainOnly.length }} day{{ strainOnly.length === 1 ? '' : 's' }} had WHOOP strain and no Garmin load. Those days are not added into fitness.</p>
    </section>

    <section id="predict" class="card stack">
      <h2>Race estimate</h2>
      <p v-if="raceEstimate">Riegel from {{ raceEstimate.effort.label }} on {{ formatUkDate(raceEstimate.effort.date) }}: {{ formatDuration(raceEstimate.seconds) }}.</p>
      <p v-else>No recent run between 5 km and 32 km is close enough to estimate from.</p>
      <p v-if="vo2Estimate">Garmin VO2 max {{ vo2Estimate.vo2 }} on {{ formatUkDate(vo2Estimate.date) }} reads as about {{ formatDuration(vo2Estimate.seconds) }} on a coarse table. That is the watch's estimate, not a lab test.</p>
      <p class="fine">Goal pace {{ goalPaceText }}.</p>
      <p class="fine">{{ estimateCaveat(goalPaceText) }}</p>
      <TrendChart
        v-if="predictPoints.some((point) => point.seconds != null)"
        :labels="predictPoints.map((point) => formatUkShort(point.label))"
        :series="[{ label: 'Riegel', values: predictPoints.map((point) => (point.seconds == null ? null : Math.round(point.seconds / 60))), colour: '#f08cff' }]"
        :format-value="formatPredictMinutes"
      />
    </section>

    <section class="card stack">
      <h2>Activities</h2>
      <p v-if="listed.length === 0" class="fine">Nothing imported yet. Logged runs still count in the tiles above.</p>
      <RouterLink v-for="activity in listed" :key="activity.id" class="run-row" :to="{ name: 'activity', params: { id: activity.id } }">
        <span>
          <strong>{{ activity.name }}</strong>
          <small> · {{ formatUkDate(activity.date) }}</small>
          <small v-if="activity.source === 'whoop' && activity.kind === 'run'"> · WHOOP</small>
        </span>
        <span class="metric">{{ activity.distanceMetres != null ? formatKm(activity.distanceMetres) + ' km' : activity.kind }}</span>
      </RouterLink>
    </section>
  </div>
</template>
