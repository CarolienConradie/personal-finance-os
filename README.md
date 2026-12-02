# Personal Finance OS

[![CI](https://github.com/CarolienConradie/personal-finance-os/actions/workflows/ci.yml/badge.svg)](https://github.com/CarolienConradie/personal-finance-os/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-All_rights_reserved-orange.svg)](LICENSE)

**[Open the live demo](https://personal-finance-demo-nine.vercel.app/)** — no account needed; choose *Enter hosted demo* on the sign-in screen. Synthetic data, and every change is refused server-side.

A personal finance dashboard and ledger built with Next.js 16, React 19, TypeScript, Prisma, Tailwind CSS, and PostgreSQL/Neon.

The app tracks accounts, transactions, budgets, cash flow, income, savings, goals, imports, credit health, and reports. It also supports a hosted, read-only portfolio demo with one-click demo login.

## Project structure

- `web/` — Next.js application, Prisma schema, migrations, seed data, and scripts.
- `web/prisma/` — PostgreSQL schema, migration history, and demo seed data.
- `web/src/app/` — routes and server actions.
- `web/src/components/` — dashboard and legacy UI components.
- `web/src/lib/` — Prisma client, auth, sessions, dashboard calculations, and helpers.

## Features

- Dashboard with spendable cash, net worth, cash flow, budget, savings, goals, and account panels.
- Monthly budgets with fixed envelopes, previous-month under/over spend, and a current-plus-past usage chart.
- Ledger pages for accounts, transactions, budgets, income, cash flow, savings, credit cards, credit health, goals, imports, calendar, reports, and settings.
- Payslip PDF rereading, CSV/TXT imports with dedupe and category suggestions, and scheduled/inferred cash-flow reminders.
- Server-side sessions with hashed session IDs.
- One-click demo login for the public read-only deployment.
- Server-enforced read-only mode that blocks mutating `/api/v1` requests.
- Prisma-backed PostgreSQL persistence with a Neon serverless adapter.

## Screenshots

From the hosted read-only demo workspace. The demo uses synthetic data and blocks all changes.

| Login | Dashboard |
| --- | --- |
| [<img src="docs/screenshots/demo-login.png" alt="Demo login" width="640">](docs/screenshots/demo-login.png) | [<img src="docs/screenshots/demo-dashboard.png" alt="Demo dashboard" width="640">](docs/screenshots/demo-dashboard.png) |

| Budget | Cash flow |
| --- | --- |
| [<img src="docs/screenshots/demo-budget.png" alt="Demo budget" width="640">](docs/screenshots/demo-budget.png) | [<img src="docs/screenshots/demo-cash-flow.png" alt="Demo cash flow" width="640">](docs/screenshots/demo-cash-flow.png) |

| Calendar & reminders |
| --- |
| [<img src="docs/screenshots/demo-calendar.png" alt="Demo calendar and reminders" width="640">](docs/screenshots/demo-calendar.png) |

## Quick start

Requires Node.js 20.19+ and pnpm 9.12+.

```bash
cd web
cp .env.example .env
# Set DATABASE_URL and DATABASE_URL_UNPOOLED in .env (install runs prisma generate, which needs them)
pnpm install
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Open `http://localhost:3000`. Do not use `http://127.0.0.1:3000`; Next 16 dev assets and HMR fail on the loopback IP.

The old SQLite database is no longer the runtime source of truth. Demo data lives in `web/prisma/seed/demo-data.sql` and is imported into PostgreSQL by `pnpm db:seed`.

## Environment

Key variables are documented in `web/.env.example`:

- `DATABASE_URL` — pooled Neon connection string.
- `DATABASE_URL_UNPOOLED` — direct Neon connection string, preferred for migrations and seed scripts.
- `FINANCE_DEPLOY_MODE` — `owner` or `demo`.
- `FINANCE_OWNER_EMAIL`, `FINANCE_OWNER_PASSWORD`, `FINANCE_OWNER_NAME` — owner seed account.
- `FINANCE_DEMO_EMAIL`, `FINANCE_DEMO_PASSWORD`, `FINANCE_DEMO_NAME` — public demo seed account.

Never commit `.env` or real database credentials.

## Deployment

Use two separate Vercel projects and two separate Neon databases:

| Deployment | Mode | Access |
| --- | --- | --- |
| Owner | `FINANCE_DEPLOY_MODE=owner` | Private, unpublicised URL |
| Portfolio demo | `FINANCE_DEPLOY_MODE=demo` | Public URL, read-only |

The app has no tenant isolation. Never point both deployments at the same database.

In production, any deployment without an explicit `owner` mode is treated as demo and blocks all mutating `/api/v1` requests. The demo deployment also sends `x-robots-tag: noindex, nofollow`. Workspace reset is disabled over HTTP.

For each Vercel project, set the root directory to `web`, add the database and deployment variables, and use this build command:

```bash
pnpm vercel-build
```

After the first migration, run `pnpm db:seed` locally against that deployment's database once. See `web/README.md` for the detailed deployment checklist.

## Commands

Run these from `web/`:

- `pnpm dev` — start the dev server.
- `pnpm build` — production build.
- `pnpm start` — start the production server.
- `pnpm lint` — ESLint.
- `pnpm typecheck` — TypeScript check.
- `pnpm test` — Vitest.
- `pnpm db:migrate` — apply migrations.
- `pnpm db:seed` — import demo data and create the configured seed user.
- `pnpm db:setup` — migrate, then seed.
- `pnpm db:user` — create or update a user with `FINANCE_PASSWORD`.

## License

All rights reserved (viewing only). See [LICENSE](LICENSE).
