# Engineering workflow

Use Node.js 24 and npm. Commit package-lock.json and install with npm ci in clean environments.

## Daily commands

- npm run dev: local preview.
- npm run format: format maintained source and documentation.
- npm run lint: Vue/TypeScript/JavaScript lint checks.
- npm run check: formatting, lint, module contract checks, generator tests, type checking and production build.
- npm run module:new -- <module-id> "<English title>": scaffold a module.

## Skills

The project-local .agents/skills/workstel-development/SKILL.md is the primary skill for implementation.
Use focused Vue/TypeScript, accessibility, debugging or code-review skills only when the task needs them; preserve Workstel's approved material and module rules.
AGENTS.md contains always-applicable instructions; SKILL.md provides a task-specific workflow. Automated checks enforce mechanical rules.
Do not treat a skill as a substitute for runtime validation, authorization tests or manual visual inspection.

## Architecture

The backend is self-hosted Supabase on the hotel server, the frontend is hosted on Cloudflare Pages, and SSO is Google sign-in through Supabase Auth (see SESSION_AUTH.md). If a monorepo is ever requested, the destinations are apps/web/src/modules, apps/api/src/modules, packages/contracts and packages/ui.

## Review

Commits, branches, review and release follow [delivery.md](rules/delivery.md). CI uses the same npm run check command as local development.

## Dependency review

The initial dependency review found no advisories in production dependencies with npm audit --omit=dev.
The development lint toolchain currently reports moderate minimatch glob-pattern denial-of-service advisories. No compatible upstream fix was available in the installed toolchain at review time; do not apply npm audit fix --force or a cross-major minimatch override without compatibility testing.
