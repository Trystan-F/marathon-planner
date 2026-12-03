<script setup lang="ts">
import { formatKm, formatUkDate } from '../domain/format';
import { RUN_LABEL } from '../domain/labels';
import type { Proposal } from '../domain/types';

defineProps<{ proposal: Proposal }>();
const emit = defineEmits<{ apply: []; dismiss: [] }>();
</script>

<template>
  <article class="card stack" :class="proposal.safety ? 'banner-stop' : ''">
    <p class="kicker">{{ proposal.needsMedicalConfirmation ? 'Needs your confirmation' : 'Suggestion' }}</p>
    <h2>{{ proposal.title }}</h2>
    <p>{{ proposal.reason }}</p>
    <p v-if="proposal.safety" class="fine"><strong>{{ proposal.safety.message }}</strong></p>
    <ul v-if="proposal.changes.length" class="steps">
      <li v-for="change in proposal.changes.slice(0, 6)" :key="change.sessionId">
        {{ formatUkDate(change.before.date) }} {{ RUN_LABEL[change.before.type] }}
        {{ change.before.plannedMetres != null ? formatKm(change.before.plannedMetres) + ' km' : '' }}
        →
        {{ RUN_LABEL[change.after.type] }}
        {{ change.after.plannedMetres != null ? formatKm(change.after.plannedMetres) + ' km' : '' }}
        · {{ change.after.status }}
      </li>
    </ul>
    <p v-if="proposal.changes.length > 6" class="fine">{{ proposal.changes.length - 6 }} more sessions are in this suggestion.</p>
    <p v-if="proposal.goalReview" class="fine">{{ proposal.goalReview.message }}</p>
    <p class="fine">
      Projected mileage for the affected week: {{ formatKm(proposal.projectedMetres) }} km.
      {{ proposal.unchanged.length }} other session{{ proposal.unchanged.length === 1 ? '' : 's' }} in view stay as they are.
    </p>
    <div class="cluster no-print">
      <button type="button" class="btn btn-primary" @click="emit('apply')">
        {{ proposal.changes.length === 0 ? 'Use the conservative goal' : 'Apply this' }}
      </button>
      <button v-if="proposal.rule !== 'safety'" type="button" class="btn btn-secondary" @click="emit('dismiss')">Not now</button>
    </div>
  </article>
</template>
