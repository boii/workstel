<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { dialogWidth } from '../../../shared/dialog-widths';
import ModuleDialog from '../../../shared/module-dialog.vue';
import { errorMessage, useChecklistMessages } from '../composables/useChecklistMessages';
import type { DayItem, ItemState } from '../types';
import { noteLength } from '../validation';

const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  item: DayItem | null;
  save: (state: ItemState, note: string) => Promise<void>;
}>();
const messages = useChecklistMessages();
const note = ref('');
const saving = ref<ItemState | null>(null);
const failure = ref('');
const reported = computed(() => props.item?.state === 'issue');
watch(open, (value) => {
  if (!value) return;
  note.value = props.item?.note ?? '';
  failure.value = '';
});
async function submit(state: ItemState) {
  if (saving.value) return;
  saving.value = state;
  failure.value = '';
  try {
    await props.save(state, state === 'issue' ? note.value.trim() : '');
    open.value = false;
  } catch (error) {
    failure.value = errorMessage(messages.value, error);
  } finally {
    saving.value = null;
  }
}
</script>
<template>
  <ModuleDialog
    v-model="open"
    :title="reported ? messages.editProblem : messages.reportProblem"
    :subtitle="item?.text"
    :width="dialogWidth.md"
    :busy="!!saving"
    :dirty="note !== (item?.note ?? '')"
  >
    <v-form
      id="checklist-problem-form"
      @submit.prevent="submit('issue')"
    >
      <v-alert
        v-if="failure"
        type="error"
        variant="tonal"
        role="alert"
        class="mb-4"
        >{{ failure }}</v-alert
      >
      <label
        for="checklist-note"
        class="field-label mt-0"
        >{{ messages.notes }}</label
      ><v-textarea
        id="checklist-note"
        v-model="note"
        :disabled="!!saving"
        :placeholder="messages.notesPlaceholder"
        :hint="messages.notesHint"
        persistent-hint
        rows="3"
        auto-grow
        autofocus
        :maxlength="noteLength"
      />
      <v-btn
        v-if="reported"
        variant="text"
        class="mt-2"
        prepend-icon="mdi-close-circle-outline"
        :disabled="!!saving"
        :loading="saving === 'open'"
        @click="submit('open')"
        >{{ messages.removeProblem }}</v-btn
      >
    </v-form>
    <template #actions="{ close }">
      <v-btn
        variant="text"
        :disabled="!!saving"
        @click="close"
        >{{ messages.cancel }}</v-btn
      ><v-btn
        color="primary"
        type="submit"
        form="checklist-problem-form"
        :disabled="saving === 'open'"
        :loading="saving === 'issue'"
        >{{ messages.saveProblem }}</v-btn
      >
    </template>
  </ModuleDialog>
</template>
