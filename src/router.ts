import { createRouter, createWebHashHistory } from 'vue-router';
import { usePlanner } from './stores/planner';
import CalendarView from './views/CalendarView.vue';
import DashboardView from './views/DashboardView.vue';
import LogView from './views/LogView.vue';
import OnboardingView from './views/OnboardingView.vue';
import ProgressView from './views/ProgressView.vue';
import ReviewView from './views/ReviewView.vue';
import SessionView from './views/SessionView.vue';
import TreadmillView from './views/TreadmillView.vue';
import SettingsView from './views/SettingsView.vue';

export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [
    { path: '/', name: 'today', component: DashboardView },
    { path: '/onboarding', name: 'onboarding', component: OnboardingView },
    { path: '/calendar', name: 'calendar', component: CalendarView },
    { path: '/session/:id', name: 'session', component: SessionView },
    { path: '/session/:id/treadmill', name: 'treadmill', component: TreadmillView },
    { path: '/log', name: 'log', component: LogView },
    { path: '/log/session/:sessionId', name: 'log-session', component: LogView },
    { path: '/log/edit/:logId', name: 'log-edit', component: LogView },
    { path: '/progress', name: 'progress', component: ProgressView },
    { path: '/review', name: 'review', component: ReviewView },
    { path: '/stats', name: 'stats', component: () => import('./views/StatsView.vue') },
    { path: '/activity/:id', name: 'activity', component: () => import('./views/ActivityView.vue') },
    { path: '/settings', name: 'settings', component: SettingsView },
    { path: '/:pathMatch(.*)*', redirect: { name: 'today' } },
  ],
  scrollBehavior() {
    return { top: 0 };
  },
});

router.beforeEach((to) => {
  const planner = usePlanner();
  if (!planner.hydrated) return true;
  if (!planner.data.onboarded && to.name !== 'onboarding') return { name: 'onboarding' };
  if (planner.data.onboarded && to.name === 'onboarding') return { name: 'today' };
  return true;
});
