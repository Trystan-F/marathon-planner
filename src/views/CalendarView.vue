<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { addDays, isValidDate, weekdayIndex } from '../domain/dates';
import { formatKm, formatUkDate, weekdayShort } from '../domain/format';
import { uid } from '../domain/ids';
import { PHASE_LABEL, RUN_LABEL, sessionStatusLabel } from '../domain/labels';
import { activeWeekStart, moveWarnings, sessionsInWeek, summariseWeek, weekTarget } from '../domain/schedule';
import { usePlanner } from '../stores/planner';
import type { LocalDate, PlannedSession } from '../domain/types';

const planner = usePlanner();
const mode = ref<'week' | 'block'>('week');
const cursor = ref(activeWeekStart(planner.today, planner.data.weeks));
const dragging = ref<string | null>(null);
const pending = ref<{ session: PlannedSession; date: LocalDate; warnings: string[] } | null>(null);
const blockError = ref('');
const crossError = ref('');
const fourthMessage = ref('');

const blockForm = reactive({ start: planner.today, end: planner.today, kind: 'travel' as 'holiday' | 'travel' | 'ski' | 'unavailable', notes: '' });
const crossForm = reactive({
  date: planner.today,
  kind: 'hike' as 'tennis' | 'padel' | 'gym' | 'hike' | 'ski' | 'other',
  duration: '60',
  intensity: 'moderate' as 'easy' | 'moderate' | 'hard',
  lowerBody: true,
  distance: '',
  notes: '',
});

const week = computed(() => planner.data.weeks.find((item) => item.weekStart === cursor.value));
const days = computed(() => Array.from({ length: 7 }, (_, index) => addDays(cursor.value, index)));
const summary = computed(() => {
  const current = week.value;
  return summariseWeek(
    cursor.value,
    planner.data.sessions,
    planner.data.logs,
    planner.data.crossTraining,
    weekTarget(current, planner.data.profile.preferredRunsPerWeek),
  );
});

function shift(step: number): void {
  cursor.value = addDays(cursor.value, step * 7);
}

function sessionsFor(date: LocalDate): PlannedSession[] {
  return planner.data.sessions.filter((session) => session.date === date);
}

function commitmentsFor(date: LocalDate) {
  const weekday = weekdayIndex(date);
  return planner.data.commitments.filter((item) => item.date === date || (item.date == null && item.weekday === weekday));
}

function onDragStart(event: DragEvent, sessionId: string): void {
  dragging.value = sessionId;
  event.dataTransfer?.setData('text/plain', sessionId);
}

function onDrop(date: LocalDate): void {
  const sessionId = dragging.value;
  dragging.value = null;
  if (!sessionId) return;
  const session = planner.data.sessions.find((item) => item.id === sessionId);
  if (!session) return;
  const warnings = moveWarnings({
    session,
    newDate: date,
    sessions: planner.data.sessions,
    commitments: planner.data.commitments,
    overrides: planner.data.overrides,
  });
  if (warnings.length > 0) pending.value = { session, date, warnings };
  else planner.moveSession(sessionId, date);
}

function confirmMove(): void {
  if (!pending.value) return;
  planner.moveSession(pending.value.session.id, pending.value.date);
  pending.value = null;
}

function addBlock(): void {
  blockError.value = '';
  if (!isValidDate(blockForm.start) || !isValidDate(blockForm.end) || blockForm.end < blockForm.start) {
    blockError.value = 'Use a start date and an end date on or after it.';
    return;
  }
  planner.addOverride({
    id: uid('block'),
    start: blockForm.start,
    end: blockForm.end,
    kind: blockForm.kind,
    notes: blockForm.notes.trim(),
  });
  blockForm.notes = '';
}

function addCross(): void {
  crossError.value = '';
  const duration = Number(crossForm.duration);
  if (!isValidDate(crossForm.date) || !Number.isFinite(duration) || duration <= 0) {
    crossError.value = 'Cross-training needs a date and a duration in minutes.';
    return;
  }
  const distance = crossForm.distance.trim() ? Number(crossForm.distance) : undefined;
  if (distance !== undefined && (!Number.isFinite(distance) || distance < 0)) {
    crossError.value = 'Distance, if you enter one, is in kilometres and is not counted as running.';
    return;
  }
  planner.addCross({
    id: uid('cross'),
    date: crossForm.date,
    kind: crossForm.kind,
    durationMinutes: duration,
    intensity: crossForm.intensity,
    lowerBody: crossForm.lowerBody,
    ...(distance !== undefined ? { distanceMetres: Math.round(distance * 1000) } : {}),
    notes: crossForm.notes.trim(),
  });
}

function addEasy(date: LocalDate): void {
  fourthMessage.value = planner.addFourth(date) ?? 'Added an optional easy run. It is not expected.';
}

const blockWeeks = computed(() =>
  planner.data.weeks.map((item) => ({
    week: item,
    summary: summariseWeek(item.weekStart, planner.data.sessions, planner.data.logs, planner.data.crossTraining, weekTarget(item, planner.data.profile.preferredRunsPerWeek)),
    sessions: sessionsInWeek(planner.data.sessions, item.weekStart),
  })),
);
const maxPlanned = computed(() => Math.max(1, ...blockWeeks.value.map((item) => item.summary.plannedMetres)));
</script>

<template>
  <div class="stack">
    <header>
      <p class="kicker">Calendar</p>
      <h1>The block</h1>
      <p class="lede">Core sessions are solid. Optional runs are dashed. Skipped optional runs are not marked as failures.</p>
    </header>
    <div class="segment" role="group" aria-label="Calendar range">
      <button type="button" :aria-pressed="mode === 'week'" @click="mode = 'week'">This week</button>
      <button type="button" :aria-pressed="mode === 'block'" @click="mode = 'block'">Full block</button>
    </div>

    <template v-if="mode === 'week'">
      <div class="cluster">
        <button type="button" class="btn btn-ghost" @click="shift(-1)">Previous</button>
        <button type="button" class="btn btn-ghost" @click="cursor = activeWeekStart(planner.today, planner.data.weeks)">This week</button>
        <button type="button" class="btn btn-ghost" @click="shift(1)">Next</button>
      </div>
      <section class="card">
        <div class="session-top">
          <h2>Week of {{ formatUkDate(cursor) }}</h2>
          <span v-if="week" class="pill pill-phase">{{ PHASE_LABEL[week.phase] }}</span>
        </div>
        <p>{{ formatKm(summary.actualRunningMetres) }} km run · {{ formatKm(summary.plannedMetres) }} km planned · {{ formatKm(summary.crossTrainingMetres) }} km cross-training</p>
        <p v-if="week?.notes" class="fine">{{ week.notes }}</p>
      </section>
      <div class="day-list">
        <section
          v-for="date in days"
          :key="date"
          class="day"
          :class="{ 'drop-target': dragging }"
          @dragover.prevent
          @drop.prevent="onDrop(date)"
        >
          <header>
            <h3>{{ weekdayShort(date) }} {{ formatUkDate(date) }}</h3>
            <span v-if="date === planner.today" class="pill">Today</span>
          </header>
          <p v-for="item in commitmentsFor(date)" :key="item.id" class="fine">{{ item.label }} · {{ item.intensity }}</p>
          <article
            v-for="session in sessionsFor(date)"
            :key="session.id"
            class="card session"
            :class="{ optional: session.priority === 'optional' }"
            draggable="true"
            @dragstart="onDragStart($event, session.id)"
          >
            <div class="session-top">
              <RouterLink :to="{ name: 'session', params: { id: session.id } }"><strong>{{ RUN_LABEL[session.type] }}</strong></RouterLink>
              <span class="pill" :class="session.priority === 'optional' ? 'pill-optional' : 'pill-core'">{{ sessionStatusLabel(session.status, session.skipReason) }}</span>
            </div>
            <p class="fine">{{ session.plannedMetres != null ? formatKm(session.plannedMetres) + ' km' : 'Open distance' }} · {{ session.priority }}</p>
          </article>
          <button v-if="planner.data.profile.allowFourthRun" type="button" class="btn btn-ghost" @click="addEasy(date)">Add optional easy run</button>
        </section>
      </div>
      <p v-if="fourthMessage" class="fine" role="status">{{ fourthMessage }}</p>
    </template>

    <template v-else>
      <article v-for="item in blockWeeks" :key="item.week.id" class="card week-block">
        <div class="session-top">
          <h2>{{ formatUkDate(item.week.weekStart) }}</h2>
          <span class="pill pill-phase">{{ PHASE_LABEL[item.week.phase] }}</span>
        </div>
        <div class="bar" :aria-hidden="true">
          <span class="planned" :style="{ width: `${(item.summary.plannedMetres / maxPlanned) * 100}%` }" />
        </div>
        <p class="fine">{{ formatKm(item.summary.plannedMetres) }} km planned · {{ formatKm(item.summary.actualRunningMetres) }} km run · {{ item.summary.completedRunCount }}/{{ item.summary.targetRuns }} runs</p>
        <p v-for="session in item.sessions" :key="session.id" class="fine">
          <RouterLink :to="{ name: 'session', params: { id: session.id } }">{{ weekdayShort(session.date) }} {{ RUN_LABEL[session.type] }}</RouterLink>
          · {{ sessionStatusLabel(session.status, session.skipReason) }}
        </p>
      </article>
    </template>

    <section class="card stack">
      <h2>Mark a holiday, trip or ski block</h2>
      <p class="fine">Dates are yours to enter. The planner will not invent them, and it will not schedule catch-up runs afterwards.</p>
      <div class="grid-2">
        <label class="field"><span>Start</span><input v-model="blockForm.start" type="date" /></label>
        <label class="field"><span>End</span><input v-model="blockForm.end" type="date" /></label>
      </div>
      <label class="field">
        <span>Kind</span>
        <select v-model="blockForm.kind">
          <option value="holiday">Holiday</option>
          <option value="travel">Travel</option>
          <option value="ski">Ski</option>
          <option value="unavailable">Unavailable</option>
        </select>
      </label>
      <label class="field"><span>Notes</span><input v-model="blockForm.notes" /></label>
      <button type="button" class="btn btn-primary" @click="addBlock">Add block</button>
      <p v-if="blockError" class="error" role="alert">{{ blockError }}</p>
      <ul>
        <li v-for="item in planner.data.overrides" :key="item.id">
          {{ item.kind }} {{ formatUkDate(item.start) }}–{{ formatUkDate(item.end) }}
          <button type="button" class="btn btn-ghost" @click="planner.removeOverride(item.id)">Remove</button>
        </li>
      </ul>
    </section>

    <section class="card stack">
      <h2>Log cross-training</h2>
      <p class="fine">Hiking and skiing distance stays out of running mileage.</p>
      <div class="grid-2">
        <label class="field"><span>Date</span><input v-model="crossForm.date" type="date" /></label>
        <label class="field"><span>Minutes</span><input v-model="crossForm.duration" inputmode="numeric" /></label>
        <label class="field">
          <span>Kind</span>
          <select v-model="crossForm.kind">
            <option value="tennis">Tennis</option>
            <option value="padel">Padel</option>
            <option value="gym">Gym</option>
            <option value="hike">Hike</option>
            <option value="ski">Ski</option>
            <option value="other">Other</option>
          </select>
        </label>
        <label class="field">
          <span>Intensity</span>
          <select v-model="crossForm.intensity">
            <option value="easy">Easy</option>
            <option value="moderate">Moderate</option>
            <option value="hard">Hard</option>
          </select>
        </label>
      </div>
      <label class="check"><input v-model="crossForm.lowerBody" type="checkbox" /><span>Lower body was involved</span></label>
      <label class="field"><span>Distance (km, optional, not running)</span><input v-model="crossForm.distance" inputmode="decimal" /></label>
      <label class="field"><span>Notes</span><input v-model="crossForm.notes" /></label>
      <button type="button" class="btn btn-ghost" @click="addCross">Save cross-training</button>
      <p v-if="crossError" class="error" role="alert">{{ crossError }}</p>
    </section>

    <div v-if="pending" class="modal-back" @click.self="pending = null">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="move-title">
        <h2 id="move-title">Move this run?</h2>
        <ul>
          <li v-for="warning in pending.warnings" :key="warning">{{ warning }}</li>
        </ul>
        <div class="cluster">
          <button type="button" class="btn btn-primary" @click="confirmMove">Move anyway</button>
          <button type="button" class="btn btn-ghost" @click="pending = null">Keep the day</button>
        </div>
      </div>
    </div>
  </div>
</template>
