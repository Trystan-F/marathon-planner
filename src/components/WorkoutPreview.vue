<script setup lang="ts">
import { computed } from 'vue';
import { formatKm } from '../domain/format';
import { describeStep, estimateWorkout } from '../domain/workout';
import type { PlannedSession } from '../domain/types';

const props = defineProps<{ session: PlannedSession }>();
const totals = computed(() => estimateWorkout(props.session.steps));
</script>

<template>
  <div class="stack">
    <ol class="steps">
      <li v-for="block in session.steps" :key="block.id">
        <template v-if="block.kind === 'repeat'">
          <div class="repeat">
            <strong>Repeat {{ block.count }} times</strong>
            <ul>
              <li v-for="step in block.steps" :key="step.id">
                {{ describeStep(step) }}
                <template v-if="block.omitFinalRecovery && step.kind === 'recovery'">
                  — between reps only
                </template>
              </li>
            </ul>
          </div>
        </template>
        <template v-else>
          <strong>{{ describeStep(block) }}</strong>
        </template>
      </li>
    </ol>
    <p class="fine">
      <template v-if="totals.estimated || session.distanceIsEstimate">
        About {{ formatKm(totals.totalMetres) }} km including timed steps (an estimate).
      </template>
      <template v-else>
        {{ formatKm(totals.totalMetres) }} km from the steps.
      </template>
      <template v-if="session.plannedMetres != null">
        Planned target {{ formatKm(session.plannedMetres) }} km<span v-if="session.plannedMetresMax">–{{ formatKm(session.plannedMetresMax) }} km</span>.
      </template>
    </p>
  </div>
</template>
