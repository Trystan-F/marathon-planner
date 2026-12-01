import { createPinia } from 'pinia';
import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router';
import { usePlanner } from './stores/planner';
import './styles.css';

async function start(): Promise<void> {
  const app = createApp(App);
  const pinia = createPinia();
  app.use(pinia);
  app.use(router);

  const planner = usePlanner();
  await planner.hydrate();
  await router.isReady();
  if (!planner.data.onboarded && router.currentRoute.value.name !== 'onboarding') {
    await router.replace({ name: 'onboarding' });
  }
  app.mount('#app');
}

void start();
