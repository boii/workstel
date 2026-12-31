# Workstel rules

The current rules, one topic per file.

Scope: creating a module, manifest, data and API (MOD-01 to MOD-09, MOD-14 to MOD-23, MOD-29 to MOD-31) are mandatory for all **new** modules; do not rework an existing module for them unless that is requested. All other rules apply everywhere.

| File                           | IDs | Covers                                                          |
| ------------------------------ | --- | --------------------------------------------------------------- |
| [security.md](security.md)     | SEC | Sign-in, permissions, secrets, audit, Vault                     |
| [modules.md](modules.md)       | MOD | Creating a module, manifest, isolation, data, API, availability |
| [ui.md](ui.md)                 | UI  | Look, colour, page layout, screen sizes, accessibility          |
| [components.md](components.md) | CMP | Tabs, filters, lists, buttons, dialogs, forms, messages         |
| [wording.md](wording.md)       | TXT | Language, fixed terms, dates, numbers                           |
| [delivery.md](delivery.md)     | REL | Code style, checks, commits, review, release                    |

The owner's [approved policies](../decisions/approved.md) and [contracts](../decisions/contracts.md) stay in force in full; a rule here only summarizes them, and the original text wins.

Not rules: [open decisions](../decisions/open.md), [known issues](../known-issues.md) (pages that do not follow a rule yet) and [DESIGN_REFERENCE.md](../DESIGN_REFERENCE.md) (measurements and history).

## How to read a rule

> **UI-20 · MUST** — One instruction. How: the shared part to use. Except: the only allowed exceptions. `[auto: styles:check]`

- **MUST** has no exception other than the ones it names. **SHOULD** may be left out for a reason that you state in the review request.
- `[auto: …]` names the command or test that fails when the rule is broken. It may cover only part of the rule; the text says so.
- `[manual]` is not checked by any tool. Check it yourself and record the result in the module's `ACCEPTANCE.md`.
- Cite the ID in commits, reviews and questions: "breaks CMP-14".

## How to change a rule

1. The owner approves a new rule or a changed meaning. Until then it goes in [open decisions](../decisions/open.md), not here.
2. Change the rule in the same commit as the code that follows it, and record the reason in [decisions](../decisions/README.md), or in DESIGN_REFERENCE.md for design.
3. One rule is one instruction that can be answered with yes or no. A prohibition also says what to do instead.
4. Write a rule in one place. Other files refer to its ID.
5. IDs are permanent. Give a new rule the next free number, whatever its position, and never reuse the number of a removed rule.
