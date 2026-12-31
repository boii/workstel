# Delivery rules (REL)

How to read these rules: [README.md](README.md). Commands and tooling: [ENGINEERING.md](../ENGINEERING.md). Server steps and release records: [DEPLOYMENT.md](../DEPLOYMENT.md).

## Code

- **REL-01 · MUST** — Write code, comments, documentation, API fields, event names and error codes in English. Use camelCase for variables and functions, PascalCase for components and types, kebab-case for module IDs. `[manual]`
- **REL-02 · MUST** — Run `npm run format`, then `npm run check` before delivery. List a new test file in the `test` script of `package.json`. CI runs the same command. `[auto: npm run check; modules:check, for unlisted tests]`

## Branch, review and release

- **REL-03 · MUST** — Work on a feature branch, with focused commits and conventional commit messages, and push without rewriting remote history. Do not open pull requests. The branch is reviewed, then merged straight into `main`. `[manual]`
- **REL-04 · MUST** — Merge to `main` and deploy only after an independent review and the owner's approval. `[manual]`
- **REL-05 · MUST** — Check staged changes for credentials, production data and build output before committing. `[manual]`
- **REL-06 · MUST** — Never edit an applied migration; add a new one. `[manual]`
- **REL-07 · MUST** — Before releasing a module, add focused domain, API and event tests, and complete its `ACCEPTANCE.md` with evidence, including the UI checks. `[manual]`
- **REL-08 · MUST** — Claim only what was verified. Name what was not tested. Never describe authorization, SSO, event delivery, secret storage or a release as done before it is implemented and checked. `[manual]`

## What the automated checks do not prove

`modules:check` validates identities, names, publishers, required files, matching locale keys and unlisted tests. `styles:check` rejects literal values that have a token, outlined buttons, raw Vuetify primitives and unapproved media queries. The last two apply only to `src/modules`, `src/users`, `src/admin`, `src/profile`, `src/auth` and the listed shared pages.

Passing them does not prove secure authorization, correct translations, accessibility, touch size, text fit, tab position, optional marks or correct business behaviour. Look at those yourself.
