# Approved cross-module contracts

The only approved access to another module's data or to profile fields (MOD-11, MOD-12). These contracts are in force in full. No contract here means no access. Each new contract needs the owner's approval and the same six points.

## Profile display names in Room Turnaround — 7 November 2026

- **Source:** the platform profile (`workstel_private.user_profiles`, self-only by default).
- **Consumer:** Room Turnaround.
- **Purpose:** show who is cleaning or cleaned a room by the name staff chose.
- **Allowed:** the server function `workstel_private.staff_display_name(user)` (not callable by clients) adds `attendant_name` to task rows and `name` to the daily per-attendant totals (migration `202611070001_room_turnaround_attendant_names`).
- **Data:** the display name only, or the part of the email before @ when none is set; never the job title, extension or locale.
- **Permission:** the existing Room Turnaround read grant for the task's hotel and department, which already exposed the attendant's email. No other module may read profile fields without its own approved contract.

## Profile display names in Sales CRM — 9 November 2026

- **Source:** the platform profile (`workstel_private.user_profiles`).
- **Consumer:** Sales CRM.
- **Purpose:** show who logged an activity by name instead of email.
- **Allowed:** `sales_activities_list` adds `created_by_name` through `workstel_private.staff_display_name(user)` (migration `202611090002_staff_names`).
- **Data:** the display name only, or the part of the email before @ when none is set; never the job title, extension or locale.
- **Permission:** the existing Sales CRM read grant for the account's hotel and department, which already exposed the logger's email. The manager-only `sales_entry_report` (migration `202611090003`) uses the same display name for the people and entries it lists, under the Sales CRM manage grant.

## Profile display names in the platform audit log — 1 January 2027

- **Source:** the platform profile (`workstel_private.user_profiles`) and the account email.
- **Consumer:** the platform audit log (`src/admin`).
- **Purpose:** show who did something, and for whom, by name instead of by ID.
- **Allowed:** `workstel_admin_list_audit` adds `actor_name` and `target_name` through `workstel_private.staff_display_name(user)`, and `actor_email` and `target_email` (migration `202701010001_platform_audit_people`).
- **Data:** the display name, or the part of the email before @ when none is set, and the email; never the job title, extension or locale.
- **Permission:** platform developers, who already read every user's email in Users.

## Profile display names in Daily Checklist — 2 January 2027

- **Source:** the platform profile (`workstel_private.user_profiles`).
- **Consumer:** Daily Checklist.
- **Purpose:** show who ticked or checked a task, asked for it again, reported a problem or marked it as solved, so colleagues know whom to ask.
- **Allowed:** `checklist_get_day`, `checklist_set_item`, `checklist_check_item` and `checklist_solve_problem` add `by_name`, `solved_by_name`, `checked_by_name` and `redo_by_name`, and `checklist_item_history` adds `by_name`, through `workstel_private.staff_display_name(user)` (migrations `202701020003_daily_checklist`, `202701020004_checklist_open_problems` and `202701020006_checklist_checks`). Next to the name, `mine` says whether it is the reader's own (`202701020005_checklist_own_ticks`), and `checked_by_me` does so for a check.
- **Data:** the display name only, or the part of the email before @ when none is set; never the job title, extension, locale or user ID.
- **Permission:** the Daily Checklist read grant for the list's hotel and department.
