# Security rules (SEC)

How to read these rules: [README.md](README.md). Details: [SESSION_AUTH.md](../SESSION_AUTH.md), [VAULT_BACKEND_DESIGN.md](../VAULT_BACKEND_DESIGN.md) and [VAULT_OPERATIONS.md](../VAULT_OPERATIONS.md).

The tests named here are [supabase/tests/security-rules.test.ts](../../supabase/tests/security-rules.test.ts), [scripts/security-rules.test.ts](../../scripts/security-rules.test.ts) and the tests of each service. A new database function fails the first one until you add a valid call for it to `validCalls`. One that archives records also needs its new values in `saveInputs`, and one that only the backend may run belongs in `backendOnly` after a review of its access check and audit. A new `usePersistedRef` key fails the second one until you add it to its list.

## Access

- **SEC-01 · MUST** — Show sign-in before any workspace content. A production build never enables the demo bypass. `[auto: npm test and build:production, for the demo bypass]`
- **SEC-02 · MUST** — Check permission and hotel/department scope on the server for every endpoint. Hiding UI is not authorization. `[auto: npm test, for database functions only]`
- **SEC-03 · MUST** — Take the actor, hotel and department scope from the authenticated session. Never trust an actor or a scope sent by the browser, and never invent IDs to make a write work. `[auto: npm test, for database functions only]`
- **SEC-04 · MUST** — Make frontend permission states mirror what the server allows. `[manual]`
- **SEC-05 · MUST** — Keep operational APIs internal and authenticated; no public or anonymous one. An external integration needs a defined business need and its own service identity with separate scope. `[auto: npm test, for database functions only]`
- **SEC-21 · MUST** — Give a new account a display name from its sign-up data as the [approved rule](../decisions/approved.md#new-accounts-start-with-a-display-name--9-november-2026) describes: trimmed, at most 80 characters, dropped when it holds control characters, and never blocking sign-up. Do not change existing profiles. `[auto: npm test, for the name and sign-up only]`
- **SEC-22 · MUST** — Read the role that Users shows back from the stored rights, and never let choosing a role grant Vault activity, the developer role or a module that the screen does not show as selected. A new account's form may start with the department's modules selected, but never Password Vault. Selecting all modules is its own button and never grants Vault activity. See [three access roles](../decisions/approved.md#three-access-roles--1-january-2027) and [fewer steps to give access](../decisions/approved.md#fewer-steps-to-give-access--2-january-2027). `[auto: npm test, for access-roles.ts only]`
- **SEC-23 · MUST** — Ask for a recent sign-in: within the last 10 minutes before changing a password, creating an account, resetting a password, blocking or unblocking someone, changing someone's access or the developer role, or sharing or transferring a Vault account, and within the last 5 minutes before reading or saving a Vault secret. Count only a password or Google sign-in, and check it on the server. Ask for it in the one shared window (`src/auth/recent-sign-in.ts`), where the person is; a module never asks for the sign-in password itself. Taking a Vault share away does not need one. `[auto: npm test]`
- **SEC-24 · MUST** — Keep the gateway closed to every sign-in service path that Workstel does not use. Change [the list](../../infra/envoy-auth-allowlist.yaml) in the same commit as the code that needs a new path. `[manual]`

## Secrets and private data

- **SEC-06 · MUST** — Keep credentials, secrets and sensitive operational data out of source, commits, browser storage, URLs, logs, analytics and events. `[auto: npm test, for known secret formats in the files, browser storage and log lines only]`
- **SEC-07 · MUST** — Put only public `VITE_*` values in the frontend build; never a service-role, database or Vault key. `[auto: npm test, for the setting names, and build:production, for the Supabase key only]`
- **SEC-08 · MUST** — Return safe errors. Never expose stack traces, server text or secrets. `[auto: npm test, for database error text and the sign-in service only]`

## Audit

- **SEC-09 · MUST** — Audit on the server: create, update, delete, approve, archive, restore, export, secret write, secret reveal and access-policy changes, plus successful and denied access to sensitive resources. `[auto: npm test, for database functions that signed-in users call only: one call each, plus create, update, archive and restore where the function saves records]`
- **SEC-10 · MUST** — Give each audit event the actor, hotel/department scope, resource reference, action, outcome, server timestamp and correlation ID. Never record a secret value, token or credential. `[auto: npm test, for the event fields only]`
- **SEC-11 · MUST** — Keep audit records append-only with restricted, explicitly scoped readers, and log the readers' own access. `[auto: npm test]`
- **SEC-12 · MUST** — Refuse to release a secret when the audit cannot be stored. Other security-critical changes record their audit in the same transaction, or in a durable outbox, before reporting success. `[auto: npm test, for database functions, except restore, and secret release only]`
- **SEC-13 · MUST** — Define retention, backup and monitoring of audit records before production use. `[manual]`
- **SEC-14 · MUST** — Filter a module's audit API to its own namespace on the server, before ordering and paging. A frontend filter is not a boundary. Record audit-reader access in the owning module's namespace. `[auto: npm test, for the Vault reader only]`
- **SEC-15 · MUST** — Never let module audit permission expose platform events or another module's events. Session, staff-access and bootstrap events stay platform-owned; preserve existing audit history and do not reclassify it. A shared audit table is allowed only behind scoped server APIs, and no audit aggregation across modules is authorized by default. `[auto: npm test, for the Vault reader only]`
- **SEC-16 · MUST** — Read platform events only through `workstel_admin_list_audit(p_limit)`: platform developers only; `platform.*`, `staff.access.*` and `staff.module-access.*` only, filtered on the server before ordering and the limit (1–100); its own access recorded as `platform.audit.read` (success or denied). It adds the name and email of the actor and the affected user, as the [decision](../decisions/approved.md#audit-log-names-people-and-shows-access-changes--1-january-2027) describes. It never returns session, Vault or other module events, and module audit permission does not grant it. `src/admin` uses no other reader. `[auto: npm test]`

## Password Vault

- **SEC-17 · MUST** — Keep secret values in the dedicated encrypted backend with separate key management. The portal stores only metadata and secret references. `[auto: npm test, for encrypted storage only]`
- **SEC-18 · MUST** — Keep accounts private by default; only the owner shares, edits or archives, subject to staff capabilities. A recipient reads, cannot reshare, and must remain enabled at the same hotel. `[auto: npm test]`
- **SEC-19 · MUST** — Never let audit permission or the developer role grant read access to an account or its secret. `[auto: npm test]`
- **SEC-20 · MUST** — Follow the [ownership policy](../decisions/approved.md#vault-ownership-continuity--4-november-2026) for transfers and department shares, and audit them as `vault.ownership.*` and `vault.share.department.*`. A transfer never re-encrypts a secret. `[auto: npm test, for access, encryption and audit actions only]`
