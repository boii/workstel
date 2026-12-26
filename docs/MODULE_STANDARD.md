# Workstel module standard

Status: mandatory for all new modules. Current visual, interaction and wording rules: [UI/UX rulebook](#uiux-rulebook). Measurements and history: DESIGN_REFERENCE.md.
The production shell uses Supabase authentication, membership authorization, Vault metadata RPCs and, once their migrations are installed, the Vehicle Checklist and Bin Card RPCs with module-specific grants. Other modules and cross-module event delivery remain unavailable. See DEPLOYMENT.md for verified commissioning evidence; source implementation alone does not prove production acceptance.

## Create a module

Implemented modules must expose module-owned lazy routes following [ROUTING.md](ROUTING.md).
Use the manifest ID as the entry route name; include module routes in src/routes.ts.
Page navigation belongs in URLs so refresh and browser history preserve location.

Run: npm run module:new -- stock-transfer "Stock Transfer"
Then run: npm run modules:check and npm run build.
The generator copies src/modules/_template and adds its manifest to src/modules/registry.ts.
The generated dashboard card opens the existing metadata preview. Wire ModuleListPage.vue into production routing when implementing the module; generation alone does not enable operational functionality.
Do not generate modules directly in production.

## Required files

- manifest.ts: immutable identity, version, category, icon, permissions and events.
- pages/ModuleListPage.vue: initial page built with shared/ModulePage.vue.
- locales/en.ts and locales/id.ts: typed, matching system message keys.
- types.ts: domain records and request types.
- api.ts: API service contract, never direct database access from the browser.
- README.md: module purpose, setup, dependencies and integration details.
- ACCEPTANCE.md: acceptance evidence before release.
  Add components/, composables/, pages/ModuleDetailPage.vue and pages/ModuleFormPage.vue as real requirements emerge; do not create empty abstractions.
  Keep business logic inside its module. Share only domain-independent primitives.
  Future monorepo destinations: apps/web/src/modules, apps/api/src/modules, packages/contracts and packages/ui.

## Manifest and integration

IDs must be unique, permanent kebab-case; versions use semver.
English titles/descriptions are source metadata; display them through module translation keys.
Use MDI icons, the approved category values, and theme color tokens.
Permissions use module-id:action. Every mutation needs a specific permission.
Events use module-id.action.vN; published events belong to the publishing module.
Declare every subscription; registered publishers must exist. External events need an explicit adapter contract.
Use ModuleEvent and RecordReference, not direct cross-module table access.
Validate event payloads on the server. Publish after transaction commit using an outbox.
Consumers must be idempotent by event ID and support retry, dead-letter handling and correlation IDs.
Breaking event payload changes require a new event version.

## Module isolation

Modules are isolated by default, including records, APIs, permissions, audit readers and events. Shared authentication, canonical identity and domain-independent UI primitives do not grant access to another module's business data.
Cross-module access requires explicit approval and a documented contract naming the source, consumer, purpose, allowed operations, data and server-enforced permissions. A manifest subscription declares a dependency; it does not by itself grant runtime authorization. Do not import another module's internal implementation or read its tables directly.
Each module's audit API must filter its own namespace on the server before ordering and pagination. Frontend filters are not an isolation boundary. Module audit permission must never expose platform events or another module's events. Record audit-reader access in the owning module's namespace.
Platform session, staff-access and bootstrap events remain platform-owned. Preserve existing audit history; do not reclassify platform events as module events to make them visible. A shared physical audit table is allowed only behind scoped server APIs. No cross-module audit aggregation is authorized by default.
The platform audit reader `workstel_admin_list_audit(p_limit)` (migration `202611050001_platform_audit`) is platform-owned. It is open only to platform developers (`workstel_private.is_platform_admin()`), returns only `platform.*` events filtered on the server before ordering and the limit (1–100), and records its own access as `platform.audit.read` (success or denied). It never returns Vault or other module events, and module audit permission does not grant it. The admin audit page (`src/admin`) uses only this reader.
Approved contract, 7 November 2026 — profile display names in Room Turnaround. Source: the platform profile (`workstel_private.user_profiles`, self-only by default). Consumer: Room Turnaround. Purpose: show who is cleaning or cleaned a room by the name staff chose. Allowed: the server function `workstel_private.staff_display_name(user)` (not callable by clients) adds `attendant_name` to task rows and `name` to the daily per-attendant totals (migration `202611070001_room_turnaround_attendant_names`). Data: the display name only, or the part of the email before @ when none is set; never the job title, extension or locale. Permission: the existing Room Turnaround read grant for the task's hotel and department, which already exposed the attendant's email. No other module may read profile fields without its own approved contract.

Approved contract, 9 November 2026 — profile display names in Sales CRM. Source: the platform profile (`workstel_private.user_profiles`). Consumer: Sales CRM. Purpose: show who logged an activity by name instead of email. Allowed: `sales_activities_list` adds `created_by_name` through `workstel_private.staff_display_name(user)` (migration `202611090002_staff_names`). Data: the display name only, or the part of the email before @ when none is set; never the job title, extension or locale. Permission: the existing Sales CRM read grant for the account's hotel and department, which already exposed the logger's email. The manager-only `sales_entry_report` (migration `202611090003`) uses the same display name for the people and entries it lists, under the Sales CRM manage grant.

Platform rule, same date and migration: a new account starts with a display name. A trigger on `auth.users` copies `full_name` (or `name`) from the sign-up metadata into the new profile, for Google sign-ups and for developer-created accounts (the `workstel-users` function sends the required Add user name as `user_metadata.full_name`). Names are trimmed, limited to 80 characters and dropped when they contain control characters; a failure never blocks sign-up. Existing profiles are not changed, and staff can edit the name in Settings → Profile.

## Shared data and API

Domain records extend BaseRecord; use UUIDs and ISO 8601 UTC timestamps.
The server derives hotel, department and actor scope from its authenticated session.
Share canonical user, hotel, department, location and asset IDs; never duplicate master data.
Define allowed status transitions, units and concurrency/version behavior.
Money uses integer minor units and an explicit currency.
API prefix: /api/v1/modules/<module-id>.
Responses use {data, meta, error}; lists have bounded pagination and allowlisted filters/sorts.
Errors contain code, messageKey, fieldErrors and correlationId. Never expose stacks or secrets.
Validate requests and responses at runtime on the server; TypeScript types alone are insufficient.
Use idempotency keys for critical writes and version checks for conflicting updates.
Use a shared authenticated client once implemented, including cancellation, session expiration and safe error handling.

## Security and audit

SSO login is the first page. Remove demo bypass before production.
Check permissions and hotel/department scope on every server endpoint. Hiding UI is not authorization.
Audit create, update, delete, approve, export and secret reveal without recording secret values.
Vault stores metadata and secret references in the portal; secret values require a dedicated encrypted backend and separate key management.
Never put credentials, secrets or sensitive operational data in localStorage, logs, analytics or events.
Frontend permission states must mirror server capabilities, without replacing server enforcement.

## UI/UX rulebook

This section is the one place for current visual, interaction and wording rules. It covers every module, Users, Settings, the audit pages and the sign-in page. [DESIGN_REFERENCE.md](DESIGN_REFERENCE.md) keeps the measurements and the dated history; when the two differ, this section wins. When a rule changes, change it here in the same commit and add a dated note there.

`src/modules/_template` follows these rules; start from it. Pages that do not follow a rule yet are listed under [Not followed yet](#not-followed-yet). A rule marked **Proposal** is not approved; see [Open decisions](#open-decisions).

### Foundations

- Vue, TypeScript, Vite and Vuetify with the global theme. Quicksand for the UI, Noto Sans in tables, MDI icons, 6px corners, white cards on #F2F5F8.
- No sidebar, marketing banners, decorative animation, duplicate headers or fabricated metrics.
- Desktop uses the shared thin header. Phones use one column, with the navigation under the top header row.
- Write styles with the `:root` tokens in `src/styles.css`: `--workstel-font-*`, `--workstel-weight-*`, `--workstel-space-*`, `--workstel-radius-*`, `--workstel-shadow-*`, `--workstel-leading-*`, `--workstel-tracking-*`, `--workstel-icon-*` (as `v-icon size="var(--workstel-icon-sm)"`), the height tokens (`--workstel-touch-target`, `--workstel-control-*`, `--workstel-row-*`, `--workstel-header-height`), `--workstel-z-*`, the text, avatar, status and surface colours, and `rgb(var(--v-theme-primary))` for the primary colour. Do not write these values as literals.
- Phone layout starts at 680px. Lists switch to the narrow row at 760px, the smallest phones are below 360px (`max-width: 359px`), and a toolbar inside `ModulePage` may use a 720px container query. The shared styles also switch at 1050px (header) and at container widths of 400px (toolbars) and 560px (`stack-table`); a module adds no breakpoint of its own. In script, use `usePhone()` from `src/shared/breakpoints.ts`.

### Colour and contrast

- Text reaches at least 4.5:1 against its background. This includes placeholders, counts, chips and text on buttons. Disabled controls are the only exception.
- #0096C7 (`rgb(var(--v-theme-primary))`) is the brand colour for icons, tab lines, borders, focus rings and tints. It reaches only 3.39:1 with white, so it never sits behind or forms small text.
- `--workstel-primary-fill` (#007DA6) is the fill behind small white text: filled buttons and count badges. The theme applies it to `color="primary"` buttons.
- `--workstel-primary-text` (#006F8F) is the primary tone for text on light surfaces.
- Never use colour alone for a meaning; add text or an icon.

### Status colours

Map every module status to one of five tones. Use `--workstel-<tone>-bg` with `--workstel-<tone>-text`, and `list-row-chip` for the chip in a row. Chips are tints without a border.

| Tone    | Meaning                                  | Examples                                    |
| ------- | ---------------------------------------- | ------------------------------------------- |
| success | Done, passed or good                     | Won, Passed, Finished                       |
| warning | Needs attention soon                     | Low stock, Due today, Paused                |
| danger  | Blocked, failed, overdue or out          | Out of stock, Overdue, Failed               |
| info    | In progress                              | Cleaning in progress, Proposal, Negotiation |
| neutral | Not started, or closed without a problem | Lead, Not started, Lost, Archived           |

### Page layout

- Build pages with `ModulePage`. From top to bottom: back link, title with the record count under it, heading actions, demo notice, summary tiles or a running-task banner, tabs and toolbar, content, Load more.
- A page has one filled primary action, placed last in the heading. Other heading actions are text or icon buttons before it. Two exceptions are recorded: Room Turnaround has no filled heading action, because the room tile is the action, and My attendance has its primary button in the card.
- A page without anything to create leaves the primary action out. A person without the permission does not see the action.
- **Proposal:** a phone shows at most two secondary heading actions; more go into one `ActionMenu`.

### Floating primary action

- Give the page's main action `class="module-primary-action"`. On phones it floats at the bottom right, shrinks to a 52px round icon while the reader scrolls down, and shows its label again on any upward scroll, at the top and on keyboard focus. Use one per page.
- Choose an icon that is clear on its own: plus for adding, a specific icon for anything else.
- Its reserved space sits below the page footer, so the end of the list and the version line stay free. It may cover a row's icon menu only until the list moves a little, and it never covers a labelled row action while it is round.

### Tabs

- Use tabs for views of the same module, not for filters or steps: `v-tabs` with `color="primary"`, `density="compact"`, an icon and label per tab, and an `aria-label`.
- Tabs and the active tab's toolbar share one row. Below a 720px container the tabs take their own line above search, with a bottom border.
- Summary tiles and running-task banners go above the tabs. A tab that has its own URL follows [ROUTING.md](ROUTING.md).

### Search, filters and paging

- Search is a `v-text-field` with a magnifier, `single-line`, `clearable`, `maxlength="150"`, a placeholder that names what is searched, and the same `aria-label`. Turn the clear event's `null` into `''`: `@update:model-value="search = $event ?? ''"`. A server search waits 300ms.
- Put other filters in `FilterGroup`. They are 180px columns beside search on desktop and one Filters button with a count on phones. Leave out a filter that has only one choice.
- When filters leave nothing, show `EmptyFilterChips` with each active filter and one reset button.
- A list that can grow loads in pages with a **Load more** text button: 50 records for a main list, 20 or 30 for a history. A fixed set, such as the rooms of a hotel, may load in one request with a server limit. Name that limit in the module README.
- A newer request replaces an older one: keep a local `const signal = controller.signal` in the loader, so an aborted request never changes loading, rows or errors.

### Records and row actions

- Render record lists as `<ul class="list-rows">` with `ListRow` from `src/shared/list-row.vue`: identity in the default slot (with an optional `icon`), status in `#status`, actions in `#actions`. Do not write row grids, padding, separators or narrow-screen row rules in a module.
- The row's main action is `variant="tonal"` with `class="row-primary-action"` and no `color`. A second labelled action is `variant="text"` with `class="row-secondary-action"`. Everything else goes in the ⋮ `ActionMenu`.
- Every row action has an `aria-label` that names the record: "More actions — Bath towel".
- Do not show a menu that has no entries for this person.
- Archive and restore apply at once with Undo for six seconds and no confirmation (`useOptimisticArchive`). An archived row passes `archived`, which only shades it slightly, so it also shows a neutral "Archived" chip in `#status`.

### Buttons and touch size

- Filled: the primary action of a page or dialog. Tonal: row actions and labelled actions that stand alone in a section. Text: Cancel, secondary heading actions and links to more. Outlined is reserved for `choice-group` toggles.
- Red (`color="error"`) is only for removing access or data, and for marking a problem or a failure, such as the "Issue" choice in an inspection. The text or the icon says so too.
- Icon-only buttons are round `variant="text"` buttons with an `aria-label` and `title`. The active state is the primary icon colour, never a fill. They are 40px on desktop and 36px inside rows.
- Buttons, icon buttons, fields and selects are at least 44px high on phones and coarse pointers (`--workstel-touch-target`). Fields stay 40px with a mouse.
- **Proposal:** a text link that is the only way to open something has a 44px touch area. A link inside a sentence, or one that repeats a button in the same row, has at least 24px.

### Dialogs

- Open every dialog with `ModuleDialog` from `src/shared/module-dialog.vue`, with a width from `dialogWidth` in `src/shared/dialog-widths.ts`. On phones it is a centred popup with a 12px gap on every side, sized to its content. Add `fullscreen` only for long forms and for views whose length grows with records.
- Every form passes `dirty`, `busy` while saving, and closes Cancel through the `close` function of the `#actions` slot, so unsaved input is never lost without a question.
- Footer order: Cancel as text, then the filled action. A confirmation passes `confirm-label` (plus `destructive` when it removes access or data) and handles `@confirm` instead of writing the footer.
- Ask for confirmation only when there is no Undo. The title is a question that names the action, and the button repeats the verb instead of "OK" or "Yes".

### Forms

- Every field has a visible label, except search (see [Search, filters and paging](#search-filters-and-paging)). A placeholder is an example ("Example: Linen room A", "Contoh: Ruang linen A") and never the only label.
- A field is required unless it is marked. Mark an optional field with a hint that starts with "Optional" ("Opsional"), or fold optional fields behind `OptionalFields` with an "Add …" link. Do not use asterisks.
- A default that needs no change, such as a preselected department, counts as filled in.
- The first field of a new record has `autofocus`. Related short fields share a row and stack below 360px.
- Validate on submit, show the error under its field and move the focus to the first one. A failure of the request appears as a tonal error alert at the top of the form, and the input stays.
- The save button names the thing: "Save item", "Simpan barang". While saving it shows loading, and the form cannot be sent twice.
- Native date and time fields follow the browser's language, not the Workstel language. This is accepted.

### Notices, loading, empty and error states

- Show results with `UndoSnackbar` (pass `:undo="null"` when there is nothing to undo): a short past-tense sentence, three seconds, or six with Undo.
- The first load uses the `ModulePage` skeleton. Show no zero count before the answer arrives.
- Empty: an icon, one sentence and one tonal action. Nothing found: `mdi-filter-off-outline`, the active filters and reset. Keep the two apart, and tell a read-only person whom to ask.
- Errors are safe sentences with **Try again**. Never show server text, codes or stacks. Handle denied access, an expired session, no connection and a record changed by someone else.

### Wording

- English is the source and Indonesian matches it key by key. Use sentence case, short sentences and no exclamation marks. Address the reader as "you" and "Anda".
- Name the same thing the same way everywhere:

| English                       | Indonesian                          | Not                         |
| ----------------------------- | ----------------------------------- | --------------------------- |
| Dashboard                     | Dashboard                           | Dasbor                      |
| Password                      | Password                            | Kata sandi                  |
| user                          | pengguna                            | user                        |
| Department, All departments   | Departemen, Semua departemen        |                             |
| Add, Edit, Save + thing       | Tambah, Ubah, Simpan + benda        | Edit                        |
| Cancel, Close                 | Batal, Tutup                        |                             |
| Archive, Archived, Restore    | Arsipkan, Diarsipkan, Pulihkan      |                             |
| Active                        | Aktif                               |                             |
| Reset filters                 | Reset filter                        | Atur ulang filter           |
| More actions                  | Aksi lain                           | Tindakan lain, Aksi lainnya |
| Load more, Try again          | Muat lagi, Coba lagi                |                             |
| Needs attention               | Perlu perhatian                     |                             |
| Notes, History, Today, Other  | Catatan, Riwayat, Hari ini, Lainnya |                             |
| Copied                        | Disalin                             | Tersalin                    |
| Example: …                    | Contoh: …                           | Contoh without the colon    |
| This field is required.       | Kolom ini wajib diisi.              |                             |
| This value is too long.       | Isian terlalu panjang.              | Nilai terlalu panjang       |
| Try another search or filter. | Coba pencarian atau filter lain.    |                             |
| You do not have permission …  | Anda tidak punya izin …             | tidak memiliki izin         |

- Module names: Bin Card, Vehicle Checklist, Sales CRM and Password Vault stay English in Indonesian. The others are Dokumen & SOP, Waktu Siap Kamar, Perawatan AC and Absensi Casual. Always use the name from the module's own locale. Whether to keep this mix is an [open decision](#open-decisions).
- Never translate or reformat what people entered.

### Dates, numbers and units

- Format with `Intl`, using `id-ID` or `en-GB` and never the bare `id` or `en` (`en` gives the American "Dec 26, 2026, 3:05 PM"). Show the hotel's time zone.
- Times are 24-hour: 15.05 in Indonesian, 15:05 in English. Dates use the medium style: "26 Des 2026", "26 Dec 2026".
- Units follow the reader's language and the number ("1 bottle", "6 bottles", "6 botol"). Symbols such as kg stay.
- Money may be shortened in summaries. Rows and details show it in full.

### Screen sizes and text fit

- Check every page and dialog at 320, 390 and 1280px, in English and Indonesian. The page never scrolls sideways. A dense table may scroll inside a labelled region.
- Labels, tabs, chips and buttons wrap or fit; they are never cut off. Search placeholders fit at 390px; at 320px they may end in an ellipsis if the first words still say what is searched.
- Long names from people wrap (`overflow-wrap: anywhere`) instead of pushing the layout.

### Keyboard, focus and motion

- Everything works with a keyboard and shows a visible focus ring. Escape closes a dialog, and focus returns to the control that opened it.
- Icon buttons, tabs, lists and fields without a visible label have an accessible name in the reader's language.
- Pages register no keyboard shortcuts of their own; the shell owns them.
- Respect reduced motion: the state changes without animation.

### What is checked automatically

`npm run styles:check` (part of `npm run build`) rejects literal colours, sizes and other values that have a token, and outlined buttons. In `src/modules`, `src/users`, `src/admin`, `src/profile`, `src/auth` and the listed shared pages it also rejects raw `<v-dialog>`, `<v-menu>`, `<v-snackbar>` and `<v-list>` (list items inside `ActionMenu` are fine) and media queries other than 680, 760 and 359px. A deliberate exception needs a `token-exempt: <reason>` comment on the same line or the line above. A test keeps the text tokens at 4.5:1. `npm run modules:check` compares the English and Indonesian keys.

Touch size, text fit, wording, tab position, optional marks and behaviour are **not** checked automatically. Look at them yourself and record the result in ACCEPTANCE.md.

### Not followed yet

Known on 26 December 2026. Fix an entry with the next change to that page, then remove it here.

- **Links:** the back link on every module page (28px) and the account links in Vault and Sales CRM (17 to 20px) are smaller than the touch size proposed above.
- **Tabs:** Sales CRM keeps its tabs on their own row on desktop. Sales CRM and Room Turnaround tabs have no `aria-label`.
- **Heading actions on phones:** in AC Care, Casual Attendance, Sales CRM and Room Turnaround they take extra rows above the list. The Recap tab of Casual Attendance shows three.
- **Optional marks missing:** storage location and minimum stock (Bin Card); floor and room type (Room Turnaround); contact fields, room nights, arrival and departure (Sales CRM); origin and the leave note (Casual Attendance); website and notes (Vault).
- **Wording:** AC Care "Atur ulang filter", "Tindakan lain" and "tidak memiliki izin"; Casual Attendance "Aksi lainnya", "tidak memiliki izin", "Isian ini terlalu panjang" and "Contoh" without a colon; Vault "Edit akun", "Nilai terlalu panjang" and "Tersalin"; the profile text that says "Room Turnaround" in Indonesian; the Users hint "atur ulang filter".
- **Dates:** the Vault audit log, the platform audit log and the Vault account detail use the American format in English.
- **Shared header:** the account button is partly or fully outside the screen from 681 to about 720px and from 1051 to about 1140px, measured with the demo hotel name. A longer hotel name widens the second range.
- **Placeholders:** Vuetify draws them at 38% opacity, about 2.3:1 on the field background. This affects search prompts and examples on every page; fix it once in the shared styles.
- **Notices on the smallest phones:** the snackbar has a minimum width of 344px, so at 320px it is cut by about 12px on each side. Undo stays usable; fix it once in `UndoSnackbar`.
- **Archived rows:** Vehicle Checklist, Bin Card, Documents and Sales CRM only shade them, without the word "Archived".
- **Undo while searching:** `useOptimisticArchive` checks the status filter but not the search text, so Undo can put a row back into results that it does not match.
- **Touch size of chips:** the remove icon in `EmptyFilterChips` is about 11px high; fix it once there.
- **Icon buttons without a `title`:** Close in `ModuleDialog`, six buttons in `App.vue`, and one each in the Sales CRM account detail and the Vault account list. They do have an `aria-label`.
- **Search length:** AC Care (80), Casual Attendance (80 and 100), Vehicle Checklist (100) and Users (254) differ from 150; the dashboard and Vault have no limit. Room Turnaround keeps 10, because it searches room numbers.
- **Breakpoints:** Sales CRM has one at 900px for its summary tiles, and `src/styles.css` has one at 360px next to the 359px rule.
- **Paging:** Users (500), AC Care units (1000) and the Casual Attendance day and recap (500) load in one request. The Vault and platform audit logs show the latest 100 without Load more.

### Open decisions

The owner decides these. Until then, do not change existing pages for them.

1. **Text links:** a 44px touch area for a link that is the only way to open something, and 24px for other links.
2. **Heading actions on phones:** at most two secondary actions, the rest in one menu.
3. **Module names in Indonesian:** keep the present mix, or translate all of them.

## Language and code

English is the default UI and engineering language.
Use camelCase variables/functions, PascalCase components/types, kebab-case module IDs.
Use English comments, API fields, event names and error codes.
Use typed translation keys for all system copy, labels, validation and accessibility names.
Module locales must contain matching English and Indonesian keys; English is fallback.
Never translate user-entered records. Format values with Intl using locale, hotel time zone and currency.
Do not use translated display labels as persisted identifiers, API values or permission names.
The current prototype shell has a legacy English-text translation adapter; new modules must use explicit keys as shown in the template.

## Automated gates and review

npm run build runs modules:check, Vue/TypeScript checks and the production build.
modules:check validates registry identity, permission/event naming, publisher availability, required scaffold files and locale-key parity.
These checks do not prove secure authorization, correct translations, accessibility or business correctness.
Complete ACCEPTANCE.md, add focused domain/API/event tests and record UI verification before release.
Generated prototype modules must remain clearly identified as demo until production requirements are satisfied.

## Module availability

### Module switch (module-grant modules)

Modules whose manifest sets `access: 'module-grants'` (Vehicle Checklist, Bin Card) have a server switch in `workstel_private.installed_modules.enabled`. `workstel_private.module_allowed()` requires it, so a disabled module denies every module RPC, is omitted from `workstel_module_access()` and shows Temporarily unavailable in the dashboard and on direct URLs. Data and grants are kept, so switching it back on restores access immediately, without a deployment.

Platform developers (`workstel_private.platform_admins`, granted with `infra/grant-platform-admin.sql`) switch modules from **Settings → Modules** or with `workstel_set_module_enabled(module_id, enabled)`. Changes are audited as `platform.module.<id>.enable|disable`, and denied attempts as `platform.module.switch`. The shell reads gating, route props and icons from manifests; a new module-grant module needs no App.vue change. Vault keeps its department-flag model and is not switchable yet.

### Manifest availability

Manifest availability is coming-soon by default. Only explicitly marked preview/available modules can open. Coming-soon modules must show a localized Coming soon label and be disabled in dashboard cards, favorites and the module switcher. Preview status does not mean production readiness.
Password Vault is the first metadata preview; read docs/VAULT_BACKEND_DESIGN.md before implementing real secret operations.

## Approved API and audit policy — 1 November 2026

Use authenticated internal APIs for Workstel. No public or anonymous operational API is planned. Add external integrations only for a defined business need with separately scoped service identities.
Production audit is mandatory, not optional. Record successful and denied access to sensitive resources, metadata mutations, archive/restore, secret writes/reveals, exports, and access-policy changes.
Each audit event must include actor identity, hotel/department scope, resource reference, action, outcome, server timestamp, and correlation ID. Never record secret values, tokens, or credentials.
Persist audit records on the server with append-only protections and restricted read access. Audit readers must have explicit scope and their access must itself be logged. Define retention, backup, and monitoring policies before production.
Secret release must fail closed if durable auditing is unavailable. Other security-critical changes require transactional audit recording or a durable outbox before acknowledging success.
The demo Vault activity display is held in memory. Production uses server audit records; the audit reader requires scoped audit permission and records its own access.

## Private-by-default Vault policy — 1 November 2026

The user selected private accounts by default with explicit owner sharing. This replaces inherited department visibility for Vault account records. Recipients get read-only access to specifically shared accounts, cannot reshare, and must remain enabled at the same hotel. Only owners may edit/archive/share, subject to staff capabilities. Server permission checks are mandatory; UI hiding is not enforcement. Audit capability must not confer account or secret read access. Database/server operators remain trusted administrators; application privacy is not end-to-end encryption against them.

## Vault ownership continuity — 4 November 2026

Owners may transfer an account to a colleague who can edit in the account's department, optionally keeping read-only access, and may share it read-only with whole departments at the same hotel (every enabled reader of that department can view and reveal it). Platform developers may list and transfer the accounts a user owns for offboarding; this does not give developers read access, and accounts the new owner cannot edit are reported and left in place. All transfers and department shares are audited as `vault.ownership.*` and `vault.share.department.*`. The encryption context keeps the owner recorded when the account was created (`secret_owner_id`), so transfers never re-encrypt or lose passwords.
