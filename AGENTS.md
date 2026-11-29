# VyaaparKitaab Engineering Rules

## Non-Negotiable Invariants
- Never default `isDemoMode()` to `true` or silently fall back to `frontend/src/mock/` on API failure.
- Never weaken PostgreSQL `FORCE ROW LEVEL SECURITY`, `bind_rls_user_context()`, Fernet PII encryption, blind HMAC indexes, or `NUMERIC(12, 2)` / `Decimal` accounting.
- Never pass user-controlled values (passwords, filenames, IDs) into `subprocess` command-line arguments.
- Keep frontend components and backend services modular: do not grow `CustomerDashboard.tsx`, `BankingIncomeExplorer.tsx`, or `statement_importer.py` further; extract focused modules when touching them.
- Never commit `.env`, `CLAUDE.md`, secrets, or hardcoded credentials.

## Verification Gate (Required Before Finishing Any Task)
Run and report actual command output—never assume passing:
1. `.venv/bin/ruff check backend tests scripts AI`
2. `cd frontend && npm run build`
3. `ENV=testing PYTHONPATH=backend .venv/bin/pytest -q`
