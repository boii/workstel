<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import ActionMenu from '../../../shared/action-menu.vue';
import EmptyFilterChips from '../../../shared/empty-filter-chips.vue';
import FilterGroup from '../../../shared/filter-group.vue';
import ListRow from '../../../shared/list-row.vue';
import ModuleDialog from '../../../shared/module-dialog.vue';
import ModulePage from '../../../shared/ModulePage.vue';
import UndoSnackbar from '../../../shared/undo-snackbar.vue';
import { useOptimisticArchive, useUndoNotice } from '../../../core/use-optimistic-archive';
import { locale } from '../../../i18n';
import manifest from '../manifest';
import en from '../locales/en';
import id from '../locales/id';
import type { ModuleRecord } from '../types';
import '../../../shared/list-toolbar.css';

type Row = Pick<ModuleRecord, 'id' | 'name' | 'status' | 'version'>;

const emit = defineEmits<{ back: [] }>();
const messages = computed(() => (locale.value === 'id' ? id : en));

// In-memory stand-in for api.ts. A real module loads through the shared client, with
// loading, error and paging state; see docs/MODULE_STANDARD.md and the Documents module.
let store: Row[] = [];
const records = ref<Row[]>([]);
const search = ref('');
const status = ref<'active' | 'archived' | 'all'>('active');
function load() {
  const text = search.value.trim().toLowerCase();
  records.value = store.filter(
    (record) =>
      (status.value === 'all' || record.status === status.value) &&
      record.name.toLowerCase().includes(text),
  );
}
watch([search, status], load);

const statusItems = computed(() => [
  { value: 'active', title: messages.value.active },
  { value: 'archived', title: messages.value.archived },
  { value: 'all', title: messages.value.all },
]);
// Filters other than search; on phones they share one Filters button.
const filterCount = computed(() => (status.value === 'active' ? 0 : 1));
const activeFilters = computed(() => {
  const rows: { key: string; label: string; clear: () => void }[] = [];
  if (search.value.trim())
    rows.push({
      key: 'search',
      label: `${messages.value.search}: “${search.value.trim()}”`,
      clear: () => (search.value = ''),
    });
  if (status.value !== 'active')
    rows.push({
      key: 'status',
      label: `${messages.value.status}: ${
        status.value === 'archived' ? messages.value.archived : messages.value.all
      }`,
      clear: () => (status.value = 'active'),
    });
  return rows;
});
function resetFilters() {
  search.value = '';
  status.value = 'active';
}

const { notice, undoAction, show: showNotice } = useUndoNotice();
const { toggle: toggleArchive } = useOptimisticArchive({
  rows: records,
  statusFilter: () => status.value,
  commit: async (record, archived) => {
    store = store.map((row) =>
      row.id === record.id
        ? { ...row, status: archived ? 'archived' : 'active', version: row.version + 1 }
        : row,
    );
  },
  show: showNotice,
  messages: () => ({
    archived: messages.value.archivedDone,
    restored: messages.value.restoredDone,
  }),
  errorMessage: () => messages.value.loadError,
  reload: load,
});

const dialog = ref(false);
const editing = ref<Row | null>(null);
const name = ref('');
const error = ref('');
const dirty = computed(() => name.value.trim() !== (editing.value?.name ?? ''));
function openForm(record: Row | null = null) {
  editing.value = record;
  name.value = record?.name ?? '';
  error.value = '';
  dialog.value = true;
}
// A real module saves through api.ts: set a saving flag, pass it as `busy` to ModuleDialog
// and as `loading` to the save button, and show a failed request as an alert in the form.
function save() {
  const value = name.value.trim();
  if (!value) {
    error.value = messages.value.required;
    document.getElementById('record-name')?.focus();
    return;
  }
  const current = editing.value;
  store = current
    ? store.map((row) =>
        row.id === current.id ? { ...row, name: value, version: row.version + 1 } : row,
      )
    : [...store, { id: crypto.randomUUID(), name: value, status: 'active', version: 1 }];
  dialog.value = false;
  showNotice(messages.value.saved);
  load();
}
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
      :description="
        records.length + ' ' + (records.length === 1 ? messages.recordOne : messages.records)
      "
      :empty="!records.length"
      :empty-icon="activeFilters.length ? 'mdi-filter-off-outline' : manifest.icon"
      :empty-title="activeFilters.length ? messages.noResults : messages.emptyTitle"
      :empty-description="
        activeFilters.length ? messages.noResultsDescription : messages.emptyDescription
      "
      :retry-label="messages.retry"
      @retry="load"
    >
      <template #actions>
        <v-btn
          color="primary"
          class="module-primary-action"
          prepend-icon="mdi-plus"
          @click="openForm()"
          >{{ messages.create }}</v-btn
        >
      </template>
      <template #toolbar>
        <v-alert
          type="info"
          variant="tonal"
          density="compact"
          class="module-notice"
          >{{ messages.demoNotice }}</v-alert
        >
        <div class="list-toolbar">
          <v-text-field
            v-model="search"
            class="list-toolbar-search"
            :placeholder="messages.search"
            :aria-label="messages.search"
            prepend-inner-icon="mdi-magnify"
            single-line
            clearable
            maxlength="150"
            @update:model-value="search = $event ?? ''"
          />
          <FilterGroup
            :count="filterCount"
            @reset="status = 'active'"
          >
            <v-select
              v-model="status"
              :items="statusItems"
              :label="messages.status"
            />
          </FilterGroup>
        </div>
      </template>
      <template #empty-action>
        <EmptyFilterChips
          v-if="activeFilters.length"
          :filters="activeFilters"
          :reset-label="messages.reset"
          @reset="resetFilters"
        /><v-btn
          v-else
          variant="tonal"
          color="primary"
          prepend-icon="mdi-plus"
          @click="openForm()"
          >{{ messages.create }}</v-btn
        >
      </template>
      <ul class="list-rows">
        <ListRow
          v-for="record in records"
          :key="record.id"
          :icon="manifest.icon"
          :archived="record.status === 'archived'"
        >
          <strong>{{ record.name }}</strong>
          <template
            v-if="record.status === 'archived'"
            #status
            ><span class="list-row-chip record-archived">{{ messages.archived }}</span></template
          >
          <template #actions>
            <ActionMenu :label="messages.moreActions + ' — ' + record.name"
              ><v-list-item
                prepend-icon="mdi-pencil-outline"
                :title="messages.edit"
                @click="openForm(record)" /><v-list-item
                :prepend-icon="
                  record.status === 'active'
                    ? 'mdi-archive-outline'
                    : 'mdi-archive-arrow-up-outline'
                "
                :title="record.status === 'active' ? messages.archive : messages.restore"
                @click="toggleArchive(record)"
            /></ActionMenu>
          </template>
        </ListRow>
      </ul>
    </ModulePage>
    <ModuleDialog
      v-model="dialog"
      :title="editing ? messages.edit : messages.create"
      :dirty="dirty"
    >
      <v-form
        id="template-record-form"
        @submit.prevent="save"
        ><label
          for="record-name"
          class="field-label mt-0"
          >{{ messages.name }}</label
        ><v-text-field
          id="record-name"
          v-model="name"
          :placeholder="messages.namePlaceholder"
          autofocus
          maxlength="150"
          :error-messages="error"
          @update:model-value="error = ''"
      /></v-form>
      <template #actions="{ close }"
        ><v-btn
          variant="text"
          @click="close"
          >{{ messages.cancel }}</v-btn
        ><v-btn
          color="primary"
          type="submit"
          form="template-record-form"
          >{{ messages.save }}</v-btn
        ></template
      >
    </ModuleDialog>
    <UndoSnackbar
      :message="notice"
      :undo="undoAction"
      @close="showNotice('')"
    />
  </div>
</template>
<style scoped>
.record-archived {
  background: var(--workstel-neutral-bg);
  color: var(--workstel-neutral-text);
}
</style>
