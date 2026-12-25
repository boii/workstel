<script setup lang="ts">
import { ref, watch } from 'vue';
import ModuleDialog from '../../../shared/module-dialog.vue';
import { errorMessage, useAcCareMessages } from '../composables/useAcCareMessages';
import type { AcUnit, ServiceInput, ServiceOutcome } from '../types';
import { quickFilterInput } from '../validation';

/** Confirms a due filter cleaning without the full form. Service records cannot be undone. */
const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  unit: AcUnit | null;
  record: (input: ServiceInput, idempotencyKey: string) => Promise<ServiceOutcome>;
}>();
const messages = useAcCareMessages();
const saving = ref(false);
const failure = ref('');
// One key per opened dialog, so a retry after a network error is not recorded twice.
let idempotencyKey = '';
watch(open, (value) => {
  if (!value) return;
  failure.value = '';
  idempotencyKey = crypto.randomUUID();
});
async function confirm() {
  if (saving.value || !props.unit) return;
  saving.value = true;
  failure.value = '';
  try {
    await props.record(quickFilterInput(), idempotencyKey);
    open.value = false;
  } catch (error) {
    failure.value = errorMessage(messages.value, error);
  } finally {
    saving.value = false;
  }
}
</script>
<template>
  <ModuleDialog
    v-model="open"
    :title="messages.finishTitle"
    :subtitle="unit ? unit.code + ' · ' + unit.location : ''"
    :busy="saving"
    :confirm-label="messages.finishConfirm"
    @confirm="confirm"
  >
    <v-alert
      v-if="failure"
      type="error"
      variant="tonal"
      role="alert"
      class="mb-4"
      >{{ failure }}</v-alert
    >
    <p>{{ messages.finishText }}</p>
    <p class="ac-hint">{{ messages.finishIssue }}</p>
  </ModuleDialog>
</template>
