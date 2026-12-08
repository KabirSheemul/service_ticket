# ServiceTicket agents

Read `Docs/tickets/AGENT_RULES.md` before changing code.

This repo has two deployable packages:

- `frontend/` — Next.js App Router, TypeScript, Tailwind, shadcn/ui. Browser traffic stays on the frontend origin; `/api` is proxied to the backend in dev.
- `backend/` — Fastify, TypeScript, Prisma, Zod. PostgreSQL via Docker Compose.

Do not import across `frontend/` and `backend/`. The UI calls the API over HTTP only (`frontend/src/lib/api.ts`).