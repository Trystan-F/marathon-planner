<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { RouterLink, useRoute } from 'vue-router';
import WorkoutPreview from '../components/WorkoutPreview.vue';
import { isValidDate } from '../domain/dates';
import { breakfastReminder, estimateFuel, fuelBand, waterReminder } from '../domain/fuel';
import { formatDuration, formatKm, formatUkDate, weekdayLong } from '../domain/format';
import { PRIORITY_LABEL, RUN_LABEL, sessionStatusLabel } from '../domain/labels';
import { fitFileName, sessionToFitFile } from '../domain/fitWorkout';
import { sessionToGarminWorkout } from '../domain/garminWorkout';
import { moveWarnings } from '../domain/schedule';
import { workoutToPlainText } from '../domain/workout';
import { usePlanner } from '../stores/planner';

const route = useRoute();
const planner = usePlanner();
const copyState = ref('');
const moveDate = ref('');
const warnings = ref<string[]>([]);
const notes = ref('');
const garminStatus = ref<'idle' | 'sending' | 'mfa' | 'done' | 'error'>('idle');
const garminMessage = ref('');
const mfaToken = ref('');
const mfaCode = ref('');
const mfaMethod = ref('email');

const session = computed(() => planner.data.sessions.find((item) => item.id === route.params.id));
const logs = computed(() => planner.data.logs.filter((log) => log.sessionId === session.value?.id));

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

function printPage(): void {
  window.print();
}

function workerEndpoint(path: string): string | null {
  const raw = planner.data.garmin.workerUrl.trim();
  if (!raw.startsWith('https://')) return null;
  return `${raw.replace(/\/$/, '')}${path}`;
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

async function postGarmin(path: string, body: unknown): Promise<void> {
  const endpoint = workerEndpoint(path);
  const token = planner.data.garmin.accessToken.trim();
  if (!endpoint || !token) {
    garminStatus.value = 'error';
    garminMessage.value = 'Add the worker URL and access token in Settings before sending.';
    return;
  }
  garminStatus.value = 'sending';
  garminMessage.value = '';
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify(body),
    });
    const payload = await response.json() as {
      ok?: boolean;
      code?: string;
      error?: string;
      mfaToken?: string;
      method?: string;
      workoutId?: number;
      date?: string;
    };
    if (payload.code === 'mfa_required' && payload.mfaToken) {
      mfaToken.value = payload.mfaToken;
      mfaMethod.value = payload.method || 'email';
      garminStatus.value = 'mfa';
      garminMessage.value = 'Garmin asked for a verification code. Enter it here. It is sent only to your worker.';
      return;
    }
    if (!response.ok || payload.ok !== true || payload.workoutId == null) {
      garminStatus.value = 'error';
      garminMessage.value = payload.error || `Garmin send failed (${response.status}).`;
      return;
    }
    garminStatus.value = 'done';
    garminMessage.value = `Sent. Workout ${payload.workoutId} is on ${payload.date ?? session.value?.date} in Garmin Connect. Sync the watch, or use Send to device in Garmin Connect.`;
  } catch {
    garminStatus.value = 'error';
    garminMessage.value = 'The worker could not be reached. Check the URL and that Pages is allowed by the worker.';
  }
}

async function sendGarmin(): Promise<void> {
  if (!session.value) return;
  let workout;
  try {
    workout = sessionToGarminWorkout(session.value);
  } catch (error) {
    garminStatus.value = 'error';
    garminMessage.value = error instanceof Error ? error.message : 'This session could not be mapped.';
    return;
  }
  await postGarmin('/v1/workouts', { workout, date: session.value.date });
}

async function submitMfa(): Promise<void> {
  if (!mfaCode.value.trim() || !mfaToken.value) return;
  await postGarmin('/v1/mfa', { mfaToken: mfaToken.value, code: mfaCode.value.trim() });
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
</script>

<template>
  <article v-if="session" class="stack">
    <p class="kicker">{{ weekdayLong(session.date) }} {{ formatUkDate(session.date) }}</p>
    <div class="session-top">
      <h1>{{ RUN_LABEL[session.type] }}</h1>
      <span class="pill" :class="session.priority === 'optional' ? 'pill-optional' : 'pill-core'">{{ PRIORITY_LABEL[session.priority] }}</span>
    </div>
    <p>{{ sessionStatusLabel(session.status, session.skipReason) }} · {{ session.plannedMetres != null ? formatKm(session.plannedMetres) + ' km' : 'Distance open' }}</p>
    <p>{{ session.purpose }}</p>
    <section class="card">
      <WorkoutPreview :session="session" />
    </section>
    <div class="cluster no-print">
      <button type="button" class="btn btn-primary" @click="sendGarmin" :disabled="garminStatus === 'sending'">Send to Garmin</button>
      <button type="button" class="btn btn-ghost" @click="copyWorkout">Copy for Garmin Connect</button>
      <button type="button" class="btn btn-ghost" @click="downloadFit">Download .FIT</button>
      <button type="button" class="btn btn-ghost" @click="printPage">Print</button>
      <RouterLink class="btn btn-ghost" :to="{ name: 'log-session', params: { sessionId: session.id } }">Log this run</RouterLink>
    </div>
    <p v-if="garminMessage" class="banner" :class="garminStatus === 'error' ? 'banner-stop' : garminStatus === 'done' ? 'banner-info' : 'banner-warn'" role="status">{{ garminMessage }}</p>
    <form v-if="garminStatus === 'mfa' || (garminStatus === 'sending' && mfaToken)" class="card stack no-print" @submit.prevent="submitMfa">
      <label class="field"><span>Garmin verification code ({{ mfaMethod }})</span><input v-model="mfaCode" inputmode="numeric" autocomplete="one-time-code" /></label>
      <button class="btn btn-primary" type="submit" :disabled="garminStatus === 'sending'">Verify and send</button>
    </form>
    <p class="fine">Copy the steps into Garmin Connect yourself. Send to Garmin uses your worker and does not put a Garmin password in this browser. The .FIT file is a local fallback.</p>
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
      <label class="field"><span>Move to</span><input v-model="moveDate" type="date" /></label>
      <div class="cluster">
        <button type="button" class="btn btn-ghost" @click="previewMove">Check and move</button>
        <button type="button" class="btn btn-ghost" :disabled="session.status === 'completed'" @click="planner.skipSession(session.id)">Skip</button>
      </div>
      <ul v-if="warnings.length">
        <li v-for="warning in warnings" :key="warning">{{ warning }}</li>
      </ul>
      <button v-if="warnings.length" type="button" class="btn btn-primary" @click="confirmMove">Move anyway</button>
      <label class="field"><span>Notes</span><textarea v-model="notes" @change="saveNotes" /></label>
    </section>

    <section v-if="logs.length" class="card stack">
      <h2>Logged</h2>
      <article v-for="log in logs" :key="log.id">
        <p>{{ formatKm(log.actualMetres) }} km in {{ formatDuration(log.elapsedSeconds) }}<template v-if="log.rpe != null"> · RPE {{ log.rpe }}</template></p>
        <p v-if="log.notes" class="fine">{{ log.notes }}</p>
        <RouterLink :to="{ name: 'log-edit', params: { logId: log.id } }">Edit log</RouterLink>
      </article>
    </section>
  </article>
  <section v-else class="card">
    <h1>Session not found</h1>
    <p>That session is not in the plan on this device.</p>
    <RouterLink class="btn btn-primary" :to="{ name: 'calendar' }">Back to the plan</RouterLink>
  </section>
</template>
