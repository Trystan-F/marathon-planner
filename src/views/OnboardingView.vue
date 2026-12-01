<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { isValidDate } from '../domain/dates';
import { parseClock, parseKm } from '../domain/format';
import { usePlanner } from '../stores/planner';
import type { ExerciseGuidance } from '../domain/types';

const planner = usePlanner();
const router = useRouter();
const error = ref('');

const form = reactive({
  displayName: '',
  raceName: planner.data.race.name,
  raceDate: planner.data.race.date,
  distanceKm: (planner.data.race.distanceMetres / 1000).toFixed(3),
  primary: '3:29:59',
  secondary: '3:35:00',
  fallback: '3:40:00',
  fallbackLabel: planner.data.race.fallbackLabel,
  guidance: '' as '' | ExerciseGuidance,
  guidanceNotes: '',
  restrictions: '',
  age: '',
  height: '',
  weight: '',
  preferred: '3' as '2' | '3',
  toleratedKm: planner.data.profile.recentToleratedLongRunMetres
    ? String(planner.data.profile.recentToleratedLongRunMetres / 1000)
    : '',
});

function optionalNumber(value: string, label: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const number = Number(trimmed);
  if (!Number.isFinite(number) || number <= 0) {
    throw new Error(`${label} needs a positive number, or leave it blank.`);
  }
  return number;
}

function submit(): void {
  error.value = '';
  try {
    if (!isValidDate(form.raceDate)) throw new Error('Race date needs to be a real calendar date.');
    const distance = parseKm(form.distanceKm);
    if (distance == null || distance <= 0) throw new Error('Race distance needs to be in kilometres.');
    const primary = parseClock(form.primary);
    const secondary = parseClock(form.secondary);
    const fallback = parseClock(form.fallback);
    if (primary == null || secondary == null || fallback == null) {
      throw new Error('Goals use h:mm:ss, for example 3:29:59.');
    }
    if (!form.guidance) throw new Error('Choose a clinician guidance status. Unknown is a valid choice.');
    const tolerated = form.toleratedKm.trim() ? parseKm(form.toleratedKm) : null;
    if (form.toleratedKm.trim() && (tolerated == null || tolerated <= 0)) {
      throw new Error('Recent long-run distance needs to be in kilometres, or left blank.');
    }
    planner.completeOnboarding({
      displayName: form.displayName,
      raceName: form.raceName,
      raceDate: form.raceDate,
      distanceMetres: distance,
      primaryGoalSeconds: primary,
      secondaryGoalSeconds: secondary,
      fallbackGoalSeconds: fallback,
      fallbackLabel: form.fallbackLabel,
      guidance: form.guidance,
      guidanceNotes: form.guidanceNotes,
      restrictions: form.restrictions,
      ageYears: optionalNumber(form.age, 'Age'),
      heightCm: optionalNumber(form.height, 'Height'),
      weightKg: optionalNumber(form.weight, 'Weight'),
      preferredRunsPerWeek: form.preferred === '2' ? 2 : 3,
      recentToleratedLongRunMetres: tolerated,
    });
    void router.replace({ name: 'today' });
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : 'Check the form and try again.';
  }
}
</script>

<template>
  <form class="stack" @submit.prevent="submit">
    <header>
      <p class="kicker">On this device</p>
      <h1>Set the plan up once</h1>
      <p class="lede">
        Race details below are editable defaults. Age, height, weight, guidance and injury notes stay in this browser.
        Nothing is uploaded.
      </p>
    </header>

    <section class="card stack">
      <h2>Race</h2>
      <label class="field"><span>Your name, if you want one on screen</span><input v-model="form.displayName" autocomplete="nickname" /></label>
      <label class="field"><span>Race name</span><input v-model="form.raceName" required /></label>
      <div class="grid-2">
        <label class="field"><span>Race date</span><input v-model="form.raceDate" type="date" required /></label>
        <label class="field"><span>Distance (km)</span><input v-model="form.distanceKm" inputmode="decimal" required /></label>
      </div>
      <div class="grid-2">
        <label class="field"><span>Primary goal</span><input v-model="form.primary" required /></label>
        <label class="field"><span>Secondary goal</span><input v-model="form.secondary" required /></label>
      </div>
      <label class="field"><span>Fallback goal</span><input v-model="form.fallback" required /></label>
      <label class="field"><span>Fallback label</span><input v-model="form.fallbackLabel" /></label>
      <label class="field">
        <span>Recent long run you have actually tolerated (km)</span>
        <input v-model="form.toleratedKm" inputmode="decimal" />
      </label>
      <p class="fine">This is training context, not a body measurement. The planner will not jump past it just because the calendar does.</p>
    </section>

    <section class="card stack">
      <h2>Clinician guidance</h2>
      <p class="fine">Required before the planner will treat hard sessions as available. This is not a medical assessment.</p>
      <label v-for="option in [
        ['unknown', 'Unknown'],
        ['pending', 'Pending or investigation not confirmed'],
        ['cleared', 'Cleared, no reported restrictions'],
        ['restricted', 'Cleared with restrictions'],
        ['not-cleared', 'Not cleared for the training I am planning'],
      ]" :key="option[0]" class="check">
        <input v-model="form.guidance" type="radio" name="guidance" :value="option[0]" />
        <span>{{ option[1] }}</span>
      </label>
      <label class="field"><span>Restrictions, in your words</span><textarea v-model="form.restrictions" /></label>
      <label class="field"><span>Notes</span><textarea v-model="form.guidanceNotes" /></label>
    </section>

    <section class="card stack">
      <h2>Body details, optional</h2>
      <p class="fine">Leave these blank. They are stored only on this device and are not part of the training rules.</p>
      <div class="grid-2">
        <label class="field"><span>Age (years)</span><input v-model="form.age" inputmode="numeric" autocomplete="off" /></label>
        <label class="field"><span>Height (cm)</span><input v-model="form.height" inputmode="decimal" autocomplete="off" /></label>
        <label class="field"><span>Weight (kg)</span><input v-model="form.weight" inputmode="decimal" autocomplete="off" /></label>
      </div>
    </section>

    <section class="card stack">
      <h2>Weekly rhythm</h2>
      <p>Monday and Thursday are coaching days with no run by default. Tuesday is padel plus an optional easy run. Wednesday is the priority session. Saturday is the long run. Friday and Sunday are backups, not extra hard days.</p>
      <div class="segment" role="group" aria-label="Runs per week">
        <button type="button" :aria-pressed="form.preferred === '2'" @click="form.preferred = '2'">2 runs</button>
        <button type="button" :aria-pressed="form.preferred === '3'" @click="form.preferred = '3'">3 runs when fresh</button>
      </div>
      <p class="fine">Two-run weeks keep Wednesday and the long run. The optional run is the one that drops. You can switch any week later.</p>
    </section>

    <p v-if="error" class="error" role="alert">{{ error }}</p>
    <button class="btn btn-primary btn-full" type="submit">Save on this device</button>
  </form>
</template>
