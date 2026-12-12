FROM node:22-bookworm

WORKDIR /app

ARG API_URL=http://backend:4000
ENV API_URL=${API_URL}

RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY backend/package.json ./backend/
COPY backend/scripts ./backend/scripts
COPY backend/prisma ./backend/prisma
COPY frontend/package.json ./frontend/

RUN pnpm install --frozen-lockfile

COPY frontend ./frontend

RUN pnpm --dir frontend build

EXPOSE 3000

CMD ["pnpm", "--dir", "frontend", "exec", "next", "start", "-H", "0.0.0.0", "-p", "3000"]