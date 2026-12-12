FROM node:22-bookworm

WORKDIR /app

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/
COPY backend/scripts ./backend/scripts
COPY backend/prisma ./backend/prisma
COPY frontend/package.json ./frontend/

RUN pnpm install --frozen-lockfile

COPY backend ./backend

EXPOSE 4000

CMD ["pnpm", "--dir", "backend", "exec", "tsx", "src/server.ts"]