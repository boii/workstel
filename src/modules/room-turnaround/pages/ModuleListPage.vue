<script setup lang="ts">
import ActionMenu from '../../../shared/action-menu.vue';
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import ModulePage from '../../../shared/ModulePage.vue';
import EmptyFilterChips from '../../../shared/empty-filter-chips.vue';
import FilterGroup from '../../../shared/filter-group.vue';
import UndoSnackbar from '../../../shared/undo-snackbar.vue';
import { useUndoNotice } from '../../../core/use-optimistic-archive';
import { runtime } from '../../../config/runtime';
import type { ModuleAssignment } from '../../../core/module-access';
import { usePersistedRef } from '../../../core/use-persisted-ref';
import ImportRooms from '../components/ImportRooms.vue';
import RoomForm from '../components/RoomForm.vue';
import RoomTimer from '../components/RoomTimer.vue';
import {
  errorMessage,
  formatTime,
  taskIcons,
  taskKeys,
  taskStatusKeys,
  useRoomTurnaroundMessages,
  useServerClock,
} from '../composables/useRoomTurnaroundMessages';
import { createDemoRoomTurnaroundApi, demoDepartments, demoHotelId } from '../demo-api';
import { createLiveRoomTurnaroundApi } from '../live-api';
import { taskTypes } from '../types';
import type {
  CleaningTask,
  TurnaroundSummary,
  Room,
  RoomInput,
  TaskAction,
  TaskType,
} from '../types';
import { elapsedSeconds, formatDuration, hotelToday } from '../validation';
import '../styles.css';

const props = withDefaults(defineProps<{ access?: ModuleAssignment[] }>(), { access: () => [] });
const emit = defineEmits<{ back: [] }>();
const messages = useRoomTurnaroundMessages();
const api = runtime.demo ? createDemoRoomTurnaroundApi() : createLiveRoomTurnaroundApi();

// Demo mode grants every capability on a sample department; production uses server grants.
const scope = computed<ModuleAssignment[]>(() =>
  runtime.demo
    ? demoDepartments.map((d) => ({
        moduleId: 'room-turnaround',
        hotelId: demoHotelId,
        hotelName: '',
        departmentId: d.id,
        departmentCode: d.id,
        departmentName: d.name,
        canRead: true,
        canWrite: true,
        canManage: true,
      }))
    : props.access.filter((row) => row.moduleId === 'room-turnaround' && row.canRead),
);
const hotelId = computed(() => scope.value[0]?.hotelId ?? '');
const hotelScope = computed(() => scope.value.filter((row) => row.hotelId === hotelId.value));
const can = (departmentId: string, flag: 'canWrite' | 'canManage') =>
  hotelScope.value.some((row) => row.departmentId === departmentId && row[flag]);
const managedDepartments = computed(() => hotelScope.value.filter((row) => row.canManage));
const canManageAny = computed(() => managedDepartments.value.length > 0);

const tab = ref<'rooms' | 'history'>('rooms');
const search = ref('');
const floor = ref<string | null>(null);
const departmentId = ref<string | null>(null);
const showArchived = ref(false);

const rooms = ref<Room[]>([]);
const loading = ref(true);
const failure = ref('');
const { notice, undoAction, show: showNotice } = useUndoNotice();
const offset = ref(0);
const now = useServerClock(() => offset.value);
const selected = ref<Room | null>(null);
const timerOpen = ref(false);
const formOpen = ref(false);
const importOpen = ref(false);
let controller: AbortController | null = null;
let poll: number | undefined;

async function load(quiet = false) {
  if (!hotelId.value) return;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  if (!quiet) loading.value = true;
  try {
    const list = await api.listRooms(hotelId.value, departmentId.value, showArchived.value, signal);
    rooms.value = list.rooms;
    offset.value = Date.parse(list.serverNow) - Date.now();
    failure.value = '';
    if (selected.value)
      selected.value = list.rooms.find((r) => r.id === selected.value!.id) ?? null;
  } catch (error) {
    if (!signal.aborted && !quiet) failure.value = errorMessage(messages.value, error);
  } finally {
    if (!signal.aborted) loading.value = false;
  }
}
watch([departmentId, showArchived], () => void load());
watch(hotelId, () => void load(), { immediate: true });
// The list refreshes every 30 seconds while visible so supervisors see who is cleaning.
onMounted(() => {
  poll = window.setInterval(() => {
    if (document.visibilityState === 'visible' && !formOpen.value && !importOpen.value)
      void load(true);
  }, 30000);
});
onBeforeUnmount(() => {
  controller?.abort();
  historyController?.abort();
  window.clearInterval(poll);
});

// Numbered floors in natural order (2 before 10); rooms without a floor, such as villas, last.
const byFloor = (a: string, b: string) =>
  a === b ? 0 : !a ? 1 : !b ? -1 : a.localeCompare(b, undefined, { numeric: true });
const floors = computed(() => [...new Set(rooms.value.map((r) => r.floor))].sort(byFloor));
const groups = computed(() => {
  const text = search.value?.trim().toUpperCase() ?? '';
  const map = new Map<string, Room[]>();
  for (const room of rooms.value)
    if (
      (!text || room.number.includes(text)) &&
      (floor.value === null || room.floor === floor.value)
    )
      map.set(room.floor, [...(map.get(room.floor) ?? []), room]);
  return [...map.entries()].sort((a, b) => byFloor(a[0], b[0]));
});
const visibleCount = computed(() => groups.value.reduce((sum, [, list]) => sum + list.length, 0));

// List or grid of rooms; list by default, and a viewer's own choice is remembered in this browser.
type RoomView = 'grid' | 'list';
const view = usePersistedRef<RoomView>(
  'workstel.room-turnaround.view',
  'list',
  (value): value is RoomView => value === 'grid' || value === 'list',
);
// Running, paused, finished today (hotel day) or not yet today.
type RoomStatus = 'active' | 'paused' | 'done' | 'todo';
const statusRank: Record<RoomStatus, number> = { active: 0, paused: 1, todo: 2, done: 3 };
const today = computed(() => hotelToday(new Date(now.value)));
function roomStatus(room: Room): RoomStatus {
  if (room.openTask) return room.openTask.status === 'paused' ? 'paused' : 'active';
  return room.lastDone && hotelToday(new Date(room.lastDone.finishedAt)) === today.value
    ? 'done'
    : 'todo';
}
const statusLabel = (value: RoomStatus) =>
  value === 'active'
    ? messages.value.inProgress
    : value === 'paused'
      ? messages.value.paused
      : value === 'done'
        ? messages.value.statusDone
        : messages.value.statusTodo;
const roomSeconds = (room: Room) =>
  room.openTask
    ? elapsedSeconds(room.openTask, now.value)
    : (room.lastDone?.durationSeconds ?? null);
// Default order puts running rooms first, longest timer on top, then paused, waiting, done.
type SortKey = 'room' | 'status' | 'time';
const sortKey = ref<SortKey>('status');
const sortDesc = ref(false);
const byNumber = (a: Room, b: Room) =>
  a.number.localeCompare(b.number, undefined, { numeric: true });
const listRooms = computed(() => {
  const compare =
    sortKey.value === 'room'
      ? byNumber
      : sortKey.value === 'status'
        ? (a: Room, b: Room) =>
            statusRank[roomStatus(a)] - statusRank[roomStatus(b)] ||
            (roomSeconds(b) ?? 0) - (roomSeconds(a) ?? 0) ||
            byNumber(a, b)
        : (a: Room, b: Room) => (roomSeconds(a) ?? -1) - (roomSeconds(b) ?? -1) || byNumber(a, b);
  const sorted = groups.value.flatMap(([, list]) => list).sort(compare);
  return sortDesc.value ? sorted.reverse() : sorted;
});
function sortBy(key: SortKey) {
  if (sortKey.value === key) sortDesc.value = !sortDesc.value;
  else {
    sortKey.value = key;
    sortDesc.value = key === 'time';
  }
}
const ariaSort = (key: SortKey) =>
  sortKey.value === key ? (sortDesc.value ? 'descending' : 'ascending') : 'none';
const myRoom = computed(() => rooms.value.find((r) => r.openTask?.mine) ?? null);
const hasFilters = computed(
  () => !!search.value.trim() || floor.value !== null || !!departmentId.value,
);
// Filters other than search; on phones they share one Filters button.
const filterCount = computed(() => (floor.value !== null ? 1 : 0) + (departmentId.value ? 1 : 0));
const activeFilters = computed(() => {
  const rows: { key: string; label: string; clear: () => void }[] = [];
  if (search.value.trim())
    rows.push({
      key: 'search',
      label: `${messages.value.search}: “${search.value.trim()}”`,
      clear: () => (search.value = ''),
    });
  if (floor.value !== null)
    rows.push({
      key: 'floor',
      label: `${messages.value.floor}: ${floor.value || messages.value.noFloor}`,
      clear: () => (floor.value = null),
    });
  if (departmentId.value)
    rows.push({
      key: 'department',
      label: `${messages.value.department}: ${
        hotelScope.value.find((row) => row.departmentId === departmentId.value)?.departmentName ??
        departmentId.value
      }`,
      clear: () => (departmentId.value = null),
    });
  return rows;
});
function resetFilterGroup() {
  floor.value = null;
  departmentId.value = null;
}
function resetFilters() {
  search.value = '';
  floor.value = null;
  departmentId.value = null;
}

function openRoom(room: Room) {
  selected.value = room;
  timerOpen.value = true;
}
const loadRoomTasks = (roomId: string, signal: AbortSignal) =>
  api.listTasks(
    { hotelId: hotelId.value, departmentId: null, day: null, roomId, after: null, limit: 10 },
    signal,
  );
async function startTimer(room: Room, type: TaskType) {
  try {
    await api.startTask(hotelId.value, room, type);
    notice.value = messages.value.started;
  } finally {
    await load(true);
  }
}
async function updateTimer(task: CleaningTask, action: TaskAction) {
  // The server measures the final time; this only shows the time seen at the moment of finishing.
  const seen = elapsedSeconds(task, now.value);
  try {
    await api.updateTask(hotelId.value, task, action);
    notice.value =
      action === 'finish'
        ? messages.value.finished.replace('{time}', formatDuration(seen))
        : action === 'pause'
          ? messages.value.pausedDone
          : action === 'resume'
            ? messages.value.resumed
            : messages.value.cancelledDone;
  } finally {
    await load(true);
    if (tab.value === 'history') void loadHistory();
  }
}
async function quickAction(action: TaskAction) {
  if (!myRoom.value?.openTask) return;
  try {
    await updateTimer(myRoom.value.openTask, action);
  } catch (error) {
    notice.value = errorMessage(messages.value, error);
  }
}

// Room list (manage)
const editing = ref<Room | null>(null);
function openForm(room: Room | null = null) {
  editing.value = room;
  formOpen.value = true;
}
async function saveRoom(input: RoomInput) {
  const department = editing.value?.departmentId ?? managedDepartments.value[0].departmentId;
  await api.saveRoom(hotelId.value, department, input, editing.value ?? undefined);
  notice.value = messages.value.saved;
  await load(true);
}
const importRows = (rows: RoomInput[]) =>
  api.importRooms(hotelId.value, managedDepartments.value[0].departmentId, rows);
async function imported(text: string) {
  notice.value = text;
  await load(true);
}
// Archive and restore apply at once and offer Undo, like the other modules.
async function toggleArchive() {
  const room = selected.value;
  if (!room) return;
  try {
    await api.setRoomArchived(hotelId.value, room, !room.archived);
    // The RPC raises the version by one, which Undo sends as the expected version.
    const committed: Room = { ...room, archived: !room.archived, version: room.version + 1 };
    showNotice(
      room.archived ? messages.value.restoredDone : messages.value.archivedDone,
      () => void undoArchive(committed),
    );
    if (!room.archived && !showArchived.value) timerOpen.value = false;
  } catch (error) {
    notice.value = errorMessage(messages.value, error);
  }
  await load(true);
}
async function undoArchive(committed: Room) {
  try {
    await api.setRoomArchived(hotelId.value, committed, !committed.archived);
    showNotice(committed.archived ? messages.value.restoredDone : messages.value.archivedDone);
  } catch (error) {
    showNotice(errorMessage(messages.value, error));
  }
  await load(true);
}

// History
const day = ref(hotelToday());
const history = ref<CleaningTask[]>([]);
const summary = ref<TurnaroundSummary | null>(null);
const historyCursor = ref<string | null>(null);
const historyLoading = ref(false);
const historyFailure = ref('');
let historyController: AbortController | null = null;
async function loadHistory(after: string | null = null) {
  if (!hotelId.value || !day.value) return;
  historyController?.abort();
  historyController = new AbortController();
  const signal = historyController.signal;
  historyLoading.value = true;
  historyFailure.value = '';
  try {
    const query = {
      hotelId: hotelId.value,
      departmentId: departmentId.value,
      day: day.value,
      roomId: null,
      after,
    };
    const [page, figures] = await Promise.all([
      api.listTasks(query, signal),
      after
        ? Promise.resolve(summary.value)
        : api.summary(hotelId.value, departmentId.value, day.value, signal),
    ]);
    history.value = after ? [...history.value, ...page.data] : page.data;
    historyCursor.value = page.nextCursor;
    summary.value = figures;
  } catch (error) {
    if (!signal.aborted) historyFailure.value = errorMessage(messages.value, error);
  } finally {
    if (!signal.aborted) historyLoading.value = false;
  }
}
watch([tab, day, departmentId], () => {
  if (tab.value === 'history') void loadHistory();
});
const typeTiles = computed(() =>
  taskTypes
    .map((type) => ({ type, totals: summary.value?.taskTypes[type] }))
    .filter((row) => row.totals?.done),
);

const floorItems = computed(() => [
  { value: null, title: messages.value.allFloors },
  ...floors.value.map((value) => ({ value, title: value || messages.value.noFloor })),
]);
const departmentItems = computed(() => [
  { value: null, title: messages.value.allDepartments },
  ...hotelScope.value.map((row) => ({ value: row.departmentId, title: row.departmentName })),
]);
</script>
<template>
  <div class="hk-module">
    <button
      class="hk-breadcrumb"
      @click="emit('back')"
    >
      <v-icon
        icon="mdi-arrow-left"
        size="var(--workstel-icon-sm)"
      />{{ messages.back }}
    </button>
    <ModulePage
      :title="messages.title"
      :description="rooms.length + ' ' + (rooms.length === 1 ? messages.roomOne : messages.rooms)"
      :empty-icon="hasFilters ? 'mdi-filter-off-outline' : 'mdi-timer-outline'"
      :skeleton="tab === 'rooms' ? 'grid' : 'list'"
      :loading="loading"
      :error="failure"
      :empty="tab === 'rooms' && !visibleCount"
      :empty-title="hasFilters ? messages.noResults : messages.emptyTitle"
      :empty-description="
        hasFilters
          ? messages.noResultsHint
          : canManageAny
            ? messages.emptyDescription
            : messages.emptyReadOnly
      "
      :retry-label="messages.retry"
      @retry="load()"
    >
      <template #actions>
        <ActionMenu v-if="canManageAny"
          ><template #activator="{ props: menu }"
            ><v-btn
              v-bind="menu"
              variant="text"
              prepend-icon="mdi-door"
              append-icon="mdi-chevron-down"
              >{{ messages.manageRooms }}</v-btn
            ></template
          ><v-list-item
            prepend-icon="mdi-plus"
            :title="messages.addRoom"
            @click="openForm()" /><v-list-item
            prepend-icon="mdi-table-arrow-down"
            :title="messages.importRooms"
            @click="importOpen = true" /><v-list-item
            :prepend-icon="showArchived ? 'mdi-eye-off-outline' : 'mdi-archive-eye-outline'"
            :title="showArchived ? messages.hideArchived : messages.showArchived"
            @click="showArchived = !showArchived"
        /></ActionMenu>
      </template>
      <template #toolbar>
        <v-alert
          v-if="runtime.demo"
          type="info"
          variant="tonal"
          density="compact"
          icon="mdi-broom"
          class="hk-notice"
          >{{ messages.demoNotice }}</v-alert
        >
        <div
          v-if="myRoom?.openTask"
          class="hk-mine"
          role="status"
        >
          <div class="hk-mine-text">
            <small>{{ messages.myTask }}</small>
            <strong
              >{{ messages.room }} {{ myRoom.number }} ·
              {{ messages[taskKeys[myRoom.openTask.type]] }}</strong
            >
          </div>
          <span
            class="hk-mine-time"
            :class="{ 'hk-mine-time--paused': myRoom.openTask.status === 'paused' }"
            >{{ formatDuration(elapsedSeconds(myRoom.openTask, now)) }}</span
          >
          <div class="hk-mine-actions">
            <v-btn
              color="primary"
              prepend-icon="mdi-check"
              @click="quickAction('finish')"
              >{{ messages.finish }}</v-btn
            ><v-btn
              v-if="myRoom.openTask.status === 'active'"
              variant="tonal"
              color="primary"
              prepend-icon="mdi-pause"
              @click="quickAction('pause')"
              >{{ messages.pause }}</v-btn
            ><v-btn
              v-else
              variant="tonal"
              color="primary"
              prepend-icon="mdi-play"
              @click="quickAction('resume')"
              >{{ messages.resume }}</v-btn
            >
          </div>
        </div>
        <!-- One row: tabs, then the tab's own search/filters or day, then the room view.
             Narrow pages put the tabs on their own line above the rest. -->
        <div class="hk-controls">
          <v-tabs
            v-model="tab"
            color="primary"
            density="compact"
            class="hk-tabs"
          >
            <v-tab
              value="rooms"
              prepend-icon="mdi-door"
              >{{ messages.tabRooms }}</v-tab
            >
            <v-tab
              value="history"
              prepend-icon="mdi-history"
              >{{ messages.tabHistory }}</v-tab
            >
          </v-tabs>
          <div
            v-if="tab === 'rooms'"
            class="hk-toolbar"
          >
            <v-text-field
              v-model="search"
              class="hk-search"
              :placeholder="messages.search"
              :aria-label="messages.search"
              prepend-inner-icon="mdi-magnify"
              single-line
              clearable
              maxlength="10"
              @update:model-value="search = $event ?? ''"
            />
            <FilterGroup
              :count="filterCount"
              @reset="resetFilterGroup"
            >
              <v-select
                v-if="floors.length > 1"
                v-model="floor"
                :items="floorItems"
                :label="messages.floor"
              />
              <v-select
                v-if="hotelScope.length > 1"
                v-model="departmentId"
                :items="departmentItems"
                :label="messages.department"
              />
            </FilterGroup>
          </div>
          <div
            v-else
            class="hk-toolbar hk-toolbar--day"
          >
            <v-text-field
              v-model="day"
              type="date"
              :label="messages.day"
              :max="hotelToday()"
              min="2000-01-01"
            />
          </div>
          <!-- Plain icon buttons: the chosen view is the primary-coloured icon, with no fill or frame. -->
          <div
            v-if="tab === 'rooms'"
            class="hk-view"
            role="group"
            :aria-label="messages.view"
          >
            <v-btn
              v-for="option in [
                { value: 'grid', icon: 'mdi-view-grid-outline', label: messages.viewGrid },
                { value: 'list', icon: 'mdi-format-list-bulleted', label: messages.viewList },
              ] as const"
              :key="option.value"
              :icon="option.icon"
              variant="text"
              :color="view === option.value ? 'primary' : undefined"
              :aria-label="option.label"
              :aria-pressed="view === option.value"
              :title="option.label"
              @click="view = option.value"
            />
          </div>
        </div>
      </template>
      <template #empty-action>
        <EmptyFilterChips
          v-if="activeFilters.length"
          :filters="activeFilters"
          :reset-label="messages.reset"
          @reset="resetFilters"
        /><v-btn
          v-else-if="canManageAny"
          variant="tonal"
          color="primary"
          prepend-icon="mdi-table-arrow-down"
          @click="importOpen = true"
          >{{ messages.importRooms }}</v-btn
        >
      </template>

      <section
        v-if="tab === 'rooms' && view === 'list'"
        class="hk-panel hk-room-list stack-table-container"
      >
        <table
          class="hk-table stack-table"
          style="--stack-columns: 2"
        >
          <thead>
            <tr>
              <th
                scope="col"
                :aria-sort="ariaSort('room')"
              >
                <button
                  type="button"
                  class="hk-sort"
                  @click="sortBy('room')"
                >
                  {{ messages.room
                  }}<v-icon
                    v-if="sortKey === 'room'"
                    :icon="sortDesc ? 'mdi-arrow-down' : 'mdi-arrow-up'"
                    size="var(--workstel-icon-xs)"
                  />
                </button>
              </th>
              <th
                v-if="floors.length > 1"
                scope="col"
              >
                {{ messages.floor }}
              </th>
              <th
                scope="col"
                :aria-sort="ariaSort('status')"
              >
                <button
                  type="button"
                  class="hk-sort"
                  @click="sortBy('status')"
                >
                  {{ messages.status
                  }}<v-icon
                    v-if="sortKey === 'status'"
                    :icon="sortDesc ? 'mdi-arrow-down' : 'mdi-arrow-up'"
                    size="var(--workstel-icon-xs)"
                  />
                </button>
              </th>
              <th scope="col">{{ messages.kind }}</th>
              <th scope="col">{{ messages.attendant }}</th>
              <th
                scope="col"
                class="hk-number"
                :aria-sort="ariaSort('time')"
              >
                <button
                  type="button"
                  class="hk-sort"
                  @click="sortBy('time')"
                >
                  {{ messages.time
                  }}<v-icon
                    v-if="sortKey === 'time'"
                    :icon="sortDesc ? 'mdi-arrow-down' : 'mdi-arrow-up'"
                    size="var(--workstel-icon-xs)"
                  />
                </button>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="room in listRooms"
              :key="room.id"
              class="hk-room-row"
              :class="{ 'hk-card--archived': room.archived }"
              @click="openRoom(room)"
            >
              <td class="stack-table-primary">
                <button
                  type="button"
                  class="hk-room-link"
                  :aria-label="messages.room + ' ' + room.number"
                  @click.stop="openRoom(room)"
                >
                  {{ room.number }}
                </button>
              </td>
              <td
                v-if="floors.length > 1"
                class="hk-col-floor"
                :data-label="messages.floor"
              >
                {{ room.floor || messages.noFloor }}
              </td>
              <td
                class="hk-col-status"
                :data-label="messages.status"
              >
                <span
                  class="hk-badge"
                  :class="'hk-badge--' + roomStatus(room)"
                  >{{ statusLabel(roomStatus(room)) }}</span
                ><span
                  v-if="room.archived"
                  class="hk-badge hk-badge--archived"
                  >{{ messages.archived }}</span
                >
              </td>
              <td
                class="hk-col-kind"
                :data-label="messages.kind"
              >
                <template v-if="room.openTask ?? room.lastDone">
                  <v-icon
                    :icon="taskIcons[(room.openTask ?? room.lastDone)!.type]"
                    size="15"
                  />
                  {{ messages[taskKeys[(room.openTask ?? room.lastDone)!.type]] }}
                </template>
                <span
                  v-else
                  class="hk-muted"
                  >—</span
                >
              </td>
              <td
                class="hk-col-attendant"
                :data-label="messages.attendant"
                :title="room.openTask?.attendantEmail"
              >
                <template v-if="room.openTask">{{ room.openTask.attendantName }}</template>
                <span
                  v-else
                  class="hk-muted"
                  >—</span
                >
              </td>
              <td
                class="hk-number hk-col-time"
                :data-label="messages.time"
              >
                <strong
                  v-if="room.openTask"
                  class="hk-list-time"
                  :class="{ 'hk-list-time--paused': room.openTask.status === 'paused' }"
                  >{{ formatDuration(elapsedSeconds(room.openTask, now)) }}</strong
                >
                <template v-else-if="room.lastDone"
                  >{{ formatDuration(room.lastDone.durationSeconds) }}
                  <small class="hk-muted"
                    >· {{ formatTime(room.lastDone.finishedAt) }}</small
                  ></template
                >
                <span
                  v-else
                  class="hk-muted"
                  >—</span
                >
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <div v-else-if="tab === 'rooms'">
        <section
          v-for="[floorName, list] in groups"
          :key="floorName"
          class="hk-floor"
        >
          <h2 v-if="floors.length > 1">
            {{ floorName ? messages.floor + ' ' + floorName : messages.noFloor }}
          </h2>
          <div class="hk-grid">
            <button
              v-for="room in list"
              :key="room.id"
              type="button"
              class="hk-card"
              :class="{
                'hk-card--busy': !!room.openTask,
                'hk-card--paused': room.openTask?.status === 'paused',
                'hk-card--archived': room.archived,
              }"
              :aria-label="
                messages.room +
                ' ' +
                room.number +
                (room.archived ? ', ' + messages.archived : '') +
                (room.openTask
                  ? ', ' +
                    messages[taskKeys[room.openTask.type]] +
                    ' ' +
                    formatDuration(elapsedSeconds(room.openTask, now))
                  : '')
              "
              @click="openRoom(room)"
            >
              <strong class="hk-card-number">{{ room.number }}</strong>
              <span
                v-if="room.archived"
                class="hk-badge hk-badge--archived"
                >{{ messages.archived }}</span
              >
              <template v-if="room.openTask">
                <span class="hk-card-time"
                  ><v-icon
                    :icon="
                      room.openTask.status === 'paused'
                        ? 'mdi-pause-circle-outline'
                        : taskIcons[room.openTask.type]
                    "
                    size="var(--workstel-icon-xs)"
                  />{{ formatDuration(elapsedSeconds(room.openTask, now)) }}</span
                >
                <small>{{ room.openTask.attendantName }}</small>
              </template>
              <template v-else-if="room.lastDone">
                <span class="hk-card-last"
                  >{{ messages.last }} {{ formatDuration(room.lastDone.durationSeconds) }}</span
                >
                <small>{{ messages[taskKeys[room.lastDone.type]] }}</small>
              </template>
              <small v-else>{{ room.roomType || messages.notCleaned }}</small>
            </button>
          </div>
        </section>
      </div>

      <div v-else>
        <v-alert
          v-if="historyFailure"
          type="error"
          variant="tonal"
          role="alert"
          >{{ historyFailure
          }}<v-btn
            variant="text"
            @click="loadHistory()"
            >{{ messages.retry }}</v-btn
          ></v-alert
        >
        <v-skeleton-loader
          v-else-if="historyLoading && !history.length"
          type="table"
        />
        <template v-else>
          <div
            v-if="summary && summary.totals.done"
            class="hk-stats"
          >
            <div class="hk-stat">
              <span>{{ messages.roomsCleaned }}</span>
              <strong>{{ summary.totals.rooms }}</strong>
              <small>{{ messages.average }} {{ formatDuration(summary.totals.avgSeconds) }}</small>
            </div>
            <div
              v-for="tile in typeTiles"
              :key="tile.type"
              class="hk-stat"
            >
              <span>{{ messages[taskKeys[tile.type]] }} · {{ messages.average }}</span>
              <strong>{{ formatDuration(tile.totals!.avgSeconds) }}</strong>
              <small
                >{{ tile.totals!.done }} {{ messages.rooms }} · {{ messages.longest }}
                {{ formatDuration(tile.totals!.maxSeconds) }}</small
              >
            </div>
          </div>
          <section
            v-if="summary && summary.attendants.length"
            class="hk-panel stack-table-container"
          >
            <h2>{{ messages.attendants }}</h2>
            <table
              class="hk-table stack-table"
              style="--stack-columns: 3"
            >
              <thead>
                <tr>
                  <th scope="col">{{ messages.attendant }}</th>
                  <th
                    scope="col"
                    class="hk-number"
                  >
                    {{ messages.cleaned }}
                  </th>
                  <th
                    scope="col"
                    class="hk-number"
                  >
                    {{ messages.average }}
                  </th>
                  <th
                    scope="col"
                    class="hk-number"
                  >
                    {{ messages.totalTime }}
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="person in summary.attendants"
                  :key="person.email"
                >
                  <td
                    class="stack-table-primary"
                    :title="person.email"
                  >
                    {{ person.name }}
                  </td>
                  <td
                    class="hk-number"
                    :data-label="messages.cleaned"
                  >
                    {{ person.done }}
                  </td>
                  <td
                    class="hk-number"
                    :data-label="messages.average"
                  >
                    {{ formatDuration(person.avgSeconds) }}
                  </td>
                  <td
                    class="hk-number"
                    :data-label="messages.totalTime"
                  >
                    {{ formatDuration(person.totalSeconds) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </section>
          <p
            v-if="!history.length"
            class="hk-muted"
          >
            {{ messages.noHistory }}
          </p>
          <ul
            v-else
            class="hk-history"
          >
            <li
              v-for="entry in history"
              :key="entry.id"
              :class="{ 'hk-history--cancelled': entry.status === 'cancelled' }"
            >
              <strong class="hk-history-room">{{ entry.roomNumber }}</strong>
              <div>
                <span
                  ><v-icon
                    :icon="taskIcons[entry.type]"
                    size="15"
                  />{{ messages[taskKeys[entry.type]] }}</span
                >
                <small
                  >{{ formatTime(entry.startedAt)
                  }}<template v-if="entry.finishedAt">
                    – {{ formatTime(entry.finishedAt) }}</template
                  >
                  · {{ entry.attendantName }}</small
                >
              </div>
              <span class="hk-history-time">{{
                entry.status === 'cancelled'
                  ? messages[taskStatusKeys[entry.status]]
                  : formatDuration(elapsedSeconds(entry, now))
              }}</span>
            </li>
          </ul>
          <v-btn
            v-if="historyCursor"
            variant="text"
            color="primary"
            class="mt-3"
            :loading="historyLoading"
            @click="loadHistory(historyCursor)"
            >{{ messages.loadMore }}</v-btn
          >
        </template>
      </div>
    </ModulePage>

    <RoomTimer
      v-model="timerOpen"
      :room="selected"
      :can-write="!!selected && can(selected.departmentId, 'canWrite')"
      :can-manage="!!selected && can(selected.departmentId, 'canManage')"
      :now="now"
      :load-tasks="loadRoomTasks"
      :start="startTimer"
      :update="updateTimer"
      @edit="openForm(selected)"
      @archive="toggleArchive"
    />
    <RoomForm
      v-model="formOpen"
      :room="editing"
      :save="saveRoom"
    />
    <ImportRooms
      v-model="importOpen"
      :save="importRows"
      @done="imported"
    />
    <UndoSnackbar
      :message="notice"
      :undo="undoAction"
      @close="showNotice('')"
    />
  </div>
</template>
