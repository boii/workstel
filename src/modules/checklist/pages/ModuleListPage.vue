<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ActionMenu from '../../../shared/action-menu.vue';
import ModulePage from '../../../shared/ModulePage.vue';
import UndoSnackbar from '../../../shared/undo-snackbar.vue';
import { useOptimisticArchive, useUndoNotice } from '../../../core/use-optimistic-archive';
import { ModuleRequestError } from '../../../core/module-rpc';
import { runtime } from '../../../config/runtime';
import type { ModuleAssignment } from '../../../core/module-access';
import ChecklistCard from '../components/ChecklistCard.vue';
import OpenProblems from '../components/OpenProblems.vue';
import ListForm from '../components/ListForm.vue';
import NoteForm from '../components/NoteForm.vue';
import TaskDialog from '../components/TaskDialog.vue';
import { errorMessage, formatDay, useChecklistMessages } from '../composables/useChecklistMessages';
import { createDemoChecklistApi, demoDepartments, demoHotelId } from '../demo-api';
import { createLiveChecklistApi } from '../live-api';
import manifest from '../manifest';
import type {
  CheckAction,
  DayItem,
  DayList,
  HistoryEntry,
  ItemState,
  ListInput,
  OpenProblem,
} from '../types';
import { addDays, canFillIn, hotelToday, toggled } from '../validation';
import '../styles.css';

const props = withDefaults(defineProps<{ access?: ModuleAssignment[] }>(), { access: () => [] });
const emit = defineEmits<{ back: [] }>();
const messages = useChecklistMessages();
const api = runtime.demo ? createDemoChecklistApi() : createLiveChecklistApi();

// Demo mode grants every capability on sample departments; production uses server grants.
const scope = computed<ModuleAssignment[]>(() =>
  runtime.demo
    ? demoDepartments.map((d) => ({
        moduleId: 'checklist',
        hotelId: demoHotelId,
        hotelName: '',
        departmentId: d.id,
        departmentCode: d.id,
        departmentName: d.name,
        canRead: true,
        canWrite: true,
        canManage: true,
      }))
    : props.access.filter((row) => row.moduleId === 'checklist' && row.canRead),
);
const hotelId = computed(() => scope.value[0]?.hotelId ?? '');
const hotelScope = computed(() => scope.value.filter((row) => row.hotelId === hotelId.value));
const can = (departmentId: string, flag: 'canWrite' | 'canManage') =>
  hotelScope.value.some((row) => row.departmentId === departmentId && row[flag]);
const manageableDepartments = computed(() =>
  hotelScope.value
    .filter((row) => row.canManage)
    .map((row) => ({ id: row.departmentId, name: row.departmentName })),
);

const lists = ref<DayList[]>([]);
/** The open problems of earlier days; only today has them. */
const problems = ref<OpenProblem[]>([]);
const problemCount = ref(0);
/** A few problems show at once; more of them would push the lists of today off the screen. */
const problemsOpen = ref<boolean>();
const today = ref(hotelToday());
/** The day that `lists` belongs to. */
const day = ref('');
/** The chosen day; null follows today, also past midnight. */
const chosenDay = ref<string | null>(null);
const shownDay = computed(() => chosenDay.value ?? today.value);
const isToday = computed(() => shownDay.value === today.value);
const archivedCount = ref(0);
const showArchived = ref(false);
const loading = ref(true);
const failure = ref('');
const { notice, undoAction, show: showNotice } = useUndoNotice();
let controller: AbortController | null = null;
// Counts the starts and ends of saves. A quiet reload that overlapped one may hold old data, also
// when the save is still running at the end.
let saves = 0;
/** A reload was dropped because of a running save, so the last save to end starts it again. */
let reloadAfterSaves = false;

const formOpen = ref(false);
const editing = ref<DayList | null>(null);
/** The task of the two dialogs below, as it was on the screen when the first one opened. */
const task = ref<{ list: DayList; item: DayItem; day: string } | null>(null);
const taskOpen = ref(false);
const noteOpen = ref(false);
/** The note asks for the work again instead of reporting a problem. */
const redoing = ref(false);

/** A quiet reload leaves the page as it is until the answer arrives, and ignores a failure. */
async function load(quiet = false) {
  if (!hotelId.value || (quiet && loading.value)) return;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  const savesBefore = saves;
  if (!quiet) {
    loading.value = true;
    failure.value = '';
  }
  try {
    const result = await api.getDay(
      { hotelId: hotelId.value, day: chosenDay.value, includeArchived: showArchived.value },
      signal,
    );
    if (signal.aborted) return;
    if (quiet && (saves !== savesBefore || saving.value.size)) {
      if (saving.value.size) reloadAfterSaves = true;
      else void load(true);
      return;
    }
    if (day.value && !chosenDay.value && result.today !== today.value)
      showNotice(messages.value.newDay);
    lists.value = result.lists;
    problems.value = result.problems;
    problemCount.value = result.problemCount;
    if (problems.value.length) problemsOpen.value ??= problems.value.length <= 3;
    today.value = result.today;
    day.value = result.day;
    archivedCount.value = result.archivedCount;
    failure.value = '';
  } catch (error) {
    const denied = error instanceof ModuleRequestError && error.code === 'ACCESS_DENIED';
    if (!signal.aborted && (!quiet || denied)) failure.value = errorMessage(messages.value, error);
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}
watch([hotelId, chosenDay, showArchived], () => void load(), { immediate: true });

// Colleagues fill in the same lists, so the page keeps up with them while it is in view.
function refresh() {
  const dialog = formOpen.value || taskOpen.value || noteOpen.value;
  if (document.visibilityState === 'visible' && !dialog) void load(true);
}
let poll: number | undefined;
onMounted(() => {
  poll = window.setInterval(refresh, 60_000);
  document.addEventListener('visibilitychange', refresh);
});
onBeforeUnmount(() => {
  controller?.abort();
  window.clearInterval(poll);
  document.removeEventListener('visibilitychange', refresh);
});

function goTo(value: string | null) {
  chosenDay.value = value && value < today.value ? value : null;
}
/** The day buttons. Back at today, the button that was used is gone or disabled. */
async function step(value: string | null) {
  goTo(value);
  await nextTick();
  if (isToday.value)
    document.querySelector<HTMLElement>('.checklist-days .v-btn')?.focus({ preventScroll: true });
}
// The field reports every key while someone types a year, so it is read only when it is a day that
// can have lists. Anything else gives way to the shown day when the field is left.
const firstDay = '2026-01-01';
const typedDay = ref(shownDay.value);
watch(shownDay, (value) => (typedDay.value = value));
function chooseTyped() {
  if (typedDay.value >= firstDay && typedDay.value <= today.value) goTo(typedDay.value);
}

// A single list is open from the start; with more lists the overview comes first.
const opened = ref<Record<string, boolean>>({});
const isOpen = (list: DayList) => opened.value[list.id] ?? lists.value.length === 1;

const editable = (list: DayList) =>
  list.status === 'active' &&
  canFillIn(day.value, today.value) &&
  can(list.departmentId, 'canWrite');
const saving = ref(new Set<string>());

/** Shows an item as it now is, unless the page has moved on to another day. */
function place(listId: string, onDay: string, item: DayItem) {
  const list = lists.value.find((entry) => entry.id === listId);
  const at = list?.items.findIndex((entry) => entry.id === item.id) ?? -1;
  if (!list || at < 0 || day.value !== onDay) return;
  list.items[at] = item;
  list.started = true;
}
/** Runs a save, and keeps a reload that overlaps it from showing older data. */
async function save<T>(key: string, run: () => Promise<T>) {
  saves++;
  saving.value.add(key);
  try {
    return await run();
  } finally {
    saves++;
    saving.value.delete(key);
    if (reloadAfterSaves && !saving.value.size) {
      reloadAfterSaves = false;
      void load(true);
    }
  }
}
const setItem = (list: DayList, item: DayItem, onDay: string, state: ItemState, note: string) =>
  save(item.id, async () => {
    const change = { listId: list.id, day: onDay, itemId: item.id, state, note };
    const saved = await api.setItem(hotelId.value, { ...change, version: item.version });
    place(list.id, onDay, saved);
  });
const saveError = (error: unknown) =>
  error instanceof ModuleRequestError && error.code === 'VERSION_CONFLICT'
    ? messages.value.itemChanged
    : errorMessage(messages.value, error);
async function toggle(list: DayList, item: DayItem) {
  const onDay = day.value;
  if (saving.value.has(item.id)) return;
  const before = { ...item };
  const next = toggled(item);
  place(list.id, onDay, {
    ...before,
    ...next,
    byName: '',
    mine: true,
    at: null,
    solvedBy: '',
    solvedAt: null,
    redoBy: '',
    redoAt: null,
    redoNote: '',
  });
  try {
    await setItem(list, before, onDay, next.state, next.note);
  } catch (error) {
    place(list.id, onDay, before);
    showNotice(saveError(error));
    await load(true);
  }
}

function openTask(list: DayList, item: DayItem) {
  task.value = { list, item: { ...item }, day: day.value };
  taskOpen.value = true;
}
/** The note takes the place of the choices, if those are open. */
function openNote(redo: boolean) {
  redoing.value = redo;
  noteOpen.value = true;
  taskOpen.value = false;
}
function report(list: DayList, item: DayItem) {
  task.value = { list, item: { ...item }, day: day.value };
  openNote(false);
}
function loadHistory(signal: AbortSignal): Promise<HistoryEntry[]> {
  const { list, item, day: onDay } = task.value!;
  return api.itemHistory(hotelId.value, { listId: list.id, day: onDay, itemId: item.id }, signal);
}
const checkItem = (
  { list, item, day: onDay }: NonNullable<typeof task.value>,
  action: CheckAction,
  note = '',
) =>
  save(item.id, async () => {
    const change = { listId: list.id, day: onDay, itemId: item.id, action, note };
    const saved = await api.checkItem(hotelId.value, { ...change, version: item.version });
    place(list.id, onDay, saved);
    return saved;
  });
async function check(action: CheckAction) {
  const about = task.value!;
  const item = await checkItem(about, action);
  if (action === 'checked')
    showNotice(messages.value.nowChecked, () => void undoCheck({ ...about, item }));
  else showNotice(messages.value.checkTakenBack);
}
async function undoCheck(about: NonNullable<typeof task.value>) {
  showNotice('');
  try {
    await checkItem(about, 'unchecked');
    showNotice(messages.value.checkTakenBack);
  } catch (error) {
    showNotice(saveError(error));
    await load(true);
  }
}
async function saveNote(action: ItemState | 'redo', note: string) {
  const { list, item, day: onDay } = task.value!;
  if (action === 'redo') {
    await checkItem(task.value!, 'redo', note);
    showNotice(messages.value.redoAsked);
    return;
  }
  // Saving the same note would say "saved", while a solved problem stays solved.
  if (action === item.state && note === item.note) return;
  await setItem(list, item, onDay, action, note);
  showNotice(action === 'issue' ? messages.value.problemSaved : messages.value.problemRemoved);
}

const markProblem = ({ id, listId, day, version }: OpenProblem, solved: boolean) =>
  save(day + id, () =>
    api.solveProblem(hotelId.value, { listId, day, itemId: id, solved, version }),
  );
/** A solved problem leaves the list at once; a failed save brings it back. */
async function solve(problem: OpenProblem) {
  const at = problems.value.indexOf(problem);
  problems.value = problems.value.filter((entry) => entry !== problem);
  problemCount.value--;
  void nextTick(() => {
    // The button that was used is gone: go on with the next problem.
    const left = document.querySelectorAll<HTMLElement>('.checklist-solve');
    const next = left[Math.min(at, left.length - 1)];
    (next ?? document.querySelector<HTMLElement>('.checklist-days .v-btn'))?.focus({
      preventScroll: true,
    });
  });
  try {
    const { version } = await markProblem(problem, true);
    showNotice(messages.value.problemSolved, () => void reopen({ ...problem, version }));
    // Only the oldest problems are here, so the next one takes the free place.
    if (problemCount.value > problems.value.length) void load(true);
  } catch (error) {
    if (day.value === today.value) {
      problems.value.splice(at, 0, problem);
      problemCount.value++;
    }
    showNotice(saveError(error));
    await load(true);
  }
}
async function reopen(problem: OpenProblem) {
  showNotice('');
  try {
    await markProblem(problem, false);
    showNotice(messages.value.problemReopened);
  } catch (error) {
    showNotice(saveError(error));
  }
  await load(true);
}
function openForm(list: DayList | null = null) {
  editing.value = list;
  formOpen.value = true;
}
async function saveList(input: ListInput) {
  await api.saveList(hotelId.value, input, editing.value ?? undefined);
  showNotice(messages.value.saved);
  saves++;
  await load(true);
}
// After a dialog closes, catch up with what colleagues did meanwhile.
watch([formOpen, taskOpen, noteOpen], refresh);
const { toggle: toggleArchive } = useOptimisticArchive({
  rows: lists,
  statusFilter: () => (showArchived.value ? 'all' : 'active'),
  filters: () => [hotelId.value, chosenDay.value, showArchived.value],
  commit: async (list, archived) => {
    saves++;
    await api.setArchived(hotelId.value, list, archived);
    saves++;
    archivedCount.value += archived ? 1 : -1;
  },
  show: showNotice,
  messages: () => ({
    archived: messages.value.archivedDone,
    restored: messages.value.restoredDone,
  }),
  errorMessage: (error) => errorMessage(messages.value, error),
  reload: () => load(true),
});
</script>
<template>
  <div>
    <button
      type="button"
      class="module-breadcrumb"
      @click="emit('back')"
    >
      <v-icon
        icon="mdi-arrow-left"
        size="var(--workstel-icon-sm)"
      />{{ messages.back }}
    </button>
    <ModulePage
      :title="messages.title"
      :description="lists.length + ' ' + (lists.length === 1 ? messages.listOne : messages.lists)"
      :empty-icon="manifest.icon"
      :loading="loading"
      :error="failure"
      :empty="!lists.length && !problems.length"
      :empty-title="isToday ? messages.emptyTitle : messages.emptyDayTitle"
      :empty-description="
        !isToday
          ? messages.emptyDayDescription
          : manageableDepartments.length
            ? messages.emptyDescription
            : messages.emptyReadOnly
      "
      :retry-label="messages.retry"
      @retry="load()"
    >
      <template
        v-if="isToday && manageableDepartments.length"
        #actions
      >
        <v-btn
          v-if="archivedCount || showArchived"
          variant="text"
          :prepend-icon="showArchived ? 'mdi-archive-off-outline' : 'mdi-archive-outline'"
          @click="showArchived = !showArchived"
          >{{ showArchived ? messages.hideArchived : messages.showArchived }}</v-btn
        >
        <v-btn
          color="primary"
          class="module-primary-action"
          prepend-icon="mdi-plus"
          :aria-label="messages.add"
          @click="openForm()"
          >{{ messages.add }}</v-btn
        >
      </template>
      <template #toolbar>
        <v-alert
          v-if="runtime.demo"
          type="info"
          variant="tonal"
          density="compact"
          :icon="manifest.icon"
          class="module-notice"
          >{{ messages.demoNotice }}</v-alert
        >
        <div class="checklist-days">
          <v-btn
            icon="mdi-chevron-left"
            variant="text"
            :aria-label="messages.previousDay"
            :title="messages.previousDay"
            @click="step(addDays(shownDay, -1))"
          />
          <v-text-field
            v-model="typedDay"
            class="checklist-date"
            type="date"
            density="compact"
            hide-details
            :aria-label="messages.date"
            :min="firstDay"
            :max="today"
            @change="chooseTyped"
            @blur="typedDay = shownDay"
          />
          <v-btn
            icon="mdi-chevron-right"
            variant="text"
            :disabled="isToday"
            :aria-label="messages.nextDay"
            :title="messages.nextDay"
            @click="step(addDays(shownDay, 1))"
          />
          <p
            class="checklist-day-text"
            aria-live="polite"
          >
            <strong>{{ formatDay(shownDay) }}</strong
            ><template v-if="!isToday"
              ><br /><span>{{
                canFillIn(shownDay, today) ? messages.fillYesterday : messages.readOnlyDay
              }}</span></template
            >
          </p>
          <v-btn
            v-if="!isToday"
            variant="text"
            color="primary"
            @click="step(null)"
            >{{ messages.today }}</v-btn
          >
        </div>
      </template>
      <template #empty-action>
        <v-btn
          v-if="isToday && manageableDepartments.length"
          variant="tonal"
          color="primary"
          prepend-icon="mdi-plus"
          @click="openForm()"
          >{{ messages.add }}</v-btn
        >
      </template>
      <OpenProblems
        v-if="problems.length"
        :open="!!problemsOpen"
        :problems="problems"
        :total="problemCount"
        :show-department="hotelScope.length > 1"
        :can-solve="(problem) => can(problem.departmentId, 'canWrite')"
        @update:open="problemsOpen = $event"
        @solve="solve"
      />
      <ul
        v-if="lists.length"
        class="list-rows"
      >
        <ChecklistCard
          v-for="list in lists"
          :key="list.id"
          :open="isOpen(list)"
          :list="list"
          :day="day"
          :editable="editable(list)"
          :past="!isToday"
          :show-department="hotelScope.length > 1"
          :busy="saving"
          @update:open="opened[list.id] = $event"
          @toggle="toggle(list, $event)"
          @details="openTask(list, $event)"
          @report="report(list, $event)"
        >
          <template
            v-if="isToday && can(list.departmentId, 'canManage')"
            #menu
          >
            <ActionMenu :label="messages.moreActions + ' — ' + list.name"
              ><v-list-item
                v-if="list.status === 'active'"
                prepend-icon="mdi-pencil-outline"
                :title="messages.edit"
                @click="openForm(list)" /><v-list-item
                :prepend-icon="
                  list.status === 'active' ? 'mdi-archive-outline' : 'mdi-archive-arrow-up-outline'
                "
                :title="list.status === 'active' ? messages.archive : messages.restore"
                @click="toggleArchive(list)"
            /></ActionMenu>
          </template>
        </ChecklistCard>
      </ul>
    </ModulePage>
    <ListForm
      v-model="formOpen"
      :list="editing"
      :departments="manageableDepartments"
      :save="saveList"
    />
    <TaskDialog
      v-model="taskOpen"
      :item="task?.item ?? null"
      :day="task?.day ?? day"
      :editable="!!task && editable(task.list)"
      :load="loadHistory"
      :check="check"
      @redo="openNote(true)"
      @report="openNote(false)"
    />
    <NoteForm
      v-model="noteOpen"
      :item="task?.item ?? null"
      :redo="redoing"
      :save="saveNote"
    />
    <UndoSnackbar
      :message="notice"
      :undo="undoAction"
      @close="showNotice('')"
    />
  </div>
</template>
