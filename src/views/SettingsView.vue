<script setup lang="ts">
import { ref } from 'vue';
import ConnectionsCard from '../components/ConnectionsCard.vue';
import { serializeAppData, workoutsCsv } from '../domain/backup';
import { isValidDate } from '../domain/dates';
import { formatDuration, formatKm, formatKmh, formatPace, formatUkDate, parseClock } from '../domain/format';
import { DEFAULT_SHOE_LIMIT_METRES, shoeStatuses } from '../domain/shoes';
import { uid } from '../domain/ids';
import { PACE_PRESET_LABEL, PACE_PRESET_ORDER, paceRangeIsSane } from '../domain/pace';
import { usePlanner } from '../stores/planner';
import type { ExerciseGuidance, PacePresetName } from '../domain/types';
import { GUIDANCE_VALUES } from '../domain/types';

const planner = usePlanner();
const message = ref('');
const confirmDelete = ref(false);
const paceError = ref('');
const shoeName = ref('');

function addShoe(): void {
  const name = shoeName.value.trim();
  if (!name) return;
  const shoe = { id: uid('shoe'), name, limitMetres: DEFAULT_SHOE_LIMIT_METRES, retired: false };
  planner.data.shoes.push(shoe);
  if (!planner.data.profile.defaultShoeId) planner.data.profile.defaultShoeId = shoe.id;
  shoeName.value = '';
}

const guidanceCopy: Record<ExerciseGuidance, string> = {
  unknown: 'Unknown',
  pending: 'Pending',
  cleared: 'Cleared, no reported restrictions',
  restricted: 'Cleared with restrictions',
  'not-cleared': 'Not cleared',
};

function download(filename: string, contents: string, type: string): void {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function exportJson(): void {
  download('marathon-planner-backup.json', serializeAppData(planner.data), 'application/json');
}

function exportCsv(): void {
  download('marathon-planner-workouts.csv', workoutsCsv(planner.data), 'text/csv');
}

function onImport(event: Event): void {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const error = planner.importBackup(String(reader.result ?? ''));
    message.value = error ?? 'Backup imported on this device.';
  };
  reader.readAsText(file);
  input.value = '';
}

function updateGoal(key: 'primaryGoalSeconds' | 'secondaryGoalSeconds' | 'fallbackGoalSeconds', value: string): void {
  const seconds = parseClock(value);
  if (seconds == null) {
    message.value = 'Use h:mm:ss for goal times.';
    return;
  }
  planner.data.race[key] = seconds;
  message.value = 'Goal updated on this device.';
}

function updatePace(name: PacePresetName, edge: 'fastSecPerKm' | 'slowSecPerKm', value: string): void {
  const seconds = parseClock(value);
  const current = planner.data.profile.pacePresets[name].pace;
  if (seconds == null) {
    paceError.value = 'Pace uses m:ss.';
    return;
  }
  const next = { ...current, [edge]: seconds };
  if (!paceRangeIsSane(next)) {
    paceError.value = 'The fast end should be the smaller time per kilometre.';
    return;
  }
  planner.data.profile.pacePresets[name].pace = next;
  paceError.value = '';
}

function addCommitment(): void {
  planner.addCommitment({
    id: uid('commit'),
    label: 'Commitment',
    kind: 'other',
    weekday: 4,
    intensity: 'unknown',
    lowerBody: false,
    blocksRunning: false,
  });
}

function addResult(): void {
  planner.addResult({
    id: uid('result'),
    name: 'Race',
    date: planner.today,
    distanceMetres: 10000,
    chipSeconds: null,
    gpsSeconds: null,
    notes: '',
  });
}

function setResultTime(id: string, field: 'chipSeconds' | 'gpsSeconds', value: string): void {
  const result = planner.data.raceResults.find((item) => item.id === id);
  if (!result) return;
  if (!value.trim()) {
    result[field] = null;
    return;
  }
  const seconds = parseClock(value);
  if (seconds == null) {
    message.value = 'Times use m:ss or h:mm:ss.';
    return;
  }
  result[field] = seconds;
}

function setGuidanceDate(value: string): void {
  planner.data.profile.guidanceDate = value && isValidDate(value) ? value : null;
}

function setOptional(key: 'ageYears' | 'heightCm' | 'weightKg', value: string): void {
  if (!value.trim()) {
    planner.data.profile[key] = null;
    return;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    message.value = 'Use a positive number, or leave the field blank.';
    return;
  }
  planner.data.profile[key] = number;
}

function setTolerated(value: string): void {
  if (!value.trim()) {
    planner.data.profile.recentToleratedLongRunMetres = null;
    return;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    message.value = 'Long-run distance needs to be in kilometres, or blank.';
    return;
  }
  planner.data.profile.recentToleratedLongRunMetres = Math.round(number * 1000);
}

function setGel(value: string): void {
  if (!value.trim()) {
    planner.data.profile.gelCarbGrams = null;
    return;
  }
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    message.value = 'Gel carbohydrate needs to be a number of grams, or blank.';
    return;
  }
  planner.data.profile.gelCarbGrams = number;
}
</script>

<template>
  <div class="stack">
    <header>
      <p class="kicker">Settings</p>
      <h1>On this device</h1>
      <p class="lede">Body and training details stay in this browser. Garmin runs and WHOOP recovery sync only through your own worker.</p>
    </header>
    <ConnectionsCard />
    <p v-if="message" class="banner banner-info" role="status">{{ message }}</p>

    <section class="card stack">
      <h2>You</h2>
      <label class="field"><span>Name on screen</span><input v-model="planner.data.profile.displayName" /></label>
      <div class="grid-2">
        <label class="field"><span>Age, optional</span><input :value="planner.data.profile.ageYears ?? ''" inputmode="numeric" @change="setOptional('ageYears', ($event.target as HTMLInputElement).value)" /></label>
        <label class="field"><span>Height cm, optional</span><input :value="planner.data.profile.heightCm ?? ''" inputmode="decimal" @change="setOptional('heightCm', ($event.target as HTMLInputElement).value)" /></label>
        <label class="field"><span>Weight kg, optional</span><input :value="planner.data.profile.weightKg ?? ''" inputmode="decimal" @change="setOptional('weightKg', ($event.target as HTMLInputElement).value)" /></label>
      </div>
      <p class="fine">Leave a box blank if you do not want it stored. Blank means unknown.</p>
    </section>

    <section class="card stack">
      <h2>Race and goals</h2>
      <label class="field"><span>Name</span><input v-model="planner.data.race.name" /></label>
      <div class="grid-2">
        <label class="field"><span>Date</span><input v-model="planner.data.race.date" type="date" /></label>
        <label class="field"><span>Distance (m)</span><input v-model.number="planner.data.race.distanceMetres" type="number" min="1" /></label>
      </div>
      <label class="field"><span>Primary {{ formatDuration(planner.data.race.primaryGoalSeconds) }}</span><input :value="formatDuration(planner.data.race.primaryGoalSeconds)" @change="updateGoal('primaryGoalSeconds', ($event.target as HTMLInputElement).value)" /></label>
      <label class="field"><span>Secondary {{ formatDuration(planner.data.race.secondaryGoalSeconds) }}</span><input :value="formatDuration(planner.data.race.secondaryGoalSeconds)" @change="updateGoal('secondaryGoalSeconds', ($event.target as HTMLInputElement).value)" /></label>
      <label class="field"><span>Fallback {{ formatDuration(planner.data.race.fallbackGoalSeconds) }}</span><input :value="formatDuration(planner.data.race.fallbackGoalSeconds)" @change="updateGoal('fallbackGoalSeconds', ($event.target as HTMLInputElement).value)" /></label>
      <label class="field"><span>Fallback label</span><input v-model="planner.data.race.fallbackLabel" /></label>
      <p class="fine">A target is a plan for the day. It is not a promise.</p>
    </section>

    <section class="card stack">
      <h2>Frequency</h2>
      <label class="field">
        <span>Preferred runs in a normal week</span>
        <select v-model.number="planner.data.profile.preferredRunsPerWeek">
          <option :value="2">2</option>
          <option :value="3">3</option>
        </select>
      </label>
      <label class="check">
        <input v-model="planner.data.profile.allowFourthRun" type="checkbox" />
        <span>Allow an optional fourth easy run when I add it myself</span>
      </label>
      <p class="fine">The fourth run is never added for you. The week switch on Today changes one week at a time.</p>
      <label class="field">
        <span>Recent tolerated long run (km)</span>
        <input :value="planner.data.profile.recentToleratedLongRunMetres == null ? '' : planner.data.profile.recentToleratedLongRunMetres / 1000" inputmode="decimal" @change="setTolerated(($event.target as HTMLInputElement).value)" />
      </label>
      <label class="field"><span>Recent speed sessions</span><textarea v-model="planner.data.profile.speedSessionNotes" /></label>
    </section>

    <section class="card stack">
      <h2>Clinician guidance</h2>
      <label class="field">
        <span>Status</span>
        <select v-model="planner.data.profile.guidance">
          <option v-for="value in GUIDANCE_VALUES" :key="value" :value="value">{{ guidanceCopy[value] }}</option>
        </select>
      </label>
      <label class="field"><span>Date recorded</span><input :value="planner.data.profile.guidanceDate ?? ''" type="date" @change="setGuidanceDate(($event.target as HTMLInputElement).value)" /></label>
      <label class="field"><span>Restrictions</span><textarea v-model="planner.data.profile.restrictions" /></label>
      <label class="field"><span>Guidance notes</span><textarea v-model="planner.data.profile.guidanceNotes" /></label>
      <label class="field"><span>Injury notes</span><textarea v-model="planner.data.profile.injuryNotes" /></label>
      <p class="fine">Notes here are yours. The planner does not decide whether an old niggle is still active.</p>
    </section>

    <section class="card stack">
      <h2>Pace ranges</h2>
      <p v-if="paceError" class="error">{{ paceError }}</p>
      <div v-for="name in PACE_PRESET_ORDER" :key="name" class="card">
        <h3>{{ PACE_PRESET_LABEL[name] }}</h3>
        <p class="fine">{{ planner.data.profile.pacePresets[name].cue }}</p>
        <div class="grid-2">
          <label class="field">
            <span>Fast {{ formatPace(planner.data.profile.pacePresets[name].pace.fastSecPerKm) }} <span class="pace-kmh">{{ formatKmh(planner.data.profile.pacePresets[name].pace.fastSecPerKm) }}</span></span>
            <input :value="formatPace(planner.data.profile.pacePresets[name].pace.fastSecPerKm)" @change="updatePace(name, 'fastSecPerKm', ($event.target as HTMLInputElement).value)" />
          </label>
          <label class="field">
            <span>Slow {{ formatPace(planner.data.profile.pacePresets[name].pace.slowSecPerKm) }} <span class="pace-kmh">{{ formatKmh(planner.data.profile.pacePresets[name].pace.slowSecPerKm) }}</span></span>
            <input :value="formatPace(planner.data.profile.pacePresets[name].pace.slowSecPerKm)" @change="updatePace(name, 'slowSecPerKm', ($event.target as HTMLInputElement).value)" />
          </label>
        </div>
      </div>
    </section>

    <section class="card stack">
      <h2>Fuel preferences</h2>
      <label class="field"><span>Carbohydrate per gel (g)</span><input :value="planner.data.profile.gelCarbGrams ?? ''" inputmode="decimal" @change="setGel(($event.target as HTMLInputElement).value)" /></label>
      <label class="field"><span>Products you already tolerate</span><input v-model="planner.data.profile.preferredProducts" /></label>
      <label class="field"><span>How you carry water</span><input v-model="planner.data.profile.waterCarry" /></label>
      <label class="field"><span>Pre-race breakfast reminder</span><textarea v-model="planner.data.profile.breakfastNotes" /></label>
    </section>

    <section class="card stack">
      <h2>Commitments</h2>
      <article v-for="item in planner.data.commitments" :key="item.id" class="stack">
        <label class="field"><span>Label</span><input v-model="item.label" /></label>
        <label class="field">
          <span>Intensity</span>
          <select v-model="item.intensity">
            <option value="unknown">Unknown — load varies</option>
            <option value="easy">Easy</option>
            <option value="moderate">Moderate</option>
            <option value="hard">Hard</option>
          </select>
        </label>
        <label class="check"><input v-model="item.blocksRunning" type="checkbox" /><span>Blocks a run</span></label>
        <button type="button" class="btn btn-secondary" @click="planner.removeCommitment(item.id)">Remove</button>
      </article>
      <button type="button" class="btn btn-secondary" @click="addCommitment">Add commitment</button>
    </section>

    <section class="card stack">
      <h2>Race results</h2>
      <p class="fine">Chip and GPS stay in different fields.</p>
      <article v-for="result in planner.data.raceResults" :key="result.id" class="stack">
        <label class="field"><span>Name</span><input v-model="result.name" /></label>
        <label class="field"><span>Date</span><input v-model="result.date" type="date" /></label>
        <label class="field"><span>Chip time</span><input :value="result.chipSeconds == null ? '' : formatDuration(result.chipSeconds)" @change="setResultTime(result.id, 'chipSeconds', ($event.target as HTMLInputElement).value)" /></label>
        <label class="field"><span>GPS time</span><input :value="result.gpsSeconds == null ? '' : formatDuration(result.gpsSeconds)" @change="setResultTime(result.id, 'gpsSeconds', ($event.target as HTMLInputElement).value)" /></label>
        <label class="field"><span>Notes</span><textarea v-model="result.notes" /></label>
        <button type="button" class="btn btn-secondary" @click="planner.removeResult(result.id)">Remove</button>
      </article>
      <button type="button" class="btn btn-secondary" @click="addResult">Add result</button>
    </section>

    <section class="card stack">
      <h2>Shoes</h2>
      <p class="fine">Garmin runs pick up the default pair. The same day's logged distance is not counted twice. The limit starts at 600 km.</p>
      <p v-for="item in shoeStatuses(planner.data.shoes, planner.data.activities, planner.data.logs)" :key="item.shoe.id">
        {{ item.shoe.name }} · {{ formatKm(item.metres) }} / {{ formatKm(item.shoe.limitMetres) }} km
        <template v-if="item.level === 'over'"> · past the limit</template>
        <template v-else-if="item.level === 'near'"> · close to the limit</template>
        <template v-if="planner.data.profile.defaultShoeId === item.shoe.id"> · default</template>
      </p>
      <label class="field"><span>New pair</span><input v-model="shoeName" /></label>
      <button type="button" class="btn btn-secondary" @click="addShoe">Add shoe</button>
    </section>

    <section class="card stack">
      <h2>Backup</h2>
      <div class="cluster">
        <button type="button" class="btn btn-primary" @click="exportJson">Export JSON</button>
        <button type="button" class="btn btn-secondary" @click="exportCsv">Export CSV</button>
      </div>
      <label class="field"><span>Import JSON backup</span><input type="file" accept="application/json,.json" @change="onImport" /></label>
    </section>

    <section class="card stack">
      <h2>Change history</h2>
      <p v-if="planner.data.changes.length === 0" class="fine">Applied suggestions and moves show up here. Undo restores future sessions and leaves logs alone.</p>
      <article v-for="change in planner.data.changes" :key="change.id">
        <p><strong>{{ change.summary }}</strong></p>
        <p class="fine">{{ formatUkDate(change.at.slice(0, 10)) }} · {{ change.reason }}</p>
        <button v-if="!change.undone" type="button" class="btn btn-secondary" @click="planner.undo(change.id)">Undo future sessions</button>
        <p v-else class="fine">Undone</p>
      </article>
    </section>

    <section class="card stack">
      <h2>Delete everything on this device</h2>
      <p class="fine">This removes the plan, logs and the worker address from this browser. It does not delete the Garmin or WHOOP session stored on the worker.</p>
      <button v-if="!confirmDelete" type="button" class="btn btn-danger" @click="confirmDelete = true">Delete all local data</button>
      <div v-else class="cluster">
        <button type="button" class="btn btn-danger" @click="planner.resetAll()">Confirm delete</button>
        <button type="button" class="btn btn-secondary" @click="confirmDelete = false">Cancel</button>
      </div>
    </section>
  </div>
</template>
