# Module template

Copy this folder with npm run module:new -- <module-id> "<English title>".
The generator registers a metadata card in the prototype dashboard. ModuleListPage.vue is the starting page for the real module; production routing and backend are separate work.
The example page follows the UI/UX rulebook in docs/MODULE_STANDARD.md: back link, record count, search with a status filter (FilterGroup), active-filter chips when nothing matches, a floating primary action on phones, a row menu (ActionMenu) with edit and archive, one ModuleDialog form and UndoSnackbar feedback with Undo. System copy is bilingual; user-entered names are displayed without translation.
src/shared/list-toolbar.css lays out search and filters. Use it instead of a toolbar grid of your own.
The example has no loading, error or paging state, because its records are in memory; src/modules/documents shows them.
Use shared/ModulePage.vue for common page structure, loading, empty and error states.
Replace the in-memory example with api.ts through the shared authenticated client when implemented.
Do not invent hotel or actor IDs to enable writes. Do not enable a mutation without server authorization.
Before shipping, follow docs/MODULE_STANDARD.md and complete ACCEPTANCE.md.
