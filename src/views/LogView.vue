<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRoute, useRouter } from 'vue-router';
import { isValidDate } from '../domain/dates';
import { parseKm } from '../domain/format';
import { uid } from '../domain/ids';
import { safetyCopy, SYMPTOM_LABEL } from '../domain/labels';
import { usePlanner } from '../stores/planner';
import type { Feel, RunLog, Symptom } from '../domain/types';
import { SYMPTOMS } from '../domain/types';

const route = useRoute();
const router = useRouter();
const planner = usePlanner();
const error = ref('');

const session = computed(() => {
  const sessionId = typeof route.params.sessionId === 'string' ? route.params.sessionId : '';
  return planner.data.sessions.find((item) => item.id === sessionId);
});
const existing = computed(() => {
  const logId = typeof route.params.logId === 'string' ? route.params.logId : '';
  return planner.data.logs.find((item) => item.id === logId);
});

const form = reactive({
  id: '',
  date: planner.today,
  distanceKm: '',
  duration: '',
  rpe: '',
  feel: '' as '' | Feel,
  notes: '',
  terrain: '',
  averageHR: '',
  maxHR: '',
  symptoms: [] as Symptom[],
  painLocation: '',
  painSeverity: '',
  painNotes: '',
  worsening: false,
  alteredGait: false,
  atRest: false,
  swelling: false,
  boneTenderness: false,
  partial: false,
  carbGrams: '',
  fluidMl: '',
  tolerance: '',
  timing: '',
  gi: '' as '' | 'fine' | 'uneasy' | 'stopped',
  reps: [] as { metres: string; seconds: string; recovery: string; notes: string }[],
});

watch(
  [session, existing],
  () => {
    const log = existing.value;
    if (log) {
      form.id = log.id;
      form.date = log.date;
      form.distanceKm = String(log.actualMetres / 1000);
      form.duration = String(Math.round(log.elapsedSeconds / 60));
      form.rpe = log.rpe != null ? String(log.rpe) : '';
      form.feel = log.feel ?? '';
      form.notes = log.notes ?? '';
      form.terrain = log.terrainNotes ?? '';
      form.averageHR = log.averageHR != null ? String(log.averageHR) : '';
      form.maxHR = log.maxHR != null ? String(log.maxHR) : '';
      form.symptoms = [...(log.symptoms ?? [])];
      form.painLocation = log.pain?.location ?? '';
      form.painSeverity = log.pain?.severity != null ? String(log.pain.severity) : '';
      form.painNotes = log.pain?.notes ?? '';
      form.worsening = Boolean(log.pain?.worsening);
      form.alteredGait = Boolean(log.pain?.alteredGait);
      form.atRest = Boolean(log.pain?.atRest);
      form.swelling = Boolean(log.pain?.swelling);
      form.boneTenderness = Boolean(log.pain?.boneTenderness);
      form.carbGrams = log.fuel?.carbGrams != null ? String(log.fuel.carbGrams) : '';
      form.fluidMl = log.fuel?.fluidMl != null ? String(log.fuel.fluidMl) : '';
      form.tolerance = log.fuel?.tolerance ?? '';
      form.timing = log.fuel?.timing ?? '';
      form.gi = log.fuel?.gi ?? '';
      form.reps = (log.reps ?? []).map((rep) => ({
        metres: String(rep.metres),
        seconds: String(rep.seconds),
        recovery: rep.recoverySeconds != null ? String(rep.recoverySeconds) : '',
        notes: rep.notes ?? '',
      }));
      return;
    }
    if (!form.id) form.id = uid('log');
    form.date = session.value?.date ?? planner.today;
    form.distanceKm = session.value?.plannedMetres != null ? String(session.value.plannedMetres / 1000) : '';
  },
  { immediate: true },
);

const safety = computed(() => (form.symptoms.length ? safetyCopy(form.symptoms) : null));

function toggleSymptom(symptom: Symptom): void {
  form.symptoms = form.symptoms.includes(symptom)
    ? form.symptoms.filter((item) => item !== symptom)
    : [...form.symptoms, symptom];
}

function optionalNumber(value: string): number | undefined {
  if (!value.trim()) return undefined;
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) return undefined;
  return number;
}

function save(): void {
  error.value = '';
  if (!isValidDate(form.date)) {
    error.value = 'Use a real date.';
    return;
  }
  const metres = parseKm(form.distanceKm);
  const minutes = Number(form.duration);
  if (metres == null || metres <= 0 || !Number.isFinite(minutes) || minutes <= 0) {
    error.value = 'Distance and duration are required. Use skip on the session if you did not run.';
    return;
  }
  const rpe = optionalNumber(form.rpe);
  if (form.rpe.trim() && (rpe == null || rpe < 1 || rpe > 10)) {
    error.value = 'RPE is from 1 to 10, or leave it blank.';
    return;
  }
  const entry: RunLog = {
    id: form.id || uid('log'),
    ...(session.value ? { sessionId: session.value.id } : existing.value?.sessionId ? { sessionId: existing.value.sessionId } : {}),
    date: form.date,
    actualMetres: metres,
    elapsedSeconds: Math.round(minutes * 60),
    ...(optionalNumber(form.averageHR) != null ? { averageHR: optionalNumber(form.averageHR) } : {}),
    ...(optionalNumber(form.maxHR) != null ? { maxHR: optionalNumber(form.maxHR) } : {}),
    ...(rpe != null ? { rpe } : {}),
    ...(form.feel ? { feel: form.feel } : {}),
    ...(form.symptoms.length ? { symptoms: [...form.symptoms] } : {}),
    ...(form.notes.trim() ? { notes: form.notes.trim() } : {}),
    ...(form.terrain.trim() ? { terrainNotes: form.terrain.trim() } : {}),
  };
  if (form.painLocation.trim() || form.painSeverity.trim() || form.worsening || form.alteredGait || form.atRest || form.swelling || form.boneTenderness) {
    entry.pain = {
      location: form.painLocation.trim(),
      notes: form.painNotes.trim(),
      ...(optionalNumber(form.painSeverity) != null ? { severity: optionalNumber(form.painSeverity) } : {}),
      ...(form.worsening ? { worsening: true } : {}),
      ...(form.alteredGait ? { alteredGait: true } : {}),
      ...(form.atRest ? { atRest: true } : {}),
      ...(form.swelling ? { swelling: true } : {}),
      ...(form.boneTenderness ? { boneTenderness: true } : {}),
    };
  }
  const reps = form.reps
    .map((rep) => ({
      metres: Number(rep.metres),
      seconds: Number(rep.seconds),
      ...(rep.recovery.trim() ? { recoverySeconds: Number(rep.recovery) } : {}),
      ...(rep.notes.trim() ? { notes: rep.notes.trim() } : {}),
    }))
    .filter((rep) => Number.isFinite(rep.metres) && rep.metres > 0 && Number.isFinite(rep.seconds) && rep.seconds > 0);
  if (reps.length) entry.reps = reps;
  const carb = optionalNumber(form.carbGrams);
  const fluid = optionalNumber(form.fluidMl);
  if (carb != null || fluid != null || form.tolerance.trim() || form.timing.trim() || form.gi) {
    entry.fuel = {
      ...(carb != null ? { carbGrams: carb } : {}),
      ...(fluid != null ? { fluidMl: fluid } : {}),
      ...(form.tolerance.trim() ? { tolerance: form.tolerance.trim() } : {}),
      ...(form.timing.trim() ? { timing: form.timing.trim() } : {}),
      ...(form.gi ? { gi: form.gi } : {}),
    };
  }
  planner.saveLog(entry, session.value || existing.value?.sessionId ? (form.partial ? 'partial' : 'completed') : undefined);
  void router.push(session.value ? { name: 'session', params: { id: session.value.id } } : { name: 'today' });
}

function addRep(): void {
  form.reps.push({ metres: '', seconds: '', recovery: '', notes: '' });
}
</script>

<template>
  <form class="stack" @submit.prevent="save">
    <header>
      <p class="kicker">Log</p>
      <h1>{{ existing ? 'Edit log' : 'Log a run' }}</h1>
      <p v-if="session" class="lede">{{ session.purpose }}</p>
      <p v-else class="lede">This can be a run that was not on the plan. Heart rate is optional.</p>
    </header>
    <section v-if="safety" class="banner" :class="safety.level === 'emergency' ? 'banner-stop' : 'banner-warn'" role="alert">
      <p>{{ safety.message }}</p>
    </section>
    <section class="card stack">
      <label class="field"><span>Date</span><input v-model="form.date" type="date" required /></label>
      <div class="grid-2">
        <label class="field"><span>Distance (km)</span><input v-model="form.distanceKm" inputmode="decimal" required /></label>
        <label class="field"><span>Duration (minutes)</span><input v-model="form.duration" inputmode="decimal" required /></label>
      </div>
      <label class="field"><span>RPE 1–10, optional</span><input v-model="form.rpe" inputmode="numeric" /></label>
      <label class="field">
        <span>Feel, optional</span>
        <select v-model="form.feel">
          <option value="">Not recorded</option>
          <option value="strong">Strong</option>
          <option value="normal">Normal</option>
          <option value="tired">Tired</option>
          <option value="struggling">Struggling</option>
        </select>
      </label>
      <label class="check"><input v-model="form.partial" type="checkbox" /><span>Cut short or partial</span></label>
      <label class="field"><span>Notes</span><textarea v-model="form.notes" /></label>
    </section>
    <section class="card stack">
      <h2>Symptoms</h2>
      <label v-for="symptom in SYMPTOMS" :key="symptom" class="check">
        <input type="checkbox" :checked="form.symptoms.includes(symptom)" @change="toggleSymptom(symptom)" />
        <span>{{ SYMPTOM_LABEL[symptom] }}</span>
      </label>
    </section>
    <details class="card">
      <summary>Pain, heart rate, reps, fuel</summary>
      <div class="stack" style="margin-top: 12px">
        <label class="field"><span>Pain location</span><input v-model="form.painLocation" /></label>
        <label class="field"><span>Severity 0–10</span><input v-model="form.painSeverity" inputmode="numeric" /></label>
        <label class="field"><span>Pain notes</span><textarea v-model="form.painNotes" /></label>
        <label class="check"><input v-model="form.worsening" type="checkbox" /><span>Worsening</span></label>
        <label class="check"><input v-model="form.alteredGait" type="checkbox" /><span>Changed the way you ran</span></label>
        <label class="check"><input v-model="form.atRest" type="checkbox" /><span>Present at rest</span></label>
        <label class="check"><input v-model="form.swelling" type="checkbox" /><span>Swelling</span></label>
        <label class="check"><input v-model="form.boneTenderness" type="checkbox" /><span>Focal bone tenderness</span></label>
        <label class="field"><span>Average HR, optional</span><input v-model="form.averageHR" inputmode="numeric" /></label>
        <label class="field"><span>Max HR, optional</span><input v-model="form.maxHR" inputmode="numeric" /></label>
        <label class="field"><span>Terrain or route notes</span><input v-model="form.terrain" /></label>
        <h3>Reps</h3>
        <div v-for="(rep, index) in form.reps" :key="index" class="grid-2">
          <label class="field"><span>Metres</span><input v-model="rep.metres" inputmode="numeric" /></label>
          <label class="field"><span>Seconds</span><input v-model="rep.seconds" inputmode="numeric" /></label>
          <label class="field"><span>Recovery seconds</span><input v-model="rep.recovery" inputmode="numeric" /></label>
          <label class="field"><span>Rep notes</span><input v-model="rep.notes" /></label>
        </div>
        <button type="button" class="btn btn-secondary" @click="addRep">Add rep</button>
        <label class="field"><span>Carbohydrate taken (g)</span><input v-model="form.carbGrams" inputmode="decimal" /></label>
        <label class="field"><span>Fluid (ml), if you measured it</span><input v-model="form.fluidMl" inputmode="numeric" /></label>
        <label class="field"><span>Gut tolerance</span><input v-model="form.tolerance" /></label>
        <label class="field"><span>When you took it</span><input v-model="form.timing" placeholder="For example, one gel at 40 min" /></label>
        <label class="field">
          <span>How your stomach felt</span>
          <select v-model="form.gi">
            <option value="">Not recorded</option>
            <option value="fine">Sat well</option>
            <option value="uneasy">Uneasy</option>
            <option value="stopped">Stopped</option>
          </select>
        </label>
      </div>
    </details>
    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button class="btn btn-primary" type="submit">Save log</button>
    <RouterLink class="btn btn-secondary" :to="{ name: 'today' }">Cancel</RouterLink>
  </form>
</template>
