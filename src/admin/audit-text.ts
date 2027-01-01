import type { AuditEvent } from './audit-api';
import type en from './locales/en';

export type AuditMessages = Record<keyof typeof en, string>;
/** One piece of an event sentence; `strong` marks a person or a module. */
export interface SentencePart {
  text: string;
  strong: boolean;
}

const done: Record<string, keyof typeof en> = {
  'platform.audit.read': 'didReadLog',
  'platform.user.list': 'didListUsers',
  'platform.user.create': 'didCreateUser',
  'platform.user.reset-password': 'didResetPassword',
  'platform.user.block': 'didBlock',
  'platform.user.unblock': 'didUnblock',
  'platform.user.change-password': 'didChangePassword',
  'platform.profile.update': 'didUpdateProfile',
  'platform.admin.insert': 'didAddDeveloper',
  'platform.admin.delete': 'didRemoveDeveloper',
  'staff.access.insert': 'didAddAccess',
  'staff.access.update': 'didChangeAccess',
  'staff.access.delete': 'didRemoveAccess',
  'staff.module-access.insert': 'didAddModuleAccess',
  'staff.module-access.update': 'didChangeModuleAccess',
  'staff.module-access.delete': 'didRemoveModuleAccess',
};
// The server refuses these before it changes anything, often before it knows the affected user.
const refused: Record<string, keyof typeof en> = {
  'platform.audit.read': 'triedReadLog',
  'platform.user.list': 'triedListUsers',
  'platform.user.create': 'triedCreateUser',
  'platform.user.reset-password': 'triedResetPassword',
  'platform.user.block': 'triedBlock',
  'platform.user.unblock': 'triedUnblock',
  'platform.user.membership': 'triedChangeAccess',
  'platform.user.module-level': 'triedChangeModuleAccess',
  'platform.user.developer': 'triedChangeDeveloper',
  'platform.module.list': 'triedListModules',
  'platform.module.switch': 'triedSwitchModule',
};
const sentences = new Map(
  [
    { outcome: 'success', keys: done },
    { outcome: 'denied', keys: refused },
  ].flatMap(({ outcome, keys }) =>
    Object.entries(keys).map(([action, key]) => [outcome + ' ' + action, key] as const),
  ),
);
const moduleSwitch = /^platform\.module\.([a-z0-9-]+)\.(enable|disable)$/;

const shortId = (id: string) => id.slice(0, 8) + '…';
/** Who did it: a name, else a shortened ID, else the server operator. */
export const actorName = (event: AuditEvent, messages: AuditMessages) =>
  event.actor_name ?? (event.actor_id ? shortId(event.actor_id) : messages.auditOperator);
/** Who it was about. */
export const targetName = (event: AuditEvent, messages: AuditMessages) =>
  event.target_name ?? (event.resource_id ? shortId(event.resource_id) : messages.auditUnknownUser);

/** An event as a plain sentence. An action without a sentence shows its code, never a guess. */
export function auditSentence(
  event: AuditEvent,
  messages: AuditMessages,
  moduleTitle: (id: string) => string,
): SentencePart[] {
  const switched = event.outcome === 'success' ? moduleSwitch.exec(event.action) : null;
  const key = switched
    ? switched[2] === 'enable'
      ? 'didEnableModule'
      : 'didDisableModule'
    : sentences.get(event.outcome + ' ' + event.action);
  const values: Record<string, string> = {
    '{actor}': actorName(event, messages),
    '{target}': targetName(event, messages),
    '{module}': switched ? moduleTitle(switched[1]) : '',
  };
  const template = key ? messages[key] : '{actor}: ' + event.action;
  return template
    .split(/(\{(?:actor|target|module)\})/)
    .filter(Boolean)
    .map((part) =>
      Object.hasOwn(values, part)
        ? { text: values[part], strong: true }
        : { text: part, strong: false },
    );
}
