<script setup lang="ts">
import ActionMenu from '../../../shared/action-menu.vue';
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import ModulePage from '../../../shared/ModulePage.vue';
import EmptyFilterChips from '../../../shared/empty-filter-chips.vue';
import FilterGroup from '../../../shared/filter-group.vue';
import ListRow from '../../../shared/list-row.vue';
import UndoSnackbar from '../../../shared/undo-snackbar.vue';
import { useOptimisticArchive, useUndoNotice } from '../../../core/use-optimistic-archive';
import { runtime } from '../../../config/runtime';
import type { ModuleAssignment } from '../../../core/module-access';
import DocumentForm from '../components/DocumentForm.vue';
import {
  categoryIcons,
  categoryKeys,
  errorMessage,
  formatDate,
  useDocumentsMessages,
} from '../composables/useDocumentsMessages';
import { createDemoDocumentsApi, demoDepartments, demoHotelId } from '../demo-api';
import { createLiveDocumentsApi } from '../live-api';
import { categories } from '../types';
import type { Category, DocumentInput, DocumentLink, DocumentStatus } from '../types';
import '../styles.css';

const props = withDefaults(defineProps<{ access?: ModuleAssignment[] }>(), { access: () => [] });
const emit = defineEmits<{ back: [] }>();
const messages = useDocumentsMessages();
const api = runtime.demo ? createDemoDocumentsApi() : createLiveDocumentsApi();

// Demo mode grants every capability on sample departments; production uses server grants.
const scope = computed<ModuleAssignment[]>(() =>
  runtime.demo
    ? demoDepartments.map((d) => ({
        moduleId: 'documents',
        hotelId: demoHotelId,
        hotelName: '',
        departmentId: d.id,
        departmentCode: d.id,
        departmentName: d.name,
        canRead: true,
        canWrite: true,
        canManage: true,
      }))
    : props.access.filter((row) => row.moduleId === 'documents' && row.canRead),
);
const hotelId = computed(() => scope.value[0]?.hotelId ?? '');
const hotelScope = computed(() => scope.value.filter((row) => row.hotelId === hotelId.value));
const can = (departmentId: string, flag: 'canWrite' | 'canManage') =>
  hotelScope.value.some((row) => row.departmentId === departmentId && row[flag]);
const writableDepartments = computed(() =>
  hotelScope.value
    .filter((row) => row.canWrite)
    .map((row) => ({ id: row.departmentId, name: row.departmentName })),
);

const documents = ref<DocumentLink[]>([]);
const nextCursor = ref<string | null>(null);
const loading = ref(true);
const loadingMore = ref(false);
const failure = ref('');
const search = ref('');
const departmentId = ref<string | null>(null);
const category = ref<Category | null>(null);
const status = ref<DocumentStatus | 'all'>('active');
const { notice, undoAction, show: showNotice } = useUndoNotice();
let controller: AbortController | null = null;
let searchTimer: ReturnType<typeof setTimeout> | undefined;

async function load(after: string | null = null) {
  if (!hotelId.value) return;
  controller?.abort();
  controller = new AbortController();
  const signal = controller.signal;
  if (after) loadingMore.value = true;
  else loading.value = true;
  failure.value = '';
  try {
    const page = await api.list(
      {
        hotelId: hotelId.value,
        departmentId: departmentId.value,
        status: status.value,
        category: category.value,
        search: search.value,
        after,
      },
      signal,
    );
    documents.value = after ? [...documents.value, ...page.data] : page.data;
    nextCursor.value = page.nextCursor;
  } catch (error) {
    if (!signal.aborted) failure.value = errorMessage(messages.value, error);
  } finally {
    if (!signal.aborted) {
      loading.value = false;
      loadingMore.value = false;
    }
  }
}
watch([departmentId, category, status], () => void load());
watch(search, () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => void load(), 300);
});
watch(hotelId, () => void load(), { immediate: true });
onBeforeUnmount(() => {
  controller?.abort();
  clearTimeout(searchTimer);
});

const hasFilters = computed(
  () =>
    !!search.value.trim() || !!departmentId.value || !!category.value || status.value !== 'active',
);
// Filters other than search; on phones they share one Filters button.
const filterCount = computed(
  () =>
    (departmentId.value ? 1 : 0) + (category.value ? 1 : 0) + (status.value !== 'active' ? 1 : 0),
);
const activeFilters = computed(() => {
  const rows: { key: string; label: string; clear: () => void }[] = [];
  if (search.value.trim())
    rows.push({
      key: 'search',
      label: `${messages.value.search}: “${search.value.trim()}”`,
      clear: () => (search.value = ''),
    });
  if (category.value)
    rows.push({
      key: 'category',
      label: `${messages.value.category}: ${messages.value[categoryKeys[category.value]]}`,
      clear: () => (category.value = null),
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
function resetFilterGroup() {
  departmentId.value = null;
  category.value = null;
  status.value = 'active';
}
function resetFilters() {
  search.value = '';
  departmentId.value = null;
  category.value = null;
  status.value = 'active';
}

const formOpen = ref(false);
const editing = ref<DocumentLink | null>(null);
function openForm(document: DocumentLink | null = null) {
  editing.value = document;
  formOpen.value = true;
}
async function saveDocument(input: DocumentInput) {
  await api.save(hotelId.value, input, editing.value ?? undefined);
  notice.value = messages.value.saved;
  await load();
}
const { toggle: toggleArchive } = useOptimisticArchive({
  rows: documents,
  statusFilter: () => status.value,
  filters: () => [hotelId.value, departmentId.value, category.value, status.value, search.value],
  commit: (document, archived) => api.setArchived(hotelId.value, document, archived),
  show: showNotice,
  messages: () => ({
    archived: messages.value.archivedDone,
    restored: messages.value.restoredDone,
  }),
  errorMessage: (error) => errorMessage(messages.value, error),
  reload: () => load(),
});

const statusItems = computed(() => [
  { value: 'active', title: messages.value.active },
  { value: 'archived', title: messages.value.archived },
  { value: 'all', title: messages.value.all },
]);
const categoryItems = computed(() => [
  { value: null, title: messages.value.allCategories },
  ...categories.map((value) => ({ value, title: messages.value[categoryKeys[value]] })),
]);
const departmentItems = computed(() => [
  { value: null, title: messages.value.allDepartments },
  ...hotelScope.value.map((row) => ({ value: row.departmentId, title: row.departmentName })),
]);
</script>
<template>
  <div class="documents-module">
    <button
      class="documents-breadcrumb"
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
        documents.length +
        ' ' +
        (documents.length === 1 ? messages.documentOne : messages.documents)
      "
      :empty-icon="hasFilters ? 'mdi-filter-off-outline' : 'mdi-file-document-multiple-outline'"
      :loading="loading"
      :error="failure"
      :empty="!documents.length"
      :empty-title="hasFilters ? messages.noResults : messages.emptyTitle"
      :empty-description="
        hasFilters
          ? messages.noResultsHint
          : writableDepartments.length
            ? messages.emptyDescription
            : messages.emptyReadOnly
      "
      :retry-label="messages.retry"
      @retry="load()"
    >
      <template #actions>
        <v-btn
          v-if="writableDepartments.length"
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
          icon="mdi-file-document-multiple-outline"
          class="documents-notice"
          >{{ messages.demoNotice }}</v-alert
        >
        <div class="documents-toolbar">
          <v-text-field
            v-model="search"
            class="documents-search"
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
            @reset="resetFilterGroup"
          >
            <v-select
              v-model="category"
              :items="categoryItems"
              :label="messages.category"
            />
            <v-select
              v-if="hotelScope.length > 1"
              v-model="departmentId"
              :items="departmentItems"
              :label="messages.department"
            />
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
          v-else-if="writableDepartments.length"
          variant="tonal"
          color="primary"
          prepend-icon="mdi-plus"
          @click="openForm()"
          >{{ messages.add }}</v-btn
        >
      </template>
      <ul class="list-rows">
        <ListRow
          v-for="document in documents"
          :key="document.id"
          class="documents-row"
          :icon="categoryIcons[document.category]"
          :archived="document.status === 'archived'"
        >
          <strong>{{ document.title }}</strong>
          <span
            v-if="document.description"
            class="documents-description"
            >{{ document.description }}</span
          >
          <small>
            <span class="documents-category">{{ messages[categoryKeys[document.category]] }}</span>
            {{ document.departmentName }} · {{ messages.updated }}
            {{ formatDate(document.updatedAt) }}
          </small>
          <template
            v-if="document.status === 'archived'"
            #status
            ><span class="list-row-chip list-row-chip--archived">{{
              messages.archived
            }}</span></template
          >
          <template #actions>
            <v-btn
              v-if="document.status === 'active'"
              variant="tonal"
              class="row-primary-action"
              append-icon="mdi-open-in-new"
              :href="document.url"
              target="_blank"
              rel="noopener noreferrer"
              :aria-label="messages.open + ' — ' + document.title + ' (' + messages.openHint + ')'"
              >{{ messages.open }}</v-btn
            ><ActionMenu
              v-if="
                can(document.departmentId, 'canWrite') || can(document.departmentId, 'canManage')
              "
              :label="messages.moreActions + ' — ' + document.title"
              ><v-list-item
                v-if="can(document.departmentId, 'canWrite')"
                prepend-icon="mdi-pencil-outline"
                :title="messages.edit"
                @click="openForm(document)" /><v-list-item
                v-if="can(document.departmentId, 'canManage')"
                :prepend-icon="
                  document.status === 'active'
                    ? 'mdi-archive-outline'
                    : 'mdi-archive-arrow-up-outline'
                "
                :title="document.status === 'active' ? messages.archive : messages.restore"
                @click="toggleArchive(document)"
            /></ActionMenu>
          </template>
        </ListRow>
      </ul>
      <v-btn
        v-if="nextCursor"
        variant="text"
        color="primary"
        class="mt-3"
        :loading="loadingMore"
        @click="load(nextCursor)"
        >{{ messages.loadMore }}</v-btn
      >
    </ModulePage>
    <DocumentForm
      v-model="formOpen"
      :document="editing"
      :departments="writableDepartments"
      :save="saveDocument"
    />
    <UndoSnackbar
      :message="notice"
      :undo="undoAction"
      @close="showNotice('')"
    />
  </div>
</template>
