# Personal Finance OS — web app

Next.js dashboard and ledger for personal finance, built with Prisma and PostgreSQL/Neon.

## Local development

Requires Node.js 20.19+ and pnpm 9.12+.

```bash
pnpm install
cp .env.example .env
# Set DATABASE_URL / DATABASE_URL_UNPOOLED in .env
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Use `http://localhost:3000`, not `http://127.0.0.1:3000`; Next 16's dev assets and HMR fail on the loopback IP.

The old SQLite database is no longer the runtime source of truth. Data for the hosted demo is stored in `prisma/seed/demo-data.sql` and imported into PostgreSQL by `pnpm db:seed`.

## Budget behavior

Budget envelopes do not roll over. A new month starts with the same planned amounts as the current plan, and each envelope shows the prior month's under/over spend. The budget usage chart covers the current month and previous months; a month without its own saved plan is measured against the last plan saved before it, or shown without one if there is none.

## Deployment model

Use two separate Vercel projects and two separate Neon databases.

| Deployment | `FINANCE_DEPLOY_MODE` | Seed account vars | Access |
| --- | --- | --- | --- |
| Public portfolio demo | `demo` | `FINANCE_DEMO_EMAIL`, `FINANCE_DEMO_PASSWORD`, `FINANCE_DEMO_NAME` | Public URL, read-only, no login needed |
| Owner app | `owner` | `FINANCE_OWNER_EMAIL`, `FINANCE_OWNER_PASSWORD`, `FINANCE_OWNER_NAME` | Private, unpublicised URL |

The app has no tenant isolation. Never point both deployments at the same database.

In production, any deployment without an explicit `FINANCE_DEPLOY_MODE=owner` is treated as demo and blocks all mutating `/api/v1` requests. The public demo also sends `x-robots-tag: noindex, nofollow`. Workspace reset is disabled over HTTP.

## Demo visitors and the nightly refresh

On the demo, anyone without a session is signed in to the demo account and sent to the page they asked for, so there is no login screen. `/login` still works.

Every night at 00:00 UTC, Vercel calls `/api/cron/refresh-demo` (see `vercel.json`). It reloads `prisma/seed/demo-data.sql`, moves every date forward by whole months so the data's last month becomes the current one, and removes anything dated after today. Users and sessions are kept.

It runs only when both locks agree: the deployment is in demo mode, and the database's settings say `demo_mode`. Seeding with `FINANCE_DEPLOY_MODE=demo` sets that flag. If the refresh answers 409, seed the demo database once more with that mode. The owner project gets the same schedule and answers 404.

## Vercel setup

For each Vercel project:

1. Set the framework preset to Next.js and the root directory to `web`.
2. Add `DATABASE_URL` (pooled Neon URL) and `DATABASE_URL_UNPOOLED` (direct Neon URL).
3. Set the build command to `pnpm vercel-build`, which runs `prisma migrate deploy` before `next build`.
4. Add the deployment-specific `FINANCE_DEPLOY_MODE` and account variables.
5. On the demo project only, add `CRON_SECRET`: a long random string. Vercel sends it with the nightly refresh.
6. Once after the first migration, run `pnpm db:seed` locally with that deployment's database URL.

Use a unique, strong password for each seed account. Do not commit `.env`.

## Scripts

- `pnpm dev` — start the dev server
- `pnpm build` — production build
- `pnpm lint` — ESLint
- `pnpm typecheck` — TypeScript check
- `pnpm test` — unit tests (Vitest)
- `pnpm test:db` — route and storage tests against a real Postgres. Set `TEST_DATABASE_URL` to a local database with `test` in its name: the tests empty it.
- `pnpm test:e2e` — browser tests (Playwright) against a production build, on the same test database. Run `FINANCE_DEPLOY_MODE=owner pnpm build` first.
- `pnpm db:migrate` — apply migrations
- `pnpm db:seed` — import demo data and create the configured seed user
- `pnpm db:setup` — migrate, then seed
- `pnpm db:user` — create or update a user with `FINANCE_PASSWORD`
