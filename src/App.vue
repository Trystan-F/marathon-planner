<script setup lang="ts">
import { computed, onMounted, onUnmounted, watch } from 'vue';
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
      treadmill: 'Treadmill',
      log: 'Log a run',
      'log-session': 'Log a run',
      'log-edit': 'Edit log',
      progress: 'Progress',
      review: 'Weekly review',
      stats: 'Stats',
      activity: 'Activity',
      settings: 'Settings',
    };
    const page = titles[String(name)] ?? 'Marathon Planner';
    document.title = `${page} · Marathon Planner`;
  },
  { immediate: true },
);

function placeNavAboveBrowserChrome(): void {
  const viewport = window.visualViewport;
  const overlap = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
  document.documentElement.style.setProperty('--browser-bottom', `${overlap}px`);
}

onMounted(() => {
  if (planner.data.onboarded) void planner.syncConnections(false);
  placeNavAboveBrowserChrome();
  window.visualViewport?.addEventListener('resize', placeNavAboveBrowserChrome);
  window.visualViewport?.addEventListener('scroll', placeNavAboveBrowserChrome);
  window.addEventListener('orientationchange', placeNavAboveBrowserChrome);
});

onUnmounted(() => {
  window.visualViewport?.removeEventListener('resize', placeNavAboveBrowserChrome);
  window.visualViewport?.removeEventListener('scroll', placeNavAboveBrowserChrome);
  window.removeEventListener('orientationchange', placeNavAboveBrowserChrome);
});
</script>

<template>
  <p v-if="booting" class="boot">Loading your planner…</p>
  <AppShell v-else />
</template>
