<script setup lang="ts">
import { computed, watch } from 'vue';
import { useRoute } from 'vue-router';
import AppShell from './components/AppShell.vue';
import { usePlanner } from './stores/planner';

const planner = usePlanner();
const route = useRoute();
const booting = computed(() => !planner.hydrated);

watch(
  () => route.name,
  (name) => {
    const titles: Record<string, string> = {
      today: 'Today',
      onboarding: 'Set up',
      calendar: 'Plan',
      session: 'Session',
      log: 'Log a run',
      'log-session': 'Log a run',
      'log-edit': 'Edit log',
      progress: 'Progress',
      settings: 'Settings',
    };
    const page = titles[String(name)] ?? 'Marathon Planner';
    document.title = `${page} · Marathon Planner`;
  },
  { immediate: true },
);
</script>

<template>
  <p v-if="booting" class="boot">Loading your planner…</p>
  <AppShell v-else />
</template>
