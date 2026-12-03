<script setup lang="ts">
import { computed } from 'vue';
import { RouterLink, RouterView, useRoute } from 'vue-router';
import { usePlanner } from '../stores/planner';

const route = useRoute();
const planner = usePlanner();
const showNav = computed(() => planner.data.onboarded && route.name !== 'onboarding');

function current(name: string): 'page' | undefined {
  if (name === 'stats' && (route.name === 'stats' || route.name === 'activity')) return 'page';
  return route.name === name ? 'page' : undefined;
}
</script>

<template>
  <div class="shell">
    <a class="skip" href="#content">Skip to content</a>
    <header v-if="showNav" class="topbar">
      <RouterLink class="brand" :to="{ name: 'today' }">
        <small>Training</small>
        <strong>Marathon Planner</strong>
      </RouterLink>
      <RouterLink class="btn btn-primary no-print" :to="{ name: 'log' }">Log a run</RouterLink>
    </header>
    <nav v-if="showNav" class="nav" aria-label="Primary">
      <div class="wordmark-desktop">
        <small>Training</small>
        <strong>Marathon Planner</strong>
      </div>
      <RouterLink :to="{ name: 'today' }" :aria-current="current('today')">Today</RouterLink>
      <RouterLink :to="{ name: 'calendar' }" :aria-current="current('calendar')">Plan</RouterLink>
      <RouterLink :to="{ name: 'stats' }" :aria-current="current('stats')">Stats</RouterLink>
      <RouterLink :to="{ name: 'progress' }" :aria-current="current('progress')">Progress</RouterLink>
      <RouterLink :to="{ name: 'settings' }" :aria-current="current('settings')">Settings</RouterLink>
    </nav>
    <main id="content" class="main">
      <p v-if="planner.persistError" class="banner banner-warn" role="status">{{ planner.persistError }}</p>
      <RouterView v-slot="{ Component }">
        <Transition name="rise" mode="out-in">
          <component :is="Component" />
        </Transition>
      </RouterView>
    </main>
  </div>
</template>
