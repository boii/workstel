<script setup lang="ts">
import { ref, watch } from 'vue';
import ModuleDialog from '../../../shared/module-dialog.vue';
import { errorMessage, useAcCareMessages } from '../composables/useAcCareMessages';
import type { AcUnit } from '../types';
import type { checkQuickFinish } from '../validation';

type Check = ReturnType<typeof checkQuickFinish>;

/** Confirms a due filter cleaning without the full form. Service records cannot be undone. */
const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  unit: AcUnit | null;
  /** Checks the unit again, then saves. Anything but 'ok' means that this try saved nothing;
   * 'unsure' that an earlier try may have been saved. */
  finish: (idempotencyKey: string) => Promise<Check>;
}>();
const messages = useAcCareMessages();
const saving = ref(false);
const failure = ref('');
const blocked = ref<Exclude<Check, 'ok'> | null>(null);
const blockedKeys = {
  problem: 'finishProblem',
  changed: 'finishChanged',
  unsure: 'finishUnsure',
} as const;
// One key per opened dialog, so a retry after a network error is not recorded twice.
let idempotencyKey = '';
watch(open, (value) => {
  if (!value) return;
  failure.value = '';
  blocked.value = null;
  idempotencyKey = crypto.randomUUID();
});
async function confirm() {
  if (saving.value || !props.unit) return;
  saving.value = true;
  failure.value = '';
  try {
    const result = await props.finish(idempotencyKey);
    if (result === 'ok') open.value = false;
    else blocked.value = result;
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
    <v-alert
      v-if="blocked"
      type="warning"
      variant="tonal"
      role="alert"
      class="ac-warning"
      >{{ messages[blockedKeys[blocked]] }}</v-alert
    >
    <template v-else
      ><p>{{ messages.finishText }}</p>
      <p class="ac-hint">{{ messages.finishIssue }}</p></template
    >
    <template
      v-if="blocked"
      #actions="{ close }"
      ><v-btn
        color="primary"
        variant="flat"
        @click="close"
        >{{ messages.finishBack }}</v-btn
      ></template
    >
  </ModuleDialog>
</template>
