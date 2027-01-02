import type { MessageKey } from '../i18n';
import type {
  DepartmentRef,
  Membership,
  MembershipInput,
  ModuleLevel,
  UserDirectory,
  UserRecord,
} from './users-api';

/**
 * Viewer, Staff and Supervisor are names for the levels the server already stores: read,
 * write and manage. A role is never stored itself; it is read back from the rights, so the
 * screen cannot show a role that the server does not enforce.
 */
export type AccessRole = ModuleLevel | 'custom';
export const roleKeys: Record<AccessRole, MessageKey> = {
  none: 'levelNone',
  read: 'levelRead',
  write: 'levelWrite',
  manage: 'levelManage',
  custom: 'levelCustom',
};
export const vaultId = 'vault';
type VaultFlags = Pick<Membership, 'canRead' | 'canWrite' | 'canArchive' | 'canAudit'>;

/** Vault has no Supervisor rights of its own: Staff already edits and archives own accounts. */
export function vaultLevel(flags: VaultFlags): AccessRole {
  const { canRead, canWrite, canArchive, canAudit } = flags;
  if (!canRead) return canWrite || canArchive || canAudit ? 'custom' : 'none';
  if (canWrite && canArchive) return 'write';
  return canWrite || canArchive ? 'custom' : 'read';
}
/** Vault activity is a separate right: a role never grants it, and losing Vault removes it. */
export function vaultFlags(level: ModuleLevel, canAudit: boolean): VaultFlags {
  const edits = level === 'write' || level === 'manage';
  return {
    canRead: level !== 'none',
    canWrite: edits,
    canArchive: edits,
    canAudit: level !== 'none' && canAudit,
  };
}

export function membershipOf(user: UserRecord | null, departmentId: string): Membership {
  return (
    user?.memberships.find((m) => m.departmentId === departmentId) ?? {
      departmentId,
      enabled: false,
      canRead: false,
      canWrite: false,
      canArchive: false,
      canAudit: false,
    }
  );
}
const grantsOf = (user: UserRecord | null, departmentId: string) =>
  (user?.moduleGrants ?? []).filter((g) => g.departmentId === departmentId && g.level !== 'none');
export function moduleLevel(
  user: UserRecord | null,
  departmentId: string,
  moduleId: string,
): AccessRole {
  return moduleId === vaultId
    ? vaultLevel(membershipOf(user, departmentId))
    : (grantsOf(user, departmentId).find((g) => g.moduleId === moduleId)?.level ?? 'none');
}

/** The one role behind all rights in a department, also while the membership is off. */
export function storedRole(user: UserRecord | null, departmentId: string): AccessRole {
  const levels = new Set(grantsOf(user, departmentId).map((g) => g.level));
  const vault = moduleLevel(user, departmentId, vaultId);
  if (levels.size > 1 || vault === 'custom') return 'custom';
  const [level] = levels;
  if (!level) return vault === 'none' ? 'read' : vault;
  const expected = level === 'manage' ? 'write' : level;
  return vault === 'none' || vault === expected ? level : 'custom';
}

/**
 * The role to show. Some choices leave no trace in the rights: without any module there is
 * nothing to read a role from, and Vault alone is the same for Staff and Supervisor. Only then
 * does the last choice count, and only while it agrees with the stored rights, so a role that
 * failed to save is never shown.
 */
export function shownRole(
  user: UserRecord | null,
  departmentId: string,
  choice?: ModuleLevel,
): AccessRole {
  const stored = storedRole(user, departmentId);
  if (!choice || choice === 'none' || stored === 'custom') return stored;
  if (grantsOf(user, departmentId).length) return stored;
  const vault = moduleLevel(user, departmentId, vaultId);
  return vault === 'none' || vault === (choice === 'manage' ? 'write' : choice) ? choice : stored;
}

/** Whether the user has any module in a department. Without one there is no role to read back. */
export const hasAnyModule = (user: UserRecord | null, departmentId: string) =>
  grantsOf(user, departmentId).length > 0 || moduleLevel(user, departmentId, vaultId) !== 'none';

/** One department's access, saved in one call. Modules that do not change are left out. */
export interface AccessChange {
  levels: Record<string, ModuleLevel>;
  membership: MembershipInput;
}
/**
 * What to save to give one role to every module the user already has in a department. No module
 * is added, and "none" keeps the rights for later.
 */
export function roleChange(
  user: UserRecord | null,
  departmentId: string,
  role: AccessRole,
): AccessChange {
  const { canRead, canWrite, canArchive, canAudit } = membershipOf(user, departmentId);
  if (role === 'none' || role === 'custom')
    return {
      levels: {},
      membership: { enabled: role === 'custom', canRead, canWrite, canArchive, canAudit },
    };
  return {
    levels: Object.fromEntries(
      grantsOf(user, departmentId)
        .filter((g) => g.level !== role)
        .map((g) => [g.moduleId, role]),
    ),
    membership: { enabled: true, ...vaultFlags(canRead ? role : 'none', canAudit) },
  };
}
/**
 * What to save to give these modules with one role. It only adds: a module the user already has
 * keeps its level, and the Vault activity right stays as it is.
 */
export function addModules(
  user: UserRecord | null,
  departmentId: string,
  moduleIds: string[],
  role: ModuleLevel,
): AccessChange {
  const { canRead, canWrite, canArchive, canAudit } = membershipOf(user, departmentId);
  const added = moduleIds.filter((id) => moduleLevel(user, departmentId, id) === 'none');
  return {
    levels: Object.fromEntries(added.filter((id) => id !== vaultId).map((id) => [id, role])),
    membership: {
      enabled: true,
      ...(added.includes(vaultId)
        ? vaultFlags(role, canAudit)
        : { canRead, canWrite, canArchive, canAudit }),
    },
  };
}

/** The access chosen while creating an account. Only the fields of the chosen mode count. */
export interface InitialAccess {
  mode: 'department' | 'copy';
  departmentId: string | null;
  role: ModuleLevel | null;
  modules: string[];
  copyFrom: string | null;
}
export const emptyInitialAccess = (): InitialAccess => ({
  mode: 'department',
  departmentId: null,
  role: null,
  modules: [],
  copyFrom: null,
});
/**
 * Choosing a department for a new account. Every module it uses starts selected, except Password
 * Vault: that is always the developer's own choice (SEC-22). The role is asked again, so the role
 * of one department never carries over to another.
 */
export const chooseDepartment = (departmentId: string | null, moduleIds: string[]) => ({
  departmentId,
  role: null,
  modules: moduleIds.filter((id) => id !== vaultId),
});

/** Who can open a module, in one department or anywhere. Turned-off departments do not count. */
export function hasModule(user: UserRecord, moduleId: string, departmentId?: string) {
  return user.memberships.some(
    (m) =>
      m.enabled &&
      (!departmentId || m.departmentId === departmentId) &&
      moduleLevel(user, m.departmentId, moduleId) !== 'none',
  );
}

type ModuleUse = Pick<UserDirectory, 'modules' | 'moduleDepartments'>;
/** Whether a department uses a module (MOD-33). Without a list, every department does. */
export function usesModule(
  { moduleDepartments }: Pick<ModuleUse, 'moduleDepartments'>,
  moduleId: string,
  departmentCode: string,
) {
  return moduleDepartments[moduleId]?.includes(departmentCode) ?? true;
}
/**
 * The modules to show for one department: Vault, the modules it uses, and any other module the
 * user still has there, so that existing access stays visible and can be removed.
 */
export function departmentModules(
  user: UserRecord | null,
  department: DepartmentRef,
  use: ModuleUse,
): string[] {
  return [
    vaultId,
    ...use.modules.filter(
      (id) =>
        usesModule(use, id, department.code) || moduleLevel(user, department.id, id) !== 'none',
    ),
  ];
}
