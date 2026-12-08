# ServiceTicket

Repair-shop operations platform (`frontend/` + `backend/`).

## Setup

1. Copy `.env.example` to `.env` and adjust secrets.
2. Start PostgreSQL: `pnpm db:up`
3. Install dependencies: `pnpm install`
4. Run dev (Next on port 3000, API on port 4000): `pnpm dev`

## Scripts

| Command | Description |
| --- | --- |
| `pnpm dev` | Run frontend and backend together |
| `pnpm typecheck` | Typecheck both packages |
| `pnpm test` | Run tests in both packages |
| `pnpm db:up` | Start Postgres via Docker Compose |

See `AGENTS.md` and `Docs/tickets/AGENT_RULES.md` for contributor rules.