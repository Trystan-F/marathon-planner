<script setup lang="ts">
defineProps<{
  status: '' | 'sending' | 'done' | 'error' | 'partial' | 'mfa';
  message: string;
  lines: readonly string[];
  mfaMethod: string;
}>();

const code = defineModel<string>({ default: '' });
const emit = defineEmits<{ submit: [] }>();
</script>

<template>
  <div v-if="message || lines.length || status === 'mfa'" class="stack">
    <p
      v-if="message"
      class="banner"
      :class="status === 'error' ? 'banner-stop' : status === 'done' ? 'banner-info' : 'banner-warn'"
      role="status"
    >{{ message }}</p>
    <ul v-if="lines.length">
      <li v-for="line in lines" :key="line">{{ line }}</li>
    </ul>
    <form v-if="status === 'mfa'" class="card stack" @submit.prevent="emit('submit')">
      <label class="field"><span>Garmin verification code ({{ mfaMethod }})</span><input v-model="code" inputmode="numeric" autocomplete="one-time-code" /></label>
      <button class="btn btn-primary" type="submit">Verify and send</button>
    </form>
  </div>
</template>
