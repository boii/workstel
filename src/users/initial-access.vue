<script setup lang="ts">
/** The optional first access of a new account: one department by role, or the same as a colleague. */
import { computed } from 'vue';
import { t, translate } from '../i18n';
import { modules as registry } from '../modules/registry';
import { chooseDepartment, departmentModules, roleKeys } from './access-roles';
import type { InitialAccess } from './access-roles';
import type { DepartmentRef, ModuleLevel, UserDirectory } from './users-api';

const access = defineModel<InitialAccess>({ required: true });
const props = defineProps<{
  directory: UserDirectory;
  /** Accounts whose access can be copied; without any, only the department choice is shown. */
  sources: { value: string; title: string }[];
  disabled: boolean;
  roleError: string;
  modulesError: string;
}>();
const modes: { value: InitialAccess['mode']; key: 'userAccessDepartment' | 'userAccessCopy' }[] = [
  { value: 'department', key: 'userAccessDepartment' },
  { value: 'copy', key: 'userAccessCopy' },
];
const roles: ModuleLevel[] = ['read', 'write', 'manage'];
const multiHotel = computed(
  () => new Set(props.directory.departments.map((d) => d.hotelId)).size > 1,
);
const departmentTitle = (department: DepartmentRef) =>
  multiHotel.value ? department.hotelName + ' · ' + department.name : department.name;
function modulesOf(departmentId: string | null) {
  const department = props.directory.departments.find((d) => d.id === departmentId);
  return department ? departmentModules(null, department, props.directory) : [];
}
const departmentModuleIds = computed(() => modulesOf(access.value.departmentId));
const moduleTitle = (id: string) => translate(registry.find((m) => m.id === id)?.title ?? id);
const update = (change: Partial<InitialAccess>) => {
  access.value = { ...access.value, ...change };
};
function setModule(moduleId: string, selected: boolean) {
  update({
    modules: departmentModuleIds.value.filter((id) =>
      id === moduleId ? selected : access.value.modules.includes(id),
    ),
  });
}
</script>
<template>
  <div
    role="group"
    aria-labelledby="user-create-access"
  >
    <span
      id="user-create-access"
      class="field-label"
      >{{ t('userInitialAccess') }}</span
    >
    <v-btn-toggle
      v-if="sources.length"
      :model-value="access.mode"
      mandatory
      variant="outlined"
      color="primary"
      density="comfortable"
      class="choice-group initial-access-modes"
      role="radiogroup"
      aria-labelledby="user-create-access"
      :disabled="disabled"
      @update:model-value="(mode) => update({ mode })"
      ><v-btn
        v-for="mode in modes"
        :key="mode.value"
        :value="mode.value"
        role="radio"
        :aria-checked="access.mode === mode.value"
        >{{ t(mode.key) }}</v-btn
      ></v-btn-toggle
    >
    <template v-if="access.mode === 'copy'">
      <label
        for="user-create-copy"
        class="field-label"
        >{{ t('userCopyAccess') }}</label
      ><v-select
        id="user-create-copy"
        :model-value="access.copyFrom"
        :items="sources"
        :disabled="disabled"
        clearable
        :hint="t('userCopyAccessHint')"
        persistent-hint
        @update:model-value="(copyFrom) => update({ copyFrom })"
      />
    </template>
    <template v-else>
      <label
        for="user-create-department"
        class="field-label"
        >{{ t('userFilterDepartment') }}</label
      ><v-select
        id="user-create-department"
        :model-value="access.departmentId"
        :items="directory.departments.map((d) => ({ value: d.id, title: departmentTitle(d) }))"
        :disabled="disabled"
        clearable
        :hint="t('userInitialAccessHint')"
        persistent-hint
        @update:model-value="(id) => update(chooseDepartment(id, modulesOf(id)))"
      />
      <template v-if="access.departmentId">
        <label
          for="user-create-role"
          class="field-label"
          >{{ t('userRole') }}</label
        ><v-select
          id="user-create-role"
          :model-value="access.role"
          :items="roles.map((role) => ({ value: role, title: t(roleKeys[role]) }))"
          :disabled="disabled"
          :hint="t('userRoleHint')"
          persistent-hint
          :error-messages="roleError"
          @update:model-value="(role) => update({ role })"
        />
      </template>
      <div
        v-if="access.departmentId && access.role"
        role="group"
        aria-labelledby="user-create-modules"
      >
        <span
          id="user-create-modules"
          class="field-label"
          >{{ t('modulesTitle') }}</span
        >
        <div class="initial-access-modules">
          <v-checkbox
            v-for="(moduleId, index) in departmentModuleIds"
            :id="'user-create-module-' + index"
            :key="moduleId"
            :model-value="access.modules.includes(moduleId)"
            :label="moduleTitle(moduleId)"
            :disabled="disabled"
            color="primary"
            density="compact"
            hide-details
            @update:model-value="(value) => setModule(moduleId, !!value)"
          />
        </div>
        <p
          v-if="!access.modules.length"
          class="initial-access-note"
          :class="{ 'initial-access-note--error': modulesError }"
          :role="modulesError ? 'alert' : undefined"
        >
          {{ modulesError || t('userModulesNone') }}
        </p>
      </div>
    </template>
  </div>
</template>
<style scoped>
.initial-access-modules {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  column-gap: var(--workstel-space-2);
}
.initial-access-modules :deep(.v-label) {
  font-size: var(--workstel-font-sm);
}
.initial-access-note {
  font-size: var(--workstel-font-xs);
  color: var(--workstel-text-secondary);
}
.initial-access-note--error {
  color: var(--workstel-danger-text);
}
@media (max-width: 680px) {
  .initial-access-modules {
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
  }
  .initial-access-modules :deep(.v-selection-control) {
    min-height: var(--workstel-touch-target);
  }
}
</style>
