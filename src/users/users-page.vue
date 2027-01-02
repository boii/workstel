<script setup lang="ts">
import { dialogWidth } from '../shared/dialog-widths';
import { computed, onMounted, ref } from 'vue';
import ModulePage from '../shared/ModulePage.vue';
import ModuleDialog from '../shared/module-dialog.vue';
import FilterGroup from '../shared/filter-group.vue';
import ListRow from '../shared/list-row.vue';
import UndoSnackbar from '../shared/undo-snackbar.vue';
import '../shared/list-toolbar.css';
import { modules as registry } from '../modules/registry';
import { locale, t, translate } from '../i18n';
import type { MessageKey } from '../i18n';
import { createDemoUsersApi, demoSelfId } from './demo-users-api';
import { createLiveUsersApi } from './users-api';
import type { ModuleLevel, UserDirectory, UserRecord, UsersApi } from './users-api';
import {
  addModules,
  emptyInitialAccess,
  hasAnyModule,
  hasModule,
  roleKeys,
  storedRole,
  usesModule,
  vaultId,
} from './access-roles';
import InitialAccess from './initial-access.vue';
import TemporaryPassword from './temporary-password.vue';
import UserDialog from './user-dialog.vue';
import { emailPattern, isDisplayName, userErrorKey } from './user-errors';

const props = defineProps<{ demo: boolean; selfEmail: string }>();
const emit = defineEmits<{ signOut: [] }>();
const api: UsersApi = props.demo ? createDemoUsersApi() : createLiveUsersApi();
const directory = ref<UserDirectory>({
  users: [],
  departments: [],
  modules: [],
  moduleDepartments: {},
});
const loading = ref(true);
const failure = ref('');
const search = ref('');
const notice = ref('');

// Saves reload the directory as they finish; only the last reload started may apply, and a
// superseded reload resolves only once the latest one has, so a caller never sees old data.
let sequence = 0;
let latest: Promise<void> = Promise.resolve();
function load(): Promise<void> {
  const current = ++sequence;
  const run = (async () => {
    failure.value = '';
    try {
      const result = await api.list();
      if (current === sequence) directory.value = result;
    } catch (error) {
      if (current === sequence)
        failure.value = t(
          userErrorKey(error) === 'userErrorDenied' ? 'userErrorDenied' : 'userLoadFailed',
        );
    } finally {
      if (current === sequence) loading.value = false;
    }
  })();
  latest = run;
  return run.then(() => (current === sequence ? undefined : latest));
}
onMounted(load);
const selfId = computed(() =>
  props.demo
    ? demoSelfId
    : (directory.value.users.find((u) => u.email.toLowerCase() === props.selfEmail.toLowerCase())
        ?.id ?? ''),
);
type StatusFilter = 'all' | 'blocked' | 'developer' | 'temporary' | 'never';
const status = ref<StatusFilter>('all');
const department = ref('all');
const module = ref('all');
const statusItems = computed(() => [
  { value: 'all', title: t('userStatusAll') },
  { value: 'blocked', title: t('userBlocked') },
  { value: 'developer', title: t('userDeveloper') },
  { value: 'temporary', title: t('userMustChange') },
  { value: 'never', title: t('userNeverSignedIn') },
]);
const multiHotel = computed(
  () => new Set(directory.value.departments.map((d) => d.hotelId)).size > 1,
);
const departmentItems = computed(() => [
  { value: 'all', title: t('userDepartmentAll') },
  ...directory.value.departments.map((d) => ({
    value: d.id,
    title: multiHotel.value ? d.hotelName + ' · ' + d.name : d.name,
  })),
]);
const moduleTitle = (id: string) => translate(registry.find((m) => m.id === id)?.title ?? id);
const moduleItems = computed(() => [
  { value: 'all', title: t('allModules') },
  ...[vaultId, ...directory.value.modules].map((id) => ({
    value: id,
    title: moduleTitle(id),
  })),
]);
const matchesStatus: Record<StatusFilter, (user: UserRecord) => boolean> = {
  all: () => true,
  blocked: (user) => user.blocked,
  developer: (user) => user.developer,
  temporary: (user) => user.mustChangePassword,
  never: (user) => !user.lastSignInAt,
};
const visible = computed(() => {
  const query = search.value.trim().toLowerCase();
  return directory.value.users.filter(
    (user) =>
      (!query || user.email.toLowerCase().includes(query)) &&
      matchesStatus[status.value](user) &&
      (department.value === 'all' ||
        user.memberships.some((m) => m.enabled && m.departmentId === department.value)) &&
      // With both filters set, the module must be open in that same department.
      (module.value === 'all' ||
        hasModule(user, module.value, department.value === 'all' ? undefined : department.value)),
  );
});
// Filters other than search; on phones they share one Filters button.
const filterCount = computed(
  () => [status.value, department.value, module.value].filter((value) => value !== 'all').length,
);
const hasFilters = computed(() => !!search.value || filterCount.value > 0);
function resetFilterGroup() {
  status.value = 'all';
  department.value = 'all';
  module.value = 'all';
}
function resetFilters() {
  search.value = '';
  resetFilterGroup();
}
// One line per department with its role, two at most, then how many more. The department of the
// filter comes first, so the line that explains the match is always visible.
function accessLines(user: UserRecord) {
  const lines = directory.value.departments
    .filter((d) => user.memberships.some((m) => m.enabled && m.departmentId === d.id))
    .sort((a, b) => Number(b.id === department.value) - Number(a.id === department.value))
    .map((d) => {
      const role = hasAnyModule(user, d.id) ? roleKeys[storedRole(user, d.id)] : 'userNoModules';
      return d.name + ' · ' + t(role);
    });
  if (!lines.length) return [t('userNoDepartments')];
  const more = lines.length - 2;
  return more > 0 ? [...lines.slice(0, 2), '+' + more + ' ' + t('userDepartmentsMore')] : lines;
}
const formatTime = (value: string) =>
  new Intl.DateTimeFormat(locale.value === 'id' ? 'id-ID' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Jakarta',
  }).format(new Date(value));

const selectedId = ref<string | null>(null);
const accessOpen = ref(false);
const selected = computed(
  () => directory.value.users.find((u) => u.id === selectedId.value) ?? null,
);
function openUser(id: string) {
  selectedId.value = id;
  accessOpen.value = true;
}
async function changed(message: MessageKey) {
  notice.value = t(message);
  await load();
}
// Account changes need a recent sign-in; this asks for one.
const reauthOpen = ref(false);
function failed(message: MessageKey) {
  if (message === 'reauthRequired') reauthOpen.value = true;
  else notice.value = t(message);
  void load();
}

const createOpen = ref(false);
const email = ref('');
const emailError = ref('');
const fullName = ref('');
const nameError = ref('');
const creating = ref(false);
const createFailure = ref('');
const access = ref(emptyInitialAccess());
const roleError = ref('');
const modulesError = ref('');
const accessNotice = ref('');
// Only accounts with at least one department have access worth copying.
const copySources = computed(() =>
  directory.value.users
    .filter((u) => u.memberships.some((m) => m.enabled))
    .map((u) => ({ value: u.id, title: u.email })),
);
function openCreate() {
  email.value = '';
  emailError.value = '';
  fullName.value = '';
  nameError.value = '';
  createFailure.value = '';
  access.value = emptyInitialAccess();
  roleError.value = '';
  modulesError.value = '';
  createOpen.value = true;
}
// Copies department membership, Vault permissions and module levels — never the developer
// role or a block. Each department is saved as a whole. A module that the department does not
// use (MOD-33) stays behind and is added to `skipped`.
async function copyAccess(source: UserRecord, userId: string, skipped: string[]) {
  for (const membership of source.memberships.filter((m) => m.enabled)) {
    const { departmentId, enabled, canRead, canWrite, canArchive, canAudit } = membership;
    const target = directory.value.departments.find((d) => d.id === departmentId);
    const levels: Record<string, ModuleLevel> = {};
    for (const grant of source.moduleGrants.filter(
      (g) => g.departmentId === departmentId && g.level !== 'none',
    ))
      if (usesModule(directory.value, grant.moduleId, target?.code ?? ''))
        levels[grant.moduleId] = grant.level;
      else skipped.push(moduleTitle(grant.moduleId) + ' (' + (target?.name ?? '') + ')');
    const input = { enabled, canRead, canWrite, canArchive, canAudit };
    await api.setDepartmentAccess(userId, departmentId, input, levels);
  }
}
// Gives a new account the access chosen in the form. Returns what was left out, if anything.
async function giveAccess(userId: string) {
  const { mode, departmentId, role, modules, copyFrom } = access.value;
  const skipped: string[] = [];
  let incomplete = false;
  try {
    if (mode === 'copy' && copyFrom) {
      // Copy from the source's current access, not from when the page last loaded.
      await load();
      const source = directory.value.users.find((u) => u.id === copyFrom);
      if (failure.value || !source) incomplete = true;
      else await copyAccess(source, userId, skipped);
    } else if (mode === 'department' && departmentId && role) {
      const { membership, levels } = addModules(null, departmentId, modules, role);
      await api.setDepartmentAccess(userId, departmentId, membership, levels);
    }
  } catch {
    incomplete = true;
  }
  return [
    ...(incomplete ? [t('userAccessPartial')] : []),
    ...(skipped.length ? [t('userCopySkipped') + ' ' + skipped.join(', ') + '.'] : []),
  ].join(' ');
}
async function create() {
  if (creating.value) return;
  const value = email.value.trim();
  const name = fullName.value.trim().replace(/\s+/g, ' ');
  emailError.value =
    !emailPattern.test(value) || value.length > 254 ? t('userErrorInvalidEmail') : '';
  nameError.value = isDisplayName(name) ? '' : t('userErrorName');
  const { mode, departmentId, role, modules } = access.value;
  const gives = mode === 'department' && !!departmentId;
  roleError.value = gives && !role ? t('userErrorRole') : '';
  modulesError.value = gives && role && !modules.length ? t('userModulesNone') : '';
  const invalid = Object.entries({
    email: emailError.value,
    name: nameError.value,
    role: roleError.value,
    'module-0': modulesError.value,
  }).find(([, message]) => message)?.[0];
  if (invalid) {
    document.getElementById('user-create-' + invalid)?.focus();
    return;
  }
  creating.value = true;
  createFailure.value = '';
  try {
    const created = await api.create(value, name);
    // The account exists from here on, so its password is always shown, whatever happens to the
    // access. What was left out is reported once the password is closed and Manage opens.
    accessNotice.value = await giveAccess(created.userId);
    createOpen.value = false;
    await load();
    showPassword(created.email, created.temporaryPassword);
    // Manage opens only when there is still access to give or to check.
    const account = directory.value.users.find((u) => u.id === created.userId);
    const ready = account?.memberships.some(
      (m) => m.enabled && hasAnyModule(account, m.departmentId),
    );
    selectedId.value = ready && !accessNotice.value ? null : created.userId;
  } catch (error) {
    const message = userErrorKey(error);
    if (message === 'reauthRequired') reauthOpen.value = true;
    else createFailure.value = t(message);
  } finally {
    creating.value = false;
  }
}

const passwordOpen = ref(false);
const passwordFor = ref('');
const passwordValue = ref('');
function showPassword(target: string, value: string) {
  passwordFor.value = target;
  passwordValue.value = value;
  passwordOpen.value = true;
}
// The temporary password leaves memory as soon as the dialog closes.
function forgetPassword() {
  passwordValue.value = '';
  if (selectedId.value && !accessOpen.value) accessOpen.value = true;
  if (accessNotice.value) notice.value = accessNotice.value;
  accessNotice.value = '';
}
</script>
<template>
  <ModulePage
    :title="t('usersTitle')"
    :description="visible.length + ' / ' + directory.users.length + ' ' + t('userCount')"
    :loading="loading"
    :error="failure"
    :empty="!visible.length"
    :empty-icon="hasFilters ? 'mdi-filter-off-outline' : 'mdi-account-multiple-outline'"
    :empty-title="hasFilters ? t('usersNoResults') : t('usersEmpty')"
    :empty-description="hasFilters ? t('usersNoResultsHint') : t('usersEmptyHint')"
    :retry-label="t('retryLoad')"
    @retry="load"
  >
    <template #actions
      ><v-btn
        color="primary"
        class="module-primary-action"
        prepend-icon="mdi-account-plus-outline"
        :aria-label="t('addUser')"
        @click="openCreate"
        >{{ t('addUser') }}</v-btn
      ></template
    >
    <template #toolbar>
      <div class="list-toolbar">
        <v-text-field
          v-model="search"
          class="list-toolbar-search"
          :placeholder="t('usersSearch')"
          :aria-label="t('usersSearch')"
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
            v-model="status"
            :items="statusItems"
            :label="t('userFilterStatus')"
          />
          <v-select
            v-if="directory.departments.length > 1"
            v-model="department"
            :items="departmentItems"
            :label="t('userFilterDepartment')"
          />
          <v-select
            v-model="module"
            :items="moduleItems"
            :label="t('userFilterModule')"
          />
        </FilterGroup>
      </div>
    </template>
    <template #empty-action>
      <v-btn
        v-if="hasFilters"
        variant="text"
        color="primary"
        @click="resetFilters"
        >{{ t('filtersReset') }}</v-btn
      ><v-btn
        v-else
        variant="tonal"
        color="primary"
        prepend-icon="mdi-account-plus-outline"
        @click="openCreate"
        >{{ t('addUser') }}</v-btn
      >
    </template>
    <ul
      class="list-rows"
      :aria-label="t('usersTitle')"
    >
      <ListRow
        v-for="user in visible"
        :key="user.id"
        icon="mdi-account-outline"
      >
        <strong>{{ user.email }}</strong>
        <small>
          {{
            user.lastSignInAt
              ? t('userLastSignIn') + ' ' + formatTime(user.lastSignInAt)
              : t('userNeverSignedIn')
          }}
        </small>
        <small
          v-for="(line, index) in accessLines(user)"
          :key="index"
          >{{ line }}</small
        >
        <template #status>
          <div class="users-badges">
            <span
              v-if="user.developer"
              class="list-row-chip users-badge--developer"
              >{{ t('userDeveloper') }}</span
            ><span
              v-if="user.blocked"
              class="list-row-chip users-badge--blocked"
              >{{ t('userBlocked') }}</span
            ><span
              v-if="user.mustChangePassword"
              class="list-row-chip users-badge--temporary"
              >{{ t('userMustChange') }}</span
            >
          </div>
        </template>
        <template #actions>
          <v-btn
            variant="tonal"
            class="row-primary-action"
            prepend-icon="mdi-account-cog-outline"
            :aria-label="t('userManage') + ' — ' + user.email"
            @click="openUser(user.id)"
            >{{ t('userManage') }}</v-btn
          >
        </template>
      </ListRow>
    </ul>
  </ModulePage>

  <UserDialog
    v-model="accessOpen"
    :user="selected"
    :users="directory.users"
    :departments="directory.departments"
    :modules="directory.modules"
    :module-departments="directory.moduleDepartments"
    :self-id="selfId"
    :api="api"
    :reload="load"
    @changed="changed"
    @failed="failed"
    @temporary-password="showPassword"
  />
  <ModuleDialog
    v-model="createOpen"
    :title="t('addUser')"
    :busy="creating"
    :dirty="!!email.trim() || !!fullName.trim() || !!access.departmentId || !!access.copyFrom"
    :width="dialogWidth.md"
  >
    <v-form
      id="user-create-form"
      @submit.prevent="create"
    >
      <v-alert
        v-if="createFailure"
        type="error"
        variant="tonal"
        role="alert"
        class="mb-4"
        >{{ createFailure }}</v-alert
      >
      <p class="users-hint">{{ t('userCreateHint') }}</p>
      <label
        for="user-create-email"
        class="field-label"
        >{{ t('emailLabel') }}</label
      ><v-text-field
        id="user-create-email"
        v-model="email"
        type="email"
        autocomplete="off"
        autofocus
        maxlength="254"
        :disabled="creating"
        :error-messages="emailError"
        @update:model-value="emailError = ''"
      />
      <label
        for="user-create-name"
        class="field-label"
        >{{ t('userFullName') }}</label
      ><v-text-field
        id="user-create-name"
        v-model="fullName"
        autocomplete="off"
        maxlength="80"
        :disabled="creating"
        :hint="t('userFullNameHint')"
        persistent-hint
        :error-messages="nameError"
        @update:model-value="nameError = ''"
      />
      <InitialAccess
        v-model="access"
        :directory="directory"
        :sources="copySources"
        :disabled="creating"
        :role-error="roleError"
        :modules-error="modulesError"
        @update:model-value="roleError = modulesError = ''"
      />
    </v-form>
    <template #actions="{ close }">
      <v-btn
        variant="text"
        :disabled="creating"
        @click="close"
        >{{ t('cancelAction') }}</v-btn
      ><v-btn
        color="primary"
        type="submit"
        form="user-create-form"
        :loading="creating"
        @click.prevent="create"
        >{{ t('userCreate') }}</v-btn
      >
    </template>
  </ModuleDialog>
  <TemporaryPassword
    v-model="passwordOpen"
    :email="passwordFor"
    :password="passwordValue"
    @closed="forgetPassword"
  />
  <ModuleDialog
    v-model="reauthOpen"
    :title="t('signInAgain')"
    :confirm-label="t('signInAgain')"
    @confirm="emit('signOut')"
  >
    <p>{{ t('reauthRequired') }}</p>
  </ModuleDialog>
  <UndoSnackbar
    :message="notice"
    :undo="null"
    @close="notice = ''"
  />
</template>
<style scoped>
.users-badges {
  display: flex;
  flex-wrap: wrap;
  gap: var(--workstel-space-1);
}
.users-badge--developer {
  background: var(--workstel-info-bg);
  color: var(--workstel-primary-text);
}
.users-badge--blocked {
  background: var(--workstel-danger-bg);
  color: var(--workstel-danger-text);
}
.users-badge--temporary {
  background: var(--workstel-surface-subtle);
  color: var(--workstel-text-secondary);
}
.users-hint {
  font-size: var(--workstel-font-sm);
  line-height: var(--workstel-leading-relaxed);
  color: var(--workstel-text-secondary);
}
</style>
