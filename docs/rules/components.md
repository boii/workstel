# Component rules (CMP)

How to read these rules: [README.md](README.md). Colour, layout and touch size: [ui.md](ui.md). Reference pages: `src/modules/_template`, and `src/modules/documents` for loading, errors and paging.

## Tabs

- **CMP-01 · MUST** — Use tabs for views of the same module, not for filters or steps. How: `v-tabs` with `color="primary"`, `density="compact"`, an icon and label per tab, and an `aria-label`. `[manual]`
- **CMP-02 · MUST** — Put tabs and the active tab's toolbar on one row. Below a 720px container the tabs take their own line above search, with a bottom border. `[manual]`
- **CMP-03 · MUST** — Put summary tiles and running-task banners above the tabs. A tab with its own URL follows [ROUTING.md](../ROUTING.md). `[manual]`

## Search, filters and paging

- **CMP-04 · MUST** — Build search as a `v-text-field` with a magnifier, `single-line`, `clearable`, `maxlength="150"`, a placeholder that names what is searched and the same `aria-label`. `[manual]`
- **CMP-05 · MUST** — Turn the clear event's `null` into `''`: `@update:model-value="search = $event ?? ''"`. `[manual]`
- **CMP-06 · MUST** — Wait 300ms before a server search. `[manual]`
- **CMP-07 · MUST** — Put other filters in `FilterGroup`: 180px columns beside search on desktop, one Filters button with a count on phones. Leave out a filter with only one choice. `[manual]`
- **CMP-08 · MUST** — When filters leave nothing, show `EmptyFilterChips` with each active filter and one reset button. `[manual]`
- **CMP-09 · MUST** — Load a list that can grow in pages with a **Load more** text button: 50 records for a main list, 20 or 30 for a history. Except: a fixed set, such as the rooms of a hotel, may load in one request with a server limit that the module README names. `[manual]`
- **CMP-10 · MUST** — Let a newer request replace an older one. How: keep a local `const signal = controller.signal` in the loader, so an aborted request never changes loading, rows or errors. `[manual]`

## Lists and row actions

- **CMP-11 · MUST** — Render record lists as `<ul class="list-rows">` with `ListRow` from `src/shared/list-row.vue`: identity in the default slot (optional `icon`), status in `#status`, actions in `#actions`. Write no row grid, padding, separator or narrow-screen row rule in a module. Except: the lists of Daily Checklist open in place, which a ListRow cannot, so that module owns their rows inside `list-rows`. `[auto: styles:check, for raw <v-list>]`
- **CMP-12 · MUST** — Style the row's main action `variant="tonal"` with `class="row-primary-action"` and no `color`, and a second labelled action `variant="text"` with `class="row-secondary-action"`. Everything else goes in the ⋮ `ActionMenu`. `[manual]`
- **CMP-13 · MUST** — Name the record in every row action's `aria-label`: "More actions — Bath towel". `[manual]`
- **CMP-14 · MUST** — Use `ActionMenu` or `FilterGroup` instead of a raw `<v-menu>`; list items inside `ActionMenu` are fine. Show no menu without entries for this person. `[auto: styles:check, for raw <v-menu>]`
- **CMP-15 · MUST** — Apply archive and restore at once, with Undo for six seconds and no confirmation. How: `useOptimisticArchive`, with every search and filter value of the page in its `filters` option, so Undo reloads instead of putting a record into results it does not match; new results are noticed by themselves. `[manual]`
- **CMP-16 · MUST** — Mark an archived row with both `archived` (light shading) and a neutral "Archived" chip in `#status`: `list-row-chip list-row-chip--archived`. `[manual]`

## Buttons

- **CMP-17 · MUST** — Use filled for the primary action of a page or dialog; tonal for row actions and labelled actions that stand alone in a section; text for Cancel, secondary heading actions and links to more. `[manual]`
- **CMP-18 · MUST** — Use red (`color="error"`) only for removing access or data, or for marking a problem or failure, such as "Issue" in an inspection. The text or icon says so too. `[manual]`
- **CMP-19 · MUST** — Keep outlined buttons for `choice-group` toggles. `[auto: styles:check]`
- **CMP-20 · MUST** — Make icon-only buttons round `variant="text"` buttons with an `aria-label` and `title`, 40px on desktop and 36px inside rows. The active state is the primary icon colour, never a fill. `[manual]`

## Dialogs

- **CMP-21 · MUST** — Open every dialog with `ModuleDialog` from `src/shared/module-dialog.vue` and a width from `dialogWidth` in `src/shared/dialog-widths.ts`. On phones it is a centred popup with a 12px gap on every side, sized to its content. `[auto: styles:check, for raw <v-dialog>]`
- **CMP-22 · MUST** — Add `fullscreen` only for long forms and for views whose length grows with records. `[manual]`
- **CMP-23 · MUST** — Show results with `UndoSnackbar`, never a raw `<v-snackbar>`: a short past-tense sentence, three seconds, or six with Undo or above 60 characters. Pass `:undo="null"` when there is nothing to undo. `[auto: styles:check, for raw <v-snackbar>]`
- **CMP-24 · MUST** — In every form dialog pass `dirty`, pass `busy` while saving, and close Cancel through the `close` function of the `#actions` slot, so unsaved input is never lost without a question. `[manual]`
- **CMP-25 · MUST** — Order the footer: Cancel as text, then the filled action. A confirmation passes `confirm-label` (plus `destructive` when it removes access or data) and handles `@confirm` instead of writing the footer. `[manual]`
- **CMP-26 · MUST** — Ask for confirmation only when there is no Undo. The title is a question that names the action, and the button repeats the verb instead of "OK" or "Yes". `[manual]`

## Forms

- **CMP-27 · MUST** — Give every field a visible label, except search. A placeholder is an example, never the only label. `[manual]`
- **CMP-28 · MUST** — Mark optional fields, not required ones; an unmarked field is required. How: a hint that starts with "Optional" ("Opsional"), or `OptionalFields` with an "Add …" link. No asterisks. A default that needs no change, such as a preselected department, counts as filled in. `[manual]`
- **CMP-29 · MUST** — Put `autofocus` on the first field of a new record. `[manual]`
- **CMP-37 · MUST** — Leave out the department field of a form when there is no other department to choose; the record then gets or keeps its only department. Use `hasDepartmentChoice` from `src/shared/department-choice.ts`. `[manual]`
- **CMP-30 · MUST** — Put related short fields on one row, stacked below 360px. Stack a pair on phones (680px) when a usual value or the example does not fit half the row, such as a company or department name. `[manual]`
- **CMP-31 · MUST** — Validate on submit, show each error under its field and focus the first one. `[manual]`
- **CMP-32 · MUST** — Show a failed request as a tonal error alert at the top of the form, and keep the input. `[manual]`
- **CMP-33 · MUST** — Name the thing in the save button: "Save item", "Simpan barang". While saving it shows loading, and the form cannot be sent twice. `[manual]`

Native date and time fields follow the browser's language, not Workstel's. This is accepted.

## Loading, empty and error states

- **CMP-34 · MUST** — Use the `ModulePage` skeleton for the first load, and show no zero count before the answer arrives. `[manual]`
- **CMP-35 · MUST** — Keep "empty" and "nothing found" apart. Empty: an icon, one sentence and one tonal action; tell a read-only person whom to ask. Nothing found: `mdi-filter-off-outline`, the active filters and reset. `[manual]`
- **CMP-36 · MUST** — Write errors as safe sentences with **Try again**; never server text, codes or stacks. Handle denied access, an expired session, no connection and a record changed by someone else. `[manual]`
