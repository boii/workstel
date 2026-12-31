# Security rules (SEC)

How to read these rules: [README.md](README.md). Details: [SESSION_AUTH.md](../SESSION_AUTH.md), [VAULT_BACKEND_DESIGN.md](../VAULT_BACKEND_DESIGN.md) and [VAULT_OPERATIONS.md](../VAULT_OPERATIONS.md).

## Access

- **SEC-01 · MUST** — Show sign-in before any workspace content. A production build never enables the demo bypass. `[auto: npm test and build:production, for the demo bypass]`
- **SEC-02 · MUST** — Check permission and hotel/department scope on the server for every endpoint. Hiding UI is not authorization. `[manual]`
- **SEC-03 · MUST** — Take the actor, hotel and department scope from the authenticated session. Never trust an actor or a scope sent by the browser, and never invent IDs to make a write work. `[manual]`
- **SEC-04 · MUST** — Make frontend permission states mirror what the server allows. `[manual]`
- **SEC-05 · MUST** — Keep operational APIs internal and authenticated; no public or anonymous one. An external integration needs a defined business need and its own service identity with separate scope. `[manual]`
- **SEC-21 · MUST** — Give a new account a display name from its sign-up data as the [approved rule](../decisions/approved.md#new-accounts-start-with-a-display-name--9-november-2026) describes: trimmed, at most 80 characters, dropped when it holds control characters, and never blocking sign-up. Do not change existing profiles. `[auto: npm test, for the name itself]`

## Secrets and private data

- **SEC-06 · MUST** — Keep credentials, secrets and sensitive operational data out of source, commits, browser storage, URLs, logs, analytics and events. `[manual]`
- **SEC-07 · MUST** — Put only public `VITE_*` values in the frontend build; never a service-role, database or Vault key. `[auto: build:production, for the Supabase key only]`
- **SEC-08 · MUST** — Return safe errors. Never expose stack traces, server text or secrets. `[manual]`

## Audit

- **SEC-09 · MUST** — Audit on the server: create, update, delete, approve, archive, restore, export, secret write, secret reveal and access-policy changes, plus successful and denied access to sensitive resources. `[manual]`
- **SEC-10 · MUST** — Give each audit event the actor, hotel/department scope, resource reference, action, outcome, server timestamp and correlation ID. Never record a secret value, token or credential. `[manual]`
- **SEC-11 · MUST** — Keep audit records append-only with restricted, explicitly scoped readers, and log the readers' own access. `[manual]`
- **SEC-12 · MUST** — Refuse to release a secret when the audit cannot be stored. Other security-critical changes record their audit in the same transaction, or in a durable outbox, before reporting success. `[manual]`
- **SEC-13 · MUST** — Define retention, backup and monitoring of audit records before production use. `[manual]`
- **SEC-14 · MUST** — Filter a module's audit API to its own namespace on the server, before ordering and paging. A frontend filter is not a boundary. Record audit-reader access in the owning module's namespace. `[manual]`
- **SEC-15 · MUST** — Never let module audit permission expose platform events or another module's events. Session, staff-access and bootstrap events stay platform-owned; preserve existing audit history and do not reclassify it. A shared audit table is allowed only behind scoped server APIs, and no audit aggregation across modules is authorized by default. `[manual]`
- **SEC-16 · MUST** — Read platform events only through `workstel_admin_list_audit(p_limit)`: platform developers only, `platform.*` only, filtered on the server before ordering and the limit (1–100), with its own access recorded as `platform.audit.read` (success or denied). It never returns Vault or other module events, and module audit permission does not grant it. `src/admin` uses no other reader. `[manual]`

## Password Vault

- **SEC-17 · MUST** — Keep secret values in the dedicated encrypted backend with separate key management. The portal stores only metadata and secret references. `[manual]`
- **SEC-18 · MUST** — Keep accounts private by default; only the owner shares, edits or archives, subject to staff capabilities. A recipient reads, cannot reshare, and must remain enabled at the same hotel. `[manual]`
- **SEC-19 · MUST** — Never let audit permission or the developer role grant read access to an account or its secret. `[manual]`
- **SEC-20 · MUST** — Follow the [ownership policy](../decisions/approved.md#vault-ownership-continuity--4-november-2026) for transfers and department shares, and audit them as `vault.ownership.*` and `vault.share.department.*`. A transfer never re-encrypts a secret. `[manual]`
