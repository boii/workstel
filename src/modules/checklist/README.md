# Daily Checklist

A department works through its lists every day. A Supervisor writes a list once, one task per line; from then on it is there every day, and the department ticks it off together. Housekeeping starts. The reasons are in [docs/decisions/approved.md](../../../docs/decisions/approved.md), "Daily Checklist".

## Capabilities

| Permission         | Server flag  | Allows                                                                                |
| ------------------ | ------------ | ------------------------------------------------------------------------------------- |
| `checklist:read`   | `can_read`   | Viewer: see the lists, earlier days and the history of a task                         |
| `checklist:write`  | `can_write`  | Staff: tick tasks, check the work of a colleague, report a problem, mark it as solved |
| `checklist:manage` | `can_manage` | Supervisor: add, edit, archive and restore lists, next to reading                     |

Grants live in `workstel_private.module_access` with `module_id = 'checklist'` and apply only while the matching `staff_access` membership is enabled. Users gives Supervisors all three.

## Rules

- A task is open, done or has a problem. A note with a problem is optional.
- Nothing has to be finished, and tasks can be done in any order.
- A tick stays. Only the person who did the work can take it back, with one tap, and only until a colleague checks it. A task with a note then shows its problem again. The server refuses anything else (`ITEM_LOCKED`).
- Pressing a task that a colleague did shows what can be said about it: "Mark as checked", "Do it again" with an optional note, or "There is a problem". Closing the window changes nothing, so two people who press at almost the same time never make a check by accident.
- "Do it again" opens the task again and shows who asked for it and why, until somebody ticks it. Checking is not required, and a task counts as done without it. Nobody checks their own work. The first check stays, and the person who made it can take it back.
- Removing a problem from work that was done brings the tick back with its name and time.
- Every change of a task is kept in its history: what, who and when, with the note of a problem or a request. Everyone who may read the list can open it from the task, on any day. Nothing in the app changes or removes it.
- A problem that is still open the next day is listed above the lists of today, with its day, until someone with write access marks it as solved. The oldest comes first. Problems of today stay in their own list.
- Marking a problem as solved is possible for any day, also after its list is archived, and can be undone for a moment with "Undo". It says who solved it and when, and leaves the day as it was: the task does not count as done. A new tick or a changed note on that task takes the mark away.
- Today and yesterday can be filled in, by the hotel day (Asia/Jakarta). Older days are a record.
- A day gets its own copy of the list with the first tick. A later change of the list never changes an earlier day. Until that first tick, yesterday shows the list as it is now.
- Editing a list changes today at once. A task that is no longer in the list but was already filled in today stays visible for the day. A reworded task is a new task, because nobody has done the new wording yet; the server refuses a changed text under the old task's ID.
- An earlier day also shows lists that existed then and were not filled in. After archiving a list, only the days that were filled in remain.
- A list stays in its department.
- A shift is a list of its own, with the shift in its name.

## Server contract

Migration `supabase/migrations/202701020003_daily_checklist.sql` (requires the module access, staff names and module departments migrations). Rollback: `infra/rollback-daily-checklist.sql`. Migration `202701020004_checklist_open_problems.sql` adds the open problems, and `202701020005_checklist_own_ticks.sql` adds `mine` to each task. `202701020006_checklist_checks.sql` adds the checks, the requests to do work again and the table `checklist_events` with the history. To take everything away, run `infra/rollback-checklist-checks.sql`, `infra/rollback-checklist-problems.sql` and `infra/rollback-daily-checklist.sql` in this order.

- `checklist_get_day(hotel, department?, day?, includeArchived)`: the lists of one day with their tasks. `meta` holds `today`, `day` and the number of archived lists, and for today also `problems`, the oldest 100 open problems of earlier days, with `problem_count`, how many there are in all. The lists are a fixed set without paging: at most 200 lists, active ones first.
- `checklist_save_list(hotel, department, input, list?, expectedVersion?, action)`: `save`, `archive` or `restore`, with optimistic versioning. At most 100 tasks of 200 characters per list and 50 active lists per department.
- `checklist_set_item(hotel, list, day, item, state, note, expectedVersion)`: `done`, `issue` or `open`. Sending what is already recorded changes nothing, so a retry or a second colleague is safe. `open` takes back an own tick that nobody checked, or a problem; any other tick gives `ITEM_LOCKED`.
- `checklist_check_item(hotel, list, day, item, action, note, expectedVersion)`: `checked`, `unchecked` or `redo`, for done work of a colleague on a day that can be filled in. Only `redo` takes a note. Repeating a check changes nothing. Own work, and the check of somebody else, give `ITEM_LOCKED`; a task that is no longer done gives `VERSION_CONFLICT`.
- `checklist_item_history(hotel, list, day, item)`: the last 100 changes of a task on one day, newest first. It needs read access only.
- `checklist_solve_problem(hotel, list, day, item, solved, expectedVersion)`: marks a problem as solved or opens it again, for any day. It needs write access. Repeating it changes nothing; a task that has no problem any more gives `VERSION_CONFLICT`.

`checklist_events` has no rights for the browser roles, and no function changes or removes its rows. It starts with what was recorded when the migration ran; earlier changes of a task are only in the audit log.

Every permitted read, every write and every refusal is audited under `checklist.*` with actor, scope, resource and outcome, without notes. An open page reads once a minute, so a page that stays in view all day adds up to 1440 events (Room Turnaround: 2880). The event of a tick, and of solving or reopening a problem, names the task, not its list or day, and a repeated tick is logged again although it changed nothing. Solving and reopening are logged as `checklist.problem.solved` and `checklist.problem.reopened`.

Names, ticks, notes and audit events are kept without a time limit; how long to keep them is not decided yet (SEC-13). A note can be changed on the page only while its day can be filled in; after that, an operator has to do it in the database.

Error codes: `ACCESS_DENIED`, `INVALID_INPUT`, `VERSION_CONFLICT`, `LIST_LIMIT`, `DAY_CLOSED`, `LIST_ARCHIVED`, `ITEM_LOCKED`.

The name next to a tick comes from the platform profile under an approved contract; see [docs/decisions/contracts.md](../../../docs/decisions/contracts.md).

## Frontend

`pages/ModuleListPage.vue` uses `live-api.ts` in production and `demo-api.ts` (in memory) in demo mode. Lists open in place; a single list is open from the start. Up to three open problems show at once, and more of them stay behind their line so that the lists of today remain in view. A tick shows at once and goes back when saving fails. Only the box and the words of the task tick it, not its note or the names under it. The names open the history. The page reloads quietly every minute and when it comes back into view, but not while a dialog is open. A task that a colleague just did can look open until then; a tap on it keeps the first name. Checking, and asking for work again, show only after the server has them.

## Growing later

- **Another department:** add its code to `installed_modules.department_codes` for `checklist` in a new migration, and to the demo directory in `src/users/demo-users-api.ts`.
- **Stricter rules,** such as a required note: one check in `checklist_set_item` and one in `validation.ts`. Stored days stay valid.
- **More per tick,** such as a photo: a column on `checklist_entries`.

## Not implemented

- Photos, notifications and reminders.
- Tasks for one person, and checks that only a Supervisor can make.
- A time limit for a list or a countdown. The history has the times.
- Weekly or monthly lists, charts and export.
- Comments on a problem, a person or a date for solving it.
- Links to other modules, such as a problem that becomes an AC Care complaint.
- Offline use.
