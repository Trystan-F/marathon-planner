<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink } from 'vue-router';
import ProposalCard from '../components/ProposalCard.vue';
import { daysBetween } from '../domain/dates';
import { estimatedSessionSeconds } from '../domain/completion';
import { formatDuration, formatKm, formatPace, formatUkShort, weekdayShort } from '../domain/format';
import { RUN_LABEL } from '../domain/labels';
import { paceSecondsPerKm } from '../domain/pace';
import { runsOn } from '../domain/imports/match';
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
          <strong>{{ RUN_LABEL[upcoming.type] }}</strong>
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
      <article class="card tile">
        <p class="kicker">Race</p>
        <p class="stat-sm">{{ days >= 0 ? days : 0 }}</p>
        <p class="fine">days · {{ goalPace }}</p>
      </article>
      <article v-if="summary" class="card tile">
        <p class="kicker">This week</p>
        <p class="stat-sm">{{ formatKm(summary.actualRunningMetres) }}<span class="fine"> / {{ formatKm(summary.plannedMetres) }} km</span></p>
        <p class="fine">{{ summary.completedRunCount }}/{{ summary.targetRuns }} runs</p>
      </article>
      <article class="card tile">
        <p class="kicker">Goal</p>
        <p class="stat-sm">{{ formatDuration(planner.data.race.primaryGoalSeconds) }}</p>
        <p class="fine">{{ planner.data.race.name }}</p>
      </article>
    </section>

    <RouterLink class="btn btn-ghost" :to="{ name: 'calendar' }">Open the week</RouterLink>
  </div>
</template>
