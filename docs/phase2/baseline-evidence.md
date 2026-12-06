# Plan 0 — Baseline Evidence

Date: 2026-12-06 (Asia/Manila)
Branch: `phase-2` (from `main`, 5 commits, HEAD `f180cb0`)
Database: own Supabase project `project-sentinel`, Singapore (ap-southeast-1), project ref `pnovpuaofzlsswybxtxj`

## Versions

- Node v26.13.1, npm 11.20.0, Git 2.54.0.windows.1
- psql (PostgreSQL) 19.0, pg_dump (PostgreSQL) 19.0
- PostgreSQL server 17.12 (from `select version()` and `/api/health`)
- Vite v6.4.6

## Row counts and integrity (npm run test, 2026-12-06, after Plan 0 fixes)

- 26 assertions passed, 0 failed. All 10 tables exist.
- 0 orphans on 7 foreign-key checks.
- departments 12; staff, citizens, businesses, business_permits, complaints, service_requests, assets 1000 each; facilities 500. Total 7512.
- `sql/02_etl_ingest.sql` was reported done on 2026-12-06 with no output pasted, so it is not output-verified here. It is safe to re-run (`CREATE OR REPLACE`).

## RBAC tests (npm run test:rbac, 2026-12-06, after Plan 0 fixes)

- 3 assertions passed, 0 failed. dba_admin SELECT count 1000.
- Tests 1-2 passed via "permission denied to set role" (42501), because postgres is only a member of dba_admin. The INSERT/DROP as those roles was not directly exercised. Direct-login isolation proof is a possible Phase 2 improvement, not a Plan 0 blocker.

## Build

- `npm run build` passed: server `tsc`, app `tsc && vite build`, 1598 modules transformed, built in 16.23s, no TypeScript errors.

## Backup (Plan 0 restore point)

- File: `backups/sentinel_backup_plan0.dump` (gitignored, not committed)
- Created: 2026-12-06 19:10:24, `pg_dump --format=custom --compress=9 --schema=public`, dumped from PostgreSQL 17.12 by pg_dump 19.0
- Verified: `pg_restore --list` succeeded, 120 TOC entries, all 10 tables with data
- SHA-256: `7C1C4547A50AF458AD04E183FE86AE3ADD9E6C6A668B5ECF14485BC7FD326FCB`

## Plan 0 fixes verified live

1. Project ref: `server/src/db.ts` line 29 uses `pnovpuaofzlsswybxtxj`. Grep for the old suffix `rurwclxntkxwmwgaszkk` in `server/src/*.ts` returned nothing.
2. Audit INSERT grant: `sql/01_schema_rbac.sql` grants INSERT-only on `system_audit_logs` plus USAGE on its sequence to `app_readwrite`. Applied to the live database: `GRANT`, `GRANT`. Live proof: SQL Runner SELECT as `app_readwrite` returned count 1000, and `/api/audit/logs` returned audit_id 2 (ETL row 1, Plan 0 test row 2) with `SQL_RUNNER`, `DDL`, `app_readwrite`, `SUCCESS`.
3. Audit failures surfaced: both `.catch(() => {})` blocks in `server/src/index.ts` now log `[Audit Log] Failed to write audit record:`.
4. Guardrails: unconfirmed `DROP TABLE public.citizens;` returned `{"error":"Destructive SQL requires confirmDestructive: true."}`. Multi-statement `SELECT 1; SELECT 2;` returned `{"error":"Multi-statement SQL is not allowed. Send one statement at a time."}`. Neither reached the database.
5. Health: `/api/health` returned HEALTHY, 414ms, PostgreSQL 17.12.
6. `.env.example`: section numbering fixed (1-5), placeholders added for `DATABASE_URL_TEST` and `LOCAL_DATABASE_URL`. No real values in the template.

## Known defects found, NOT fixed in Plan 0

- Data Viewer `search` parameter is sent by the frontend but ignored by `GET /api/data/:table`. Fix in Plan 5.
- Role switching in the UI is client-side only. Any user can select `dba_admin`. Classroom-demo limitation, not authentication. Stated, not hidden.
- The server loads `.env` at startup. After changing `.env`, the server must be fully restarted; a stale `audit_readonly` pool failed with password authentication until restart on 2026-12-06, even though a direct psql login with the same password worked.
- The database password (`DB_PASSWORD`) was visible in a screenshot shared on 2026-12-06. No value is recorded here. DB_PASSWORD was exposed in a screenshot on 2026-12-06, rotation completed the same day, verified by a fresh HEALTHY check, and no value was recorded.

## Files changed in Plan 0

- `sql/01_schema_rbac.sql` (audit-INSERT grant only)
- `server/src/index.ts` (audit logging + guardrails)
- `.env.example` (numbering + test/local placeholders)
- `docs/phase2/baseline-evidence.md` (this file)
- Not committed: 18 regenerated `etl/data/*` files (by design) and the backup `.dump` file (gitignored).