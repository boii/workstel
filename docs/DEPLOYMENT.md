# Production deployment: Cloudflare Pages + self-hosted Supabase

Architecture approved 1 November 2026. Frontend starts on a pages.dev address. Supabase runs on the hotel's local server.
Staff sign in through Google (personal or Workspace accounts) or approved email/password accounts.
Email/password is implemented; a distinct username login needs a server-side directory and rate-limited lookup and is not implemented.

## Current readiness

Implemented in source: production/demo separation, Google PKCE and email/password adapters, server membership gate, metadata RPCs, database scope checks, transactionally recorded metadata audit, frontend production configuration gate and Pages response headers.
Commissioned with operator evidence: hotel Supabase instance, trusted HTTPS hostname, first administrator with four department grants, Pages deployment and successful email/password dashboard sign-in. Not commissioned: Google OAuth client, off-server audit archive, automated backup/restore, alerting or Vault secret encryption/reveal. Metadata write lifecycle on the actual server still requires the interactive verification script below.
The encrypted secret service now uses local backend AES-256-GCM with a mounted server keyring. See VAULT_OPERATIONS.md for current deployment evidence and recovery requirements. Metadata accepts only name, username, website and notes. Do not store passwords in notes.

## Network prerequisite

pages.dev serves the web bundle; browser requests go directly to Supabase on the hotel network.
Each staff browser must resolve and reach a trusted HTTPS Supabase hostname. A LAN address or self-signed certificate alone is insufficient for this deployment.
Google callback registration must use the approved API hostname; Auth redirects back to the exact pages.dev frontend origin.
External staff need an approved network access path to the hotel server. Do not expose PostgreSQL or Supabase Studio publicly.
Configure CORS for the exact frontend origin. It does not replace authentication/authorization.
Local-network access permissions and DNS/certificate behavior must be tested in the actual supported browsers.

## Hotel server

1. Obtain the production hostname and trusted certificate, OS/Docker details, storage capacity and backup destination.
2. Install a pinned official Supabase Docker release following https://supabase.com/docs/guides/self-hosting/docker. The CLI development stack is not a production deployment.
3. Generate unique database/JWT/admin secrets on the server; keep them out of this repository and VITE variables.
4. Merge infra/supabase.env.example with that release's upstream environment template. Configure reverse proxy HTTPS, SMTP and the Auth Google provider in the selected release's format.
5. Disable public email/password sign-up. Provision staff accounts through the admin API; assign access explicitly. Google identity creation does not grant workspace permissions.
6. Configure Google consent to permit the intended personal and Workspace accounts; a Workspace domain hint is not an authorization policy.
7. Apply reviewed SQL migrations to a backup-protected staging database first, then production with an authorized operator. Do not run the schema creation migration twice; use the server's migration history.
8. Provision the hotel, departments and staff_access rows using a restricted operator connection; there is no client endpoint to grant oneself access.
9. Configure gateway/Auth logs to record failed authentication requests without request bodies, passwords, bearer tokens or cookies.
10. Test backup/restore, TLS renewal and restart behavior before enabling staff.

## Frontend build

Set only public values in the Cloudflare Pages build environment:

- VITE_ENABLE_DEMO=false
- VITE_SUPABASE_URL=https://YOUR_TRUSTED_SUPABASE_HOST
- VITE_SUPABASE_ANON_KEY=the public anon/publishable key

Never use a service-role/secret key. The build gate rejects known secret key formats.
Build command: npm run build:production. Output directory: dist. Node.js: 24.
Builds use only bundled fonts/icons; no external font service is needed.
The production build generates a CSP allowing API connections to the configured Supabase origin only.
Configure the exact live pages.dev URL as SITE_URL and allowed redirect. Do not authorize arbitrary preview subdomains for production OAuth.
Do not configure a 404.html: Cloudflare Pages' normal SPA handling serves application routes.

## Sessions

Access/refresh tokens are held in memory, not localStorage/sessionStorage. Only a short-lived OAuth PKCE verifier is stored in sessionStorage for the redirect and removed after exchange.
Reloading the page requires another sign-in. This is an intentional initial session policy, not a guarantee of server-side revocation.
Sign-out clears local state and requests local Supabase session revocation. Server token lifetime and incident revocation procedures must be configured and tested.
Workspace access requires enabled staff_access assignments in the database; successful Google login alone never grants access.

## Metadata database boundary

Browser roles cannot directly select/write hotels, departments, vault_accounts or private audit/membership tables.
Only the explicit authenticated RPCs are exposed. Every RPC checks actor-scoped permissions; account updates check both original and destination department.
The private permission helper uses a fixed empty search_path and explicit schema names.
Metadata writes and their audit event commit together; audit insertion failure rolls back the write.
Denied authorization attempts reaching the RPC are logged without secret content. Requests rejected by the gateway require gateway/Auth audit collection.
Audit update/delete/truncate triggers protect normal SQL usage. Database superusers can change schema/triggers; off-server restricted archives are required before claiming tamper resistance against server administrators.

## Production acceptance

- Run npm run check.
- Run the migration and policy tests against the actual pinned Supabase/PostgreSQL deployment.
- Test Google personal, Google Workspace, email/password, unassigned staff, disabled membership and expired sessions.
- Verify denied hotel/department access, concurrency conflicts and simulated audit failure.
- Test desktop and 390px mobile against the real HTTPS endpoint; verify no demo bypass.
- Verify backup restore to a separate environment, storage recovery, restart recovery and audit retention.
- Commission a separate key-management system and secret-write/reveal audit path before using real Vault passwords.

## Production implementation update

The first migration now implements staff membership, metadata RPC scope checks, transactional metadata audit, membership-change audit and a scoped audit-read RPC. Audit reads are logged. Policies are tested using embedded PostgreSQL (PGlite); repeat integration tests on the actual pinned self-hosted Supabase stack before release.
The production frontend uses authenticated metadata RPCs and bounded pagination, not the in-memory preview store. Password writes and reveals are still deliberately unavailable. Provision named operator database accounts for administrative membership changes so the database-role audit field identifies the operator.

## Deployment addresses — 1 November 2026

Backend candidate confirmed by user: https://workstel.gabot.my.id. The root redirects to Cloudflare Access; /auth/v1/health and /rest/v1/ return 401 without API credentials. This proves HTTPS reachability, not authenticated API correctness or CORS readiness.
Preferred frontend: https://workstel.pages.dev, subject to Cloudflare project-name reservation. A missing DNS record is not proof that the project name is available.
For the current self-hosted Auth configuration, API_EXTERNAL_URL includes /auth/v1; the Google callback remains https://workstel.gabot.my.id/auth/v1/callback. Confirm the mounted Compose/Auth configuration before changing existing server settings.
Cloudflare API/CLI access must be reauthenticated before project reservation or deployment. Never place Cloudflare service tokens in the frontend to pass an Access policy. Keep Studio/admin protection intact while validating staff API routes.

## Cloudflare Pages project reserved

The Cloudflare Pages project workstel was successfully created on 1 November 2026 with production branch main. The assigned production address is https://workstel.pages.dev/ after its first deployment.
Project creation used Direct Upload (Wrangler); no GitHub integration or deployment has been configured yet. Creating a Direct Upload project does not automatically connect it to GitHub.
No application deployment was performed at this step. Configure the frontend public anon/publishable key and validate authenticated Supabase/CORS/OAuth before the first release. The local .env.production.local file is git-ignored.

## Backend connectivity check — 1 November 2026

The configured public key passed local client-key validation without being printed. Auth health and settings responded HTTP 200; REST preflight allowed the pages.dev origin and apikey/authorization/content-type headers.
The server currently reports Google disabled, email enabled and public signup enabled. The workstel_session RPC returned PGRST202 (missing from the schema cache), so the Workstel migration has not been verified as installed. No frontend deployment was performed while these prerequisites remained unresolved.
Use npm run check:connectivity to repeat the non-secret diagnostics. infra/apply-first-migration.sh checks for existing Workstel tables, makes a restricted local database backup and validates its archive listing before applying the transaction and notifying PostgREST. It does not replace off-server backups or a restore drill.
infra/check-auth-config.sh outputs only allowlisted non-secret settings; do not print or share complete container environments.

## Auth commissioning overlay

The server reported API_EXTERNAL_URL correctly ending in /auth/v1, but SITE_URL still pointed to the backend, no redirect allowlist, public signup enabled and Google not configured. Use infra/docker-compose.workstel-auth.yml as a third Compose file alongside the existing base/local files to set the pages.dev redirect and disable signup. Recreate only the auth service without pulling new images or dependencies. Keep the third file in every subsequent Compose operation so updates do not revert this policy.
An anonymous call to workstel_session now returns 42501 (permission denied), replacing the prior missing-function result. This indicates the RPC is installed and blocked to anonymous callers; it does not prove staff provisioning or authenticated runtime behavior.
Google remains disabled until its client credentials are configured server-side. Do not publish them in the frontend or chat.

## First metadata administrator

Use infra/bootstrap_admin.py on the hotel server, with the explicit approved email passed as --email. Password entry is interactive and hidden; never put a password in command arguments or chat.
The script uses the local Auth admin endpoint and reads the server-only service key from the server .env without printing it. Existing accounts keep their password and confirmation state.
For a new hotel it asks for the hotel name; for multiple hotels it requires an explicit --hotel-id. The selected administrator receives read/write/archive/audit capabilities for departments within that hotel, with grants and a bootstrap event recorded in the database.
An Auth account may be created before a later database transaction fails; rerun after correcting the database issue. It will reuse the account, not delete it or reset its password. This operation does not enable real secret storage/reveal.
Local script tests: python -m unittest discover -s infra -p 'test_*.py'.

## First Pages deployment — 1 November 2026

The operator reported successful provisioning of the first metadata administrator for The Alana Hotel & Convention Center Solo, with four department grants. The operator ran the provisioning script from /opt/hotel-portal; the running Supabase Compose project remains /opt/workstel as confirmed by its container labels.

Local npm run check and npm run build:production passed. Connectivity checks confirmed Auth health 200, email enabled, public signup disabled, Google disabled, permitted browser CORS, and anonymous RPC denial (42501).

Wrangler deployed the current working tree through Direct Upload to https://workstel.pages.dev/ (deployment https://99ffa03f.workstel.pages.dev/). The production URL returned HTTP 200 with the expected Workstel HTML and backend-scoped Content-Security-Policy. This deployment was not a GitHub commit or push. Authenticated browser sign-in and actual-server metadata/audit acceptance remain to be performed by the operator. Real secret storage and reveal remain disabled.

## Private Vault release — implementation pending server commissioning

The operator selected private-by-default accounts with explicit sharing. Privacy migration 202611010003 backfills each existing record's owner from created_by, starts with no shares, and restricts writes/sharing to the owner plus existing staff capabilities. Recipients receive read-only access and must remain enabled at the same hotel. Administrative department permissions do not grant access to another user's metadata. This is server-enforced application privacy, not end-to-end encryption against database/server operators.

The frontend enables live Vault only when workstel_session advertises meta.vaultPolicy=private-v1. Older servers leave the card temporarily unavailable. Apply the migration before publishing this frontend to avoid unnecessary downtime.

infra/apply-private-migration.sh validates prerequisites, makes a restricted local custom-format database backup and checks its archive listing, then applies migrations 202611010002 and 202611010003 in a single transaction. The helper skips an already recorded privacy release; it does not remove volumes, reset passwords or delete account/audit records. Archive inspection is not a restore drill.

infra/verify_production.py prompts locally for the operator password without displaying it and reads only the public key from the server .env. It tests login, private policy readiness, explicit membership, anonymous/direct-table denial, unknown hotel/department denial, fictional metadata CRUD, optimistic concurrency, archive/restore and durable audit. It leaves a clearly named fictional record archived as evidence and signs out its test session. Interrupted tests may leave the fictional record active; review and archive it, never delete unrelated records. It does not certify real secret storage, sharing between real staff accounts, browser connectivity, Google login or backup recovery.

The frontend hides Google sign-in when disabled, hides sample notifications, provides an access summary and scoped server audit reader, limits form departments to writable assignments, validates server records, cancels obsolete list requests and clears workspace navigation when the session ends.

## Local validation of the private release

npm run check passed with the private ownership/sharing database tests and response parser tests. The production configuration gate and Pages header preparation passed. Seven Python helper tests passed; the release shell scripts passed bash syntax validation.

The production build login was inspected at desktop and 390 x 844. Mobile document width and scroll width were both 390px. With Google disabled on the actual backend, the Google action was absent. A single fictional invalid login was rejected with a safe message and the password field cleared. The full private Vault/sharing/audit UI on the actual hotel backend remains unverified until the migrations are installed and the operator signs in again.

Server update package: .local-release/workstel-private-vault-20261101.tar.gz (ignored local artifact), with a companion SHA256 file. It contains only reviewed migration scripts, the interactive verifier and release instructions. No frontend, environment file or credentials are included. The new frontend has not been deployed pending the server update.

## Operator-confirmed private release

The operator ran verify_production.py on the actual hotel server and reported all 16 checks passed, including private-v1 readiness, login, membership, anonymous/direct-table denial, unknown hotel/department denial, metadata lifecycle, optimistic conflicts and durable mutation audit. Its fictional account remains archived and its test session was signed out.

The private frontend was published to https://workstel.pages.dev/ (deployment https://9e9be46e.workstel.pages.dev/) and returned HTTP 200 with noindex/nofollow/noarchive. The operator confirmed Vault opens and Audit log is visible after sign-in. This confirms the page/actions are present; it does not substitute for testing every dialog with multiple real staff accounts.

The encrypted service uses backend/vault Web Crypto AES-256-GCM and the service-only SQL boundary (202611010004 plus 202611010005). OpenBao has been replaced by a versioned, root-protected keyring mounted as a Docker secret. Recent authentication, rate/version checks, idempotency and durable fail-closed reveal auditing are preserved. See VAULT_OPERATIONS.md for installation, actual commissioning evidence and remaining recovery acceptance.

The operator explicitly deferred off-VM backup implementation. Track it as an operational limitation, retain local migration backups and preserve recovery shares separately. Do not claim off-server recovery or high availability is verified.

Latest private frontend deployment: https://b6f87319.workstel.pages.dev/; production URL https://workstel.pages.dev returned HTTP 200 and the expected current asset. The password UI remains availability-gated by authenticated backend status; local AES-GCM HTTPS commissioning is recorded in VAULT_OPERATIONS.md. Local production dependency audit reported zero vulnerabilities. The current local-encryption release contains server source, SQL migrations and installation/commissioning helpers; no credentials, keyring or frontend environment are included.

## URL routing release — 2 November 2026

Vue Router navigation and Vault account deep links were deployed to
https://62829a97.workstel.pages.dev/ (production https://workstel.pages.dev/).
The production root, /vault, /settings, a fictional UUID account path and an
unknown path returned HTTP 200 with the matching current application asset.
Unknown-page content is handled by the client router; HTTP 200 is the SPA fallback.

npm run format and npm run check passed, including 50 tests plus the module
generator test. Production configuration and Pages header preparation passed.
Local demo browser checks verified direct module entry, detail URL, refresh with
preview re-entry, Back/Forward, desktop drawer and 390px mobile layout. No real
accounts or secrets were used. Authenticated production refresh/deep-link
acceptance remains for the operator. See ROUTING.md for module integration,
OAuth callback limitations and the bounded metadata restoration scan.

## Interaction release — 3 November 2026

Commit 3909eaa was pushed to GitHub main and deployed through Direct Upload to
https://519753bb.workstel.pages.dev/ (production https://workstel.pages.dev/).
The release adds persisted module favorites, debounced Vault search with
AbortController cancellation, shell and Vault keyboard shortcuts, department
marks in the account list and skip-link/dialog/list accessibility semantics. It
contains no database, schema, RPC, storage or authorization change.

npm run format and npm run check passed, including 55 tests plus the module
generator test, manifest/locale checks, TypeScript and the production build.
Production configuration and Pages header preparation passed. The root, /vault,
/settings and an unknown path returned HTTP 200 with the current asset, and the
deployed asset hashes matched the local dist build.

A production browser check at https://workstel.pages.dev/ ran at 1440 x 900 and
390 x 844. Both widths rendered the real sign-in screen with no demo action and
no horizontal overflow (document width equalled innerWidth). The shortcuts
remained inert without a session, localStorage held only the locale preference,
the sole external request was the anonymous Auth settings probe, and its 401 was
the only console error.

Unavailable check: the debounced search, filter chips and new-account shortcut
need an authenticated Supabase session. They were verified by unit test and
source assertions, not against the production backend. No real staff account,
password reveal, sharing mutation or secret storage was exercised.

## Module audit isolation — 3 November 2026

Apply `supabase/migrations/202611030001_module_audit_isolation.sql` through the existing reviewed database migration process after the existing migrations, before deploying the updated frontend. The previous privacy installer does not apply this migration. Back up the existing database first. This additive migration changes the Vault audit RPC, records its version and reloads the API schema; it does not delete or rewrite audit history. Verify that scoped readers receive only `vault.*`, unauthorized scopes remain denied, and new reader attempts are recorded as `vault.audit.read`. Platform events remain stored but are not available through Vault. Source and embedded PostgreSQL tests do not establish production deployment or acceptance.

## Operational modules release — 4 November 2026

Vehicle Checklist and Bin Card add module-specific capabilities in `workstel_private.module_access` (separate from Vault and `staff_access` flags), their own tables and scoped RPCs, and `public.workstel_module_access()`, which reports installed modules and the caller's grants. Migrations: `202611040001_module_access.sql`, `202611040002_vehicle_checklist.sql`, `202611040003_bin_card.sql`.

Install on the hotel server with `bash infra/apply-operations-modules.sh /path/to/supabase/migrations`. The helper requires the base schema and migration ledger, makes a restricted local custom-format backup and checks its archive listing, applies only migrations not yet recorded, and exits without changes if all three are present. It does not modify Vault data or audit history. Then grant access per staff member and department with `infra/grant-module-access.sql`; no grants exist after installation.

The frontend is safe to deploy before the migration: when `workstel_module_access` is missing or returns no grant, both dashboard cards show Temporarily unavailable and direct URLs show the same message. Embedded PostgreSQL tests cover scope, validation, balances, idempotency, append-only records and audit namespaces; they do not establish acceptance on the actual pinned Supabase stack. Event delivery for `vehicle.inspected.v1` and `bin-card.stock-low.v1` is not implemented.

Migration `202611040004_accounting_department.sql` adds `accounting` to the canonical department codes and creates an Accounting department for every existing hotel. It creates no staff membership or module grant. The frontend Vault recognises the code; Vault flags remain off unless an operator sets them. `infra/apply-operations-modules.sh` now applies all four operational migrations and skips any already recorded.

Migration `202611040005_hr_admin_departments.sql` adds `human-resource` (Human Resource) and `admin-general` (Admin and General) for every existing hotel, again without memberships or grants. The Vault frontend recognises both codes, and the operations installer applies the migration after `202611040004`.

Migration `202611040006_module_switch.sql` adds the module switch (`installed_modules.enabled`, enforced in `module_allowed()`), the `platform_admins` developer role and the audited `workstel_list_modules()` / `workstel_set_module_enabled()` RPCs. Existing modules stay enabled. No developer exists until an operator runs `infra/grant-platform-admin.sql`. The frontend tolerates servers without this migration: the Modules panel stays hidden because `platformAdmin` is absent.

## User management release — 4 November 2026

Migration `202611040007_user_admin.sql` adds developer-only, audited RPCs to list users and set department membership with Vault flags, Vehicle Checklist and Bin Card levels and the developer role (a developer cannot remove their own role), plus a `must_change_password` flag reported by `workstel_module_access()`. Service-role-only helpers record audit events and set the flag.

The `workstel-users` edge function (`backend/users`) creates accounts, resets passwords, blocks and unblocks sign-in through the GoTrue admin API, and changes the caller's own password. Each of these needs a sign-in within the last 10 minutes (SEC-23). Developer status is checked with the caller's own token. Temporary passwords are generated on the server, returned once with `no-store`, and never logged or stored; the user must replace them at the next sign-in. Developers cannot reset, block or change their own account through admin actions. Install it by copying `backend/users/handler.ts` and `index.ts` to `/opt/workstel/volumes/functions/workstel-users/`; it uses the existing function environment (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `WORKSTEL_FRONTEND_ORIGIN`).

SMTP on the hotel stack still uses the template sender, so invitation and recovery emails are not used. Blocking ends sign-in and token refresh; an already issued access token remains valid until it expires.

## Vault ownership release — 4 November 2026

Migration `202611040008_vault_ownership.sql` adds `vault_accounts.secret_owner_id` (backfilled from `owner_id`, set on insert and immutable), department shares, owner transfers and developer offboarding RPCs, and replaces `account_allowed_for` and `vault_secret_prepare` so reads include department shares and the encryption context uses `secret_owner_id`. The `workstel-vault` edge function is unchanged; existing ciphertext stays valid because `secret_owner_id` equals the previous owner for every row. Apply it with `infra/apply-operations-modules.sh`.

## Documents & SOPs release — 4 November 2026

Migration `202611040009_documents.sql` adds `documents` to the module and grant allowlists, a `documents_links` table (https links only, no files), the scoped `documents_list` / `documents_save` RPCs, and registers the module as installed and enabled. No grants exist until a developer assigns levels on the Users page. Apply it with `infra/apply-operations-modules.sh`.

## Sales CRM release — 4 November 2026

Migration `202611040010_sales_crm.sql` adds `sales-crm` to the module and grant allowlists, the `sales_accounts`, `sales_deals` and append-only `sales_activities` tables, the scoped `sales_summary`, `sales_accounts_list`, `sales_account_save`, `sales_deals_list`, `sales_deal_save`, `sales_activities_list` and `sales_activity_log` RPCs, and registers the module as installed and enabled. Read lists and opens records, write adds and edits accounts and deals and logs activities, and manage also archives and restores accounts. No grants exist until a developer assigns levels on the Users page. Apply it with `infra/apply-operations-modules.sh`.

## Housekeeping release — 4 November 2026

Migration `202611040011_housekeeping.sql` adds the `housekeeping` department to every hotel, adds `housekeeping` to the module and grant allowlists, creates `housekeeping_rooms`, `housekeeping_tasks` and append-only `housekeeping_inspections`, the scoped room, task, inspection, history and summary RPCs, and registers the module as installed and enabled. Task times use the database clock. No memberships or grants are created; a developer adds Housekeeping memberships and levels on the Users page, and a supervisor imports the room list. Apply it with `infra/apply-operations-modules.sh`.

## Housekeeping timer release — 4 November 2026

Migration `202611040012_housekeeping_timer.sql` narrows Housekeeping to timing each room cleaning. It drops room status, inspections, declined service and task notes, keeps the task types check-out (`departure`), make-up room and other, and replaces the task RPCs with `housekeeping_task_start(hotel, room, type)` and `housekeeping_task_update(hotel, task, action)`. It stops without changes if inspections or the removed task types hold data. Apply it with `infra/apply-operations-modules.sh`.

## Room Turnaround release — 4 November 2026

Migration `202611040013_room_turnaround.sql` renames the Housekeeping timer module to **Room Turnaround** (Indonesian: Waktu Siap Kamar): module ID `room-turnaround`, route `/room-turnaround`, tables `room_turnaround_rooms` and `room_turnaround_tasks`, RPCs `room_turnaround_*` and audit actions `room-turnaround.*`. Existing grants and the module switch move to the new ID. The Housekeeping department keeps its name and code, and earlier `housekeeping.*` audit events stay as recorded. Apply it with `infra/apply-operations-modules.sh`, then deploy the frontend right away, because the old frontend calls the removed `housekeeping_*` RPCs.

## Command palette and adaptive tables release — 5 November 2026

Commit 4875a43 (frontend only; no migration) adds the command palette, adaptive stacked tables for the Bin Card ledger and Room Turnaround attendants, and optimistic Documents archive/restore with Undo. See DESIGN_REFERENCE.md.

The GitHub Actions run for this push (42027486289) did not start: GitHub reported the account as locked due to a billing issue. The previous run (41911176044, commit 9b2c638) failed for the same reason. CI therefore did not run `npm run check` or deploy. `npm run check` passed locally before the commit. `npm run build:production` passed locally, including the production configuration gate. The bundle was then published through Wrangler Direct Upload to https://c7b2cf07.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed, and the production entry asset matched the local build.

Operator acceptance after sign-in, not yet performed:

1. Press Ctrl/⌘ + K on the dashboard and inside a module. Search a module and press Enter. Switch the language from the palette.
2. On a phone, tap the header search icon. The palette opens fullscreen and Cancel closes it.
3. In Documents, with a manage grant, archive a test document. The row disappears and Undo appears. Select Undo, then archive and restore it once more. No version-conflict message should appear. Confirm both actions appear in the module audit.
4. On a phone, open a Bin Card ledger and the Room Turnaround summary. Rows show as labelled cards without sideways scrolling.

Once the GitHub billing issue is resolved, re-run the Quality workflow on main so CI records the check and deployment.

## Mobile density release — 5 November 2026

Commit 64fb3ea (frontend only; no migration) adds compact mobile filters, the collapsing mobile header and the floating primary action, and fixes command palette search focus. See DESIGN_REFERENCE.md.

GitHub Actions remained blocked by the account billing lock. `npm run check` and `npm run build:production` passed locally. The bundle was published through Wrangler Direct Upload to https://92a1da7e.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed, and the production entry asset matched the local build.

Operator acceptance on a phone after sign-in, not yet performed: the Filters button and badge in Documents, Bin Card, Vehicle Checklist, Sales CRM and Room Turnaround; the header navigation row hides on scroll down and returns on scroll up; the floating create button opens its form and does not cover the last record.

## Undo, skeleton and empty state release — 5 November 2026

Commit e115ca3 (frontend only; no migration) extends optimistic archive/restore with Undo to Vehicle Checklist and Bin Card, adds Undo after a confirmed Sales CRM account archive, and adds content-shaped skeletons and actionable empty states. Undo relies on the archive/restore RPCs raising the record version by one. This was confirmed in the `vehicle_save`, `bin_card_item_save` and `sales_account_save` migrations.

GitHub Actions remained blocked by the account billing lock. `npm run check` and `npm run build:production` passed locally. The bundle was published through Wrangler Direct Upload to https://95ee52f3.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed, and the production assets matched the local build.

Operator acceptance after sign-in, not yet performed: archive a test vehicle and a zero-balance Bin Card item, then select Undo for each. Confirm that archiving an item with stock is refused and the row stays. Archive a Sales CRM test account, confirm, then select Undo. No version-conflict message should appear, and every action should appear in the module audit.

## Production inspection fixes — 5 November 2026

The operator signed in, and production build e115ca3 was then inspected in the in-app browser at desktop and 390px widths. No data was changed. Palette, compact filters, floating actions, skeletons and the unfiltered empty state worked. Two display bugs were found:

- An empty Filters button appeared in Room Turnaround because the hotel has one floor and one department.
- Counts read "1 items" and showed "0" while loading.

Commit dd8d7e9 fixes both. It was published through Wrangler Direct Upload to https://f9cf0415.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset matched the local build. In the signed-in session, the following were confirmed:

- Room Turnaround shows "Loading records", then "1 room", with no Filters button.
- Vehicle Checklist, Bin Card and Sales CRM show "1 vehicle", "1 item" and "1 deal" and keep their Filters button.

Observed but not addressed: RPCs to the hotel Supabase host took 0.9–4.3 s each for single-row results (slowest: `room_turnaround_rooms_list` 4.3 s, `bin_card_list_items` 3.6 s). The host sends no `Timing-Allow-Origin`, so the browser cannot split network and server time. Investigate on the server. Undo against production data has not been exercised.

## Room floor grouping release — 5 November 2026

Commit 7828c3b (frontend only) lists Room Turnaround rooms without a floor last, under "No floor" ("Tanpa lantai"), after numbered floors in natural order. It was published through Wrangler Direct Upload to https://a1fa3066.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed. In the signed-in production session the groups read Floor 1, Floor 2, Floor 3, Floor 10, No floor.

The production hotel now also holds UI dummy records. They were created on 5 November 2026 through the app's own RPCs, so permissions were checked and every action was audited, as a development fixture: vehicles, Bin Card items, 56 documents, Sales CRM accounts and deals, and Housekeeping rooms and tasks. Undo was confirmed there against the real server: a dummy vehicle was archived, restored by Undo, and the version advanced with no conflict. A Bin Card archive with stock remaining was refused and the row returned. Remove these records before go-live.

## Compact forms release — 5 November 2026

Commit 0afce03 (frontend only) tightens form spacing, adds phone bottom sheets for short forms and switches to icon-button secondary row actions in narrow lists. See DESIGN_REFERENCE.md. It was published through Wrangler Direct Upload to https://59a9df77.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed. In the signed-in production session, the following were confirmed:

- On desktop, Add deal is 749px on an 846px viewport and does not scroll.
- At 390px, a Bin Card row is 127px with four rows on the first screen, and the ledger button keeps the accessible name "Bin card — Bath towel".
- Record stock movement opens as a 594px bottom sheet anchored to the bottom.

Forms were only opened and closed; no data was changed.

## Design tokens release — 5 November 2026

Commit d3cbc35 adds shared status, neutral and type tokens (see DESIGN_REFERENCE.md). Commit e6238c1 adds Vuetify field labels, found still at 12px and 16px during the production check. Both are frontend only. They were published through Wrangler Direct Upload; the latest deployment is https://07cf0470.workstel.pages.dev/ (production https://workstel.pages.dev/). GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed. In the signed-in production session, Sales CRM text used only 11, 13, 15, 20 and 23 px, and the negotiation stage rendered with the info token (#e3f4fa background, #005a75 text).

## Row action and navigation corrections — 5 November 2026

Commit 28a9bde (frontend only) switches per-row actions to the outlined style, shows "No value yet" for a deal value of 0, and hides My tasks in production. It was published through Wrangler Direct Upload to https://298be571.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed. In the signed-in production session, the following were confirmed:

- The header navigation shows only Dashboard and Favorites.
- The dummy deal "Weekend packages" reads "No value yet · Other · Sales & Marketing".
- Log activity renders as an outlined button.

## Compact forms second pass release — 5 November 2026

Commit 4a99439 (frontend only) keeps paired fields side by side on phones and folds optional fields behind "Add …" links. It was published through Wrangler Direct Upload to https://db8aa25f.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed. In the signed-in production session at 390px, Add deal showed Stage beside Segment and Arrival beside Departure, with notes folded behind "Add notes". The form was only opened and closed.

## Startup request parallelisation — 5 November 2026

Investigation of the slow Supabase reports came first. DNS, TLS and connection to `workstel.gabot.my.id` (Cloudflare edge, CGK) took about 60 ms. Unauthenticated auth and REST responses took 80–110 ms, and the CORS preflight is cached for 3600 s. Authenticated RPCs measured in the signed-in browser took 60–200 ms. The 0.9–4.3 s timings recorded earlier the same day did not reproduce, so the server slowness is intermittent. Likely causes are cold connections after idle time or load on the hotel host; confirming them needs server-side monitoring.

The frontend ran six startup requests one after another: `/api/session`, `/auth/v1/user`, `workstel_session`, `workstel_module_access`, `/auth/v1/settings`, then the module list. Commit df9f0c5 runs the user check and both access RPCs together, and loads the sign-in settings alongside the session restore. Signed-in users no longer wait for those settings. It was published through Wrangler Direct Upload to https://c53607fb.workstel.pages.dev/ (production https://workstel.pages.dev/). `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed.

Measured on the signed-in Room Turnaround reload, with the network chain running from the first auth request to the room list:

|                       | Network chain      | Rooms data ready after navigation |
| --------------------- | ------------------ | --------------------------------- |
| Before                | 715 ms             | 1483 ms                           |
| After (three reloads) | 467 / 289 / 288 ms | 1120 / 715 / 690 ms               |

The sign-in page path (no session) was not exercised, so as not to sign the operator out.

## Platform audit reader — 5 November 2026

Commit b5447e1 adds the platform-owned audit reader `workstel_admin_list_audit(p_limit)` (migration `202611050001_platform_audit.sql`) and the developer-only Audit log page at `/admin/audit`, which no longer calls the Vault audit RPC. See MODULE_STANDARD.md, Module isolation.

The migration was applied on 192.168.2.12 over SSH. Before it was applied, the server had every migration through `202611040013` and one platform developer. The restricted local backup `/opt/workstel/backups/pre-platform-audit-20261105T164242Z.dump` was created and its archive listing checked first. This is not an off-server backup or a restore drill. The migration ran in one transaction, recorded its version and reloaded the PostgREST schema.

Verification ran in database transactions that were rolled back, so no `platform.audit.read` events were written:

- `anon` cannot execute the function, and `authenticated` can.
- A non-developer receives `ACCESS_DENIED`.
- The platform developer received 30 events, all `platform.*`, with no Vault or other module events.

Commit ad2444e was fast-forwarded onto `main` and pushed. It was published through Wrangler Direct Upload to https://294a2b09.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset matched the local build. In the signed-in production session at desktop width, `/admin/audit` loaded 29 events through the REST API, all `platform.*`. That read is recorded as `platform.audit.read`. The production page was not checked at phone width; the 390px layout was checked in demo mode before release.

## Editable staff profile — 6 November 2026

Migration `202611050002_user_profiles.sql` adds `workstel_private.user_profiles` and two self-service RPCs, `workstel_profile_get()` and `workstel_profile_save(p_input)`. Each user reads and writes only their own row; there is no cross-user read. The server validates the fields: display name and job title up to 80 characters, extension up to 20 characters of digits, spaces and `+ ( ) # -`, locale `en` or `id`, and no control characters. Saves are partial, and an empty string clears a field. Changes to the name, job title or extension are audited as `platform.profile.update`, without their values. Language changes are a preference and are not audited.

The frontend edits the profile from Settings → Profile (a bottom sheet on phones). It shows the display name and initials in the account menu, and applies the saved language at sign-in. Servers without the migration hide the Edit button and keep the email display. Demo mode keeps the profile in memory.

Commit b0e0647. The migration was applied on 192.168.2.12 over SSH after the restricted local backup `/opt/workstel/backups/pre-user-profiles-20261105T170629Z.dump` was created and its archive listing checked. This is not an off-server backup or a restore drill. Verification ran in a transaction that was rolled back, so no profile row or audit event remains:

- `anon` cannot execute either RPC, and `authenticated` cannot read the table directly.
- A request without a user receives `ACCESS_DENIED`.
- The developer account received an empty profile. An invalid extension returned `INVALID_INPUT`, and a name save returned the name and wrote one `platform.profile.update` event.

The frontend was published through Wrangler Direct Upload to https://a1b47ccc.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset matched the local build. Format check, lint and every other test passed. The Room Turnaround test "history per day and per room, and the daily summary" failed because it ran just after midnight Asia/Jakarta. It depends on the time of day, this release does not touch it, and a fix is in progress separately. Lint was run without `.claude/**`, because a parallel session's worktree in `.claude/worktrees/` made ESLint find two TypeScript roots. In the signed-in production session, Settings showed Edit profile, so `workstel_profile_get` answered through the REST API. No profile was saved in production.

## Hide inaccessible modules — 6 November 2026

Commit 17f76d2 (frontend only) lists only released modules the user can open on the dashboard, Favorites, the module switcher and the command palette. Released modules without a grant, switched off or (for Vault) without the private policy are no longer shown as "Temporarily unavailable". Coming-soon modules stay listed as disabled, as MODULE_STANDARD.md requires. A user with no module access sees "No modules available" ("Belum ada modul tersedia"). This changes only what the frontend lists; the server still enforces module access.

Commit 17f76d2 was fast-forwarded onto `main` and pushed. It was published through Wrangler Direct Upload to https://383ace38.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. Format check, lint (run without `.claude/**`), every test and `npm run build:production` passed, and `scripts/verify-pages-deployment.mjs` confirmed the production assets matched the local build. In demo mode, switching Vehicle Checklist off removed it from the dashboard and the module switcher. The signed-in production session was not checked.

## Centralized style tokens — 6 November 2026

Commit 30fbb68 (frontend only) replaces literal font weights, spacing, radii, shadows and the primary colour with `:root` tokens (see DESIGN_REFERENCE.md). It does not intend any visual change. PR boii/workstel#21 was fast-forwarded onto `main` and pushed. It was published through Wrangler Direct Upload to https://19f8faca.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed. The production entry stylesheet matched the local build and contains the new tokens. Demo mode was checked at desktop width and 390px before release. The signed-in production session was not checked.

## Centralized style tokens, second pass — 6 November 2026

Commit 7883155 (frontend only) moves the remaining colours, line heights, letter spacing, heights, icon sizes, stacking and dialog widths onto shared tokens (see DESIGN_REFERENCE.md). The user approved small colour and letter-spacing changes. It was fast-forwarded onto `main` and pushed. It was published through Wrangler Direct Upload to https://c456d05a.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed. The production entry stylesheet matched the local build and contains the new tokens. Demo mode was checked at desktop width and 390px before release. The signed-in production session was not checked.

## Module layout consistency release — 6 November 2026

Commit 159bbe3 (frontend only) applies one placement rule across modules (see DESIGN_REFERENCE.md):

- Secondary heading actions use the text variant and the primary action floats on phones, including in Vault.
- Sales CRM shows the deal stage in a status column.
- Bin Card's Low stock filter is a Stock select inside the filter group.

It was fast-forwarded onto `main` and pushed. It was published through Wrangler Direct Upload to https://d57a0395.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset matched the local build.

In the signed-in production session at desktop width, every module's heading actions aligned at the same height, and Vault, Sales CRM and Room Turnaround secondary actions used the text variant. The Sales CRM stage rendered in the status column, and the Bin Card toolbar showed three 180px filters. At 390px, Vault and Sales CRM showed the floating add action, secondary actions kept their natural width, the Vault title used the shared 23px size, and nothing overflowed. Nothing was saved in production.

## Style guard and shared list rows release — 6 November 2026

Commit 5b04f19 (frontend and tooling only) adds `npm run styles:check` to the build. It also moves Bin Card, Vehicle Checklist, Documents and Sales CRM rows onto the shared `ListRow` (see DESIGN_REFERENCE.md). It was fast-forwarded onto `main` and pushed, then published through Wrangler Direct Upload to https://185de284.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` (including the style check) and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset matched the local build.

In the signed-in production session:

- **Desktop:** all four modules rendered shared rows with 10/12/10/16px padding and a leading icon (16 bin items, 6 vehicles, 50 documents, 8 deals). Each row had a status column, except Documents.
- **390px:** every row used 12/8/10/14px padding, with actions below the identity and 8px from the right edge. No page overflowed horizontally.

Nothing was saved in production.

## Tonal row actions release — 6 November 2026

Commit cae075c (frontend only) switches the row primary actions (Record, Inspect, Open, Log activity, View account) from outlined to the shared tonal `.row-primary-action` style, and adds record-named `aria-label`s to Record and Inspect. It was fast-forwarded onto `main` and pushed, then published through Wrangler Direct Upload to https://fe03f092.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-D-pY-J06.js`) matched the local build.

In the signed-in production session, every row primary action in Bin Card (16), Vehicle Checklist (6), Documents (50) and Sales CRM (8) rendered with #006f8f text, no border and a 12% primary tint, and carried an `aria-label`. Nothing was saved in production.

## Negotiation chip release — 6 November 2026

Commit 2390d05 (frontend only) removes the 1px outline from the Sales CRM Negotiation stage chip, so it matches every other status chip. It was fast-forwarded onto `main` and pushed, then published through Wrangler Direct Upload to https://d028fd60.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry stylesheet matched the local build. In the signed-in production session, the Lead, Proposal and Negotiation chips in the deal list rendered with no border or inset shadow. Nothing was saved in production.

## Vault account details popup release — 6 November 2026

Commit f1f6af9 (frontend only) opens Vault account details as a centered popup instead of a right-hand drawer, and removes the drawer option from `VaultDialog`. It was fast-forwarded onto `main` and pushed, then published through Wrangler Direct Upload to https://ed3b69b2.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-B-fy91kI.js`) matched the local build. In the signed-in production session, Account details opened as a 560px centered popup at `/vault/accounts/<id>`, and browser Back closed it and returned to `/vault`. No password was revealed and nothing was saved in production.

## Mobile bottom sheets release — 6 November 2026

Commit 258f813 (frontend only) opens short dialogs as bottom sheets on phones (see DESIGN_REFERENCE.md, "Mobile bottom sheets"), with the sheet layout shared by `ModuleDialog` and `VaultDialog` through `src/shared/dialog-sheet.css`. It was fast-forwarded onto `main` and pushed, then published through Wrangler Direct Upload to https://8ecb3705.workstel.pages.dev/ (production https://workstel.pages.dev/), because GitHub Actions is still blocked by billing. `npm run check`, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-DLzRVT3K.js`) matched the local build. In the signed-in production session at 390px, Vault account details opened as a full-width bottom sheet resting on the bottom edge (444px tall), and browser Back closed it. No password was revealed and nothing was saved in production. The other converted dialogs were checked in demo mode only.

## One dialog shell release — 6 November 2026

Commit abf9c4f (frontend only) moves the module switch-off, user and Vault transfer confirmations, the keyboard shortcuts panel and the demo New task form onto `ModuleDialog`/`VaultDialog` with the phone bottom sheet (see DESIGN_REFERENCE.md, "One dialog shell"). It was published through Wrangler Direct Upload to https://02d070ba.workstel.pages.dev/ (production https://workstel.pages.dev/) from local `main`, before the commit was pushed to GitHub. Format, lint (excluding the local `.claude/` worktrees), tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-CKKr5GSZ.js`) matched the local build. The dialogs were checked in demo mode only, at desktop and 390px; the user and Vault transfer confirmations were not opened in production. Nothing was saved in production.

## Full-screen dialogs release — 6 November 2026

Commit 8687df6 (frontend only) adds the "Discard changes?" guard to the Sales CRM deal and account forms and the Vehicle inspection form, and makes full-screen dialogs on phones use a full-width main action, the bottom safe area and the slide-up transition (see DESIGN_REFERENCE.md, "Full-screen dialogs on phones"). Commits abf9c4f, a089568 and 8687df6 were pushed to GitHub `main`. The Quality run for the push (42234735767) did not start, because GitHub reported the account as locked due to a billing issue. The bundle was published through Wrangler Direct Upload to https://2695b8f7.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint (excluding the local `.claude/` worktrees), tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-BxuC4uKZ.js`) matched the local build. The changes were checked in demo mode at 390px and 1280px only; nothing was opened or saved in production.

## Two phone dialog layouts release — 6 November 2026

Commit 0f47a4c (frontend only) makes the bottom sheet the default `ModuleDialog` layout on phones, with `fullscreen` for long forms and growing views, and merges `VaultDialog` into `ModuleDialog` (see DESIGN_REFERENCE.md, "Two phone dialog layouts"). It was pushed to GitHub `main`. The Quality run for the push (42239661293) did not start, because GitHub reported the account as locked due to a billing issue. The bundle was published through Wrangler Direct Upload to https://fa2e7864.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint (excluding the local `.claude/` worktrees), tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-C3GhErdw.js`) matched the local build. The dialogs were checked in demo mode at 390px and 1280px only. Vault Sharing, Audit log and the password dialogs exist only in live mode and were not opened; nothing was opened or saved in production.

## Shared menus and confirmations release — 6 November 2026

Commit 8fd5520 (frontend only) adds `ActionMenu`, the `ModuleDialog` confirmation footer and `usePhone()`, and fixes the module switch after a cancelled switch-off (see DESIGN_REFERENCE.md, "Shared menus, confirmations and phone width"). It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://50d1219a.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint (excluding the local `.claude/` worktrees), tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-DOCY8-g5.js`) matched the local build. Menus and confirmations were checked in demo mode at 1280px and 390px only. The user and Vault transfer confirmations exist only in live mode and were not opened; nothing was opened or saved in production.

## One archive pattern release — 6 November 2026

Commit 0fe4ed8 (frontend only) makes archive and restore apply at once with Undo in every module: the Vault and Sales CRM confirmation dialogs are removed and Room Turnaround gains Undo (see DESIGN_REFERENCE.md, "One archive pattern"). It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://797d7cbc.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-B8pe6QRD.js`) matched the local build. Archive and Undo were checked in demo mode for Vault (list and account details), Sales CRM account details and Room Turnaround rooms. Live-mode Vault archive was not exercised; nothing was opened or saved in production.

## Inset full-screen dialogs release — 6 November 2026

Commit ac246af (frontend only) makes full-screen dialogs on phones open as a centred popup with a 12px gap on every side, for every `fullscreen` `ModuleDialog` and the command palette (see DESIGN_REFERENCE.md, "Inset full-screen dialogs on phones"). It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://65b5b1ad.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-Cabq3qXI.js`) matched the local build. The layout was measured in demo mode at 390px (Sales CRM account details, command palette, Bin Card ledger) and at desktop width. Vault Audit log and Sharing exist only in live mode and were not opened; nothing was opened or saved in production.

## One phone dialog layout release — 6 November 2026

Commit 44c20ca (frontend only) removes bottom sheets: on phones every `ModuleDialog` is a centred popup with a 12px gap on every side, short dialogs at their content height and `fullscreen` dialogs at full height (see DESIGN_REFERENCE.md, "One phone dialog layout"). The phone dialog CSS moves to `src/shared/dialog-phone.css`. It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://87f3964a.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-ClhjNdDc.js`) matched the local build. Vehicle Checklist Add vehicle, Inspection and the stacked "Discard changes?" confirmation were measured in demo mode at 390px, and desktop widths at 1280px. Live-only dialogs (Vault Audit log, Sharing, password dialogs, user confirmations) were not opened; nothing was opened or saved in production.

## Vault relayout release — 6 November 2026

Commit da3174d (frontend only) moves Password Vault onto the shared module toolbar: search plus `FilterGroup` (access, status, department, hotel), which folds into one Filters button on phones. Vault keyboard shortcuts, the Help "N" row, refresh, the reset icon, the in-field search button, the Filters toggle, duplicate account counts, the row menu Details item and the repeated Password row in account details are removed (see DESIGN_REFERENCE.md, "Vault relayout"). It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://242439de.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-CnFI7F7t.js`) matched the local build. The layout was checked in demo mode at 1280px and 390px only. The live Vault page (Access and Hotel filters, Load more, password hint) was not opened in production; nothing was opened or saved in production.

## Vault Audit log icon release — 6 November 2026

Commit aa31b59 (frontend only) moves the Vault Audit log button from the page heading to an icon (`mdi-history`, labelled "Audit log") at the end of the toolbar row, so phones keep search, Filters and Audit log on one row (see DESIGN_REFERENCE.md, "Vault relayout"). It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://4d4879d2.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-BHnYQ694.js`) matched the local build. The button appears only for users who can audit, so its layout was measured with the same markup placed in the demo page at 390px and 1280px. The signed-in Vault page was not opened in production; nothing was opened or saved in production.

## One icon button style release — 7 November 2026

Commit 5e96e4b (frontend only) gives every icon-only button one style (see DESIGN_REFERENCE.md, "One icon button style"): the `FilterGroup` Filters button (every module on phones) and the phone dashboard category filter drop the tonal fill and its square or round background, and an active filter shows a primary icon and the count badge. It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://a65a88f9.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-CQ9rds0A.js`) matched the local build. The Vault Filters button was checked in demo mode at 390px, at rest and with a filter set. The dashboard category filter and the other modules' Filters buttons were not opened; nothing was opened or saved in production.

## Square icon buttons release — 7 November 2026

Commit 601f7ca (frontend only) makes every icon button a square box with a round overlay (see DESIGN_REFERENCE.md, "One icon button style"): 40×40px on desktop (36×36px for small in-row icons) instead of 40×36 or 30×36 ovals, and at least 44×44px on phones. The header Search and Switch module buttons are round, in the header icon colour, while their labels are hidden, and Room Turnaround's grid/list view uses plain icon buttons instead of the outlined toggle. It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://e69c5de7.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-BkVnS0yp.js`) matched the local build. The header, dashboard, Room Turnaround and Vault were measured in demo mode at 1280px and 390px. Dialog icons and the other modules were not opened; nothing was opened or saved in production.

## Room Turnaround relayout release — 7 November 2026

Commit 7a087e1 (frontend only) puts the Room Turnaround tabs, the tab's toolbar (search and Filters on Rooms, the day on History) and the grid/list view on one row, with the tabs on their own line below 720px. It removes the page's `/` and `?` shortcuts and shortcut list, and labels the heading menu "Manage rooms" ("Kelola kamar") (see DESIGN_REFERENCE.md, "Room Turnaround relayout"). It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://852ce567.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-BdHaidrm.js`) matched the local build. The Rooms grid and History tabs were measured in demo mode at 1280px and 390px. The List view, the running-task banner and the signed-in production page were not checked; nothing was opened or saved in production.

## Room dialog release — 7 November 2026

Commit e55fe24 (frontend only) simplifies the Room Turnaround room dialog (see DESIGN_REFERENCE.md, "Room dialog"): the three task choices share one tonal style, the "Start the timer" heading is removed, the running timer line reads "Started 00:22 · siti", Recent cleanings appears only when the room has a finished cleaning, and Edit/Archive room move to a "Room actions" menu beside Close through a new `ModuleDialog` `#header-actions` slot, so the dialog has no footer. It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://fbf3c5cf.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-Ec3Y7B8n.js`) matched the local build. A new room, a room with history and a running timer were checked in demo mode at 1280px and 390px. A paused timer, the dialog without manage rights and other `ModuleDialog` dialogs were not opened; nothing was opened or saved in production.

## Room Turnaround attendant names — 7 November 2026

Commit 844c9a7 shows Room Turnaround attendants by their profile display name, under the contract approved by the user and recorded in MODULE_STANDARD.md (Module isolation). Migration `202611070001_room_turnaround_attendant_names.sql` adds the server-only `workstel_private.staff_display_name(user)`, `attendant_name` in task rows and `name` in the daily per-attendant totals, which now group by person. Only the display name leaves the profile; without one, the part of the email before @ is used. The frontend falls back to the email name on servers without the migration, and the Settings → Profile hint says the name is shown to colleagues in Room Turnaround.

The frontend was published through Wrangler Direct Upload to https://9ad989b3.workstel.pages.dev/ (production https://workstel.pages.dev/); GitHub Actions remains blocked by the account billing lock, so CI did not run. Format, lint, tests (including the new server and parser tests), `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-BwisSNqx.js`) matched the local build.

The migration was applied on 192.168.2.12 (container `workstel-db`) over SSH as root, after the restricted local backup `/opt/workstel/backups/pre-attendant-names-20261106T180926Z.dump` (mode 0600, 1,028 archive entries) was created and its archive listing checked. This is not an off-server backup or a restore drill. Before it, the server had every migration through `202611050002` and two profile rows. The migration ran in one transaction, recorded its version and reloaded the PostgREST schema.

Verification ran in a transaction that was rolled back, printing only counts and flags:

- Version `202611070001` is recorded. Neither `anon` nor `authenticated` can execute `staff_display_name`; `authenticated` can still execute `room_turnaround_summary` and `anon` cannot.
- All 24 existing tasks carry a non-empty `attendant_name`; all 24 attendants have a profile display name.
- No job title appears in a task row. One 3-digit extension matched only as a substring of a `finished_at` timestamp, not as a field.
- The summary function returns `name` per attendant.

The signed-in production pages were not opened, so the names were not seen on screen in production.

## Cancel timer confirmation — 7 November 2026

Commit 9efccd1 (frontend only) makes Room Turnaround's Cancel timer ask "Cancel this timer?" ("Batalkan timer ini?") first, naming the room, kind and elapsed time, with a red Cancel timer and Keep timing ("Lanjutkan timer"), because cancelling discards the timed work with no Undo. Start, Pause, Resume and Finish still act at once (see DESIGN_REFERENCE.md, "Room dialog"). It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://97e25f52.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-CTIy0ZXV.js`) matched the local build. Keep timing and Cancel timer were exercised in demo mode at desktop width. The confirmation was not checked at 390px or in production; nothing was opened or saved in production.

## Google sign-in and Google sign-up — 7 November 2026

The hotel server is now at 192.168.2.11. The address 192.168.2.12 answered with a different SSH host key and is another device; the server's ED25519 host key (`SHA256:kYejmbh9iXvX0wooxoyjkDbLTjZe0TohrLojXDqdprA`) was confirmed on its console before connecting as root. Give the server a DHCP reservation so the address does not move again.

The Google OAuth web client "Workstel" was created in the existing Google Cloud project `saleshotelcrm` (the account had reached its project limit), whose consent screen was already External and In production; its branding still reads "saleshotelcrm". The client ID and secret are only in `/opt/workstel/.env`.

Stage 1: `/opt/workstel/docker-compose.workstel-auth.yml` and `/opt/hotel-portal/check-auth-config.sh` were replaced with this release's versions (previous copies kept with a `.bak-20261107T062625Z` suffix) and only the auth service was recreated. Auth was healthy, `/auth/v1/settings` reported Google and email enabled with sign-up disabled, and `/auth/v1/authorize?provider=google` redirected to accounts.google.com with the expected client and callback.

Stage 2: `infra/apply-signup-migration.sh` (uploaded to `/opt/hotel-portal/google-signup`) recorded migrations 202611070002 and 202611070003 after the restricted local backup `/opt/workstel/backups/pre-google-signup-20261107T063538Z.dump`. `.env` was backed up and set to `SIGNUP_HOOK_ENABLED=true` and `DISABLE_SIGNUP=false` (both `DISABLE_SIGNUP` lines, 175 and 397), and auth was recreated on `supabase/gotrue:v2.197.0`. Email/password sign-up and magic-link sign-up both returned 403 and created no user. The admin API still created accounts, with and without `workstel_admin_created`; those probe accounts were deleted. A real Google sign-in, both for a new Google account and for an existing staff account, has not yet been tried in a browser.

## Users page list alignment — 7 November 2026

Commit 9f5167f (frontend only) moves the Users page onto the shared list pieces: `ModulePage` for its heading, count, loading, error and empty states; `ListRow` for each account; and `FilterGroup` for new Status (blocked, developer, temporary password, never signed in) and Department filters. When nothing matches, it shows a no-results state with Reset. `App.vue` no longer renders its own heading for Users when the page is shown, as for Audit log. It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://4c46d198.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-CQxD9mKs.js`) matched the local build. The list, filters, no-results state and Manage dialog were exercised in demo mode at desktop and 375px widths. Nothing was opened or saved in production.

## Manage user dialog order and autosave — 7 November 2026

Commit f8217c0 (frontend only) reorders the Manage user dialog: Department access first, then Role (developer), then a new Account security section with Reset password and Block login, then Vault accounts. The subtitle now says changes save automatically and shows "Saving…" and "All changes saved." ("Menyimpan…", "Semua perubahan tersimpan.") in place of a "Saved." snackbar per change; failures still show a snackbar. Only the department being saved is locked, and it stays locked until the reloaded user directory carries the change; the Users page applies only the latest reload. It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://53b1a961.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-D5BcFlT5.js`) matched the local build. Saving, a failed save and two departments saved together (with delays added in the browser) were exercised in demo mode at desktop width. The dialog was not checked at phone width or in production; nothing was opened or saved in production.

## Copy access when adding a user — 7 November 2026

Commit c308eea (frontend only) adds an optional "Same access as" field ("Akses sama seperti") to Add user, behind "Copy access from another user". After the account is created, the directory is reloaded and the source's enabled department memberships, Vault permissions and module levels in those departments are copied through the existing `setMembership` and `setModuleLevel` calls; the developer role and a block are never copied. The copy is one call per change, not one transaction: if a call fails, the account exists with partial access, and "not all access was copied" is shown when Manage opens after the temporary password is closed. List rows now name the first two departments (then "+N") instead of a count. It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock, so CI did not run. The bundle was published through Wrangler Direct Upload to https://8cfff68d.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint, tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-DFpFWd6j.js`) matched the local build. A full copy and a partial copy (one call made to fail in the browser) were exercised in demo mode at desktop width. Not checked at phone width or in production; no account was created in production.

## Tonal section buttons and outlined-button guard — 7 November 2026

Commit 02c9b9a (frontend and tooling only) makes the last labelled outlined buttons tonal: Reset password, Block login and Transfer accounts in Manage user, Sign out in Settings, Sign in again in Change password and Transfer owner in Vault sharing. Each keeps its colour. `npm run styles:check` now fails on a `v-btn` with `variant="outlined"`; `v-btn-toggle` choice groups may still be outlined (see DESIGN_REFERENCE.md, "Tonal section actions"). It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock (run 42390347640), so CI did not run. The bundle was published through Wrangler Direct Upload to https://7258ee1c.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint (run without `.claude/**`), tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-CyDVCqrg.js`) matched the local build. The Manage user dialog was checked in demo mode at desktop width. Not checked at phone width or in production; nothing was opened or saved in production.

## Cross-module consistency release — 9 November 2026

Commit 0531718 (frontend and tooling only) changes the Vehicle Checklist filter columns from 200px to 180px, adds `.users-toolbar` and `.users-search` to the shared container and 680px toolbar rules, replaces the raw `v-snackbar` bars in Settings and Module switches with `UndoSnackbar`, moves Help's single-column breakpoint to 680px, extends `npm run styles:check` feature coverage to `src/shared/(?:settings-page|module-switches|help-page).vue` and `src/auth/`, passes `empty-icon` and the tonal Add account empty-state action to Vault while hiding the row `ActionMenu` on read-only entries, aligns `VaultAudit` with `AuditLog`, and wires `ModuleDialog` `:dirty` and `#actions="{ close }"` across the remaining create/edit form dialogs (see DESIGN_REFERENCE.md, "Cross-module consistency pass"). It was pushed to GitHub `main` and published through Wrangler Direct Upload to https://ab0cc34f.workstel.pages.dev/ (production https://workstel.pages.dev/). Format, lint (run without `.claude/**`), tests, `npm run build:production` and `scripts/verify-pages-deployment.mjs` passed, and the production entry asset (`index-hAHodbXt.js`) matched the local build. Nothing was opened or saved in production.

## Sales CRM activity entry timing — 9 November 2026

Commit 57df6d6 marks Sales CRM activities that were logged after the day they happened. Migration `202611090001_sales_activity_entry_timing.sql` adds the server-only `workstel_private.sales_entry_delay(occurred_on, created_at)` and `workstel_private.sales_entry_timing(delay)`, and `sales_activities_list` now returns `recorded_on` (hotel day of the server's `created_at`), `entry_delay_days` and `entry_timing`: `on-time` (same day), `late` (1–2 days) or `backdated` (3 or more). The thresholds are fixed for every hotel. The client never sends the logging time, and activities stay append-only. The migration sets the `sales-crm` schema version to 2. The account detail log shows "Recorded <day>" and a Late entry or Backdated marker ("Input terlambat", "Input mundur"); the activity form warns under the date before a past date is saved. The frontend requires the migration, because the activity parser rejects rows without these fields.

It was pushed to GitHub `main`; GitHub Actions remains blocked by the account billing lock (run 42558351716), so CI did not run. Format, lint, tests (including the new parser, threshold and embedded PostgreSQL tests) and `npm run build` passed locally. The log and form were checked in demo mode at desktop width and 390px with no horizontal scroll.

The operator applied the migration on the hotel server and published the frontend; Claude's SSH access was not used, so the backup path and the post-migration checks were not seen here. The production entry asset `index-Dg-xhmbF.js` loads a Sales CRM chunk (`ModuleListPage-Bh4n0v9A.js`) that contains the entry timing fields and copy. The signed-in production pages were not opened, so the markers were not seen on screen in production.

## Staff names in Sales CRM and at sign-up — 9 November 2026

Commit 5d12c03 shows who logged a Sales CRM activity by name and gives new accounts a display name, under the contract approved by the user and recorded in MODULE_STANDARD.md (Module isolation). Migration `202611090002_staff_names.sql` adds `created_by_name` to `sales_activities_list` through `workstel_private.staff_display_name(user)` (display name, or the part of the email before @), and the server-only `workstel_private.signup_display_name(meta)` and `workstel_private.name_new_user()` with the trigger `workstel_name_new_user` after insert on `auth.users`. For Google sign-ups and developer-created accounts, the trigger copies `full_name` (or `name`) from the sign-up metadata into the new profile, trimmed, limited to 80 characters and skipped when it holds control characters; any failure leaves the account unnamed instead of blocking sign-up. Existing profiles are not changed. It sets the `sales-crm` schema version to 3. The `workstel-users` function now requires a `name` (1–80 characters, no control characters) for `create` and sends it as `user_metadata.full_name`; Add user has a required Full name field ("Nama lengkap"). The Sales CRM log shows the name with the email on hover, and falls back to the email on servers without the migration.

Deploy order: the migration, then the `workstel-users` function (the previous function rejects the `name` key, so Add user fails if the frontend goes first), then the frontend. GitHub Actions remains blocked by the account billing lock, so CI did not run. Format, lint, tests (including `supabase/tests/staff-names.test.ts` over every migration, the handler name rules and the parser fallback) and `npm run build` passed locally. The activity log and the Add user name check were exercised in demo mode at desktop width; no account was created.

Correction, 1 January 2027: the `workstel-users` function was not updated at that time. The server still ran the version of 4 November until 1 January 2027 at 22:37 WIB, and that version rejects the `name` key, so Add user must have failed in between.

The operator applied the migration and published the frontend; Claude's SSH access was not used, so the backup, the trigger check and the function files were not seen here. The production entry asset `index-CS99265g.js` loads a Sales CRM chunk (`ModuleListPage-BEg32YZ9.js`) that reads `created_by_name`, and the Users page carries the required name field. Neither a real Google sign-up nor a production Add user has been tried, so the trigger has not yet been seen naming an account on the hotel server.

## Sales CRM entry report — 9 November 2026

Commit 37e34d1 adds an Entry report tab ("Laporan input") to Sales CRM for staff with `sales-crm:manage`. Migration `202611090003_sales_entry_report.sql` adds only `public.sales_entry_report(hotel, department?, month?)`: for one hotel month of activities recorded by the server (`created_at`), it returns totals and per-person counts of on-time, late and backdated entries, and up to 100 late or backdated entries (largest delay first) with account, type, dates and logger name. It needs the manage level in every department covered, never returns activity text, refuses future months and audits each read as `sales-crm.entry-report`. The tab offers the last 12 months, a department picker for managers of more than one department, four tiles, per-person rows (most backdated first) and the late entries, each opening its account. It was built on branch `sales-entry-report` and fast-forwarded into `main`.

Rollback: redeploy the frontend from 7d04d25, then run `infra/rollback-sales-entry-report.sql`, which drops only the function and its ledger row (tested in `supabase/tests/sales-entry-report.test.ts`).

GitHub Actions remains blocked by the account billing lock, so CI did not run. Format, lint, tests (162, including the new report, permission, audit and rollback tests) and `npm run build` passed locally. The tab, an empty month and opening an account were exercised in demo mode at 1280px and 390px with no horizontal scroll.

The operator applied the migration and published the frontend; Claude's SSH access was not used, so the backup and the post-migration check were not seen here. The production entry asset `index-ChhjYEyW.js` loads a Sales CRM chunk (`ModuleListPage-EU42L2yF.js`) that contains the report tab and calls `sales_entry_report`. The signed-in production report was not opened.

## Sales CRM visit outcomes — 9 November 2026

Commit d21ea5f lets Sales CRM activities carry an outcome (interested, need-proposal, proposal-sent, tentative, booked, no-response or declined), the client contact met (prefilled from the account's main contact) and a reference number, each text field up to 100 characters. Sales calls, meetings and site inspections need an outcome; other types may leave it empty, and existing activities keep none. Migration `202611090004_sales_visit_outcomes.sql` adds `outcome`, `met_with` and `reference` to `public.sales_activities`, accepts the three keys in `sales_activity_log`, returns them from `sales_activities_list`, adds `outcomes` (a count per outcome for the month) to `sales_entry_report` and sets the `sales-crm` schema version to 4. The log shows the outcome with contact and reference, and the Entry report counts outcomes.

Deploy order: the migration, then the frontend. The frontend reads lists and the Entry report from servers without the migration (no outcome, zero counts), but the activity form always sends `outcome`, `metWith` and `reference`, which the previous `sales_activity_log` rejects as `INVALID_INPUT`, so logging activities fails until the migration is applied. No `infra/apply-*.sh` script includes this migration; apply it through the reviewed migration process after a database backup.

Rollback: deploy a frontend without outcomes (37e34d1 or earlier), then run `infra/rollback-sales-visit-outcomes.sql`, which copies the values to `workstel_private.sales_activity_outcomes_backup`, restores the previous functions and drops the columns.

The commit was pushed to GitHub `main` without its own deployment record. No earlier publish of its frontend is recorded; it is in production with the 10 November release below (https://0708ce7a.workstel.pages.dev/), whose local `npm run check` run included `supabase/tests/sales-visit-outcomes.test.ts`. On 10 November 2026 the operator confirmed the migration is applied on the hotel server; Claude's SSH access was not used, so the backup and the post-migration check were not seen here, and logging an activity with an outcome has not been tried in production.

## Search, request aborts, dialogs and shortcuts — 10 November 2026

Commit bc20db6 (frontend and checks only, no migration) aligns module pages with the patterns in DESIGN_REFERENCE.md: clearable search inputs coerce Vuetify's `null` clear to an empty string; superseded list and detail requests in Bin Card, Documents, Vehicle Checklist and Sales CRM no longer clear `loading`; Settings' Change password, `VaultSecretDialog` and `_template` dialogs wire `:dirty` and the footer actions; module pages no longer register their own keyboard shortcuts, so the shell handles `?` and `Escape` across the signed-in workspace and `/` only on Dashboard and Favorites; `VaultAudit` search and action-name wrapping match the platform audit log. `npm run modules:check` now also checks shell and admin locale parity and that every `*.test.{ts,mjs}` file is listed in the `package.json` test scripts.

GitHub Actions remains blocked by the account billing lock (run 42677437482), so CI did not run. Lint, tests (166) and `npm run build` passed locally, and the changed files passed Prettier. `npm run build:production` passed and the bundle was published through Wrangler Direct Upload to https://0708ce7a.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-c9MyYhe7.js`. The signed-in production pages were not opened, so the shortcut and dialog changes were not seen on screen in production.

## Empty-filter chips, shared notices and Vault links — 10 November 2026

Commit 0a40805 (frontend only, no migration) adds the shared `EmptyFilterChips` component: when filters return nothing, Bin Card, Documents, Room Turnaround, Sales CRM, Vehicle Checklist and Vault show each active filter as a removable chip with Reset. Breadcrumb and backend/demo notice styles move from each module's stylesheet into shared rules in `src/styles.css` and `src/responsive.css`. Vault account detail now copies the username and links the website only when the shared `safeWebsiteUrl` accepts it (https, no credentials), which validation and the account list also use. The Vault sharing dialog wires `:dirty` and the footer close, the temporary password dialog resets its copy state on close, and the Dashboard module search coerces a cleared value to an empty string.

GitHub Actions remains blocked by the account billing lock (run 42683597828), so CI did not run. Lint, tests (166) and `npm run build` passed locally, and the changed files passed Prettier. `npm run build:production` passed and the bundle was published through Wrangler Direct Upload to https://d4eb0d18.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-B8Tpiig5.js`. The signed-in production pages were not opened, so the chips and the Vault detail changes were not seen on screen in production.

## Casual Attendance release — 10 November 2026

Commit 9f2a906 adds the Casual Attendance module (see `src/modules/casual-attendance/README.md`). Migration `202611100001_casual_attendance.sql` adds `casual-attendance` to the module and grant allowlists, the people, records and append-only corrections tables, and the `casual_attendance_*` RPCs.

The Workstel server now answers at 192.168.2.11; its host keys match those previously recorded for 192.168.2.12, which now presents different keys and does not accept the Workstel SSH key. The migration was applied on 192.168.2.11 (container `workstel-db`) over SSH as root, after the restricted local backup `/opt/workstel/backups/pre-casual-attendance-20261110T040555Z.dump` (mode 0600, 1,044 archive entries) was created and its archive listing checked. This is not an off-server backup or a restore drill. Before it, the server had every migration through `202611090004`. The migration ran in one transaction, recorded its version and reloaded the PostgREST schema.

Verification ran in a transaction that was rolled back: 3 `casual_attendance_*` tables and 6 RPCs exist; `authenticated` can execute all 6 and `anon` none; `anon` cannot select from the tables; the module is installed and enabled with no grants. Grant access per staff member and department on the Users page or with `infra/grant-module-access.sql`.

GitHub Actions remains blocked by the account billing lock, so CI did not run. Lint, tests (180) and `npm run build:production` passed locally; the changed files passed Prettier. The bundle was published through Wrangler Direct Upload to https://4e445214.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-BCGFJt9x.js`. The signed-in production pages were not opened, so the module was not seen on screen in production.

## Casual Attendance self check-in, frontend — 10 November 2026

Commits cd9e0be (self check-in, phase 1; see `src/modules/casual-attendance/SELF_CHECK_IN.md`), fe31795 and 8df24a2 (link form spacing) were pushed to GitHub `main`. GitHub Actions remains blocked by the account billing lock, so CI did not run. `npm run check` (192 tests) and `npm run build:production` passed locally. The bundle was published from 8df24a2 through Wrangler Direct Upload to https://3c6806b0.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-CnviZ7ok.js`.

The frontend was published before migration `202611100002_casual_attendance_self.sql` was applied. While the migration is missing, Casual Attendance lists, marks, corrections and the recap work as before (the parsers accept records without the new fields); accounts without workspace access still see "No workspace access yet"; and Self check-in settings, Create link code and Unlink show a request error.

Later on 10 November 2026 the operator reported that the migration is applied on the hotel server. Claude's SSH access was not used, so the backup, the migration run and a post-migration check were not seen here. The migration file has not changed since cd9e0be, so the applied version matches the published frontend. Not yet tried in production: Self check-in settings, Create link code, linking a Google account, self check-in and check-out, and approve or reject. Whether Google sign-in is enabled on the server is not recorded here (`docs/SESSION_AUTH.md`). The signed-in production pages were not opened.

## Neutral screen for accounts without access — 10 November 2026

Commit dc06807 (frontend only, no migration) replaces the casual worker's code form, which every new account without workspace access saw, with "Your account has no access yet". The screen shows the signed-in email, tells hotel staff to give it to the administrator, and offers casual workers and trainees an Enter code link that opens the code form (see `src/modules/casual-attendance/SELF_CHECK_IN.md`).

GitHub Actions remains blocked by the account billing lock, so CI did not run. `npm run check` (192 tests) and `npm run build:production` passed locally. The bundle was published through Wrangler Direct Upload to https://3eb6e510.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-DqnmU_2i.js`. The screen was checked in demo mode only, with the attendance-only props passed temporarily, at desktop width and 375px in English and Indonesian. It was not seen with a real account without access in production.

## Simpler sign-in page — 10 November 2026

Commit f12a245 (frontend only, no migration) simplifies the sign-in page: the building icon, the "Your hotel" eyebrow and the "Authorized staff only" line are removed; the title is "Sign in to Workstel"; Continue with Google stays the main button and email sign-in folds behind "Sign in with email" (the shared `OptionalFields`, which gains an optional `icon`) while Google is available, staying open after a failed attempt; the email form is hidden rather than disabled when the server turns email sign-in off; and one help line remains under the card.

GitHub Actions remains blocked by the account billing lock, so CI did not run. `npm run check` (192 tests) and `npm run build:production` passed locally. The bundle was published through Wrangler Direct Upload to https://cc56f7e5.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-BZ0vmfwp.js`. On production, signed out, the page showed Continue with Google with "Sign in with email" folded, and the link opened the email and password fields with the email field focused. Nobody signed in.

## Undo check-out clears the review — 10 November 2026

Commit d4cf74d adds migration `202611100003_casual_attendance_reopen_review.sql`: undoing a check-out (`casual_attendance_mark` action `reopen`) clears verification, reviewer and review note, because the review judged the closed day, and the next self check-out (`casual_attendance_self_mark`) starts a new review from the self check-in's own result. It sets the `casual-attendance` schema version to 3. The user had seen a reopened day keep its Verified badge. The frontend needs no new deployment; only the demo API and tests changed.

`npm run check` (193 tests, including `supabase/tests/casual-attendance-self.test.ts`) passed locally. The operator reported on 10 November 2026 that the migration was applied successfully on the hotel server. Claude's SSH access was not used, so the backup, the run and a post-migration check were not seen here, and undoing a check-out has not been tried in production after the migration.

## AC Care release — 25 November 2026

Commit 77022f7 adds the AC Care module for Engineering (see `src/modules/ac-care/README.md`). Migration `202611250001_ac_care.sql` adds `ac-care` to the module and grant allowlists, the units, area members, work, services and complaints tables, and the `ac_care_*` RPCs, and installs the module at schema version 1 with no grants.

The operator reported on 25 November 2026 that the migration is applied on the hotel server. Claude's SSH access was not used, so the backup, the migration run and a post-migration check were not seen here. Which staff were granted access is not recorded here.

GitHub Actions remains blocked by the account billing lock, so CI did not run. Lint, tests (207) and `npm run build:production` passed locally; Prettier passed on the project files (the full `npm run check` stops on untracked local tool state under `.omc/`). The bundle was published from 77022f7 through Wrangler Direct Upload to https://5ec47ae5.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-DlO2OfL0.js`, and production serves the AC Care chunk `ModuleListPage-BpBtqi0-.js`. The signed-in production pages were not opened, so the module was not seen on screen in production.

## AC Care tasks taken only when due within a week — 25 November 2026

Commit 17f6bd5 (frontend only, no migration): Take task appears only for overdue tasks and tasks due within 7 days. Filter cleaning repeats every 21 days and the Tasks tab lists 30 days ahead, so after a service was recorded the task came straight back as upcoming and could be taken again. Upcoming tasks stay listed for planning; the server does not enforce the rule.

GitHub Actions remains blocked by the account billing lock, so CI did not run. Lint, tests (208) and `npm run build:production` passed locally. The change was checked in demo mode: after recording filter cleaning for unit 103 the task showed as due in 21 days without Take task, and no console errors appeared. The bundle was published through Wrangler Direct Upload to https://fc43305b.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-DjryklSX.js`, and production serves the AC Care chunk `ModuleListPage-ChTzVg_S.js`. The signed-in production pages were not opened.

## AC Care early services need a reason — 25 November 2026

Commit becbacf (frontend only, no migration): when the chosen service is due more than 7 days ahead, the service form shows when it is next due and when it was last recorded, and requires a reason in Notes; after saving, the notice names the next due day. A technician could otherwise record a routine service again right after doing it with no sign it was already done. The server does not enforce this.

GitHub Actions remains blocked by the account billing lock, so CI did not run. Lint, tests (209) and `npm run build:production` passed locally. The change was checked in demo mode: recording a routine service due in 10 days showed the warning, was refused without notes, and with a reason saved with "Service saved: normal. Routine service next due 23 Feb 2027."; no console errors appeared. The bundle was published through Wrangler Direct Upload to https://9d8e7702.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-DtvLIozr.js`, and production serves the AC Care chunk `ModuleListPage-CC9GstGP.js`. The signed-in production pages were not opened.

## AC Care easier daily use — 25 December 2026

Commit 8899bce (frontend only, no migration), replacing becbacf: broken units and complaints come first on the Tasks tab, a due filter cleaning is recorded with Done and one confirmation, the service form shows only the readings its service requires, tasks are grouped by area, Report complaint is a page button, and the import reads "1,5 PK" correctly. Confirming Done loads the unit again and saves nothing when it changed meanwhile. The release also carries d5685f9 and baecea7: a first visit starts in the device's primary language.

GitHub Actions remains blocked by the account billing lock, so CI did not run. Lint, tests (217) and `npm run build:production` passed locally (Node 26.14.0; CI uses 24). The change was checked in demo mode in both languages at phone and desktop widths. The bundle was published through Wrangler Direct Upload to https://44f06710.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-CiNNVxsC.js`, and production serves the AC Care chunk `ModuleListPage-MMBHnQYt.js`. To go back, roll back to deployment `9d8e7702` in Cloudflare Pages; this was not tried. The signed-in production pages were not opened.

## AC Care stopped retry message — 25 December 2026

Commit 6d01d8f (frontend only, no migration), replacing 8899bce: when a quick finish was already sent once and its retry is stopped because the AC changed, the dialog says that the record may already be saved and points to History, instead of "Not saved".

The GitHub "Quality" workflow is disabled at the owner's request while the account billing lock lasts. It also holds the automatic production deploy, so review that job before enabling the workflow again. Lint, tests (217) and `npm run build:production` passed locally (Node 26.14.0). The bundle was published through Wrangler Direct Upload to https://2bc6955a.workstel.pages.dev/ (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-4Cwe_3EQ.js`, and production serves the AC Care chunk `ModuleListPage-DR5Wyqs1.js`. To go back, roll back to deployment `44f06710` in Cloudflare Pages; this was not tried. The signed-in production pages were not opened.

Known gap: closing the dialog after a lost reply and pressing Done again before the list reloads can still show "Not saved". It does not create a second record.

## Small UI consistency fixes — 25 December 2026

Commit 7e3e62e (frontend only, no migration), replacing 6d01d8f: the fixes listed in DESIGN_REFERENCE.md, "Small consistency fixes". Lint, tests (219) and `npm run build:production` passed locally. The bundle was published through Wrangler Direct Upload as deployment `f1ba26a6` (production https://workstel.pages.dev/). `scripts/verify-pages-deployment.mjs` passed with production entry asset `index-B0P2ywYO.js`. To go back, roll back to deployment `2bc6955a` in Cloudflare Pages; this was not tried. The signed-in production pages were not opened.

## Build files kept by the browser — 26 December 2026

Frontend configuration only, no migration. Production sent every file under `/assets/` with `Cache-Control: no-store, public, max-age=31536000, immutable`, because Cloudflare Pages joins the headers of all matching `_headers` rules. Browsers follow `no-store`, so each visit downloaded the scripts, styles and fonts again. The `/assets/*` rule now removes the inherited value first (`! Cache-Control`). Pages, `robots.txt` and `/api/session` keep `no-store`.

- `public/assets/404.html` is required. Without it Pages answers a missing `/assets/` file with `index.html` and status 200, and browsers would keep that page for a year under a script's name. A visit during a deployment, or a rollback, could then leave someone with a broken app. With the file, a missing asset is an uncached 404. Do not add a top-level `404.html`: that would turn off the fallback that opens module addresses such as `/bin-card`.
- `scripts/verify-pages-deployment.mjs` now checks both, so it fails against releases from before this change, including after a rollback to one of them.

## Audit log names people — 1 January 2027

Released on 1 January 2027 from commit 18dd454, replacing 0779bea: frontend first as Pages deployment `1707e044`, then a database backup, then the migration. `scripts/verify-pages-deployment.mjs` passed before and after the migration. The ledger holds `202701010001` once, both functions kept their owner and execute rights, `anon` cannot run the reader, and the number of audit rows did not change. To go back, follow the rollback below; the previous deployment is `9d91221b`. Not tested in production: the signed-in audit page, the record of an own password change, a real phone, Safari and the rollback file.

Migration `202701010001_platform_audit_people.sql` replaces two functions and changes no table or stored row. Release the frontend first, then apply the migration: the new page also works with the old function (short IDs, no access changes), but the old page refuses the new events and shows "Request failed" until it is reloaded.

Rollback: run `infra/rollback-platform-audit-people.sql` first, then redeploy the older frontend. The file restores the previous reader with its execute rights and removes the ledger row, so the migration can be applied again; own password changes stay recorded (tested in `supabase/tests/platform-audit.test.ts`). Do not drop the function or rerun `202611050001_platform_audit.sql`: that file uses `create function` and fails while the function exists.

## Gateway paths for sign-in — 1 January 2027

Installed on the hotel server on 1 January 2027 at 22:27 WIB, with the owner's approval. The gateway now passes only the Auth paths that Workstel uses and answers 403 to the others under `/auth/v1`. The installed text is `infra/envoy-auth-allowlist.yaml`; it stands first under `routes:` in the gateway's listener template, `lds.template.yaml`.

- **After every Supabase update, check that the block is still there.** An update can replace the template. Then `/auth/v1/verify` must answer 403 and `/auth/v1/settings`, with the public key, 200.
- **No longer available:** invitations from Supabase Studio, magic links, one-time codes and recovery emails. Workstel does not use them. Developers create accounts and reset passwords in Users.
- **A new sign-in feature** needs its path added here first, with a security review.
- **To go back,** restore `/opt/workstel/backups/lds.template.yaml.pre-auth-allowlist-20270101` and restart the `workstel-envoy` container.

## Recent sign-in for account changes — 1 January 2027

Released on 1 January 2027 from commit 87daf15, after the server files of commit 13e3842 at 22:37 WIB: the frontend at 22:58 WIB as Pages deployment `aa87bfe5`, then both server files at 22:59 WIB. `scripts/verify-pages-deployment.mjs` passed. Calls without a token, with a broken token, and from another origin are refused as intended. To go back, use Pages deployment `1707e044` and the server files in `/opt/workstel/backups/function-source-20270101T155902Z/`. Pages deployment `35757a94` was built with `npm run build` instead of `npm run build:production`, so its content security policy was too wide; it was live for about 80 seconds and was deleted later that evening. Not tested in production: everything that needs a login, a real phone and Safari.

Creating an account, resetting a password, blocking and unblocking now need a sign-in within the last 10 minutes, as an own password change already did. Users then shows "Sign in again". Password Vault says that the session has ended when Auth refuses the token, instead of blaming the password service.

No migration. Release the frontend first, then `backend/users/handler.ts` and `backend/vault/handler.ts`. In the other order a developer sees the older text, which speaks only of changing a password, until the page is reloaded.

## Recent sign-in for access changes — 1 January 2027

Released on 1 January 2027 from commit d4c0754: the frontend at 23:26 WIB as Pages deployment `6d20aaa6`, then the migration at 23:27 WIB. `scripts/verify-pages-deployment.mjs` passed. PostgREST 14.18 sets `request.jwt.claims`. The ledger holds `202701010002` once, and the owner and execute rights of the seven functions did not change. Calls without a sign-in are refused. To go back, run the rollback below; the earlier frontend is Pages deployment `aa87bfe5`. The database backup is `/var/backups/workstel/workstel-2027-01-01_2326-access-d4c0754.dump` (not test-restored).

The owner tested Users in production. With a sign-in of less than 10 minutes ago, changing a right did not ask to sign in again. With an older sign-in, "Sign in again" appeared and the right did not change. Not tested in production: module levels and the developer role on their own, Vault sharing and transfers, Google sign-in, a real phone and Safari.

Migration `202701010002_access_recent_sign_in.sql` replaces seven functions and adds one helper, `workstel_private.signed_in_recently()`. It changes no table or stored row. Changing department access, module levels or the developer role, and transferring or sharing a Vault account, then need a sign-in within the last 10 minutes (SEC-23).

- **Order:** the frontend first, then the migration. In the other order the Vault sharing dialog shows a general error instead of asking for the password, until the page is reloaded.
- **Check before applying it:** the helper reads the sign-in time from `request.jwt.claims`, which PostgREST sets for each request. If the installed PostgREST does not set it, every change above is refused.
- **Check after applying it:** the ledger holds `202701010002` once, the seven functions kept their owner and execute rights, and `anon`, `authenticated` and `service_role` cannot run the helper. Then a developer who has just signed in changes one right in Users and changes it back. If Users still asks to sign in again, run the rollback.
- **Rollback:** run `infra/rollback-access-recent-sign-in.sql`. The newer frontend also works without the migration. The file restores the earlier functions with their rights and removes the ledger row, so the migration can be applied again (tested in `supabase/tests/recent-sign-in.test.ts`). Once `202701020001` is applied, run `infra/rollback-module-departments.sql` first: this rollback also ends the department check (MOD-33).

## Departments that use a module — 2 January 2027

Released on 2 January 2027 from commit 22f92de: the frontend at 01:06 WIB as Pages deployment `1457fe0b`, then the migration at 01:06 WIB. `scripts/verify-pages-deployment.mjs` passed. The ledger holds `202701020001` once, four modules have a list, and the owner and execute rights of both functions did not change. To go back, run the rollback below; the earlier frontend is Pages deployment `6d20aaa6`. The database backup is `/var/backups/workstel/workstel-2027-01-02_0106-align-22f92de.dump` (not test-restored).

The check before the release found 43 module rights of two people and one Sales CRM account outside the list. With the owner's approval a one-off script first removed those rights and moved the account, with its one deal, from Front Office to Sales & Marketing. `module_access` went from 98 to 55 rows, and the check then found nothing. The move is recorded in the audit events as `sales-crm.account.department`, which the audit log page does not show. The script and its undo are not in this repository.

Not tested in production: everything that needs a login (the modules shown in Users, the refusal of other modules, the moved account), a real phone and Safari.

Migration `202701020001_module_departments.sql` adds the column `installed_modules.department_codes`, fills it for four modules and replaces two functions. It changes no access and no record. A module can then be newly given only in the departments that use it (MOD-33).

- **Check before applying it:** run `infra/check-module-departments.sql`. It is read-only and shows counts only. Stop when it reports a missing department. When it reports access or records outside the list, the owner decides first what happens to them; they keep working after the migration. The access count includes people whose membership of that department is off.
- **Order:** the frontend first, then the migration. The newer frontend shows every module until the migration is there. In the other order the older page still offers every module and shows a general error when the server refuses one.
- **Check after applying it:** the ledger holds `202701020001` once, four modules have a list, both functions kept their owner and execute rights, and the number of rows in `module_access` did not change. Then a developer opens Users and sees only the listed modules in a department.
- **Rollback:** run `infra/rollback-module-departments.sql`. The newer frontend also works without the migration. The file restores both functions, removes the column and the ledger row, and the migration can be applied again (tested in `supabase/tests/module-departments.test.ts`). `infra/grant-module-access.sql` reads the column, so use its earlier version after a rollback. To roll back the recent sign-in as well, run this rollback first and `infra/rollback-access-recent-sign-in.sql` after it. Apply the two migrations again in number order.

## Role and modules in one save — 2 January 2027

Released on 2 January 2027 from commit 1903130: the migration at 14:49 WIB, then the frontend at 14:49 WIB as Pages deployment `73fda632`. `scripts/verify-pages-deployment.mjs` passed. The ledger holds `202701020002` once, `authenticated` can run the function and `anon` cannot, and `module_access` (55 rows) and `staff_access` (25 rows) did not change. A call without a sign-in is refused. To go back, follow the rollback below. The database backup is `/var/backups/workstel/workstel-2027-01-02_1448-dept-1903130.dump` (not test-restored).

Not tested in production: everything that needs a login, a real phone and Safari.

Migration `202701020002_department_access.sql` adds one function, `workstel_admin_set_department_access`. It changes no table, stored row or existing function. Users then saves the role and the modules of a department in one call.

- **Order:** the migration first, then the frontend. The older frontend does not use the function. In the other order nobody can change a role or give a new account its first access until the migration is there.
- **Check after applying it:** the ledger holds `202701020002` once, `authenticated` can run the function and `anon` cannot, and the number of rows in `module_access` and `staff_access` did not change. A call without a sign-in is refused.
- **Check after the frontend:** a developer who has just signed in gives one module in Users and takes it away again.
- **Rollback:** redeploy the older frontend first (Pages deployment `1457fe0b`), then run `infra/rollback-department-access.sql`. It removes the function and the ledger row and changes no access, so the migration can be applied again (tested in `supabase/tests/department-access.test.ts`). Run it before `infra/rollback-module-departments.sql` and `infra/rollback-access-recent-sign-in.sql` when those are needed too.

## Confirm a sign-in in place — 2 January 2027

Released on 2 January 2027 at 18:14 WIB from commit 149daee as Pages deployment `ce4fbca7`. `scripts/verify-pages-deployment.mjs` passed, and so did the checks that need no sign-in.

Not tested in production: everything that needs a login, Google, a real phone and Safari.

Frontend only; no migration and no change to an edge function. Users, changing a password and Password Vault ask for the password in one window instead of signing the person out (SEC-23).

- **Check after the release:** a developer whose last sign-in was more than 10 minutes ago gives one module in Users. The window appears, and after the password the module is given. Cancelling leaves the right as it was.
- **Rollback:** redeploy the earlier frontend (Pages deployment `73fda632`).

## Daily Checklist — 2 January 2027

Released on 2 January 2027 at 19:37 WIB: commit 9851149, migration applied after a backup, Pages deployment `e56bd664`. The checks after the migration and `scripts/verify-pages-deployment.mjs` passed. Nothing that needs a sign-in was tested on the live server.

Migration `202701020003_daily_checklist.sql` adds the `checklist` module for Housekeeping: three tables, three functions and its row in `installed_modules`. It gives nobody access and adds no lists. It replaces the two checks that hold the module names, with `checklist` added, and changes no other function or record.

- **Order:** the migration first, then the frontend. In the other order the module stays unavailable until the migration is there.
- **Check after applying it:** the ledger holds `202701020003` once, `authenticated` can run the three functions and `anon` cannot, `module_access` has the same number of rows as before, and a call without a sign-in is refused.
- **Check after the frontend:** a developer gives someone Daily Checklist as Supervisor in Housekeeping. That person adds a list, ticks a task and sees their name with it.
- **Rollback:** redeploy the earlier frontend (Pages deployment `ce4fbca7`). That alone hides the module, and the tables can stay. To remove them too, run `infra/rollback-daily-checklist.sql`. It stops when there are lists, because their records would be lost. The migration can be applied again afterwards (tested in `supabase/tests/checklist.test.ts`).

## Open problems in Daily Checklist — 2 January 2027

Released on 2 January 2027 at 21:19 WIB: commit f33fded, migration applied after a backup, Pages deployment `82a29a26`. The checks after the migration and `scripts/verify-pages-deployment.mjs` passed. Nothing that needs a sign-in was tested on the live server.

Migration `202701020004_checklist_open_problems.sql` adds two columns, a check and an index to `checklist_entries`, replaces `checklist_day_items`, `checklist_get_day` and `checklist_set_item`, and adds `checklist_solve_problem`. It changes no stored record and no access. The frontend also says when signing out did not reach the server, and returns the focus to the control that opened a dialog. The lock file holds newer development tools, so run `npm ci` before the build.

- **Order:** the migration first, then the frontend. The older frontend ignores the added fields. In the other order Daily Checklist shows an error until the migration is there.
- **Check after applying it:** the ledger holds `202701020004` once, `authenticated` can run the four functions and `anon` cannot, `checklist_lists` and `checklist_entries` have the same number of rows as before, and a call without a sign-in is refused.
- **Check after the frontend:** a problem reported yesterday stands above the lists of today, and is gone after "Mark as solved".
- **Rollback:** redeploy the earlier frontend (Pages deployment `e56bd664`). That alone is enough, and the columns can stay. To remove them too, run `infra/rollback-checklist-problems.sql`. It stops when a problem is marked as solved, because that would be lost. The migration can be applied again afterwards (tested in `supabase/tests/checklist.test.ts`). Run it before `infra/rollback-daily-checklist.sql` when that is needed too.

## Ask before taking back a colleague's tick — 2 January 2027

Released on 2 January 2027 at 21:50 WIB: commit c2ac92d, migration applied after a backup, Pages deployment `f17470eb`. The checks after the migration and `scripts/verify-pages-deployment.mjs` passed. The owner chose to release it without an independent review. Nothing that needs a sign-in was tested on the live server.

Migration `202701020005_checklist_own_ticks.sql` replaces one function, `workstel_private.checklist_day_items`, which now adds `mine` to each task. It changes no table, no stored record and no access.

- **Order:** the migration first, then the frontend. The older frontend ignores the added field. In the other order Daily Checklist shows an error until the migration is there.
- **Check after applying it:** the ledger holds `202701020005` once, `anon` and `authenticated` cannot run `checklist_day_items`, and the three checklist tables have the same number of rows as before.
- **Check after the frontend:** pressing a task that a colleague did asks first, and "Leave it" changes nothing. An own tick goes with one tap.
- **Rollback:** redeploy the earlier frontend (Pages deployment `82a29a26`). That alone is enough, and the added field can stay.

## Checks and history in Daily Checklist — 2 January 2027

Released on 2 January 2027 at 22:25 WIB: commit eb4e3bf, migration applied after a backup, Pages deployment `f32a1952`. The checks after the migration and `scripts/verify-pages-deployment.mjs` passed. The owner chose to release it without an independent review. Nothing that needs a sign-in was tested on the live server.

Migration `202701020006_checklist_checks.sql` adds the table `checklist_events` and seven columns to `checklist_entries`, replaces `checklist_day_items`, `checklist_set_item` and `checklist_solve_problem`, and adds `checklist_check_item` and `checklist_item_history`. It fills the new columns and the history from what is recorded now. It removes no record and changes no access.

- **Order:** the migration first, then the frontend. The older frontend ignores the added fields, and shows a general error when somebody takes back the tick of a colleague. In the other order Daily Checklist shows an error until the migration is there.
- **Check after applying it:** the ledger holds `202701020006` once, `authenticated` can run the two new functions and `anon` cannot, neither of them can read `checklist_events`, the three older checklist tables have the same number of rows as before, every entry that is not open has a row in `checklist_events`, and a call without a sign-in is refused.
- **Check after the frontend:** pressing a task that a colleague did shows three choices, and "Mark as checked" adds the second name. The names under a task open its history.
- **Rollback:** redeploy the earlier frontend (Pages deployment `f17470eb`). That alone is enough for normal use, and the additions can stay. To remove them too, run `infra/rollback-checklist-checks.sql`. It stops when work was checked or asked for again, because that would be lost. The migration can be applied again afterwards (tested in `supabase/tests/checklist.test.ts`).
