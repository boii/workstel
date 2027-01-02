<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { t } from '../../../i18n';
import { dialogWidth } from '../../../shared/dialog-widths';
import ModuleDialog from '../../../shared/module-dialog.vue';
import {
  errorMessage,
  factLine,
  historyKeys,
  useChecklistMessages,
} from '../composables/useChecklistMessages';
import type { CheckAction, DayItem, HistoryEntry } from '../types';

/** What was recorded for a task, and for done work what a colleague can say about it. */
const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  item: DayItem | null;
  day: string;
  /** This person may fill in the list on this day. */
  editable: boolean;
  load: (signal: AbortSignal) => Promise<HistoryEntry[]>;
  check: (action: CheckAction) => Promise<void>;
}>();
const emit = defineEmits<{ redo: []; report: [] }>();
const messages = useChecklistMessages();
const entries = ref<HistoryEntry[]>([]);
const loading = ref(false);
const historyFailure = ref('');
const saving = ref(false);
const failure = ref('');
const choices = computed(() => props.editable && props.item?.state === 'done');
let controller: AbortController | null = null;

async function fetchHistory() {
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  loading.value = true;
  historyFailure.value = '';
  try {
    const result = await props.load(signal);
    if (!signal.aborted) entries.value = result;
  } catch (error) {
    if (!signal.aborted) historyFailure.value = errorMessage(messages.value, error);
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}
watch(open, (value) => {
  if (!value) return controller?.abort();
  entries.value = [];
  failure.value = '';
  void fetchHistory();
});
async function submit(action: CheckAction) {
  if (saving.value) return;
  saving.value = true;
  failure.value = '';
  try {
    await props.check(action);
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
    :title="choices ? messages.alreadyDone : messages.history"
    :subtitle="item?.text"
    :width="dialogWidth.md"
    :busy="saving"
  >
    <template v-if="item && choices">
      <v-alert
        v-if="failure"
        type="error"
        variant="tonal"
        role="alert"
        class="mb-4"
        >{{ failure }}</v-alert
      >
      <p>{{ factLine(messages.done, item.byName, item.at, day) }}</p>
      <p v-if="item.checkedAt">
        {{ factLine(messages.checked, item.checkedBy, item.checkedAt, day) }}
      </p>
      <p
        v-if="item.mine && item.checkedAt"
        class="checklist-explain"
      >
        {{ messages.tickStays }}
      </p>
      <div class="checklist-choices">
        <v-btn
          v-if="!item.mine && !item.checkedAt"
          color="primary"
          prepend-icon="mdi-check-all"
          :loading="saving"
          @click="submit('checked')"
          >{{ messages.markChecked }}</v-btn
        >
        <v-btn
          v-if="item.checkedByMe"
          variant="tonal"
          prepend-icon="mdi-undo"
          :loading="saving"
          @click="submit('unchecked')"
          >{{ messages.uncheck }}</v-btn
        >
        <v-btn
          v-if="!item.mine"
          variant="tonal"
          prepend-icon="mdi-refresh"
          :disabled="saving"
          @click="emit('redo')"
          >{{ messages.redo }}</v-btn
        >
        <v-btn
          variant="tonal"
          prepend-icon="mdi-alert-circle-outline"
          :disabled="saving"
          @click="emit('report')"
          >{{ messages.hasProblem }}</v-btn
        >
      </div>
      <h3 class="checklist-history-title">{{ messages.history }}</h3>
    </template>
    <v-alert
      v-if="historyFailure"
      type="error"
      variant="tonal"
      role="alert"
      >{{ historyFailure
      }}<v-btn
        variant="text"
        @click="fetchHistory"
        >{{ messages.retry }}</v-btn
      ></v-alert
    >
    <v-skeleton-loader
      v-else-if="loading"
      type="list-item-two-line@2"
    />
    <p
      v-else-if="!entries.length"
      class="checklist-explain"
    >
      {{ messages.noHistory }}
    </p>
    <ol
      v-else
      class="checklist-history"
      :aria-label="messages.history"
    >
      <li
        v-for="entry in entries"
        :key="entry.id"
      >
        <strong>{{ messages[historyKeys[entry.action]] }}</strong>
        <small>{{ factLine('', entry.byName, entry.at, day) }}</small>
        <span
          v-if="entry.note"
          class="checklist-note"
          >{{ entry.note }}</span
        >
      </li>
    </ol>
    <template
      v-if="choices"
      #actions="{ close }"
    >
      <v-btn
        variant="text"
        :disabled="saving"
        @click="close"
        >{{ t('close') }}</v-btn
      >
    </template>
  </ModuleDialog>
</template>
