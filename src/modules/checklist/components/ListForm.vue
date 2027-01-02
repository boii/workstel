<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { hasDepartmentChoice } from '../../../shared/department-choice';
import ModuleDialog from '../../../shared/module-dialog.vue';
import { errorMessage, useChecklistMessages } from '../composables/useChecklistMessages';
import type { DayList, ListInput } from '../types';
import { nameLength, parseItems, validateList } from '../validation';
import type { ListField, ValidationError } from '../validation';

const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  list: DayList | null;
  departments: { id: string; name: string }[];
  save: (input: ListInput) => Promise<void>;
}>();
const messages = useChecklistMessages();
const draft = ref({ name: '', departmentId: '', items: '' });
const errors = ref<Partial<Record<ListField, ValidationError>>>({});
const saving = ref(false);
const failure = ref('');
const initial = ref('');
const dirty = computed(() => JSON.stringify(draft.value) !== initial.value);
// A list keeps its department: its earlier days belong there.
const departmentChoice = computed(
  () => !props.list && hasDepartmentChoice(props.departments.map((d) => d.id)),
);
const currentItems = computed(() => props.list?.items.filter((item) => item.listed) ?? []);
watch(open, (value) => {
  if (!value) return;
  draft.value = {
    name: props.list?.name ?? '',
    departmentId: props.list?.departmentId ?? props.departments[0]?.id ?? '',
    items: currentItems.value.map((item) => item.text).join('\n'),
  };
  initial.value = JSON.stringify(draft.value);
  errors.value = {};
  failure.value = '';
});
async function submit() {
  if (saving.value) return;
  const input: ListInput = {
    name: draft.value.name.trim(),
    departmentId: draft.value.departmentId,
    items: parseItems(draft.value.items, currentItems.value),
  };
  errors.value = validateList(input);
  const invalid = Object.keys(errors.value)[0];
  if (invalid) {
    document.getElementById('checklist-' + invalid)?.focus();
    return;
  }
  saving.value = true;
  failure.value = '';
  try {
    await props.save(input);
    open.value = false;
  } catch (error) {
    failure.value = errorMessage(messages.value, error);
  } finally {
    saving.value = false;
  }
}
const fieldError = (field: ListField) =>
  errors.value[field] ? messages.value[errors.value[field]!] : '';
</script>
<template>
  <ModuleDialog
    v-model="open"
    :title="list ? messages.edit : messages.add"
    :busy="saving"
    :dirty="dirty"
    fullscreen
  >
    <v-form
      id="checklist-list-form"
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
      <label
        for="checklist-name"
        class="field-label mt-0"
        >{{ messages.name }}</label
      ><v-text-field
        id="checklist-name"
        v-model="draft.name"
        :disabled="saving"
        :placeholder="messages.namePlaceholder"
        :maxlength="nameLength"
        :autofocus="!list"
        :error-messages="fieldError('name')"
      />
      <template v-if="departmentChoice">
        <label
          for="checklist-departmentId"
          class="field-label"
          >{{ messages.department }}</label
        ><v-select
          id="checklist-departmentId"
          v-model="draft.departmentId"
          :disabled="saving"
          :items="departments"
          item-title="name"
          item-value="id"
          :error-messages="fieldError('departmentId')"
        />
      </template>
      <label
        for="checklist-items"
        class="field-label"
        >{{ messages.items }}</label
      ><v-textarea
        id="checklist-items"
        v-model="draft.items"
        :disabled="saving"
        :placeholder="messages.itemsPlaceholder"
        :hint="list ? messages.itemsEditHint : messages.itemsHint"
        persistent-hint
        rows="8"
        auto-grow
        :error-messages="fieldError('items')"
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
        form="checklist-list-form"
        :loading="saving"
        >{{ messages.save }}</v-btn
      >
    </template>
  </ModuleDialog>
</template>
