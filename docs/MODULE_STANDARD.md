# Workstel module standard

This page moved. The rules are now numbered, one topic per file, in [docs/rules](rules/README.md). The page stays because applied migrations, release records and code comments refer to it. Do not add rules here.

| Old section                                                              | Now in                                                                                  |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------- |
| Create a module, Required files, Manifest and integration                | [modules.md](rules/modules.md)                                                          |
| Shared data and API                                                      | [modules.md](rules/modules.md), [approved policies](decisions/approved.md) D-04 to D-06 |
| Security and audit                                                       | [security.md](rules/security.md)                                                        |
| Language and code                                                        | [wording.md](rules/wording.md), [delivery.md](rules/delivery.md)                        |
| Automated gates and review                                               | [delivery.md](rules/delivery.md)                                                        |
| Module availability                                                      | [modules.md](rules/modules.md)                                                          |
| Approved API and audit policy, Private-by-default Vault, Vault ownership | [approved policies](decisions/approved.md)                                              |

## Module isolation

Rules: [modules.md](rules/modules.md#isolation) MOD-10 to MOD-13, and [security.md](rules/security.md#audit) SEC-14 to SEC-16 for audit readers. Approved access: [contracts](decisions/contracts.md).

## UI/UX rulebook

- Look, colour, layout, screen sizes, keyboard: [ui.md](rules/ui.md)
- Tabs, filters, lists, buttons, dialogs, forms, messages: [components.md](rules/components.md)
- Wording, dates and numbers: [wording.md](rules/wording.md)
- Not followed yet: [known issues](known-issues.md)
- Open decisions: [open.md](decisions/open.md)
