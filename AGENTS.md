# Workstel contributor instructions

Hotel operations workspace: Vue 3, TypeScript, Vite and Vuetify on Cloudflare Pages, with self-hosted Supabase. These instructions apply to every task. Detailed rules are numbered and live in [docs/rules](docs/rules/README.md).

## Never

1. Never treat hidden UI as authorization. The server checks permission and hotel/department scope on every call (SEC-02).
2. Never put passwords, tokens, keys or production data in code, commits, logs, URLs or browser storage (SEC-06).
3. Never read another module's tables or import its internals. Cross-module access needs an approved contract (MOD-10, MOD-11).
4. Never translate or reformat what people entered (TXT-04).
5. Never edit a migration that has been applied; add a new one (REL-06).
6. Never merge to `main` or deploy without the owner's approval (REL-04).
7. Never claim that something works, is secure or is released without having verified it (REL-08).
8. Never change the approved look, navigation or UI framework on your own initiative (UI-01).

## Read before you change

| You are about to change                                  | Read first                                                                                                                                         |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Any screen, style or layout                              | [ui.md](docs/rules/ui.md)                                                                                                                          |
| A list, filter, button, dialog, form or message          | [ui.md](docs/rules/ui.md) and [components.md](docs/rules/components.md)                                                                            |
| Any text, date, number or translation                    | [wording.md](docs/rules/wording.md)                                                                                                                |
| A module, manifest, API, migration or shared data        | [modules.md](docs/rules/modules.md) and [security.md](docs/rules/security.md)                                                                      |
| Sign-in, sessions or access                              | [security.md](docs/rules/security.md) and [SESSION_AUTH.md](docs/SESSION_AUTH.md)                                                                  |
| Password Vault                                           | [security.md](docs/rules/security.md), [VAULT_BACKEND_DESIGN.md](docs/VAULT_BACKEND_DESIGN.md) and [VAULT_OPERATIONS.md](docs/VAULT_OPERATIONS.md) |
| Page addresses or navigation                             | [ROUTING.md](docs/ROUTING.md)                                                                                                                      |
| Tests, commits, review or a release                      | [delivery.md](docs/rules/delivery.md)                                                                                                              |
| A page listed in [known-issues.md](docs/known-issues.md) | That entry; fix it in the same change                                                                                                              |

## Commands

- `npm run module:new -- <module-id> "<English title>"` creates a module.
- `npm run format`, then `npm run check`, before every delivery.

## When rules collide

The UI rules win over [DESIGN_REFERENCE.md](docs/DESIGN_REFERENCE.md). The owner's original text in [approved.md](docs/decisions/approved.md) and [contracts.md](docs/decisions/contracts.md) wins over a rule that summarizes it; ask the owner when the two really conflict. If a rule contradicts the code, or two rules contradict each other, do not pick one silently: check [open decisions](docs/decisions/open.md), follow the interim instruction there, or ask the owner.

Work in this repository also follows [the project skill](.agents/skills/workstel-development/SKILL.md). Keep the change within the requested scope; do not turn the repository into a monorepo unless that is requested.
