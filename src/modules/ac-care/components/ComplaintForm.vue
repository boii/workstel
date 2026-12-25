<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import ModuleDialog from '../../../shared/module-dialog.vue';
import { complaintKeys, errorMessage, useAcCareMessages } from '../composables/useAcCareMessages';
import { complaintKinds } from '../types';
import type { AcUnit, ComplaintKind } from '../types';

const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  /** The unit of the row, or null to let the user pick one of `units`. */
  unit: AcUnit | null;
  units: AcUnit[];
  record: (
    unit: AcUnit,
    kind: ComplaintKind,
    note: string,
    idempotencyKey: string,
  ) => Promise<void>;
}>();
const messages = useAcCareMessages();
const unitId = ref<string | null>(null);
const unitError = ref('');
const kind = ref<ComplaintKind>('not-cold');
const note = ref('');
const noteError = ref('');
const saving = ref(false);
const failure = ref('');
const dirty = computed(() => !!unitId.value || kind.value !== 'not-cold' || !!note.value.trim());
// One key per chosen unit, so a retry is not recorded twice and another unit is never mistaken for one.
const keys = new Map<string, string>();
function keyFor(id: string) {
  const key = keys.get(id) ?? crypto.randomUUID();
  keys.set(id, key);
  return key;
}
watch(open, (value) => {
  if (!value) return;
  unitId.value = null;
  unitError.value = '';
  kind.value = 'not-cold';
  note.value = '';
  noteError.value = '';
  failure.value = '';
  keys.clear();
});
async function submit() {
  if (saving.value) return;
  const unit = props.unit ?? props.units.find((row) => row.id === unitId.value);
  unitError.value = unit ? '' : messages.value.required;
  noteError.value =
    kind.value === 'other' && !note.value.trim()
      ? messages.value.required
      : note.value.length > 500
        ? messages.value.tooLong
        : '';
  if (!unit) {
    document.getElementById('ac-complaint-unit')?.focus();
    return;
  }
  if (noteError.value) {
    document.getElementById('ac-complaint-note')?.focus();
    return;
  }
  saving.value = true;
  failure.value = '';
  try {
    await props.record(unit, kind.value, note.value, keyFor(unit.id));
    open.value = false;
  } catch (error) {
    failure.value = errorMessage(messages.value, error);
  } finally {
    saving.value = false;
  }
}
const unitItems = computed(() =>
  props.units.map((row) => ({ value: row.id, title: row.code + ' · ' + row.location })),
);
const kindItems = computed(() =>
  complaintKinds.map((value) => ({ value, title: messages.value[complaintKeys[value]] })),
);
</script>
<template>
  <ModuleDialog
    v-model="open"
    :title="messages.complaintTitle"
    :subtitle="unit ? unit.code + ' · ' + unit.location : ''"
    :busy="saving"
    :dirty="dirty"
  >
    <v-form
      id="ac-complaint-form"
      @submit.prevent="submit"
    >
      <v-alert
        v-if="failure"
        type="error"
        variant="tonal"
        role="alert"
        class="mb-4"
        >{{ failure }}</v-alert
      >
      <template v-if="!unit"
        ><label
          for="ac-complaint-unit"
          class="field-label ac-first-label"
          >{{ messages.complaintUnit }}</label
        ><v-autocomplete
          id="ac-complaint-unit"
          v-model="unitId"
          :items="unitItems"
          :placeholder="messages.search"
          :no-data-text="messages.noResults"
          :disabled="saving"
          :error-messages="unitError"
          @update:model-value="unitError = ''"
      /></template>
      <label
        for="ac-complaint-kind"
        class="field-label"
        :class="{ 'ac-first-label': unit }"
        >{{ messages.complaintKind }}</label
      ><v-select
        id="ac-complaint-kind"
        v-model="kind"
        :items="kindItems"
        :disabled="saving"
      />
      <label
        for="ac-complaint-note"
        class="field-label"
        >{{ messages.complaintNote }}</label
      ><v-textarea
        id="ac-complaint-note"
        v-model="note"
        :disabled="saving"
        rows="2"
        auto-grow
        maxlength="500"
        :hint="kind === 'other' ? '' : messages.optional"
        persistent-hint
        :error-messages="noteError"
      />
    </v-form>
    <template #actions="{ close }">
      <v-btn
        variant="text"
        :disabled="saving"
        @click="close"
        >{{ messages.cancel }}</v-btn
      ><v-btn
        color="primary"
        type="submit"
        form="ac-complaint-form"
        :loading="saving"
        @click.prevent="submit"
        >{{ messages.reportComplaint }}</v-btn
      >
    </template>
  </ModuleDialog>
</template>
