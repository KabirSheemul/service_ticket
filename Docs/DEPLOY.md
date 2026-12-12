# Production deployment (Phase 1)

Phase 1 is **one shop**, **one database**, and **two application processes** (frontend and backend). Postgres stores data; uploads live under the repository `data/` directory, mounted into the backend container at `/app/data` (see `backend/src/lib/storage.ts`).

## Prerequisites

- Docker with Compose v2 on the VPS
- A domain (optional for first boot; HTTP on the published frontend port works for smoke tests)
- `pg_dump` on the host for backups (PostgreSQL client tools)

## Configure environment

From the repository root:

```powershell
copy deploy\.env.example deploy\.env
```

Edit `deploy/.env`:

- Set `POSTGRES_PASSWORD`, `DATABASE_URL`, `SESSION_SECRET` (at least 32 characters), and `SEED_OWNER_PASSWORD`.
- Keep `API_URL=http://backend:4000` so the frontend container talks to the backend on the Docker network.
- Set `PUBLIC_PORT` to the host port you will expose behind your reverse proxy (default `3000`).

`DATABASE_URL` uses the hostname `postgres` for containers. For **host** tools (backup script, `psql` from the VPS), use `127.0.0.1` and `POSTGRES_PORT` instead of `postgres`.

## Build and start

```bash
docker compose -f deploy/docker-compose.prod.yml up -d --build
```

Compose starts three services: `frontend`, `backend`, and `postgres`. The frontend port is published as `${PUBLIC_PORT}:3000`. Postgres and the backend API are bound to `127.0.0.1` for the reverse proxy and local administration.

## Database migrations and seed (once)

Run inside the backend container (working directory `/app/backend`):

```bash
docker compose -f deploy/docker-compose.prod.yml exec backend pnpm exec prisma migrate deploy
docker compose -f deploy/docker-compose.prod.yml exec backend pnpm exec prisma db seed
```

`SEED_OWNER_PASSWORD` must be set in `deploy/.env` before seeding. Re-run seed only when you intend to reset seed data.

## HTTPS reverse proxy

Put **Caddy** or **nginx** on the public host. Terminate TLS on your domain, then:

| Path | Upstream |
| --- | --- |
| `/api` | `http://127.0.0.1:4000` (backend) |
| `/` | `http://127.0.0.1:<PUBLIC_PORT>` (frontend) |

Browsers call `/api` on the **same origin** as the UI; Next.js rewrites those requests to the backend using `API_URL` inside the frontend container.

### Caddy (example)

```
yourshop.example.com {
  handle /api/* {
    reverse_proxy 127.0.0.1:4000
  }
  reverse_proxy 127.0.0.1:3000
}
```

### nginx (example)

```nginx
location /api/ {
  proxy_pass http://127.0.0.1:4000;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}

location / {
  proxy_pass http://127.0.0.1:3000;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  proxy_set_header X-Forwarded-Proto $scheme;
}
```

Adjust ports if `PUBLIC_PORT` is not `3000`.

## Nightly backups

Schedule these commands to run **nightly** (for example 02:00 local time). Backups use PostgreSQL custom format (`pg_dump --format=custom`) and write files under `backups/`:

`serviceticket-<yyyyMMdd-HHmmss>.dump`

On the VPS, export `DATABASE_URL` with a **host** URL, for example:

```
postgresql://serviceticket:YOUR_PASSWORD@127.0.0.1:5432/serviceticket
```

Linux (cron):

```bash
0 2 * * * cd /path/to/serviceticket && DATABASE_URL='postgresql://...' ./scripts/backup.sh
```

Windows (Task Scheduler):

```powershell
powershell -File C:\path\to\serviceticket\scripts\backup.ps1
```

(Set `DATABASE_URL` in the task environment.) Scripts exit with an error if `DATABASE_URL` is empty. Do not commit `.dump` files.

## Uploads volume

`deploy/docker-compose.prod.yml` mounts `<repo>/data` to `/app/data` in the backend container so uploaded files persist across container restarts. Create `data/` on the host if needed.