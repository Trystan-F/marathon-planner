<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { fetchSyncStatus, type ConnectionStatus } from '../domain/sync/client';
import { usePlanner } from '../stores/planner';

const planner = usePlanner();
const route = useRoute();
const status = ref<ConnectionStatus | null>(null);
const note = ref('');

const connectedNote = route.query.connected;
if (connectedNote === 'strava' || connectedNote === 'whoop') note.value = `${connectedNote === 'strava' ? 'Strava' : 'WHOOP'} connected.`;
if (connectedNote === 'error') note.value = 'Connect did not finish. Try again.';

function stamp(value: string | null | undefined): string {
  if (!value) return 'Not synced yet';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not synced yet';
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(date);
}

async function refresh(): Promise<void> {
  if (!planner.data.sync.workerUrl.trim() || !planner.data.sync.accessToken.trim()) {
    status.value = null;
    return;
  }
  try {
    status.value = await fetchSyncStatus(planner.data.sync.workerUrl, planner.data.sync.accessToken);
    note.value = note.value || '';
  } catch (error) {
    note.value = error instanceof Error ? error.message : 'Could not reach the worker.';
  }
}

async function connect(provider: 'strava' | 'whoop'): Promise<void> {
  const error = await planner.connectProvider(provider);
  if (error) note.value = error;
}

async function disconnect(provider: 'strava' | 'whoop'): Promise<void> {
  const error = await planner.disconnectSync(provider);
  note.value = error ?? `${provider === 'strava' ? 'Strava' : 'WHOOP'} disconnected on the worker. Saved activities stay on this phone.`;
  await refresh();
}

onMounted(() => {
  void refresh();
});
</script>

<template>
  <section class="card stack">
    <h2>Connections</h2>
    <p class="fine">Strava and WHOOP sign-in stays on your worker. This phone only stores the worker address and access token.</p>
    <label class="field"><span>Worker URL</span><input v-model="planner.data.sync.workerUrl" inputmode="url" autocomplete="off" placeholder="https://marathon-sync.example.workers.dev" /></label>
    <label class="field"><span>Access token</span><input v-model="planner.data.sync.accessToken" type="password" autocomplete="off" /></label>
    <p v-if="note" class="fine" role="status">{{ note }}</p>
    <article class="stack">
      <h3>Strava</h3>
      <p class="fine">{{ status?.strava.connected ? 'Connected' : 'Not connected' }} · {{ stamp(status?.strava.lastSyncedAt ?? planner.data.sync.lastSyncedAt) }}</p>
      <div class="cluster">
        <button type="button" class="btn btn-primary" @click="connect('strava')">Connect Strava</button>
        <button v-if="status?.strava.connected" type="button" class="btn btn-ghost" @click="disconnect('strava')">Disconnect</button>
      </div>
    </article>
    <article class="stack">
      <h3>WHOOP</h3>
      <p class="fine">{{ status?.whoop.connected ? 'Connected' : 'Not connected' }} · {{ stamp(status?.whoop.lastSyncedAt ?? planner.data.sync.lastSyncedAt) }}</p>
      <div class="cluster">
        <button type="button" class="btn btn-primary" @click="connect('whoop')">Connect WHOOP</button>
        <button v-if="status?.whoop.connected" type="button" class="btn btn-ghost" @click="disconnect('whoop')">Disconnect</button>
      </div>
    </article>
  </section>
</template>
