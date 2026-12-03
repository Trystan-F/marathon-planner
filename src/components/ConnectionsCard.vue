<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { fetchSyncStatus, type ConnectionStatus } from '../domain/sync/client';
import { usePlanner } from '../stores/planner';

const planner = usePlanner();
const route = useRoute();
const status = ref<ConnectionStatus | null>(null);
const note = ref('');
const code = ref('');

const connectedNote = route.query.connected;
if (connectedNote === 'whoop') note.value = 'WHOOP connected.';
if (connectedNote === 'error') note.value = 'WHOOP connect did not finish. Try again.';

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
  } catch (error) {
    note.value = error instanceof Error ? error.message : 'Could not reach the worker.';
  }
}

async function connectWhoop(): Promise<void> {
  const error = await planner.connectWhoop();
  if (error) note.value = error;
}

async function sendCode(): Promise<void> {
  const error = await planner.sendGarminCode(code.value);
  note.value = error ?? 'Garmin accepted the code. Sync now to pull runs.';
  if (!error) code.value = '';
  await refresh();
}

async function disconnect(provider: 'garmin' | 'whoop'): Promise<void> {
  const error = await planner.disconnectSync(provider);
  note.value = error ?? (provider === 'garmin' ? 'Garmin session cleared. The next sync signs in again.' : 'WHOOP disconnected. Saved activities stay on this phone.');
  await refresh();
}

onMounted(() => {
  void refresh();
});
</script>

<template>
  <section class="card stack">
    <p class="kicker">Sync</p>
    <h2>Connections</h2>
    <p class="fine">Garmin signs in on the worker. WHOOP uses Connect. This phone keeps only the worker address and access token.</p>
    <label class="field"><span>Worker URL</span><input v-model="planner.data.sync.workerUrl" inputmode="url" autocomplete="off" placeholder="https://marathon-sync.example.workers.dev" /></label>
    <label class="field"><span>Access token</span><input v-model="planner.data.sync.accessToken" type="password" autocomplete="off" /></label>
    <p v-if="note" class="banner banner-info" role="status">{{ note }}</p>
    <article class="inset">
      <p class="kicker">Garmin</p>
      <p class="stat-sm">{{ status?.garmin.connected ? 'On' : 'Off' }}</p>
      <p class="fine">{{ status?.garmin.configured ? 'Login is on the worker' : 'Email and password are not set on the worker' }}</p>
      <p class="fine">Last good sync {{ stamp(status?.garmin.lastSyncedAt) }}</p>
      <p v-if="status?.garmin.lastError" class="banner banner-stop" role="alert">{{ status.garmin.lastError }}</p>
      <label v-if="status?.garmin.needsCode" class="field"><span>Verification code</span><input v-model="code" inputmode="numeric" autocomplete="one-time-code" /></label>
      <div class="cluster">
        <button v-if="status?.garmin.needsCode" type="button" class="btn btn-primary" @click="sendCode">Send code</button>
        <button v-if="status?.garmin.connected" type="button" class="btn btn-secondary" @click="disconnect('garmin')">Clear session</button>
      </div>
    </article>
    <article class="inset">
      <p class="kicker">WHOOP</p>
      <p class="stat-sm">{{ status?.whoop.connected ? 'On' : 'Off' }}</p>
      <p class="fine">Last good sync {{ stamp(status?.whoop.lastSyncedAt) }}</p>
      <p v-if="status?.whoop.lastError" class="banner banner-stop" role="alert">{{ status.whoop.lastError }}</p>
      <div class="cluster">
        <button type="button" class="btn btn-primary" @click="connectWhoop">Connect WHOOP</button>
        <button v-if="status?.whoop.connected" type="button" class="btn btn-secondary" @click="disconnect('whoop')">Disconnect</button>
      </div>
    </article>
  </section>
</template>
