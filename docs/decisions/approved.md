# Approved policies

Original text of the owner's decisions, in force in full. [security.md](../rules/security.md) and [modules.md](../rules/modules.md) summarize them; this text wins if the two differ.

## API and audit policy — 1 November 2026

Rules: SEC-05, SEC-06, SEC-09 to SEC-13.

Use authenticated internal APIs for Workstel. No public or anonymous operational API is planned. Add external integrations only for a defined business need with separately scoped service identities.
Production audit is mandatory, not optional. Record successful and denied access to sensitive resources, metadata mutations, archive/restore, secret writes/reveals, exports, and access-policy changes.
Each audit event must include actor identity, hotel/department scope, resource reference, action, outcome, server timestamp, and correlation ID. Never record secret values, tokens, or credentials.
Persist audit records on the server with append-only protections and restricted read access. Audit readers must have explicit scope and their access must itself be logged. Define retention, backup, and monitoring policies before production.
Secret release must fail closed if durable auditing is unavailable. Other security-critical changes require transactional audit recording or a durable outbox before acknowledging success.
The demo Vault activity display is held in memory. Production uses server audit records; the audit reader requires scoped audit permission and records its own access.

## Private-by-default Vault policy — 1 November 2026

Rules: SEC-02, SEC-18, SEC-19.

The user selected private accounts by default with explicit owner sharing. This replaces inherited department visibility for Vault account records. Recipients get read-only access to specifically shared accounts, cannot reshare, and must remain enabled at the same hotel. Only owners may edit/archive/share, subject to staff capabilities. Server permission checks are mandatory; UI hiding is not enforcement. Audit capability must not confer account or secret read access. Database/server operators remain trusted administrators; application privacy is not end-to-end encryption against them.

## Vault ownership continuity — 4 November 2026

Rule: SEC-20.

Owners may transfer an account to a colleague who can edit in the account's department, optionally keeping read-only access, and may share it read-only with whole departments at the same hotel (every enabled reader of that department can view and reveal it). Platform developers may list and transfer the accounts a user owns for offboarding; this does not give developers read access, and accounts the new owner cannot edit are reported and left in place. All transfers and department shares are audited as `vault.ownership.*` and `vault.share.department.*`. The encryption context keeps the owner recorded when the account was created (`secret_owner_id`), so transfers never re-encrypt or lose passwords.

## New accounts start with a display name — 9 November 2026

Rule: SEC-21.

Migration `202611090002_staff_names`. A new account starts with a display name. A trigger on `auth.users` copies `full_name` (or `name`) from the sign-up metadata into the new profile, for Google sign-ups and for developer-created accounts (the `workstel-users` function sends the required Add user name as `user_metadata.full_name`). Names are trimmed, limited to 80 characters and dropped when they contain control characters; a failure never blocks sign-up. Existing profiles are not changed, and staff can edit the name in Settings → Profile.

## Module API and record types follow the code — 31 December 2026

Rules: MOD-29, MOD-30, MOD-31.

The owner decided that three written rules that the code does not follow change to what the code does. Reason: the modules in use already work this way, and rebuilding modules in use would bring staff no benefit. No module changes for this. Before this, no module used D-04 or D-05 as written, and only Password Vault and the module template followed D-06.

- **D-04 API address.** Replaces "API prefix: /api/v1/modules/<module-id>." Modules call named Supabase functions through `moduleRpc`. Password Vault uses its own `vaultRpc`, and the `workstel-vault` server function for secrets.
- **D-05 Error shape.** Replaces "Responses use {data, meta, error}" and "Errors contain code, messageKey, fieldErrors and correlationId." Module functions return `{data}`, with `meta` when there is something to add, or `{error: 'CODE'}`. The `workstel-vault` server function, and the platform's own `workstel-users`, return `{error: {code, reference}}`. Never exposing stacks or secrets (SEC-08) stays, and so do correlation IDs in audit events (SEC-10).
- **D-06 Base record type.** Replaces "Domain records extend BaseRecord." The type is optional.

## Touch size of links, heading actions on phones, module names — 31 December 2026

Rules: UI-27, UI-28, TXT-07.

The owner followed the proposals for the three remaining open decisions.

- **D-01 Touch size of text links.** A text link that is the only way to open something has a 44px touch area; a link inside a sentence, or one that repeats a button in the same row, has at least 24px. Reason: staff mis-tap small links on phones. Applied with one addition: 24px is also enough when a 44px control in the record's details opens the same thing, which keeps the website line in the Vault list compact. The owner was told about this addition before allowing the merge.
- **D-02 Secondary heading actions on phones.** A phone shows at most two; more go into one `ActionMenu`. Reason: the list starts higher on the screen. The cost is one more tap for the actions in the menu.
- **D-03 Module names in Indonesian.** The present mix of English and Indonesian names stays. Reason: no sign that staff are more used to translated names; ask the owner again if there is.
