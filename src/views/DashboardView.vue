<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import ProposalCard from '../components/ProposalCard.vue';
import WorkoutPreview from '../components/WorkoutPreview.vue';
import { daysBetween } from '../domain/dates';
import { countdownLabel, formatDuration, formatKm, formatPace, formatUkDate, weekdayShort } from '../domain/format';
import { NOT_A_DEVICE, PHASE_LABEL, PRIORITY_LABEL, RUN_LABEL, SYMPTOM_LABEL, sessionStatusLabel } from '../domain/labels';
import { paceSecondsPerKm } from '../domain/pace';
import { activeWeekStart, modeChangeSummary, nextSession, summariseWeek, weekTarget } from '../domain/schedule';
import { uid } from '../domain/ids';
import { usePlanner } from '../stores/planner';
import type { Symptom } from '../domain/types';
import { SYMPTOMS } from '../domain/types';

const planner = usePlanner();
const savedCheckIn = ref(false);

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
const paces = computed(() => {
  const race = planner.data.race;
  const rows: { label: string; time: number; pace: string; precise: string }[] = [
    { label: 'Primary', time: race.primaryGoalSeconds, pace: '', precise: '' },
    { label: 'Secondary', time: race.secondaryGoalSeconds, pace: '', precise: '' },
    { label: 'Fallback', time: race.fallbackGoalSeconds, pace: '', precise: '' },
  ];
  return rows.map((row) => {
    const pace = paceSecondsPerKm(row.time, race.distanceMetres);
    return {
      ...row,
      pace: pace == null ? '—' : `${formatPace(pace)}/km`,
      precise: pace == null ? '' : formatPace(pace, 1),
    };
  });
});

const otherMode = computed(() => (activeWeek.value?.mode === 2 ? 3 : 2));
const preview = computed(() => activeWeek.value ? modeChangeSummary(planner.data.sessions, activeWeek.value.id, otherMode.value as 2 | 3) : []);

const commitments = computed(() => {
  const current = activeWeek.value;
  if (!current) return [];
  return planner.data.commitments.filter((item) => item.weekday != null || (item.date != null && item.date >= current.weekStart));
});

const checkIn = reactive({
  feel: 'ok' as 'fresh' | 'ok' | 'tired' | 'unwell',
  sleep: 'ok' as 'poor' | 'ok' | 'good',
  symptoms: [] as Symptom[],
});

function toggleSymptom(symptom: Symptom): void {
  checkIn.symptoms = checkIn.symptoms.includes(symptom)
    ? checkIn.symptoms.filter((item) => item !== symptom)
    : [...checkIn.symptoms, symptom];
}

function setFeel(feel: 'fresh' | 'ok' | 'tired' | 'unwell'): void {
  checkIn.feel = feel;
}

function setSleep(sleep: 'poor' | 'ok' | 'good'): void {
  checkIn.sleep = sleep;
}

function saveCheckIn(): void {
  planner.addCheckIn({
    id: uid('check'),
    date: planner.today,
    sleep: checkIn.sleep,
    soreness: null,
    feel: checkIn.feel,
    symptoms: [...checkIn.symptoms],
    symptomStatus: checkIn.symptoms.length ? 'current' : 'none',
    notes: '',
  });
  savedCheckIn.value = true;
}

</script>

<template>
  <div class="stack">
    <section class="card-dark">
      <p class="kicker">{{ planner.data.race.name }}</p>
      <p class="stat">{{ days >= 0 ? days : 0 }}</p>
      <p>{{ countdownLabel(days) }} · {{ formatUkDate(planner.data.race.date) }}</p>
      <p class="fine">{{ NOT_A_DEVICE }}</p>
    </section>

    <section class="grid-3">
      <article v-for="goal in paces" :key="goal.label" class="card">
        <p class="kicker">{{ goal.label }}</p>
        <p class="stat-sm">{{ formatDuration(goal.time) }}</p>
        <p class="fine">{{ goal.pace }}<template v-if="goal.label === 'Primary'"> · {{ goal.precise }}/km over {{ (planner.data.race.distanceMetres / 1000).toFixed(3) }} km</template></p>
      </article>
    </section>

    <section v-if="planner.flags" class="banner banner-stop" role="alert">
      <strong>{{ planner.flags.level === 'emergency' ? 'Stop' : 'Get medical advice' }}</strong>
      <p>{{ planner.flags.message }}</p>
    </section>

    <section v-else-if="planner.data.profile.guidance !== 'cleared'" class="banner banner-warn">
      <strong>Guidance is {{ planner.data.profile.guidance }}.</strong>
      <p>Hard sessions and mileage jumps stay suggestions until you record a clearance in settings. You can still log what you ran.</p>
    </section>

    <ProposalCard
      v-for="proposal in planner.proposals"
      :key="proposal.id"
      :proposal="proposal"
      @apply="planner.apply(proposal)"
      @dismiss="planner.dismiss(proposal.id)"
    />

    <section v-if="upcoming" class="card stack">
      <p class="kicker">Next session</p>
      <div class="session-top">
        <h1>{{ weekdayShort(upcoming.date) }} {{ formatUkDate(upcoming.date) }}</h1>
        <span class="pill" :class="upcoming.priority === 'optional' ? 'pill-optional' : 'pill-core'">{{ PRIORITY_LABEL[upcoming.priority] }}</span>
      </div>
      <p><strong>{{ RUN_LABEL[upcoming.type] }}</strong> · {{ upcoming.plannedMetres != null ? formatKm(upcoming.plannedMetres) + ' km' : 'Distance open' }}</p>
      <p>{{ upcoming.purpose }}</p>
      <WorkoutPreview :session="upcoming" />
      <div class="cluster">
        <RouterLink class="btn btn-primary" :to="{ name: 'session', params: { id: upcoming.id } }">Open session</RouterLink>
        <RouterLink class="btn btn-ghost" :to="{ name: 'log-session', params: { sessionId: upcoming.id } }">Log it</RouterLink>
      </div>
    </section>
    <section v-else class="card">
      <h1>Nothing scheduled ahead</h1>
      <p>Log a run you did anyway, or look back at the block.</p>
      <RouterLink class="btn btn-primary" :to="{ name: 'log' }">Log a run</RouterLink>
    </section>

    <section v-if="activeWeek && summary" class="card stack">
      <div class="session-top">
        <h2>Week of {{ formatUkDate(activeWeek.weekStart) }}</h2>
        <span class="pill pill-phase">{{ PHASE_LABEL[activeWeek.phase] }}</span>
      </div>
      <p class="stat-sm">{{ summary.completedRunCount }}/{{ summary.targetRuns }}</p>
      <p class="fine">Runs logged against this week’s target. Minimum {{ summary.minimumRuns }}. Optional runs that you skip are not failures.</p>
      <p>{{ formatKm(summary.actualRunningMetres) }} km logged · {{ formatKm(summary.plannedMetres) }} km planned</p>
      <div class="segment" role="group" aria-label="Runs this week">
        <button type="button" :aria-pressed="activeWeek.mode === 2" @click="planner.setMode(activeWeek.id, 2)">2 runs</button>
        <button type="button" :aria-pressed="activeWeek.mode === 3" @click="planner.setMode(activeWeek.id, 3)">3 runs</button>
      </div>
      <div>
        <p class="fine">Switching to {{ otherMode }} runs would:</p>
        <ul>
          <li v-for="line in preview" :key="line">{{ line }}</li>
        </ul>
      </div>
      <ul class="fine">
        <li v-for="item in planner.data.sessions.filter((session) => session.weekId === activeWeek?.id)" :key="item.id">
          {{ weekdayShort(item.date) }} {{ RUN_LABEL[item.type] }} · {{ sessionStatusLabel(item.status, item.skipReason) }}
          <template v-if="item.priority === 'optional'"> · optional</template>
        </li>
      </ul>
    </section>

    <section class="card stack">
      <h2>This week’s commitments</h2>
      <ul>
        <li v-for="item in commitments" :key="item.id">
          {{ item.weekday != null ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'][item.weekday] : item.date }}
          · {{ item.label }} · {{ item.intensity }}
        </li>
      </ul>
      <p v-if="commitments.length === 0" class="fine">No commitments saved.</p>
    </section>

    <section class="card stack">
      <h2>How is today?</h2>
      <div class="segment" role="group" aria-label="Feel">
        <button v-for="feel in (['fresh', 'ok', 'tired', 'unwell'] as const)" :key="feel" type="button" :aria-pressed="checkIn.feel === feel" @click="setFeel(feel)">{{ feel }}</button>
      </div>
      <div class="segment" role="group" aria-label="Sleep">
        <button v-for="sleep in (['poor', 'ok', 'good'] as const)" :key="sleep" type="button" :aria-pressed="checkIn.sleep === sleep" @click="setSleep(sleep)">Sleep {{ sleep }}</button>
      </div>
      <label v-for="symptom in SYMPTOMS" :key="symptom" class="check">
        <input type="checkbox" :checked="checkIn.symptoms.includes(symptom)" @change="toggleSymptom(symptom)" />
        <span>{{ SYMPTOM_LABEL[symptom] }}</span>
      </label>
      <button type="button" class="btn btn-ghost" @click="saveCheckIn">Save check-in</button>
      <p v-if="savedCheckIn" class="fine" role="status">Saved. If you reported a red-flag symptom, read the notice above before you train.</p>
    </section>
  </div>
</template>
