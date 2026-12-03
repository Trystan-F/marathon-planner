<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import ProposalCard from '../components/ProposalCard.vue';
import ScoreRing from '../components/ScoreRing.vue';
import { daysBetween, weekdayIndex } from '../domain/dates';
import { estimatedSessionSeconds } from '../domain/completion';
import PaceText from '../components/PaceText.vue';
import { formatDuration, formatKm, formatUkDate, formatUkShort, weekdayShort } from '../domain/format';
import { RUN_LABEL } from '../domain/labels';
import { paceSecondsPerKm } from '../domain/pace';
import { runsOn } from '../domain/imports/match';
import { latestWhoopRecovery } from '../domain/imports/stats';
import { recoverySignal } from '../domain/recoverySignal';
import { shoeWarning, shoeStatuses } from '../domain/shoes';
import { sportLoads } from '../domain/sportLoad';
import { formatLoad, LOAD_LIGHT_BELOW, LOAD_STEADY_MAX, loadBandCopy, SEVEN_DAY_LOAD_SCALE, sevenDayTrainingLoad } from '../domain/imports/trainingLoad';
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
const goalPaceSeconds = computed(() => paceSecondsPerKm(planner.data.race.primaryGoalSeconds, planner.data.race.distanceMetres));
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

const sevenDay = computed(() => sevenDayTrainingLoad(planner.data.activities, planner.today));
const loadOpen = ref(false);

function onEscape(event: KeyboardEvent): void {
  if (event.key === 'Escape') loadOpen.value = false;
}

watch(loadOpen, (open) => {
  if (open) window.addEventListener('keydown', onEscape);
  else window.removeEventListener('keydown', onEscape);
});

onUnmounted(() => window.removeEventListener('keydown', onEscape));

const signal = computed(() => recoverySignal(planner.data.activities, planner.today));
const todaySport = computed(() => sportLoads(planner.data.activities, planner.today));
const weekEnd = computed(() => weekdayIndex(planner.today) === 6);
const shoesNote = computed(() => shoeWarning(shoeStatuses(planner.data.shoes, planner.data.activities, planner.data.logs)));
const recoveryProposal = computed(() => planner.proposals.some((item) => item.rule === 'recovery'));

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

    <section v-if="shoesNote" class="banner banner-warn" role="status"><p>{{ shoesNote }}</p></section>
    <section v-if="todaySport.length" class="card stack">
      <p class="kicker">Other sport</p>
      <p v-for="item in todaySport" :key="item.id">{{ item.name }}<template v-if="item.strain != null"> · strain {{ item.strain }}</template><template v-if="item.hard"> · hard day for the next run</template></p>
    </section>

    <section v-if="signal && !recoveryProposal" class="card stack">
      <p class="kicker">Recovery</p>
      <p>{{ signal.reason }}</p>
      <p class="fine">No quality or long run today or tomorrow, so nothing on the plan is changed.</p>
    </section>

    <section class="scores" aria-label="Scores">
      <RouterLink class="score-link" :to="{ name: 'stats', query: { focus: 'recovery' } }" :aria-label="recovery == null ? 'WHOOP recovery not synced yet' : `WHOOP recovery ${Math.round(recovery)} percent`">
        <ScoreRing label="Recovery" :value="recovery == null ? '—' : `${Math.round(recovery)}%`" :percent="recovery" :tone="recoveryTone(recovery)" />
      </RouterLink>
      <RouterLink class="score-link" :to="{ name: 'stats', query: { focus: 'week' } }" :aria-label="weekPercent == null ? 'Week progress unavailable' : `This week ${weekPercent} percent of planned distance`">
        <ScoreRing label="Week" :value="weekPercent == null ? '—' : `${weekPercent}%`" :percent="weekPercent" tone="week" />
      </RouterLink>
      <button type="button" class="score-link" :aria-label="sevenDay.total == null ? '7-day load unavailable. Open the explanation.' : `7-day load ${formatLoad(sevenDay.total)}. Open the explanation.`" @click="loadOpen = true">
        <ScoreRing label="7-day load" :value="sevenDay.total == null ? '—' : formatLoad(sevenDay.total)" :percent="sevenDay.percent" tone="strain" />
      </button>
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
        <p class="stat-sm glow" :class="recovery == null ? '' : recoveryTone(recovery) === 'green' ? 'tone-good' : recoveryTone(recovery) === 'yellow' ? 'tone-warn' : 'tone-bad'">{{ recovery == null ? '—' : `${Math.round(recovery)}%` }}</p>
        <p class="fine">{{ recovery == null ? 'Sync WHOOP to score it' : recoveryTone(recovery) === 'green' ? 'High band' : recoveryTone(recovery) === 'yellow' ? 'Middle band' : 'Low band' }}</p>
      </RouterLink>
      <RouterLink class="card trend" :to="{ name: 'stats', query: { focus: 'week' } }">
        <p class="kicker">This week</p>
        <p class="stat-sm glow tone-week">{{ summary ? formatKm(summary.actualRunningMetres) : '—' }} <span v-if="summary" class="stat-unit">km</span></p>
        <p class="fine">{{ summary ? `of ${formatKm(summary.plannedMetres)} km planned` : 'No week open' }}</p>
      </RouterLink>
      <button type="button" class="card trend" @click="loadOpen = true">
        <p class="kicker">7-day load</p>
        <p class="stat-sm glow tone-strain">{{ sevenDay.total == null ? '—' : formatLoad(sevenDay.total) }}</p>
        <p class="fine">{{ loadBandCopy(sevenDay.band) }}</p>
      </button>
      <RouterLink class="card trend" :to="{ name: 'progress' }">
        <p class="kicker">Race</p>
        <p class="stat-sm glow tone-race">
          <template v-if="days > 0">{{ days }} <span class="stat-unit">days</span></template>
          <template v-else-if="days === 0">Today</template>
          <template v-else>Passed</template>
        </p>
        <p class="fine">{{ formatUkDate(planner.data.race.date) }} · goal <PaceText :seconds="goalPaceSeconds" /></p>
      </RouterLink>
    </section>

    <RouterLink v-if="weekEnd" class="btn btn-secondary" :to="{ name: 'review' }">Weekly review</RouterLink>
    <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'calendar' }">Open the week</RouterLink>

    <div v-if="loadOpen" class="modal-back" @click.self="loadOpen = false">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="load-title">
        <p class="kicker">Garmin</p>
        <h2 id="load-title">7-day load</h2>
        <p class="stat glow tone-strain">{{ sevenDay.total == null ? '—' : formatLoad(sevenDay.total) }}</p>
        <p>{{ loadBandCopy(sevenDay.band) }}.</p>
        <p>
          This adds Garmin’s Training Load on each activity from {{ formatUkDate(sevenDay.from) }} to {{ formatUkDate(sevenDay.to) }}.
          Garmin estimates that number from EPOC for the activity. WHOOP strain is not included, and a day with no Garmin activity adds nothing.
        </p>
        <ul v-if="sevenDay.activities.length" class="load-list">
          <li v-for="activity in sevenDay.activities" :key="activity.id">
            <span>{{ formatUkShort(activity.date) }} · {{ activity.name }}</span>
            <strong>{{ formatLoad(activity.trainingLoad) }}</strong>
          </li>
        </ul>
        <p v-else class="fine">Nothing to add yet. Sync Garmin or import an activity export that includes Training Load.</p>
        <p class="fine">
          Reading guide for this block, while long runs are still building on two or three runs a week.
          It is not a medical limit, and it is not Garmin’s personal optimal range.
          Under {{ LOAD_LIGHT_BELOW }} is light, {{ LOAD_LIGHT_BELOW }}–{{ LOAD_STEADY_MAX }} is steady, and over {{ LOAD_STEADY_MAX }} is heavier than a usual week here.
          The ring fills from 0 to {{ SEVEN_DAY_LOAD_SCALE }}. Above that it stays full and the number is still the real sum.
        </p>
        <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'stats', query: { focus: 'load' } }" @click="loadOpen = false">Weekly chart</RouterLink>
        <button type="button" class="btn btn-secondary btn-full" @click="loadOpen = false">Close</button>
      </div>
    </div>
  </div>
</template>
