# Daily Checklist acceptance

## Implemented and verified locally (2 January 2027)

- [x] Module-specific capabilities (`checklist:read`, `checklist:write`, `checklist:manage`) enforced in PostgreSQL per hotel department (`supabase/tests/checklist.test.ts`).
- [x] Viewers cannot tick and Staff cannot change lists. Another department can neither read nor change anything.
- [x] Wrong names, tasks, states, days and unknown fields are rejected (`INVALID_INPUT`); edits and ticks use optimistic versioning (`VERSION_CONFLICT`).
- [x] A department has at most 50 active lists (`LIST_LIMIT`).
- [x] Today and yesterday can be filled in and older days cannot (`DAY_CLOSED`); archived lists take no ticks (`LIST_ARCHIVED`).
- [x] The first tick copies the list for that day, and later changes of the list leave earlier days alone. A refused tick does not start a day.
- [x] A task that leaves the list stays visible today when it was already filled in.
- [x] A colleague who ticks the same task keeps the first name.
- [x] Taking back the tick of a colleague asks first, by mouse, by tapping the words and by keyboard. The box stays ticked meanwhile, and an own tick goes with one tap.
- [x] Reads, writes and denials are audited under `checklist.*`, without notes.
- [x] A changed text under the ID of an existing task is refused (`INVALID_INPUT`).
- [x] A problem of an earlier day stays listed until someone with write access marks it as solved, also when its list is archived. A Viewer and another department cannot do that; a stale version is refused, repeating it is safe, and it can be undone. Who reported it stays visible.
- [x] The rollback of the open problems stops when a problem is marked as solved, and the older rollback stops while the newer migration is there.
- [x] The rollback stops when there are lists, and the migration can be applied again after it.
- [x] Response parsers reject malformed rows, foreign hotel rows and unknown states (`checklist.test.ts`).
- [x] Demo mode uses in-memory sample data with the same rules.
- [x] Checked in demo mode at 1280px, 390px and 320px, English and Indonesian: ticking by mouse, by tapping the words and by keyboard; reporting and removing a problem; adding, editing, archiving and restoring a list; earlier days; the longest names and tasks. No horizontal overflow, no console errors, and the focus returns to the control that opened a dialog and stays on the page after going back to today. Tapping a note does not tick its task.
- [x] Checked against simulated server answers at 1280px and 320px, English and Indonesian: Viewer, Staff and Supervisor, empty states, a refused read and retry. A tick goes back when saving fails, a reload during a slow save keeps it, and a colleague's change is shown instead of overwritten.

## Required before staff use

- [x] Operator applied `202701020003_daily_checklist.sql` on the hotel server after a backup, then deployed the frontend (see `docs/DEPLOYMENT.md`).
- [ ] A developer gives the Housekeeping staff their role for Daily Checklist in Users.
- [ ] A Housekeeping Supervisor adds the first one or two lists.
- [ ] Signed-in check on the live server: two people tick the same list, a Viewer sees it without boxes, and the next day starts empty.
- [ ] Check on a real phone and in Safari.

Open problems:

- [x] Operator applies `202701020004_checklist_open_problems.sql` after a backup, then deploys the frontend (see `docs/DEPLOYMENT.md`).
- [ ] Signed-in check on the live server: a problem reported today is listed tomorrow, and disappears for a colleague after "Mark as solved".

Ticks of a colleague:

- [ ] Operator applies `202701020005_checklist_own_ticks.sql` after a backup, then deploys the frontend (see `docs/DEPLOYMENT.md`).
- [ ] Signed-in check on the live server with two accounts: the tick of the other person asks, an own tick does not.

## Not implemented

- See "Not implemented" in [README.md](README.md).
