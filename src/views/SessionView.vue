<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import { isValidDate } from '../domain/dates';
import { estimatedSessionSeconds } from '../domain/completion';
import { breakfastReminder, estimateFuel, fuelBand, waterReminder } from '../domain/fuel';
import PaceText from '../components/PaceText.vue';
import StepEditor from '../components/StepEditor.vue';
import { formatDuration, formatKm, formatUkDate, parseKm, weekdayLong } from '../domain/format';
import { RUN_LABEL, sessionStatusLabel } from '../domain/labels';
import { paceSecondsPerKm } from '../domain/pace';
import { moveWarnings } from '../domain/schedule';
import { distanceEditAllowed } from '../domain/sessionEdit';
import { fitFileName, sessionToFitFile } from '../domain/fitWorkout';
import { sessionToGarminWorkout } from '../domain/garminWorkout';
import { sendGarminWorkout, submitGarminCode } from '../domain/sync/client';
import { primaryPace, stepParts, workoutToPlainText } from '../domain/workout';
import { usePlanner } from '../stores/planner';
import type { WorkoutBlock, WorkoutStep } from '../domain/types';

const route = useRoute();
const planner = usePlanner();
const copyState = ref('');
const distanceOpen = ref(false);
const stepsOpen = ref(false);
const distanceKm = ref('');
const distanceError = ref('');
const garminStatus = ref<'' | 'sending' | 'done' | 'error' | 'mfa'>('');
const garminMessage = ref('');
const mfaCode = ref('');
const mfaMethod = ref('email');
const moveDate = ref('');
const warnings = ref<string[]>([]);
const notes = ref('');

const session = computed(() => planner.data.sessions.find((item) => item.id === route.params.id));
const logs = computed(() => planner.data.logs.filter((log) => log.sessionId === session.value?.id));
const done = computed(() => session.value?.status === 'completed' || session.value?.status === 'partial');
const detailLogId = computed(() => logs.value[0]?.id);
const pace = computed(() => (session.value ? primaryPace(session.value.steps) : null));
const durationLabel = computed(() => (session.value ? formatDuration(estimatedSessionSeconds(session.value)) : '—'));

watch(session, (value) => {
  notes.value = value?.notes ?? '';
  moveDate.value = value?.date ?? planner.today;
}, { immediate: true });

const band = computed(() => fuelBand(session.value?.plannedMetres ?? 0));
const gel = computed({
  get: () => planner.data.profile.gelCarbGrams ?? '',
  set: (value: string | number) => {
    const number = Number(value);
    planner.data.profile.gelCarbGrams = value === '' || !Number.isFinite(number) ? null : number;
  },
});
const carbTarget = ref<number | null>(null);
watch(band, (value) => {
  if (carbTarget.value == null) carbTarget.value = value.suggestedGramsPerHour;
}, { immediate: true });

const fuel = computed(() => {
  const current = session.value;
  if (!current?.plannedMetres) return null;
  const pace = 330;
  return estimateFuel({
    durationSeconds: null,
    distanceMetres: current.plannedMetres,
    carbGramsPerHour: carbTarget.value,
    gelCarbGrams: planner.data.profile.gelCarbGrams,
    otherCarbGrams: 0,
    paceSecPerKm: pace,
  });
});

function lead(step: WorkoutStep): string {
  return stepParts(step, false).lead;
}

function tail(step: WorkoutStep): string {
  return stepParts(step, false).tail;
}

function logPace(metres: number, seconds: number): number | null {
  return paceSecondsPerKm(seconds, metres);
}

function printPage(): void {
  window.print();
}

function downloadFit(): void {
  if (!session.value) return;
  const bytes = sessionToFitFile(session.value);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fitFileName(session.value);
  link.click();
  URL.revokeObjectURL(url);
}

async function sendGarmin(): Promise<void> {
  if (!session.value) return;
  const base = planner.data.sync.workerUrl.trim();
  const token = planner.data.sync.accessToken.trim();
  if (!base.startsWith('https://') || !token) {
    garminStatus.value = 'error';
    garminMessage.value = 'Add the worker URL and access token in Settings → Connections before sending.';
    return;
  }
  let workout;
  try {
    workout = sessionToGarminWorkout(session.value);
  } catch (error) {
    garminStatus.value = 'error';
    garminMessage.value = error instanceof Error ? error.message : 'This session could not be mapped.';
    return;
  }
  garminStatus.value = 'sending';
  garminMessage.value = '';
  try {
    const result = await sendGarminWorkout(base, token, workout, session.value.date);
    if (!result.body.ok && result.body.code === 'mfa_required') {
      garminStatus.value = 'mfa';
      mfaMethod.value = result.body.method || 'email';
      garminMessage.value = result.body.error;
      return;
    }
    if (!result.body.ok) {
      garminStatus.value = 'error';
      garminMessage.value = result.body.error;
      return;
    }
    planner.markGarminSent(session.value.id);
    garminStatus.value = 'done';
    garminMessage.value = `Sent. Workout ${result.body.workoutId} is on ${result.body.date} in Garmin Connect. Sync the watch, or use Send to device in Garmin Connect.`;
  } catch {
    garminStatus.value = 'error';
    garminMessage.value = 'The worker could not be reached. Check the URL in Settings → Connections.';
  }
}

async function submitMfa(): Promise<void> {
  const base = planner.data.sync.workerUrl.trim();
  const token = planner.data.sync.accessToken.trim();
  const code = mfaCode.value.trim();
  if (!code || !base.startsWith('https://') || !token) return;
  garminStatus.value = 'sending';
  try {
    await submitGarminCode(base, token, code);
  } catch (error) {
    garminStatus.value = 'mfa';
    garminMessage.value = error instanceof Error ? error.message : 'Garmin did not accept that verification code.';
    return;
  }
  mfaCode.value = '';
  await sendGarmin();
}

async function copyWorkout(): Promise<void> {
  if (!session.value) return;
  const text = workoutToPlainText(session.value);
  try {
    await navigator.clipboard.writeText(text);
    copyState.value = 'Copied. Paste it into Garmin Connect yourself.';
  } catch {
    copyState.value = text;
  }
}

function previewMove(): void {
  if (!session.value || !isValidDate(moveDate.value)) return;
  warnings.value = moveWarnings({
    session: session.value,
    newDate: moveDate.value,
    sessions: planner.data.sessions,
    commitments: planner.data.commitments,
    overrides: planner.data.overrides,
  });
  if (warnings.value.length === 0) planner.moveSession(session.value.id, moveDate.value);
}

function confirmMove(): void {
  if (!session.value || !isValidDate(moveDate.value)) return;
  planner.moveSession(session.value.id, moveDate.value);
  warnings.value = [];
}

function saveNotes(): void {
  if (!session.value) return;
  planner.updateNotes(session.value.id, notes.value);
}

function openSteps(): void {
  if (!session.value) return;
  const allowed = distanceEditAllowed(session.value, planner.today, planner.data.logs);
  if (!allowed.ok) {
    distanceError.value = allowed.reason;
    return;
  }
  distanceError.value = '';
  stepsOpen.value = true;
}

function saveSteps(steps: WorkoutBlock[]): void {
  if (!session.value) return;
  const error = planner.setSessionSteps(session.value.id, steps);
  if (error) {
    distanceError.value = error;
    return;
  }
  stepsOpen.value = false;
}

function openDistance(): void {
  if (!session.value) return;
  distanceKm.value = session.value.plannedMetres != null ? String(session.value.plannedMetres / 1000) : '';
  distanceError.value = '';
  distanceOpen.value = true;
}

function saveDistance(): void {
  if (!session.value) return;
  const metres = parseKm(distanceKm.value);
  if (metres == null || metres <= 0) {
    distanceError.value = 'Enter the distance in kilometres.';
    return;
  }
  const error = planner.setSessionDistance(session.value.id, metres);
  if (error) {
    distanceError.value = error;
    return;
  }
  distanceOpen.value = false;
}

function removeAdded(): void {
  if (!session.value) return;
  distanceError.value = planner.deleteAddedRun(session.value.id) ?? '';
}
</script>

<template>
  <article v-if="session" class="stack">
    <p class="kicker">{{ weekdayLong(session.date) }} {{ formatUkDate(session.date) }}</p>
    <div class="session-top">
      <h1 :class="`run-${session.type}`">{{ RUN_LABEL[session.type] }}</h1>
      <span class="pill" :class="session.priority === 'optional' ? 'pill-optional' : 'pill-core'">{{ session.priority === 'optional' ? 'Optional' : 'Core' }}</span>
    </div>
    <section class="card facts">
      <div><span>Distance</span><strong>{{ session.plannedMetres != null ? formatKm(session.plannedMetres) + ' km' : '—' }}</strong></div>
      <div><span>Pace</span><strong><PaceText v-if="pace" :fast="pace.fastSecPerKm" :slow="pace.slowSecPerKm" /><template v-else>—</template></strong></div>
      <div><span>Time</span><strong>{{ durationLabel }}</strong></div>
      <div><span>Status</span><strong>{{ sessionStatusLabel(session.status, session.skipReason) }}</strong></div>
    </section>
    <section class="card">
      <div v-for="block in session.steps" :key="block.id" class="step-group">
        <template v-if="block.kind === 'repeat'">
          <h3>Main set · {{ block.count }} ×</h3>
          <p v-for="step in block.steps" :key="step.id">
            {{ lead(step) }}
            <template v-if="step.pace"> · <PaceText :fast="step.pace.fastSecPerKm" :slow="step.pace.slowSecPerKm" /></template>
            <template v-if="tail(step)"> · {{ tail(step) }}</template>
            <template v-if="block.omitFinalRecovery && step.kind === 'recovery'"> · between reps</template>
          </p>
        </template>
        <template v-else>
          <h3>{{ block.kind === 'warm-up' ? 'Warm-up' : block.kind === 'cool-down' ? 'Cool-down' : 'Main set' }}</h3>
          <p>
            {{ lead(block) }}
            <template v-if="block.pace"> · <PaceText :fast="block.pace.fastSecPerKm" :slow="block.pace.slowSecPerKm" /></template>
            <template v-if="tail(block)"> · {{ tail(block) }}</template>
          </p>
        </template>
      </div>
    </section>
    <section class="card">
      <h2>Why this session</h2>
      <p>{{ session.purpose }}</p>
    </section>
    <div class="cluster actions no-print">
      <button type="button" class="btn btn-primary" @click="planner.setDone(session.id, !done)">{{ done ? 'Mark not done' : 'Mark done' }}</button>
      <button type="button" class="btn btn-secondary" :disabled="garminStatus === 'sending'" @click="sendGarmin">Send to Garmin</button>
      <RouterLink class="btn btn-secondary" :to="{ name: 'treadmill', params: { id: session.id } }">Treadmill</RouterLink>
      <details class="menu">
        <summary class="btn btn-secondary">More</summary>
        <div class="menu-panel">
          <button type="button" @click="copyWorkout">Copy steps</button>
          <button type="button" @click="downloadFit">Download .FIT</button>
          <button type="button" @click="printPage">Print</button>
          <RouterLink v-if="detailLogId" :to="{ name: 'log-edit', params: { logId: detailLogId } }">Add details</RouterLink>
          <RouterLink v-else :to="{ name: 'log-session', params: { sessionId: session.id } }">Add details</RouterLink>
        </div>
      </details>
    </div>
    <p v-if="garminMessage" class="banner" :class="garminStatus === 'error' ? 'banner-stop' : garminStatus === 'done' ? 'banner-info' : 'banner-warn'" role="status">{{ garminMessage }}</p>
    <form v-if="garminStatus === 'mfa'" class="card stack no-print" @submit.prevent="submitMfa">
      <label class="field"><span>Garmin verification code ({{ mfaMethod }})</span><input v-model="mfaCode" inputmode="numeric" autocomplete="one-time-code" /></label>
      <button class="btn btn-primary" type="submit">Verify and send</button>
    </form>
    <p v-if="session.garminSend?.needsResend" class="banner banner-warn" role="status">This session changed after it was sent. Send to Garmin again. Nothing was pushed to the watch.</p>
    <p class="fine">Copy the steps into Garmin Connect yourself, or download the .FIT file. Send to Garmin uses the worker in Settings → Connections and does not put a Garmin password in this browser.</p>
    <pre v-if="copyState" class="card fine">{{ copyState }}</pre>

    <section v-if="(session.plannedMetres ?? 0) >= 14000 || session.type === 'race'" class="card stack">
      <h2>Fuel reminder</h2>
      <p>{{ band.practice }}</p>
      <label class="field"><span>Carbohydrate target (g/hour)</span><input v-model.number="carbTarget" type="number" min="0" step="1" /></label>
      <label class="field"><span>Carbohydrate in one gel (g)</span><input v-model="gel" type="number" min="0" step="1" /></label>
      <template v-if="fuel">
        <p v-if="!fuel.ok" class="error">{{ fuel.message }}</p>
        <template v-else>
          <p>{{ fuel.message }}</p>
          <p class="fine">{{ fuel.roundingNote }}</p>
          <p v-if="fuel.gels != null">About {{ fuel.gels }} gel{{ fuel.gels === 1 ? '' : 's' }}<template v-if="fuel.durationIsEstimate">, using an estimated duration of {{ formatDuration(fuel.durationSeconds ?? 0) }}</template>.</p>
          <p class="fine">{{ waterReminder() }}</p>
        </template>
      </template>
      <p v-if="session.type === 'race'" class="fine">{{ breakfastReminder(planner.data.profile.breakfastNotes, planner.data.race.date) }}</p>
    </section>

    <section class="card stack no-print">
      <h2>Change this session</h2>
      <button type="button" class="btn btn-secondary" @click="openSteps">Edit steps</button>
      <button type="button" class="btn btn-secondary" @click="openDistance">Edit distance</button>
      <button v-if="session.userAdded" type="button" class="btn btn-secondary" @click="removeAdded">Remove this run</button>
      <p v-if="distanceError && !distanceOpen" class="error" role="alert">{{ distanceError }}</p>
      <label class="field"><span>Move to</span><input v-model="moveDate" type="date" /></label>
      <div class="cluster">
        <button type="button" class="btn btn-secondary" @click="previewMove">Check and move</button>
        <button type="button" class="btn btn-secondary" :disabled="session.status === 'completed'" @click="planner.skipSession(session.id)">Skip</button>
      </div>
      <ul v-if="warnings.length">
        <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
      </ul>
      <button v-if="warnings.length" type="button" class="btn btn-primary" @click="confirmMove">Move anyway</button>
      <label class="field"><span>Notes</span><textarea v-model="notes" @change="saveNotes" /></label>
    </section>

    <div v-if="stepsOpen && session" class="modal-back no-print" @click.self="stepsOpen = false">
      <StepEditor :steps="session.steps" :presets="planner.data.profile.pacePresets" @close="stepsOpen = false" @save="saveSteps" />
    </div>

    <div v-if="distanceOpen" class="modal-back no-print" @click.self="distanceOpen = false">
      <form class="modal stack" role="dialog" aria-modal="true" aria-labelledby="distance-title" @submit.prevent="saveDistance">
        <h2 id="distance-title">Edit distance</h2>
        <p class="fine">Work steps stay as they are. Warm-up and cool-down, or the easy running, change so the total matches. A logged run is not changed, and Garmin is not updated until you send again.</p>
        <label class="field"><span>Distance (km)</span><input v-model="distanceKm" inputmode="decimal" /></label>
        <p v-if="distanceError" class="error" role="alert">{{ distanceError }}</p>
        <div class="cluster">
          <button type="submit" class="btn btn-primary">Save distance</button>
          <button type="button" class="btn btn-secondary" @click="distanceOpen = false">Close</button>
        </div>
      </form>
    </div>

    <section v-if="logs.length" class="card stack">
      <h2>Logged</h2>
      <article v-for="log in logs" :key="log.id">
        <p>
          {{ formatKm(log.actualMetres) }} km in {{ formatDuration(log.elapsedSeconds) }}
          <template v-if="logPace(log.actualMetres, log.elapsedSeconds) != null"> · <PaceText :seconds="logPace(log.actualMetres, log.elapsedSeconds)" /></template>
          <template v-if="log.rpe != null"> · RPE {{ log.rpe }}</template>
        </p>
        <p v-if="log.notes" class="fine">{{ log.notes }}</p>
        <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'log-edit', params: { logId: log.id } }">Edit log</RouterLink>
      </article>
    </section>
  </article>
  <section v-else class="card">
    <h1>Session not found</h1>
    <p>That session is not in the plan on this device.</p>
    <RouterLink class="btn btn-tertiary btn-stretch" :to="{ name: 'calendar' }">Back to the plan</RouterLink>
  </section>
</template>
