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

export interface RoleChange {
  levels: { moduleId: string; level: ModuleLevel }[];
  membership: MembershipInput;
}
/**
 * What to save to give one role to every module the user already has in a department. Apply
 * the levels before the membership: a department that was off then opens with the new role,
 * never with the old rights. No module is added, and "none" keeps the rights for later.
 */
export function roleChange(
  user: UserRecord | null,
  departmentId: string,
  role: AccessRole,
): RoleChange {
  const { canRead, canWrite, canArchive, canAudit } = membershipOf(user, departmentId);
  if (role === 'none' || role === 'custom')
    return {
      levels: [],
      membership: { enabled: role === 'custom', canRead, canWrite, canArchive, canAudit },
    };
  return {
    levels: grantsOf(user, departmentId)
      .filter((g) => g.level !== role)
      .map((g) => ({ moduleId: g.moduleId, level: role })),
    membership: { enabled: true, ...vaultFlags(canRead ? role : 'none', canAudit) },
  };
}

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
