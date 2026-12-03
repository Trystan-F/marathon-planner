<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import ProposalCard from '../components/ProposalCard.vue';
import ScoreRing from '../components/ScoreRing.vue';
import { addDays, daysBetween } from '../domain/dates';
import { estimatedSessionSeconds } from '../domain/completion';
import { formatDuration, formatKm, formatPace, formatUkShort, weekdayShort } from '../domain/format';
import { RUN_LABEL } from '../domain/labels';
import { paceSecondsPerKm } from '../domain/pace';
import { runsOn } from '../domain/imports/match';
import { latestWhoopRecovery } from '../domain/imports/stats';
import { activeWeekStart, nextSession, summariseWeek, weekTarget } from '../domain/schedule';
import { usePlanner } from '../stores/planner';

const planner = usePlanner();

const activeWeek = computed(() => {
  const start = activeWeekStart(planner.today, planner.data.weeks);
  return planner.data.weeks.find((item) => item.weekStart === start);
});

const summary = computed(() => {
  const current = activeWeek.value;
  if (!current) return null;
  return summariseWeek(
    current.weekStart,
    planner.data.sessions,
    planner.data.logs,
    planner.data.crossTraining,
    weekTarget(current, planner.data.profile.preferredRunsPerWeek),
    planner.data.profile.minimumRunsPerWeek,
  );
});

const upcoming = computed(() => nextSession(planner.data.sessions, planner.today));
const days = computed(() => daysBetween(planner.today, planner.data.race.date));
const goalPace = computed(() => {
  const pace = paceSecondsPerKm(planner.data.race.primaryGoalSeconds, planner.data.race.distanceMetres);
  return pace == null ? '—' : `${formatPace(pace)}/km`;
});
const recovery = computed(() => latestWhoopRecovery(planner.data.activities));

function recoveryTone(value: number | null): 'green' | 'yellow' | 'red' | 'muted' {
  if (value == null) return 'muted';
  if (value >= 67) return 'green';
  if (value >= 34) return 'yellow';
  return 'red';
}

const weekPercent = computed(() => {
  const current = summary.value;
  if (!current || current.plannedMetres <= 0) return null;
  return Math.round(Math.min(100, (current.actualRunningMetres / current.plannedMetres) * 100));
});

const weekLoad = computed(() => {
  const start = activeWeek.value?.weekStart;
  if (!start) return null;
  const end = addDays(start, 6);
  const total = planner.data.activities
    .filter((item) => item.date >= start && item.date <= end)
    .reduce((sum, item) => sum + (item.trainingLoad ?? item.strain ?? 0), 0);
  return total > 0 ? Math.round(total) : null;
});

const waiting = computed(() => {
  const session = upcoming.value;
  if (!session) return [];
  return runsOn(planner.data.activities, session.date);
});
</script>

<template>
  <div class="stack">
    <section v-if="planner.flags" class="banner banner-stop" role="alert">
      <strong>{{ planner.flags.level === 'emergency' ? 'Stop' : 'Get medical advice' }}</strong>
      <p>{{ planner.flags.message }}</p>
    </section>
    <section v-else-if="planner.data.profile.guidance !== 'cleared'" class="banner banner-warn">
      <p>Guidance is {{ planner.data.profile.guidance }}. Hard sessions stay suggestions until you record a clearance.</p>
    </section>

    <ProposalCard
      v-for="proposal in planner.proposals"
      :key="proposal.id"
      :proposal="proposal"
      @apply="planner.apply(proposal)"
      @dismiss="planner.dismiss(proposal.id)"
    />

    <section class="scores" aria-label="Scores">
      <RouterLink class="score-link" :to="{ name: 'stats', query: { focus: 'recovery' } }" :aria-label="recovery == null ? 'WHOOP recovery not synced yet' : `WHOOP recovery ${Math.round(recovery)} percent`">
        <ScoreRing label="Recovery" :value="recovery == null ? '—' : String(Math.round(recovery))" :percent="recovery" :tone="recoveryTone(recovery)" />
      </RouterLink>
      <RouterLink class="score-link" :to="{ name: 'stats', query: { focus: 'week' } }" :aria-label="weekPercent == null ? 'Week progress unavailable' : `Week ${weekPercent} percent of plan`">
        <ScoreRing label="Week" :value="weekPercent == null ? '—' : `${weekPercent}`" :percent="weekPercent" tone="week" />
      </RouterLink>
      <RouterLink class="score-link" :to="{ name: 'stats', query: { focus: 'load' } }" :aria-label="weekLoad == null ? 'Training load not imported' : `Training load ${weekLoad}`">
        <ScoreRing label="Load" :value="weekLoad == null ? '—' : String(weekLoad)" :percent="weekLoad == null ? null : Math.min(100, weekLoad)" tone="strain" />
      </RouterLink>
    </section>

    <section v-if="upcoming" class="card stack">
      <p class="kicker">Next run</p>
      <div class="run-row">
        <label class="tick">
          <input
            type="checkbox"
            :checked="upcoming.status === 'completed' || upcoming.status === 'partial'"
            :aria-label="`Mark ${RUN_LABEL[upcoming.type]} done`"
            @change="planner.setDone(upcoming.id, ($event.target as HTMLInputElement).checked)"
          />
        </label>
        <RouterLink :to="{ name: 'session', params: { id: upcoming.id } }">
          <strong :class="`run-${upcoming.type}`">{{ RUN_LABEL[upcoming.type] }}</strong>
          <small> · {{ weekdayShort(upcoming.date) }} {{ formatUkShort(upcoming.date) }}</small>
        </RouterLink>
        <span class="metric">{{ upcoming.plannedMetres != null ? formatKm(upcoming.plannedMetres) + ' km' : '—' }}</span>
      </div>
      <p class="fine clamp">About {{ formatDuration(estimatedSessionSeconds(upcoming)) }} · {{ upcoming.purpose }}</p>
      <p v-if="waiting.length" class="fine">
        A {{ waiting[0]?.source }} file for this day is in
        <RouterLink :to="{ name: 'stats' }">Stats</RouterLink>.
      </p>
    </section>
    <section v-else class="card stack">
      <h1>Nothing scheduled ahead</h1>
      <RouterLink class="btn btn-primary" :to="{ name: 'log' }">Log a run</RouterLink>
    </section>

    <section class="tiles">
      <RouterLink class="card trend" :to="{ name: 'stats', query: { focus: 'recovery' } }">
        <p class="kicker">Recovery</p>
        <p class="stat-sm glow" :class="recovery == null ? '' : recoveryTone(recovery) === 'green' ? 'tone-good' : recoveryTone(recovery) === 'yellow' ? 'tone-warn' : 'tone-bad'">{{ recovery == null ? '—' : Math.round(recovery) }}</p>
        <p class="fine">{{ recovery == null ? 'Sync WHOOP to score it' : recoveryTone(recovery) === 'green' ? 'In a good band' : recoveryTone(recovery) === 'yellow' ? 'Middle band' : 'Low band' }}</p>
      </RouterLink>
      <RouterLink class="card trend" :to="{ name: 'stats', query: { focus: 'week' } }">
        <p class="kicker">Week</p>
        <p class="stat-sm glow tone-week">{{ summary ? formatKm(summary.actualRunningMetres) : '—' }}</p>
        <p class="fine">{{ summary ? `of ${formatKm(summary.plannedMetres)} km planned` : 'No week open' }}</p>
      </RouterLink>
      <RouterLink class="card trend" :to="{ name: 'stats', query: { focus: 'load' } }">
        <p class="kicker">Load</p>
        <p class="stat-sm glow tone-strain">{{ weekLoad ?? '—' }}</p>
        <p class="fine"><span class="tone-race glow">{{ days >= 0 ? days : 0 }} days</span> · {{ goalPace }}</p>
      </RouterLink>
    </section>

    <RouterLink class="btn btn-ghost" :to="{ name: 'calendar' }">Open the week</RouterLink>
  </div>
</template>
