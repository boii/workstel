<script setup lang="ts">
import { dialogWidth } from '../shared/dialog-widths';
import { computed, nextTick, ref, shallowRef, watch } from 'vue';
import ModuleDialog from '../shared/module-dialog.vue';
import { t, translate } from '../i18n';
import type { MessageKey } from '../i18n';
import { modules as registry } from '../modules/registry';
import {
  addModules,
  departmentModules,
  membershipOf,
  moduleLevel,
  roleChange,
  roleKeys,
  shownRole,
  storedRole,
  usesModule,
  vaultFlags,
  vaultId,
} from './access-roles';
import type { AccessChange, AccessRole } from './access-roles';
import type {
  DepartmentRef,
  Membership,
  MembershipInput,
  ModuleLevel,
  OwnedVaultAccount,
  UserRecord,
  UsersApi,
  VaultTransferResult,
} from './users-api';
import { userErrorKey } from './user-errors';
import { ModuleRequestError } from '../core/module-rpc';
import { withRecentSignIn } from '../auth/recent-sign-in';

const open = defineModel<boolean>({ required: true });
const props = defineProps<{
  user: UserRecord | null;
  users: UserRecord[];
  departments: DepartmentRef[];
  modules: string[];
  moduleDepartments: Record<string, string[]>;
  selfId: string;
  api: UsersApi;
  /** Reloads the directory; resolves once the props carry the saved state. */
  reload: () => Promise<void>;
}>();
const emit = defineEmits<{
  changed: [message: MessageKey];
  failed: [message: MessageKey];
  temporaryPassword: [email: string, password: string];
}>();

const busy = ref(false);
// Access changes save as they are made. Each department (and the developer role) saves on
// its own; it stays locked until the reloaded directory carries the change, so the next
// change there never starts from stale values.
const pending = ref(new Set<string>());
const saved = ref(false);
const status = computed(() =>
  t(pending.value.size ? 'userSaving' : saved.value ? 'userAllSaved' : 'userAutosave'),
);
const confirm = ref<'block' | 'reset' | 'vault' | 'role' | 'activity' | 'module' | null>(null);
// Vault offboarding: what the user owns, and where it should go.
const owned = ref<OwnedVaultAccount[] | null>(null);
const vaultTarget = ref<string | null>(null);
const vaultResult = ref<VaultTransferResult | null>(null);
// The last role chosen per department, for the cases that shownRole cannot read from the rights.
const chosen = ref<Record<string, ModuleLevel>>({});
// Departments whose rights are being set per module.
const detailed = ref(new Set<string>());
// An access change that waits for confirmation.
const pendingChange = shallowRef<{
  subject: string;
  losesActivity: boolean;
  apply: () => void;
} | null>(null);
// A browser flips a checkbox before the change is saved. When the stored right stays as it was
// (a cancelled or failed change) nothing redraws it, so it is set back to the state shown.
const content = ref<HTMLElement | null>(null);
watch(
  [confirm, pending],
  () => {
    content.value?.querySelectorAll('input').forEach((input) => {
      if (input.type === 'checkbox') input.checked = !!input.closest('.v-selection-control--dirty');
    });
  },
  { flush: 'post' },
);
async function loadOwned() {
  owned.value = null;
  vaultResult.value = null;
  vaultTarget.value = null;
  const user = props.user;
  if (!user) return;
  try {
    const accounts = await props.api.ownedVaultAccounts(user.id);
    if (props.user?.id === user.id) owned.value = accounts;
  } catch {
    if (props.user?.id === user.id) owned.value = null;
  }
}
// Separate sources compare by value, so a list refresh for the same user keeps the result shown.
watch(
  [() => open.value, () => props.user?.id],
  ([isOpen]) => {
    if (isOpen) void loadOwned();
    saved.value = false;
    chosen.value = {};
    detailed.value = new Set();
  },
  { immediate: true },
);
const targets = computed(() =>
  props.users
    .filter((u) => u.id !== props.user?.id && !u.blocked)
    .map((u) => ({ value: u.id, title: u.email })),
);
async function transferVault() {
  const user = props.user;
  const target = vaultTarget.value;
  if (!user || !target || busy.value) return;
  busy.value = true;
  try {
    vaultResult.value = await withRecentSignIn(() =>
      props.api.transferVaultAccounts(user.id, target),
    );
    owned.value = await props.api.ownedVaultAccounts(user.id);
    emit('changed', 'userSaved');
  } catch (error) {
    emit('failed', userErrorKey(error));
  } finally {
    busy.value = false;
  }
}
const isSelf = computed(() => props.user?.id === props.selfId);
const multiHotel = computed(() => new Set(props.departments.map((d) => d.hotelId)).size > 1);
const roleItems = (roles: AccessRole[]) =>
  roles.map((role) => ({ value: role, title: t(roleKeys[role]) }));
const modulesOf = (department: DepartmentRef) => departmentModules(props.user, department, props);
const moduleTitle = (id: string) => translate(registry.find((m) => m.id === id)?.title ?? id);
const level = (departmentId: string, moduleId: string) =>
  moduleLevel(props.user, departmentId, moduleId);
const isMember = (departmentId: string) => membershipOf(props.user, departmentId).enabled;
const role = (departmentId: string) =>
  shownRole(props.user, departmentId, chosen.value[departmentId]);
const showsDetail = (departmentId: string) =>
  role(departmentId) === 'custom' || detailed.value.has(departmentId);
// "Custom" is offered only where it already is the stored state, never as a choice to make.
const departmentRoles = (departmentId: string) =>
  roleItems([
    'none',
    'read',
    'write',
    'manage',
    ...(storedRole(props.user, departmentId) === 'custom' ? (['custom'] as const) : []),
  ]);
const moduleRoles = (departmentId: string, moduleId: string) =>
  roleItems([
    'none',
    'read',
    'write',
    ...(moduleId === vaultId ? [] : (['manage'] as const)),
    ...(level(departmentId, moduleId) === 'custom' ? (['custom'] as const) : []),
  ]);

async function run(action: () => Promise<void>) {
  if (busy.value || !props.user) return;
  busy.value = true;
  try {
    await withRecentSignIn(action);
    emit('changed', 'userSaved');
  } catch (error) {
    emit('failed', userErrorKey(error));
  } finally {
    busy.value = false;
  }
}
async function save(key: string, action: () => Promise<void>) {
  if (busy.value || pending.value.has(key) || !props.user) return;
  pending.value = new Set(pending.value).add(key);
  try {
    await withRecentSignIn(action);
    saved.value = true;
  } catch (error) {
    saved.value = false;
    emit('failed', userErrorKey(error));
  } finally {
    await props.reload();
    const rest = new Set(pending.value);
    rest.delete(key);
    pending.value = rest;
  }
}
const locked = (key: string) => busy.value || pending.value.has(key);
// A department is saved as a whole, so the change starts from the rights as they are now. Otherwise
// an older page would quietly give back what another developer has just taken away.
async function saveAccess(departmentId: string, change: (user: UserRecord) => AccessChange) {
  const shown = props.user!;
  const user = (await props.api.list()).users.find((u) => u.id === shown.id);
  if (
    !user ||
    membershipOf(user, departmentId).enabled !== membershipOf(shown, departmentId).enabled ||
    storedRole(user, departmentId) !== storedRole(shown, departmentId)
  )
    throw new ModuleRequestError('ACCESS_CHANGED');
  const { membership, levels } = change(user);
  await props.api.setDepartmentAccess(shown.id, departmentId, membership, levels);
}
function applyRole(departmentId: string, value: AccessRole) {
  const single = value !== 'none' && value !== 'custom';
  if (single) toggleDetail(departmentId, false);
  void save(departmentId, async () => {
    await saveAccess(departmentId, (user) => roleChange(user, departmentId, value));
    if (single) chosen.value = { ...chosen.value, [departmentId]: value };
  });
}
function setRole(department: DepartmentRef, value: AccessRole) {
  const current = isMember(department.id) ? role(department.id) : 'none';
  if (value === current) return;
  // One role over rights that differ per module cannot be undone, so it asks first.
  if (value !== 'none' && value !== 'custom' && role(department.id) === 'custom') {
    pendingChange.value = {
      subject: department.name + ': ' + t(roleKeys[value]),
      losesActivity:
        membershipOf(props.user, department.id).canAudit &&
        !roleChange(props.user, department.id, value).membership.canAudit,
      apply: () => applyRole(department.id, value),
    };
    confirm.value = 'role';
    return;
  }
  applyRole(department.id, value);
}
function toggleDetail(departmentId: string, open: boolean) {
  const next = new Set(detailed.value);
  if (open) next.add(departmentId);
  else next.delete(departmentId);
  detailed.value = next;
}
// Vault rights are part of the membership, so they also start from the rights as they are now.
function saveVault(
  departmentId: string,
  change: (now: Membership) => Omit<MembershipInput, 'enabled'>,
) {
  return saveAccess(departmentId, (user) => {
    const now = membershipOf(user, departmentId);
    return { membership: { enabled: now.enabled, ...change(now) }, levels: {} };
  });
}
function saveLevel(departmentId: string, moduleId: string, value: ModuleLevel) {
  void save(departmentId, () =>
    moduleId === vaultId
      ? saveVault(departmentId, (now) => vaultFlags(value, now.canAudit))
      : props.api.setModuleLevel(props.user!.id, departmentId, moduleId, value),
  );
}
// Two removals cannot be undone by selecting the module again, so they ask first. Losing Vault
// also ends the separate Vault activity right, and the server does not newly give a module in a
// department that does not use it (MOD-33).
function confirmRemoval(
  department: DepartmentRef,
  moduleId: string,
  value: ModuleLevel,
  apply: () => void,
) {
  const losesActivity = moduleId === vaultId && membershipOf(props.user, department.id).canAudit;
  if (value !== 'none' || (!losesActivity && usesModule(props, moduleId, department.code)))
    return apply();
  pendingChange.value = {
    subject: losesActivity ? department.name : department.name + ': ' + moduleTitle(moduleId),
    losesActivity,
    apply,
  };
  confirm.value = losesActivity ? 'activity' : 'module';
}
// A selected module gets the department's role.
function setModule(department: DepartmentRef, moduleId: string, selected: boolean) {
  const current = role(department.id);
  if (current === 'custom' || current === 'none') return;
  const value = selected ? current : 'none';
  confirmRemoval(department, moduleId, value, () => {
    chosen.value = { ...chosen.value, [department.id]: current };
    saveLevel(department.id, moduleId, value);
  });
}
const allSelected = (department: DepartmentRef) =>
  modulesOf(department).every((id) => level(department.id, id) !== 'none');
// Adds what is missing with the department's role and removes nothing. The button goes away once
// every module is selected, so the focus moves to the text that takes its place.
async function selectAll(department: DepartmentRef) {
  const current = role(department.id);
  if (current === 'custom' || current === 'none') return;
  chosen.value = { ...chosen.value, [department.id]: current };
  const moduleIds = modulesOf(department);
  await save(department.id, () =>
    saveAccess(department.id, (user) => addModules(user, department.id, moduleIds, current)),
  );
  await nextTick();
  if (document.activeElement === document.body || !document.activeElement)
    document.getElementById('dept-all-' + department.id)?.focus();
}
function setLevel(department: DepartmentRef, moduleId: string, value: AccessRole) {
  if (value === 'custom') return;
  confirmRemoval(department, moduleId, value, () => {
    // Keeps the per-module view open when the rights happen to become equal.
    toggleDetail(department.id, true);
    chosen.value = Object.fromEntries(
      Object.entries(chosen.value).filter(([id]) => id !== department.id),
    );
    saveLevel(department.id, moduleId, value);
  });
}
function setVaultActivity(departmentId: string, value: boolean) {
  toggleDetail(departmentId, true);
  void save(departmentId, () =>
    saveVault(departmentId, ({ canRead, canWrite, canArchive }) => {
      // The activity right ends with Vault itself, so it is not given back without it.
      if (!canRead) throw new ModuleRequestError('ACCESS_CHANGED');
      return { canRead, canWrite, canArchive, canAudit: value };
    }),
  );
}
function setDeveloper(value: boolean) {
  void save('developer', () => props.api.setDeveloper(props.user!.id, value));
}
// Unblocking restores sign-in and needs no confirmation; blocking does.
function unblock() {
  void run(() => props.api.setBlocked(props.user!.id, false));
}
const changes = new Set<typeof confirm.value>(['role', 'activity', 'module']);
async function confirmAction() {
  const action = confirm.value;
  confirm.value = null;
  const user = props.user;
  if (!user || !action) return;
  if (action === 'vault') {
    await transferVault();
    return;
  }
  if (changes.has(action)) {
    pendingChange.value?.apply();
    return;
  }
  if (action === 'block') {
    await run(() => props.api.setBlocked(user.id, !user.blocked));
    return;
  }
  busy.value = true;
  try {
    const { temporaryPassword } = await withRecentSignIn(() => props.api.resetPassword(user.id));
    emit('temporaryPassword', user.email, temporaryPassword);
    emit('changed', 'userSaved');
  } catch (error) {
    emit('failed', userErrorKey(error));
  } finally {
    busy.value = false;
  }
}
const confirmText = computed(() => {
  const texts: Record<
    NonNullable<typeof confirm.value>,
    { title: MessageKey; body: MessageKey; action: MessageKey }
  > = {
    block: {
      title: 'userConfirmBlockTitle',
      body: 'userConfirmBlockBody',
      action: 'userBlock',
    },
    reset: {
      title: 'userConfirmResetTitle',
      body: 'userConfirmResetBody',
      action: 'userResetPassword',
    },
    vault: {
      title: 'userVaultConfirmTitle',
      body: 'userVaultConfirmBody',
      action: 'userVaultTransfer',
    },
    role: {
      title: 'userRoleConfirmTitle',
      body: 'userRoleConfirmBody',
      action: 'userRoleConfirm',
    },
    activity: {
      title: 'userActivityConfirmTitle',
      body: 'userActivityConfirmBody',
      action: 'userActivityConfirm',
    },
    module: {
      title: 'userModuleConfirmTitle',
      body: 'userModuleConfirmBody',
      action: 'userActivityConfirm',
    },
  };
  return texts[confirm.value ?? 'reset'];
});
const confirmSubject = computed(
  () => (changes.has(confirm.value) && pendingChange.value?.subject) || (props.user?.email ?? ''),
);
</script>
<template>
  <ModuleDialog
    v-model="open"
    fullscreen
    :title="user?.email ?? ''"
    :subtitle="status"
    :busy="busy || pending.size > 0"
    :width="dialogWidth['4xl']"
  >
    <div
      v-if="user"
      ref="content"
    >
      <section
        class="user-section"
        aria-labelledby="user-departments"
      >
        <h3 id="user-departments">{{ t('userDepartmentAccess') }}</h3>
        <p class="user-note user-role-hint">{{ t('userRoleHint') }}</p>
        <ul class="user-departments">
          <li
            v-for="department in departments"
            :key="department.id"
            :class="{ 'user-department--off': !isMember(department.id) }"
          >
            <div class="user-department-head">
              <strong :id="'dept-' + department.id">
                {{ department.name }}
                <small v-if="multiHotel">{{ department.hotelName }}</small>
              </strong>
              <v-select
                :model-value="isMember(department.id) ? role(department.id) : 'none'"
                :items="departmentRoles(department.id)"
                :label="t('userRole')"
                :aria-label="t('userRole') + ' — ' + department.name"
                :disabled="locked(department.id)"
                :loading="pending.has(department.id) ? 'primary' : false"
                hide-details
                class="user-department-role"
                @update:model-value="(value) => setRole(department, value)"
              />
            </div>
            <div
              v-if="isMember(department.id)"
              class="user-department-body"
              role="group"
              :aria-label="t('modulesTitle') + ' — ' + department.name"
            >
              <template v-if="showsDetail(department.id)">
                <p
                  v-if="role(department.id) === 'custom'"
                  class="user-note"
                >
                  {{ t('userCustomHint') }}
                </p>
                <div class="user-modules">
                  <v-select
                    v-for="moduleId in modulesOf(department)"
                    :key="moduleId"
                    :model-value="level(department.id, moduleId)"
                    :items="moduleRoles(department.id, moduleId)"
                    :label="moduleTitle(moduleId)"
                    :disabled="locked(department.id)"
                    hide-details
                    @update:model-value="(value) => setLevel(department, moduleId, value)"
                  />
                </div>
                <v-checkbox
                  v-if="level(department.id, vaultId) !== 'none'"
                  :model-value="membershipOf(user, department.id).canAudit"
                  :label="t('userVaultActivity')"
                  :disabled="locked(department.id)"
                  color="primary"
                  density="compact"
                  hide-details
                  @update:model-value="(value) => setVaultActivity(department.id, !!value)"
                />
              </template>
              <template v-else>
                <p
                  v-if="allSelected(department)"
                  :id="'dept-all-' + department.id"
                  tabindex="-1"
                  class="user-note user-select-all"
                >
                  {{ t('userModulesAll') }}
                </p>
                <v-btn
                  v-else
                  variant="text"
                  color="primary"
                  class="user-select-all"
                  prepend-icon="mdi-check-all"
                  :disabled="locked(department.id)"
                  :aria-label="t('userSelectAllModules') + ' — ' + department.name"
                  @click="selectAll(department)"
                  >{{ t('userSelectAllModules') }}</v-btn
                >
                <div class="user-modules">
                  <v-checkbox
                    v-for="moduleId in modulesOf(department)"
                    :key="moduleId"
                    :model-value="level(department.id, moduleId) !== 'none'"
                    :label="moduleTitle(moduleId)"
                    :disabled="locked(department.id)"
                    color="primary"
                    density="compact"
                    hide-details
                    @update:model-value="(value) => setModule(department, moduleId, !!value)"
                  />
                </div>
                <p
                  v-if="modulesOf(department).every((id) => level(department.id, id) === 'none')"
                  class="user-note"
                >
                  {{ t('userModulesNone') }}
                </p>
                <p
                  v-if="membershipOf(user, department.id).canAudit"
                  class="user-note"
                >
                  {{ t('userVaultActivity') }}
                </p>
              </template>
              <v-btn
                v-if="role(department.id) !== 'custom'"
                variant="text"
                color="primary"
                class="user-detail-toggle"
                :prepend-icon="showsDetail(department.id) ? 'mdi-chevron-up' : 'mdi-tune-variant'"
                :aria-expanded="showsDetail(department.id)"
                :aria-label="
                  t(showsDetail(department.id) ? 'userAccessDetailClose' : 'userAccessDetail') +
                  ' — ' +
                  department.name
                "
                @click="toggleDetail(department.id, !showsDetail(department.id))"
                >{{
                  t(showsDetail(department.id) ? 'userAccessDetailClose' : 'userAccessDetail')
                }}</v-btn
              >
            </div>
          </li>
        </ul>
      </section>

      <section
        class="user-section"
        aria-labelledby="user-role"
      >
        <h3 id="user-role">{{ t('userDeveloper') }}</h3>
        <div class="user-row">
          <div class="user-row-text">
            <strong>{{ t('userDeveloperRole') }}</strong>
            <small>{{ t('userDeveloperHint') }}</small>
          </div>
          <v-switch
            :model-value="user.developer"
            :disabled="locked('developer') || (isSelf && user.developer)"
            :loading="pending.has('developer') ? 'primary' : false"
            color="primary"
            inset
            hide-details
            density="compact"
            :aria-label="t('userDeveloperRole')"
            @update:model-value="(value) => setDeveloper(!!value)"
          />
        </div>
      </section>

      <section
        class="user-section"
        aria-labelledby="user-security"
      >
        <h3 id="user-security">{{ t('userSecurity') }}</h3>
        <div class="user-actions">
          <v-btn
            variant="tonal"
            prepend-icon="mdi-lock-reset"
            :disabled="busy || isSelf"
            @click="confirm = 'reset'"
            >{{ t('userResetPassword') }}</v-btn
          ><v-btn
            variant="tonal"
            :color="user.blocked ? 'primary' : 'error'"
            :prepend-icon="
              user.blocked ? 'mdi-account-check-outline' : 'mdi-account-cancel-outline'
            "
            :disabled="busy || isSelf"
            @click="user.blocked ? unblock() : (confirm = 'block')"
            >{{ t(user.blocked ? 'userUnblock' : 'userBlock') }}</v-btn
          >
        </div>
        <p
          v-if="isSelf"
          class="user-note"
        >
          {{ t('userErrorSelf') }}
        </p>
      </section>

      <section
        v-if="owned"
        class="user-section"
        aria-labelledby="user-vault"
      >
        <h3 id="user-vault">{{ t('userVaultTitle') }}</h3>
        <p
          v-if="!owned.length"
          class="user-note"
        >
          {{ t('userVaultNone') }}
        </p>
        <template v-else>
          <p class="user-vault-count">
            {{ t('userVaultCount') }} <strong>{{ owned.length }}</strong>
          </p>
          <ul class="user-vault-list">
            <li
              v-for="account in owned.slice(0, 5)"
              :key="account.id"
            >
              {{ account.name }} <small>· {{ account.departmentName }}</small>
            </li>
            <li v-if="owned.length > 5">
              <small>+{{ owned.length - 5 }} {{ t('userVaultMore') }}</small>
            </li>
          </ul>
          <p class="user-note">{{ t('userVaultTransferHint') }}</p>
          <div class="user-vault-transfer">
            <v-select
              v-model="vaultTarget"
              :items="targets"
              :label="t('userVaultTransferTo')"
              :disabled="busy"
            />
            <v-btn
              variant="tonal"
              prepend-icon="mdi-account-switch-outline"
              :disabled="busy || !vaultTarget"
              @click="confirm = 'vault'"
              >{{ t('userVaultTransfer') }}</v-btn
            >
          </div>
        </template>
        <div
          v-if="vaultResult"
          class="user-vault-result"
          role="status"
        >
          <p>
            {{ t('userVaultTransferred') }} <strong>{{ vaultResult.transferred }}</strong>
          </p>
          <template v-if="vaultResult.skipped.length">
            <p>{{ t('userVaultSkipped') }}</p>
            <ul>
              <li
                v-for="item in vaultResult.skipped"
                :key="item.id"
              >
                {{ item.name }} <small>· {{ item.departmentName }}</small>
              </li>
            </ul>
          </template>
        </div>
      </section>
    </div>
    <ModuleDialog
      :model-value="!!confirm"
      :title="t(confirmText.title)"
      :confirm-label="t(confirmText.action)"
      :destructive="confirm === 'block' || confirm === 'activity' || confirm === 'module'"
      @update:model-value="confirm = null"
      @confirm="confirmAction"
    >
      <p>
        <strong>{{ confirmSubject }}</strong> — {{ t(confirmText.body) }}
      </p>
      <p
        v-if="confirm === 'role' && pendingChange?.losesActivity"
        class="user-confirm-warning"
      >
        {{ t('userActivityConfirmBody') }}
      </p>
      <p
        v-if="confirm === 'block' && owned && owned.length"
        class="user-confirm-warning"
      >
        {{ t('userVaultBlockWarning') }} <strong>{{ owned.length }}</strong>
      </p>
    </ModuleDialog>
  </ModuleDialog>
</template>
<style scoped>
.user-section + .user-section {
  margin-top: var(--workstel-space-5);
  padding-top: var(--workstel-space-4);
  border-top: 1px solid var(--workstel-border);
}
.user-section h3 {
  font-size: var(--workstel-font-md);
  font-weight: var(--workstel-weight-semibold);
  margin-bottom: var(--workstel-space-2);
}
.user-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--workstel-space-3);
}
.user-row > .v-switch {
  flex: none;
}
.user-row-text {
  display: flex;
  flex-direction: column;
  gap: var(--workstel-space-0_5);
}
.user-row-text strong {
  font-size: var(--workstel-font-sm);
  font-weight: var(--workstel-weight-semibold);
}
.user-row-text small,
.user-note {
  font-size: var(--workstel-font-xs);
  color: var(--workstel-text-secondary);
}
.user-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--workstel-space-2);
  margin-top: var(--workstel-space-3);
}
.user-note {
  margin-top: var(--workstel-space-2);
}
.user-departments {
  list-style: none;
  margin: 0;
  padding: 0;
  border: 1px solid var(--workstel-border);
  border-radius: var(--workstel-radius-md);
}
.user-departments li {
  padding: var(--workstel-space-2_5) var(--workstel-space-3);
}
.user-departments li + li {
  border-top: 1px solid var(--workstel-border);
}
.user-department--off {
  background: var(--workstel-surface-muted);
}
.user-department-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--workstel-space-3);
  min-height: var(--workstel-control-md);
}
.user-department-head strong {
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: var(--workstel-font-sm);
  font-weight: var(--workstel-weight-semibold);
}
.user-department-head small {
  display: block;
  font-size: var(--workstel-font-xs);
  font-weight: var(--workstel-weight-regular);
  color: var(--workstel-text-secondary);
}
.user-department-role {
  flex: 0 0 180px;
}
.user-department-body {
  display: grid;
  gap: var(--workstel-space-2);
  margin-top: var(--workstel-space-2);
}
.user-modules {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--workstel-space-2);
}
.user-modules:has(> .v-checkbox) {
  row-gap: 0;
}
.user-department-body .user-note {
  margin-top: 0;
}
.user-role-hint {
  margin: 0 0 var(--workstel-space-2);
}
.user-detail-toggle,
.user-select-all.v-btn {
  justify-self: start;
  padding-inline: var(--workstel-space-1) !important;
}
/* The text is as high as the button it replaces, so the modules below stay in place. */
.user-select-all {
  min-height: var(--workstel-control-md);
}
.user-note.user-select-all {
  display: flex;
  align-items: center;
  padding-inline: var(--workstel-space-1);
}
.user-departments :deep(.v-checkbox .v-label) {
  font-size: var(--workstel-font-sm);
}
.user-vault-count {
  font-size: var(--workstel-font-sm);
}
.user-vault-list,
.user-vault-result ul {
  list-style: none;
  margin: var(--workstel-space-1_5) 0 var(--workstel-space-2);
  padding: 0;
  font-size: var(--workstel-font-sm);
}
.user-vault-list small,
.user-vault-result small {
  color: var(--workstel-text-secondary);
}
.user-vault-transfer {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--workstel-space-2);
  margin-top: var(--workstel-space-2);
}
.user-vault-result {
  margin-top: var(--workstel-space-2_5);
  padding: var(--workstel-space-2_5) var(--workstel-space-3);
  border-radius: var(--workstel-radius-md);
  background: var(--workstel-surface-muted);
  font-size: var(--workstel-font-sm);
}
.user-confirm-warning {
  margin-top: var(--workstel-space-2_5);
  color: var(--workstel-warning-text) !important;
}
@media (max-width: 680px) {
  .user-section + .user-section {
    margin-top: var(--workstel-space-4);
    padding-top: var(--workstel-space-3_5);
  }
  .user-departments li {
    padding: var(--workstel-space-2) var(--workstel-space-2_5);
  }
  .user-modules:has(> .v-checkbox) {
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  }
  /* A long name keeps its own line; the role then takes the full width below it. */
  .user-department-head {
    flex-wrap: wrap;
    row-gap: var(--workstel-space-1);
  }
  .user-department-head strong {
    flex: 99 0 auto;
    max-width: 100%;
  }
  .user-department-role {
    flex: 1 0 164px;
  }
  .user-select-all,
  .user-actions .v-btn,
  .user-vault-transfer .v-btn {
    min-height: var(--workstel-touch-target);
  }
  .user-vault-transfer {
    grid-template-columns: minmax(0, 1fr);
  }
  .user-departments :deep(.v-selection-control),
  .user-row :deep(.v-selection-control) {
    min-height: var(--workstel-touch-target);
  }
}
</style>
