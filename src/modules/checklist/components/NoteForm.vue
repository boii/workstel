<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { dialogWidth } from '../../../shared/dialog-widths';
import ModuleDialog from '../../../shared/module-dialog.vue';
import { errorMessage, useChecklistMessages } from '../composables/useChecklistMessages';
import type { DayItem } from '../types';
import { noteLength } from '../validation';

type NoteAction = 'issue' | 'redo' | 'open';

/** The note with a problem, or with the request to do the work again. */
const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  item: DayItem | null;
  /** Asks for the work again instead of reporting a problem. */
  redo: boolean;
  save: (action: NoteAction, note: string) => Promise<void>;
}>();
const messages = useChecklistMessages();
const note = ref('');
const saving = ref<NoteAction | null>(null);
const failure = ref('');
const reported = computed(() => !props.redo && props.item?.state === 'issue');
const before = computed(() => (props.redo ? '' : (props.item?.note ?? '')));
const title = computed(() =>
  props.redo
    ? messages.value.redo
    : reported.value
      ? messages.value.editProblem
      : messages.value.reportProblem,
);
watch(open, (value) => {
  if (!value) return;
  note.value = before.value;
  failure.value = '';
});
async function submit(action: NoteAction) {
  if (saving.value) return;
  saving.value = action;
  failure.value = '';
  try {
    await props.save(action, action === 'open' ? '' : note.value.trim());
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
    :title="title"
    :subtitle="item?.text"
    :width="dialogWidth.md"
    :busy="!!saving"
    :dirty="note !== before"
  >
    <v-form
      id="checklist-note-form"
      @submit.prevent="submit(redo ? 'redo' : 'issue')"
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
        :placeholder="redo ? messages.redoPlaceholder : messages.notesPlaceholder"
        :hint="redo ? messages.redoHint : messages.notesHint"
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
        form="checklist-note-form"
        :disabled="saving === 'open'"
        :loading="!!saving && saving !== 'open'"
        >{{ redo ? messages.askRedo : messages.saveProblem }}</v-btn
      >
    </template>
  </ModuleDialog>
</template>
