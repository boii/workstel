# Approved policies

Original text of the owner's decisions, in force in full. [security.md](../rules/security.md) and [modules.md](../rules/modules.md) summarize them; this text wins if the two differ.

## API and audit policy — 1 November 2026

Rules: SEC-05, SEC-06, SEC-09 to SEC-13.

Use authenticated internal APIs for Workstel. No public or anonymous operational API is planned. Add external integrations only for a defined business need with separately scoped service identities.
Production audit is mandatory, not optional. Record successful and denied access to sensitive resources, metadata mutations, archive/restore, secret writes/reveals, exports, and access-policy changes.
Each audit event must include actor identity, hotel/department scope, resource reference, action, outcome, server timestamp, and correlation ID. Never record secret values, tokens, or credentials.
Persist audit records on the server with append-only protections and restricted read access. Audit readers must have explicit scope and their access must itself be logged. Define retention, backup, and monitoring policies before production.
Secret release must fail closed if durable auditing is unavailable. Other security-critical changes require transactional audit recording or a durable outbox before acknowledging success.
The demo Vault activity display is held in memory. Production uses server audit records; the audit reader requires scoped audit permission and records its own access.

## Private-by-default Vault policy — 1 November 2026

Rules: SEC-02, SEC-18, SEC-19.

The user selected private accounts by default with explicit owner sharing. This replaces inherited department visibility for Vault account records. Recipients get read-only access to specifically shared accounts, cannot reshare, and must remain enabled at the same hotel. Only owners may edit/archive/share, subject to staff capabilities. Server permission checks are mandatory; UI hiding is not enforcement. Audit capability must not confer account or secret read access. Database/server operators remain trusted administrators; application privacy is not end-to-end encryption against them.

## Vault ownership continuity — 4 November 2026

Rule: SEC-20.

Owners may transfer an account to a colleague who can edit in the account's department, optionally keeping read-only access, and may share it read-only with whole departments at the same hotel (every enabled reader of that department can view and reveal it). Platform developers may list and transfer the accounts a user owns for offboarding; this does not give developers read access, and accounts the new owner cannot edit are reported and left in place. All transfers and department shares are audited as `vault.ownership.*` and `vault.share.department.*`. The encryption context keeps the owner recorded when the account was created (`secret_owner_id`), so transfers never re-encrypt or lose passwords.

## New accounts start with a display name — 9 November 2026

Rule: SEC-21.

Migration `202611090002_staff_names`. A new account starts with a display name. A trigger on `auth.users` copies `full_name` (or `name`) from the sign-up metadata into the new profile, for Google sign-ups and for developer-created accounts (the `workstel-users` function sends the required Add user name as `user_metadata.full_name`). Names are trimmed, limited to 80 characters and dropped when they contain control characters; a failure never blocks sign-up. Existing profiles are not changed, and staff can edit the name in Settings → Profile.

## Module API and record types follow the code — 31 December 2026

Rules: MOD-29, MOD-30, MOD-31.

The owner decided that three written rules that the code does not follow change to what the code does. Reason: the modules in use already work this way, and rebuilding modules in use would bring staff no benefit. No module changes for this. Before this, no module used D-04 or D-05 as written, and only Password Vault and the module template followed D-06.

- **D-04 API address.** Replaces "API prefix: /api/v1/modules/<module-id>." Modules call named Supabase functions through `moduleRpc`. Password Vault uses its own `vaultRpc`, and the `workstel-vault` server function for secrets.
- **D-05 Error shape.** Replaces "Responses use {data, meta, error}" and "Errors contain code, messageKey, fieldErrors and correlationId." Module functions return `{data}`, with `meta` when there is something to add, or `{error: 'CODE'}`. The `workstel-vault` server function, and the platform's own `workstel-users`, return `{error: {code, reference}}`. Never exposing stacks or secrets (SEC-08) stays, and so do correlation IDs in audit events (SEC-10).
- **D-06 Base record type.** Replaces "Domain records extend BaseRecord." The type is optional.

## Touch size of links, heading actions on phones, module names — 31 December 2026

Rules: UI-27, UI-28, TXT-07.

The owner followed the proposals for the three remaining open decisions.

- **D-01 Touch size of text links.** A text link that is the only way to open something has a 44px touch area; a link inside a sentence, or one that repeats a button in the same row, has at least 24px. Reason: staff mis-tap small links on phones. Applied with one addition: 24px is also enough when a 44px control in the record's details opens the same thing, which keeps the website line in the Vault list compact. The owner was told about this addition before allowing the merge.
- **D-02 Secondary heading actions on phones.** A phone shows at most two; more go into one `ActionMenu`. Reason: the list starts higher on the screen. The cost is one more tap for the actions in the menu.
- **D-03 Module names in Indonesian.** The present mix of English and Indonesian names stays. Reason: no sign that staff are more used to translated names; ask the owner again if there is.

## Three access roles — 1 January 2027

Rules: MOD-26, MOD-32, SEC-22, TXT-06.

The owner asked for roles that are easier to give, without over-engineering, and chose hotel names for them. Before this, a developer set a level for every module in every department.

- **Roles.** Viewer, Staff and Supervisor (Indonesian: Pemantau, Staf, Supervisor) are the names of the levels the server already stores: read, write and manage. A user gets one role per department and the modules they use there. Rights can still be set per module; a department whose modules differ shows "Custom".
- **No server change.** A role is not stored. It is read back from the rights, and the server keeps checking those. Existing rights stay as they are until a developer chooses a role.
- **Password Vault.** Viewer reads; Staff and Supervisor also edit and archive their own accounts. Viewing Vault activity stays a separate right that no role grants. It needs Vault: it can no longer be newly given to someone without Vault, and it ends when Vault is removed. Users asks first and says so. Accounts stay private to their owner.
- **Developer** stays a separate right and is not one of the roles.
- **Hidden without the right.** Password Vault, and its part of Help, is shown only to staff who may read it or view its activity.
- **Not built:** a role editor, approval steps for access requests, and department heads who manage users.

## Audit log names people and shows access changes — 1 January 2027

Rule: SEC-16.

The owner asked for the audit log to show names or emails instead of IDs, and plain sentences instead of action codes ("Budi changed the access of Sari"). Until now a developer saw only the first characters of an ID.

- **Names.** `workstel_admin_list_audit` adds the display name (or the part of the email before @) and the email of the actor and the affected user. Developers only; Users already shows them these emails. Names are the current ones, looked up when the log is read. The stored events keep IDs only.
- **Emails in every row.** Staff choose their own display name, so a name alone can copy a colleague or "Server operator". Each row also shows the account emails (who → for whom), which are unique per account. Invisible and text-direction characters in names are not shown.
- **Access changes.** The reader now includes `staff.access.*` and `staff.module-access.*`. These events were always recorded and platform-owned (SEC-15), but the log left them out, although its own text said that it showed staff access.
- **Own password changes** are recorded again. The server function and the database used different names for the action, so the event was dropped.
- **Sentences** are made in the browser. An action without a sentence shows its code. The code and the IDs stay in the details.
- **Not built:** what a right changed from and to, which module a module-access change was about (the event does not hold it), Load more, and sign-in history.

## Recent sign-in before access changes — 1 January 2027

Rule: SEC-23.

The owner approved asking for a recent sign-in before every change that gives someone access, as account changes already do.

- **Ten minutes.** Department access, module levels, the developer role, Vault transfers and Vault shares need a password or Google sign-in from the last 10 minutes. The database checks it, so it also holds outside the app.
- **Taking access away.** Removing a Vault share works with an older sign-in. Users changes rights in both directions through the same functions, so there it always asks.
- **Staff who use Google** signed out and back in first. Since 2 January 2027 they confirm in place; see "Confirm a sign-in in place".
- **Not included:** switching a module on or off. It changes availability and gives nobody rights. Linking a casual worker's account for self check-in is not included either: it opens only that worker's own attendance.

## Departments that use a module — 2 January 2027

Rules: MOD-33, CMP-37.

Every module could be given in every department, so Users listed modules that a department never opens, such as Sales CRM in Engineering. The owner asked for a better division without over-engineering and approved this list.

| Module                                                 | Departments               |
| ------------------------------------------------------ | ------------------------- |
| AC Care                                                | Engineering               |
| Room Turnaround                                        | Housekeeping              |
| Daily Checklist                                        | Housekeeping              |
| Sales CRM                                              | Sales & Marketing         |
| Vehicle Checklist                                      | Front Office, Engineering |
| Bin Card, Documents, Casual Attendance, Password Vault | all                       |

- **Users** shows only these modules in each department, and the server refuses the others. Hiding them on the screen alone would leave the old way open.
- **Another department that needs to look,** for example Front Office at the room status, gets Viewer in Housekeeping with only Room Turnaround. Departments keep deciding which records someone sees.
- **Nothing is removed or moved.** Access from before the list keeps working and stays visible in Users, where it can be changed or removed. Once removed it cannot be given again, so Users asks before removing it. Copying someone's access leaves it out and names it. The owner decides about such access after the check before the release.
- **One list for every hotel,** changed with a migration. There is no screen for it, because it changes rarely.
- **Not built:** modules without departments, sub-departments, extra role levels, and department heads who manage users.

## Fewer steps to give access — 2 January 2027

Rules: SEC-22, SEC-23.

The owner asked for an easier way to set roles that stays simple and lasts. Before this, a developer created an account, opened Manage, chose a role and then ticked each module, and the list showed only how many modules someone had.

- **Select all modules.** One button per department in Manage adds the modules that are missing, with the role the person has there, and never removes one. It includes Password Vault, because pressing it is a deliberate choice, and never Vault activity. It is hidden without a role, for "Custom" rights and while rights are set per module.
- **First access in Add user.** Optional: either one department with a role, or the same access as a colleague. The department's modules start selected, except Password Vault. The role has no default and is asked again for another department, so nobody gets rights by accident. At least one module is needed. More departments follow in Manage.
- **The account comes first.** When the account is created but giving access fails, the temporary password is still shown, and Manage then opens with a message.
- **One save per department.** `workstel_admin_set_department_access` saves the role and the modules together, or nothing. Before this, a lost connection could leave half of them behind. It calls the two functions that existed, so their checks and audit events stay the same. Choosing a role, selecting all modules and changing Password Vault rights first read the rights again, and stop when someone else has changed the department's role or switched it off in the meantime. Two changes at the very same moment are still possible; the last one counts, and both are in the audit log.
- **Users** shows each person's departments and roles in the list, at most two and then how many more, with the filtered department first.
- **Not built:** a role editor, approval steps, changing many people at once, and giving a new module to existing staff automatically.

## Confirm a sign-in in place — 2 January 2027

Rule: SEC-23.

A change that needs a recent sign-in used to end with "Sign in again", which signed the person out. They then had to come back and repeat the change. The owner approved asking for the password where the person is.

- **One window.** Users, changing a password and Password Vault ask in the same window. After the right password the change runs once more, from its start, so it reads the rights again. A second refusal ends with a message.
- **Cancelling saves nothing.** The screen shows the stored rights again. Leaving the page, the end of the session or another account in the same browser cancels too.
- **One session stays.** The new sign-in replaces the session of this browser, and the replaced one is ended. Other tabs move to the new one, a sleeping tab when somebody returns to it; other devices stay signed in. Signing out while the password is being checked wins: nobody is signed in afterwards.
- **The limits stay:** 10 minutes, and 5 minutes for Vault secrets. The server still decides; the window only makes a new sign-in.
- **Google** is offered in the window when it is switched on. Google returns to the start page, so unsaved input is lost and the change must be repeated. The window says so.
- **First access for a new account** does not ask. Leaving for Google there would lose the temporary password, which is shown only afterwards. If the sign-in gets too old at that moment, the rest is given in Manage.
- **Not built:** keeping a change while someone goes to Google and back.

## Daily Checklist — 2 January 2027

Rules: MOD-12, MOD-33, CMP-11.

The owner asked for a daily checklist with only the first features, easy to use, for Housekeeping first, with loose rules that can grow later.

- **Lists, not schedules.** A Supervisor writes a list, one task per line. It is there again every day for the whole department. A shift is a list of its own, with the shift in its name.
- **Loose on purpose.** Nobody has to finish a list, a problem needs no note, tasks can be done in any order, and checking is not required. Little is locked while the department learns what it needs.
- **Two fixed rules.** Staff fill in today and yesterday; older days are a record. A change of a list never changes an earlier day. Without these the history would mean nothing.
- **The day changes at midnight.** Yesterday stays open, which also covers a night shift that ends in the morning.
- **Who did it is visible.** The name and time of the work and of its check stand with the task, for the department only. See [contracts.md](contracts.md).
- **A problem stays until it is solved.** The owner approved this after the first release, because a problem was out of sight the next day. Open problems of earlier days stand above the lists of today, and anyone who may tick can mark one as solved. The day it was reported on does not change.
- **A tick stays, and every change is kept.** The owner saw that taking back a colleague's tick, even after a question, disturbs the record. So only the person who did the work can take it back, until a colleague checks it, and each task has a history that nobody can change in the app.
- **A second person checks, by choice.** Pressing work of a colleague offers "Mark as checked", "Do it again" and "There is a problem". It is never automatic, because two people often press at almost the same time. The statuses are fixed, so that every department reads them in the same way, and everyone who may tick may check.
- **Times without a clock.** When work was done and checked is recorded by itself. A countdown would rush people and needs times that nobody has agreed on; a time limit for a list can follow after the pilot.
- **Room to grow.** Each day keeps its own copy of the tasks, and each tick has its own record, so a rule such as a required note, photos or approval can be added later without changing what is stored. Another department is one code in a migration.
- **Not built:** photos, notifications, tasks for one person, approval, weekly or monthly lists, charts, export, and links to other modules. A pilot with one or two lists comes first.
