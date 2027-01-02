<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import ModuleDialog from '../shared/module-dialog.vue';
import { dialogWidth } from '../shared/dialog-widths';
import { t } from '../i18n';
import type { MessageKey } from '../i18n';
import { signInRequest } from './recent-sign-in';
import type { useAuth } from './useAuth';

/** The one window that asks for a recent sign-in (SEC-23), for the shell and every module. */
const props = defineProps<{ auth: ReturnType<typeof useAuth> }>();
const route = useRoute();
const password = ref('');
const failure = ref<MessageKey | ''>('');
const busy = ref(false);
const open = computed({
  get: () => !!signInRequest.value,
  set: (value) => {
    if (!value) signInRequest.value?.answer(false);
  },
});
watch(open, () => {
  password.value = '';
  failure.value = '';
  // The refusal can arrive after signing out.
  if (!props.auth.authenticated.value) open.value = false;
});
// Nothing may run later for a page that was left, a session that ended or another account.
watch(
  [() => route.path, () => props.auth.authenticated.value, () => props.auth.email.value],
  () => (open.value = false),
);

const focusPassword = () => document.getElementById('confirm-sign-in-password')?.focus();
async function fail(message: MessageKey) {
  failure.value = message;
  // The field was disabled while checking and lost its focus.
  await nextTick();
  focusPassword();
}
async function submit() {
  const request = signInRequest.value;
  if (busy.value || !request) return;
  if (!password.value) return fail('confirmSignInEmpty');
  busy.value = true;
  failure.value = '';
  const result = await props.auth.confirmPassword(password.value);
  password.value = '';
  busy.value = false;
  if (signInRequest.value !== request) return;
  if (result === 'confirmed') request.answer(true);
  else void fail(result);
}
async function google() {
  failure.value = '';
  await props.auth.google();
  if (props.auth.failure.value) failure.value = 'confirmSignInFailed';
}
</script>
<template>
  <ModuleDialog
    v-model="open"
    :title="t('confirmSignInTitle')"
    :subtitle="auth.email.value"
    :busy="busy"
    :width="dialogWidth.md"
    @after-enter="focusPassword"
  >
    <v-form
      id="confirm-sign-in-form"
      @submit.prevent="submit"
    >
      <v-alert
        v-if="failure"
        type="error"
        variant="tonal"
        density="compact"
        role="alert"
        class="mb-3"
        >{{ t(failure) }}</v-alert
      >
      <p class="confirm-sign-in-hint">{{ t('confirmSignInHint') }}</p>
      <!-- Tells a password manager which account this is. -->
      <input
        :value="auth.email.value"
        type="text"
        autocomplete="username"
        readonly
        hidden
      />
      <label
        for="confirm-sign-in-password"
        class="field-label"
        >{{ t('confirmSignInPassword') }}</label
      ><v-text-field
        id="confirm-sign-in-password"
        v-model="password"
        type="password"
        autocomplete="current-password"
        maxlength="128"
        autofocus
        :disabled="busy"
        hide-details
      />
    </v-form>
    <template v-if="auth.googleEnabled.value">
      <v-btn
        block
        variant="tonal"
        prepend-icon="mdi-shield-account-outline"
        class="confirm-sign-in-google"
        :loading="auth.busy.value"
        :disabled="busy"
        @click="google"
        >{{ t('googleSignIn') }}</v-btn
      >
      <p class="confirm-sign-in-hint">{{ t('confirmSignInGoogleHint') }}</p>
    </template>
    <template #actions="{ close }">
      <v-btn
        variant="text"
        :disabled="busy"
        @click="close"
        >{{ t('cancelAction') }}</v-btn
      ><v-btn
        color="primary"
        type="submit"
        form="confirm-sign-in-form"
        :loading="busy"
        >{{ t('confirmSignInAction') }}</v-btn
      >
    </template>
  </ModuleDialog>
</template>
<style scoped>
.confirm-sign-in-hint {
  font-size: var(--workstel-font-sm);
  line-height: var(--workstel-leading-relaxed);
  color: var(--workstel-text-secondary);
}
.confirm-sign-in-google {
  margin-block: var(--workstel-space-4) var(--workstel-space-2);
}
@media (max-width: 680px) {
  .confirm-sign-in-google {
    min-height: var(--workstel-touch-target);
  }
}
</style>
