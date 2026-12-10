# Personal Finance OS

[![CI](https://github.com/CarolienConradie/personal-finance-os/actions/workflows/ci.yml/badge.svg)](https://github.com/CarolienConradie/personal-finance-os/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**Know what you can spend, not just what you spent.**

I built this for myself. Spreadsheets told me what had already happened. I wanted to know what I could safely spend this week without breaking a payment that's coming. Now I use it every day. My dad loves it too, and wants to use it himself.

**[Try the demo](https://personal-finance-demo-nine.vercel.app)**: it opens straight on the dashboard. The data is made up, it moves forward every night so it's always current, and nothing you change is saved.

[![The dashboard](docs/screenshots/demo-dashboard.png)](docs/screenshots/demo-dashboard.png)

## What it does

- **Dashboard**: net worth, what you can still spend this month, and when the next pay lands.
- **Budget**: a monthly plan in envelopes, checked against what you really spent.
- **Cash flow**: your main account's balance, day by day, up to the next payday.
- **Income**: upload a payslip PDF and it reads the gross, net, PAYE and UIF.
- **Bank statements**: import PDF, Excel or CSV statements. Duplicates are caught, and you check every row before it's saved.
- Also credit cards, credit score history, savings goals, a calendar of what's due, and a monthly report.

It's made for South Africa: rand, PAYE and UIF, tax-free savings, and paydays that move when the 25th is a public holiday.

| Budget | Cash flow | Income and payslips |
| --- | --- | --- |
| [<img src="docs/screenshots/demo-budget.png" alt="Budget">](docs/screenshots/demo-budget.png) | [<img src="docs/screenshots/demo-cash-flow.png" alt="Cash flow">](docs/screenshots/demo-cash-flow.png) | [<img src="docs/screenshots/demo-income.png" alt="Income and payslips">](docs/screenshots/demo-income.png) |

## How it's built

Next.js 16, React 19 and TypeScript, with Prisma on PostgreSQL (Neon) and Tailwind CSS. Vitest covers the logic and the API routes against a real Postgres, and Playwright clicks through the screens.

- One codebase runs two ways: `owner` for my own money, and `demo` for the public copy. The server refuses every change on the demo, so it can't be edited from the browser.
- Each request is checked against a live session in the database. Session tokens are stored hashed.
- The demo refreshes its own data each night ([`web/src/lib/demo-refresh.ts`](web/src/lib/demo-refresh.ts)).

## Run it yourself

You need Node.js 20.19+, pnpm 9.12+ and a PostgreSQL database.

```bash
cd web
cp .env.example .env   # then add DATABASE_URL and DATABASE_URL_UNPOOLED
pnpm install
pnpm db:setup          # create the tables and load the demo data
pnpm dev
```

Open http://localhost:3000. Use `localhost`, not `127.0.0.1`.

Every setting and the deployment steps are in [web/README.md](web/README.md).

## License

MIT. See [LICENSE](LICENSE).
