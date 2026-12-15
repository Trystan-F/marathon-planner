<script setup lang="ts">
import { computed, ref } from 'vue';
import { formatKm } from '../domain/format';
import { uid } from '../domain/ids';
import {
  blankRepeat,
  blankStep,
  editorToSessionSteps,
  stepsToEditor,
  withDurationMode,
  type EditorBlock,
  type EditorStep,
} from '../domain/stepEdit';
import type { PacePresets, StepKind, WorkoutBlock } from '../domain/types';

const props = defineProps<{ steps: WorkoutBlock[]; presets: PacePresets }>();
const emit = defineEmits<{ close: []; save: [steps: WorkoutBlock[]] }>();

const draft = ref<EditorBlock[]>(stepsToEditor(props.steps));
const error = ref('');
const addKind = ref<'easy' | 'steady' | 'marathon' | 'threshold' | 'recovery' | 'repeats'>('easy');

const preview = computed(() => editorToSessionSteps(draft.value));
const totalLabel = computed(() => {
  if (!preview.value.ok) return '';
  const km = formatKm(preview.value.metres);
  return preview.value.estimated ? `About ${km} km, including timed steps` : `${km} km`;
});

const kindLabel: Record<StepKind, string> = {
  'warm-up': 'Warm-up',
  easy: 'Easy',
  work: 'Work',
  recovery: 'Recovery',
  'cool-down': 'Cool-down',
  strides: 'Strides',
  race: 'Race',
};

function save(): void {
  const built = editorToSessionSteps(draft.value);
  if (!built.ok) {
    error.value = built.reason;
    return;
  }
  error.value = '';
  emit('save', built.steps);
}

function switchMode(step: EditorStep): void {
  const current = editorToSessionSteps([{ kind: 'step', step }]);
  if (!current.ok) {
    error.value = current.reason;
    return;
  }
  const only = current.steps[0];
  if (!only || only.kind === 'repeat') return;
  const switched = withDurationMode(only, step.mode === 'distance' ? 'time' : 'distance');
  const next = stepsToEditor([switched])[0];
  if (!next || next.kind !== 'step') return;
  step.mode = next.step.mode;
  step.amount = next.step.amount;
  error.value = '';
}

function addBlock(): void {
  if (draft.value.length >= 12) {
    error.value = 'That is more blocks than this session can hold. Remove one first.';
    return;
  }
  error.value = '';
  if (addKind.value === 'repeats') {
    draft.value.push(blankRepeat(uid('reps'), props.presets));
    return;
  }
  const paceName = addKind.value === 'marathon'
    ? 'marathon'
    : addKind.value === 'threshold'
      ? 'threshold'
      : addKind.value === 'steady'
        ? 'steady'
        : addKind.value === 'recovery'
          ? 'recovery'
          : 'easy';
  const kind: StepKind = addKind.value === 'recovery' ? 'recovery' : addKind.value === 'easy' ? 'easy' : 'work';
  const block = stepsToEditor([blankStep(uid('step'), kind, props.presets, paceName)])[0];
  if (block) draft.value.push(block);
}

function removeBlock(index: number): void {
  if (draft.value.length <= 1) {
    error.value = 'Leave at least one step.';
    return;
  }
  draft.value.splice(index, 1);
  error.value = '';
}

function removeRepeatStep(block: Extract<EditorBlock, { kind: 'repeat' }>, index: number): void {
  if (block.steps.length <= 1) {
    error.value = 'A repeat needs at least one step.';
    return;
  }
  block.steps.splice(index, 1);
  error.value = '';
}
</script>

<template>
  <form class="modal stack step-editor" role="dialog" aria-modal="true" aria-labelledby="steps-title" @submit.prevent="save">
    <h2 id="steps-title">Edit steps</h2>
    <p class="fine">Pace stays on each step. The recovery after the last rep is still left out. Garmin is not updated until you send again.</p>
    <p v-if="totalLabel" class="lede">{{ totalLabel }}</p>
    <p v-if="error || !preview.ok" class="error" role="alert">{{ error || (preview.ok ? '' : preview.reason) }}</p>

    <section v-for="(block, index) in draft" :key="block.kind === 'repeat' ? block.id : block.step.id" class="card stack">
      <template v-if="block.kind === 'repeat'">
        <div class="session-top">
          <h3>Repeats</h3>
          <button type="button" class="btn btn-tertiary" @click="removeBlock(index)">Remove</button>
        </div>
        <label class="field"><span>Reps</span><input v-model="block.count" inputmode="numeric" /></label>
        <p class="fine">{{ block.omitFinalRecovery ? 'The recovery after the last rep is left out.' : 'A recovery follows every rep, including the last.' }}</p>
        <div v-for="(step, stepIndex) in block.steps" :key="step.id" class="stack">
          <div class="session-top">
            <strong>{{ kindLabel[step.kind] }}</strong>
            <button type="button" class="btn btn-tertiary" @click="removeRepeatStep(block, stepIndex)">Remove</button>
          </div>
          <div class="cluster">
            <button type="button" class="btn btn-secondary" :aria-pressed="step.mode === 'distance'" @click="step.mode === 'time' && switchMode(step)">Distance</button>
            <button type="button" class="btn btn-secondary" :aria-pressed="step.mode === 'time'" @click="step.mode === 'distance' && switchMode(step)">Time</button>
          </div>
          <label class="field">
            <span>{{ step.mode === 'distance' ? 'Kilometres' : 'Seconds' }}</span>
            <input v-model="step.amount" :inputmode="step.mode === 'distance' ? 'decimal' : 'numeric'" />
          </label>
        </div>
      </template>
      <template v-else>
        <div class="session-top">
          <h3>{{ kindLabel[block.step.kind] }}</h3>
          <button type="button" class="btn btn-tertiary" @click="removeBlock(index)">Remove</button>
        </div>
        <div class="cluster">
          <button type="button" class="btn btn-secondary" :aria-pressed="block.step.mode === 'distance'" @click="block.step.mode === 'time' && switchMode(block.step)">Distance</button>
          <button type="button" class="btn btn-secondary" :aria-pressed="block.step.mode === 'time'" @click="block.step.mode === 'distance' && switchMode(block.step)">Time</button>
        </div>
        <label class="field">
          <span>{{ block.step.mode === 'distance' ? 'Kilometres' : 'Seconds' }}</span>
          <input v-model="block.step.amount" :inputmode="block.step.mode === 'distance' ? 'decimal' : 'numeric'" />
        </label>
      </template>
    </section>

    <div class="cluster">
      <label class="field">
        <span>Add</span>
        <select v-model="addKind">
          <option value="easy">Easy</option>
          <option value="steady">Steady</option>
          <option value="marathon">Marathon pace</option>
          <option value="threshold">Threshold</option>
          <option value="recovery">Recovery</option>
          <option value="repeats">Repeats</option>
        </select>
      </label>
      <button type="button" class="btn btn-secondary" @click="addBlock">Add block</button>
    </div>
    <div class="cluster">
      <button type="submit" class="btn btn-primary">Save steps</button>
      <button type="button" class="btn btn-secondary" @click="emit('close')">Close</button>
    </div>
  </form>
</template>
