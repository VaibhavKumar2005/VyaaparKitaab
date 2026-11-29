#!/usr/bin/env bash
set -u
INPUT="$(cat || true)"
ROOT_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
if [ -z "$INPUT" ] || printf '%s' "$INPUT" | grep -q '\.py'; then
  if [ -x "$ROOT_DIR/.venv/bin/ruff" ]; then
    "$ROOT_DIR/.venv/bin/ruff" check "$ROOT_DIR/backend" "$ROOT_DIR/tests" "$ROOT_DIR/scripts" "$ROOT_DIR/AI" >&2 || true
  fi
fi
printf '{}\n'
