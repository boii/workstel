# Module rules (MOD)

How to read these rules: [README.md](README.md). Page addresses: [ROUTING.md](../ROUTING.md).

MOD-01 to MOD-09, MOD-14 to MOD-23 and MOD-29 to MOD-31 are mandatory for new modules. Isolation (MOD-10 to MOD-13) and availability (MOD-24 to MOD-28, MOD-32, MOD-33) apply to every module.

## Create a module

- **MOD-01 · MUST** — Create a module with `npm run module:new -- <module-id> "<English title>"`, never by hand and never in production. It copies `src/modules/_template` and registers the manifest; the dashboard card stays Coming soon until MOD-24. `[manual]`
- **MOD-02 · MUST** — Keep these files in every module: `manifest.ts`, `types.ts`, `api.ts`, `pages/ModuleListPage.vue`, `locales/en.ts`, `locales/id.ts`, `README.md` (purpose, setup, dependencies, integrations) and `ACCEPTANCE.md` (evidence before release). `[auto: modules:check]`
- **MOD-03 · MUST** — Add `components/`, `composables/` or further pages only for a real need, not as empty abstractions. Keep the module's business rules inside its own folder, and share only domain-independent parts. `[manual]`
- **MOD-04 · MUST** — Give an implemented module its own lazy routes, included in `src/routes.ts`, with the manifest ID as the entry route name. The URL holds the page location, so refresh and browser history keep it. `[manual]`

## Manifest

- **MOD-05 · MUST** — Use a unique, permanent kebab-case ID and a semver version. `[auto: modules:check, except that the ID is permanent]`
- **MOD-06 · MUST** — Use an MDI icon, an approved category (`Operations`, `Commercial`, `Administration`) and a theme colour (`mint`, `blue`, `peach`, `yellow`). `[auto: npm run build]`
- **MOD-07 · MUST** — Write the manifest title and description in English and display them through translation keys. `[manual]`
- **MOD-08 · MUST** — Name permissions `module-id:action`, and give every mutation a specific permission. `[auto: modules:check, for the name]`
- **MOD-09 · MUST** — Name events `module-id.action.vN`, published only by the owning module. Declare every subscription; it needs a registered publisher, and an external event needs an explicit adapter contract. `[auto: modules:check, for names and publishers]`

## Isolation

- **MOD-10 · MUST** — Keep records, APIs, permissions, audit readers and events isolated per module. Never import another module's internals or read its tables; use an approved contract. Shared sign-in, identity and `src/shared` UI grant no access to business data. `[manual]`
- **MOD-11 · MUST** — Allow cross-module access only under an owner-approved entry in [contracts.md](../decisions/contracts.md) that names the source, consumer, purpose, operations, data and server-enforced permission. An event subscription is not an authorization. `[manual]`
- **MOD-12 · MUST** — Read profile fields (name, job title, extension, locale) from a module only under such a contract. `[manual]`
- **MOD-13 · MUST** — Never invent a PMS, POS or EMS integration. `[manual]`

## Data

- **MOD-14 · MUST** — Use UUIDs and ISO 8601 UTC timestamps. `[manual]`
- **MOD-15 · MUST** — Share the canonical user, hotel, department, location and asset IDs; never duplicate master data. `[manual]`
- **MOD-16 · MUST** — Define the allowed status transitions, units and version behaviour of each record. `[manual]`
- **MOD-17 · MUST** — Store money as integer minor units with an explicit currency. `[manual]`
- **MOD-31 · MUST** — Define the module's record types in `types.ts`. Extending `BaseRecord` from `src/core/module.ts` is optional; MOD-14 applies either way. `[manual]`

## API

- **MOD-18 · MUST** — Reach the database only through the module's `api.ts` contract and the shared authenticated client (`moduleRpc` in `src/core/module-rpc.ts`), never by direct table access from the browser. Support cancellation, an expired session and safe errors. Except: Password Vault keeps its own client (`vaultRpc` in `live-api.ts`) and calls the `workstel-vault` server function for secrets (`secret-api.ts`). `[manual]`
- **MOD-19 · MUST** — Return lists with bounded paging and allowlisted filters and sorts. `[manual]`
- **MOD-20 · MUST** — Validate requests and responses at runtime on the server; TypeScript types alone are not enough. `[manual]`
- **MOD-21 · MUST** — Use idempotency keys for critical writes and version checks for conflicting updates. `[manual]`
- **MOD-29 · MUST** — Offer a module's API as named Supabase functions, such as `sales_activities_list`, called as MOD-18 says. Do not add `/api/v1/...` addresses. `[manual]`
- **MOD-30 · MUST** — Answer with `{data, meta}` on success (`meta` when there is something to add, such as `nextCursor`) or `{error: 'CODE'}` on failure, with an English code such as `ACCESS_DENIED`. The calling module turns the code into a translated message. Except: the `workstel-vault` server function answers `{error: {code, reference}}`. `[manual]`

Why: [approved policies](../decisions/approved.md#module-api-and-record-types-follow-the-code--31-december-2026) D-04 to D-06.

## Events between modules

Event delivery does not exist yet; a manifest only declares events. These rules apply to whoever builds it.

- **MOD-22 · MUST** — Use `ModuleEvent` and `RecordReference`, validate payloads on the server, and publish through an outbox after the transaction commits. A breaking payload change gets a new event version. `[manual]`
- **MOD-23 · MUST** — Make consumers idempotent by event ID, with retry, dead-letter handling and correlation IDs. `[manual]`

## Availability

- **MOD-24 · MUST** — Leave `availability` at its default, `coming-soon`, until the module can be used; only `preview` and `available` open. Preview does not mean production ready. `[manual]`
- **MOD-25 · MUST** — Show a coming-soon module with a localized "Coming soon" label, disabled in dashboard cards, favorites and the module switcher. `[manual]`
- **MOD-26 · MUST** — Set `access: 'module-grants'` in the manifest of a module that is granted and switched per module. The server switch `workstel_private.installed_modules.enabled` and `module_allowed()` then deny every RPC of a disabled module and keep its data and grants. The shell reads this from the manifest, so `App.vue` needs no change. Except: Vault keeps its department flags and cannot be switched yet; the shell shows it only to staff who may read it or view its activity (`canUseVault`). `[auto: npm test, for canUseVault only]`
- **MOD-32 · MUST** — Use the three levels for what a module allows: read (Viewer) sees records, write (Staff) also records daily data, manage (Supervisor) also manages setup and archives. Do not add a level or a role of a module's own. `[manual]`
- **MOD-33 · MUST** — When not every department uses a module, name the departments that do in `workstel_private.installed_modules.department_codes` (department codes, in a migration). Leave it empty (`null`) when every department uses it. Users then offers the module only in those departments, and the server refuses to newly give it elsewhere; access that already exists stays. Another department that only needs to look gets Viewer in the department that uses the module. Password Vault is for every department. `[auto: module-departments.test.ts]`
- **MOD-27 · MUST** — Switch modules only from Settings → Modules or with `workstel_set_module_enabled(module_id, enabled)`, as a platform developer (granted with `infra/grant-platform-admin.sql`). Switching a module back on restores access without a deployment. Changes are audited as `platform.module.<id>.enable|disable`, and denied attempts as `platform.module.switch`. `[manual]`
- **MOD-28 · MUST** — Keep a generated prototype clearly marked as demo until its production requirements are met. `[manual]`
