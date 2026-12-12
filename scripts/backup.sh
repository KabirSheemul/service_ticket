#!/usr/bin/env bash
set -euo pipefail

if [[ -z "${DATABASE_URL:-}" ]]; then
  echo "DATABASE_URL is required" >&2
  exit 1
fi

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUPS="${ROOT}/backups"
mkdir -p "${BACKUPS}"
TIMESTAMP="$(date +%Y%m%d-%H%M%S)"
OUT="${BACKUPS}/serviceticket-${TIMESTAMP}.dump"

pg_dump --format=custom --dbname="${DATABASE_URL}" --file="${OUT}"
echo "Wrote ${OUT}"