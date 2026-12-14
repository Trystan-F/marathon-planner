<script setup lang="ts">
import { computed, reactive, ref } from 'vue';
import { RouterLink } from 'vue-router';
import PaceText from '../components/PaceText.vue';
import { addDays, isValidDate, weekdayIndex } from '../domain/dates';
import { formatKm, formatUkDate, formatUkShort, parseKm, weekdayShort } from '../domain/format';
import type { AddedRunType } from '../domain/sessionEdit';
import { primaryPace } from '../domain/workout';
import { sportLoads } from '../domain/sportLoad';
import { uid } from '../domain/ids';
import { PHASE_LABEL, RUN_LABEL, sessionStatusLabel } from '../domain/labels';
import { activeWeekStart, moveWarnings, sessionsInWeek, summariseWeek, weekTarget } from '../domain/schedule';
import { usePlanner } from '../stores/planner';
import type { LocalDate, PlannedSession } from '../domain/types';

const planner = usePlanner();
const mode = ref<'week' | 'block'>('week');
const sheet = ref<'closed' | 'block' | 'cross' | 'run' | 'distance'>('closed');
const cursor = ref(activeWeekStart(planner.today, planner.data.weeks));
const dragging = ref<string | null>(null);
const pending = ref<{ session: PlannedSession; date: LocalDate; warnings: string[] } | null>(null);
const blockError = ref('');
const crossError = ref('');
const fourthMessage = ref('');
const distanceTarget = ref<PlannedSession | null>(null);
const distanceKm = ref('');
const distanceError = ref('');
const runWarnings = ref<string[]>([]);
const runError = ref('');
const runForm = reactive({
  date: planner.today,
  type: 'easy' as AddedRunType,
  distance: '8',
  notes: '',
});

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

function done(session: PlannedSession): boolean {
  return session.status === 'completed' || session.status === 'partial';
}

function toggleDone(session: PlannedSession, checked: boolean): void {
  planner.setDone(session.id, checked);
}

function addEasy(date: LocalDate): void {
  fourthMessage.value = planner.addFourth(date) ?? 'Added an optional easy run. It is not expected.';
}

function openDistance(session: PlannedSession): void {
  distanceTarget.value = session;
  distanceKm.value = session.plannedMetres != null ? String(session.plannedMetres / 1000) : '';
  distanceError.value = '';
  sheet.value = 'distance';
}

function saveDistance(): void {
  if (!distanceTarget.value) return;
  const metres = parseKm(distanceKm.value);
  if (metres == null || metres <= 0) {
    distanceError.value = 'Enter the distance in kilometres.';
    return;
  }
  const error = planner.setSessionDistance(distanceTarget.value.id, metres);
  if (error) {
    distanceError.value = error;
    return;
  }
  sheet.value = 'closed';
}

function openRun(date: LocalDate): void {
  runForm.date = date;
  runForm.type = 'easy';
  runForm.distance = '8';
  runForm.notes = '';
  runWarnings.value = [];
  runError.value = '';
  sheet.value = 'run';
}

function saveRun(anyway: boolean): void {
  runError.value = '';
  if (!isValidDate(runForm.date)) {
    runError.value = 'Use a real date.';
    return;
  }
  const metres = parseKm(runForm.distance);
  if (metres == null || metres <= 0) {
    runError.value = 'Enter the distance in kilometres.';
    return;
  }
  const result = planner.addPlannedRun({ date: runForm.date, type: runForm.type, metres, notes: runForm.notes }, anyway);
  if (!result.ok) {
    runWarnings.value = result.warnings ?? [];
    runError.value = result.warnings ? '' : result.reason;
    return;
  }
  sheet.value = 'closed';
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
    <header class="session-top">
      <div>
        <p class="kicker">Plan</p>
        <h1>{{ mode === 'week' ? 'This week' : 'Full block' }}</h1>
        <p class="fine type-key"><span class="run-easy">Easy</span><span class="run-long">Long</span><span class="run-threshold">Tempo</span><span class="run-intervals">Intervals</span><span class="run-race">Race</span><span class="run-rest">Rest</span></p>
        <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'review' }">Weekly review</RouterLink>
      </div>
      <button type="button" class="btn btn-primary" @click="sheet = 'block'">Add</button>
    </header>
    <div class="segment" role="group" aria-label="Calendar range">
      <button type="button" :aria-pressed="mode === 'week'" @click="mode = 'week'">This week</button>
      <button type="button" :aria-pressed="mode === 'block'" @click="mode = 'block'">Full block</button>
    </div>

    <template v-if="mode === 'week'">
      <div class="cluster">
        <button type="button" class="btn btn-secondary" @click="shift(-1)">Previous</button>
        <button type="button" class="btn btn-secondary" @click="cursor = activeWeekStart(planner.today, planner.data.weeks)">This week</button>
        <button type="button" class="btn btn-secondary" @click="shift(1)">Next</button>
        <button type="button" class="btn btn-secondary" @click="openRun(cursor)">Add run</button>
      </div>
      <section class="card stack">
        <div class="session-top">
          <strong>Week of {{ formatUkDate(cursor) }}</strong>
          <span v-if="week" class="pill pill-phase">{{ PHASE_LABEL[week.phase] }}</span>
        </div>
        <div class="slim" role="img" :aria-label="`${formatKm(summary.actualRunningMetres)} of ${formatKm(summary.plannedMetres)} km`">
          <span :style="{ width: `${Math.min(100, (summary.actualRunningMetres / Math.max(summary.plannedMetres, 1)) * 100)}%` }" />
        </div>
        <p class="fine">{{ formatKm(summary.actualRunningMetres) }} / {{ formatKm(summary.plannedMetres) }} km · {{ summary.completedRunCount }}/{{ summary.targetRuns }} runs</p>
      </section>
      <div class="week-sheet" :class="{ 'drop-target': dragging }">
        <section
          v-for="date in days"
          :key="date"
          class="day-block"
          @dragover.prevent
          @drop.prevent="onDrop(date)"
        >
          <div class="day-label">
            <strong>{{ weekdayShort(date) }} {{ formatUkShort(date) }}</strong>
            <span v-if="date === planner.today" class="fine">Today</span>
          </div>
          <p v-for="item in commitmentsFor(date)" :key="item.id" class="commit-line">{{ item.label }}</p>
          <p v-for="item in sportLoads(planner.data.activities, date)" :key="item.id" class="commit-line">{{ item.name }}<template v-if="item.strain != null"> · strain {{ item.strain }}</template><template v-if="item.hard"> · hard</template></p>
          <div
            v-for="session in sessionsFor(date)"
            :key="session.id"
            class="run-row"
            draggable="true"
            @dragstart="onDragStart($event, session.id)"
          >
            <label class="tick">
              <input
                type="checkbox"
                :checked="done(session)"
                :disabled="session.status === 'cancelled'"
                :aria-label="`Mark ${RUN_LABEL[session.type]} on ${formatUkDate(session.date)} done`"
                @change="toggleDone(session, ($event.target as HTMLInputElement).checked)"
              />
            </label>
            <RouterLink :to="{ name: 'session', params: { id: session.id } }">
              <span>
                <strong :class="`run-${session.type}`">{{ RUN_LABEL[session.type] }}</strong>
                <small v-if="session.priority === 'optional'"> · optional</small>
                <small v-else-if="session.status === 'skipped'"> · {{ sessionStatusLabel(session.status, session.skipReason) }}</small>
              </span>
              <PaceText v-if="primaryPace(session.steps)" :fast="primaryPace(session.steps)?.fastSecPerKm" :slow="primaryPace(session.steps)?.slowSecPerKm" />
            </RouterLink>
            <button type="button" class="btn btn-tertiary" @click="openDistance(session)">{{ session.plannedMetres != null ? formatKm(session.plannedMetres) + ' km' : 'Distance' }}</button>
          </div>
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
          <RouterLink :class="`run-${session.type}`" :to="{ name: 'session', params: { id: session.id } }">{{ weekdayShort(session.date) }} {{ RUN_LABEL[session.type] }}</RouterLink>
          <PaceText v-if="primaryPace(session.steps)" :fast="primaryPace(session.steps)?.fastSecPerKm" :slow="primaryPace(session.steps)?.slowSecPerKm" />
          · {{ sessionStatusLabel(session.status, session.skipReason) }}
        </p>
      </article>
    </template>

    <div v-if="sheet === 'block' || sheet === 'cross'" class="modal-back" @click.self="sheet = 'closed'">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="add-title">
        <div class="segment" role="group" aria-label="What to add">
          <button type="button" :aria-pressed="sheet === 'block'" @click="sheet = 'block'">Time off</button>
          <button type="button" :aria-pressed="sheet === 'cross'" @click="sheet = 'cross'">Cross-training</button>
        </div>
        <template v-if="sheet === 'block'">
          <h2 id="add-title">Holiday, travel or ski</h2>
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
          <button type="button" class="btn btn-primary" @click="addBlock">Save block</button>
          <p v-if="blockError" class="error" role="alert">{{ blockError }}</p>
          <p v-for="item in planner.data.overrides" :key="item.id" class="fine">
            {{ item.kind }} {{ formatUkDate(item.start) }}–{{ formatUkDate(item.end) }}
            <button type="button" class="btn btn-secondary" @click="planner.removeOverride(item.id)">Remove</button>
          </p>
        </template>
        <template v-else>
          <h2 id="add-title">Cross-training</h2>
          <p class="fine">Not counted as running.</p>
          <div class="grid-2">
            <label class="field"><span>Date</span><input v-model="crossForm.date" type="date" /></label>
            <label class="field"><span>Minutes</span><input v-model="crossForm.duration" inputmode="numeric" /></label>
          </div>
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
          <label class="field"><span>Distance km, optional</span><input v-model="crossForm.distance" inputmode="decimal" /></label>
          <button type="button" class="btn btn-primary" @click="addCross">Save</button>
          <p v-if="crossError" class="error" role="alert">{{ crossError }}</p>
        </template>
        <button v-if="planner.data.profile.allowFourthRun" type="button" class="btn btn-secondary" @click="addEasy(planner.today)">Add easy run today</button>
        <p v-if="fourthMessage" class="fine">{{ fourthMessage }}</p>
        <button type="button" class="btn btn-secondary" @click="sheet = 'closed'">Close</button>
      </div>
    </div>

    <div v-if="sheet === 'distance'" class="modal-back" @click.self="sheet = 'closed'">
      <form class="modal stack" role="dialog" aria-modal="true" aria-labelledby="distance-title" @submit.prevent="saveDistance">
        <h2 id="distance-title">Edit distance</h2>
        <p class="fine">Work steps stay as they are. Warm-up and cool-down, or the easy running, change so the total matches. A logged run is not changed, and Garmin is not updated until you send again.</p>
        <label class="field"><span>Distance (km)</span><input v-model="distanceKm" inputmode="decimal" /></label>
        <p v-if="distanceError" class="error" role="alert">{{ distanceError }}</p>
        <div class="cluster">
          <button type="submit" class="btn btn-primary">Save distance</button>
          <button type="button" class="btn btn-secondary" @click="sheet = 'closed'">Close</button>
        </div>
      </form>
    </div>

    <div v-if="sheet === 'run'" class="modal-back" @click.self="sheet = 'closed'">
      <form class="modal stack" role="dialog" aria-modal="true" aria-labelledby="run-title" @submit.prevent="saveRun(false)">
        <h2 id="run-title">Add a run</h2>
        <p class="fine">This is a normal planned run. It can be moved, skipped, logged and sent to Garmin. It does not add missed distance onto another day.</p>
        <label class="field"><span>Date</span><input v-model="runForm.date" type="date" /></label>
        <label class="field">
          <span>Type</span>
          <select v-model="runForm.type">
            <option value="easy">Easy</option>
            <option value="long">Long</option>
            <option value="steady">Steady</option>
            <option value="threshold">Threshold</option>
          </select>
        </label>
        <label class="field"><span>Distance (km)</span><input v-model="runForm.distance" inputmode="decimal" /></label>
        <label class="field"><span>Notes, optional</span><input v-model="runForm.notes" /></label>
        <ul v-if="runWarnings.length">
          <li v-for="warning in runWarnings" :key="warning">{{ warning }}</li>
        </ul>
        <p v-if="runError" class="error" role="alert">{{ runError }}</p>
        <div class="cluster">
          <button v-if="runWarnings.length" type="button" class="btn btn-primary" @click="saveRun(true)">Add anyway</button>
          <button v-else type="submit" class="btn btn-primary">Add run</button>
          <button type="button" class="btn btn-secondary" @click="sheet = 'closed'">Close</button>
        </div>
      </form>
    </div>

    <div v-if="pending" class="modal-back" @click.self="pending = null">
      <div class="modal" role="dialog" aria-modal="true" aria-labelledby="move-title">
        <h2 id="move-title">Move this run?</h2>
        <ul>
          <li v-for="warning in pending.warnings" :key="warning">{{ warning }}</li>
        </ul>
        <div class="cluster">
          <button type="button" class="btn btn-primary" @click="confirmMove">Move anyway</button>
          <button type="button" class="btn btn-secondary" @click="pending = null">Keep the day</button>
        </div>
      </div>
    </div>
  </div>
</template>
