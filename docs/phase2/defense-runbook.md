# Project Sentinel — Phase 2 Defense Runbook

Date written: 2026-12-07. Branch: `phase-2`. This runbook covers the live
defense only. It does not change any database, file, or schedule. Read the
honest limits at the end before presenting any number.

## Pre-flight (5 minutes before, do not skip)

1. Laptop on branch `phase-2`, working tree clean except the 18 regenerated
   `etl/data/*` files, which stay uncommitted by design. Never show `.env`
   on screen. Never paste a password or key into chat or a slide.
2. Start the server and the app in two terminals:
   `npm run dev:server` and `npm run dev:app`.
3. Open `http://localhost:5173` in the browser. Confirm the header shows
   HEALTHY and PostgreSQL 17.12. If it shows DOWN, check
   `http://localhost:3001/api/health` directly before touching anything else.
4. Have these open in tabs or files: `docs/live_defense_checklist.md`,
   `docs/performance_report.pdf`, `backups/restore_test.md`,
   `docs/phase2/compliance-decision.md`, `AI_AUDIT.md`.
5. The sandbox cluster (port 5444) is only needed if you re-run a Plan 2 or
   Plan 3 command live. Start it with:
   `pg_ctl -D "$env:USERPROFILE\sentinel-sandbox\data" -l "$env:USERPROFILE\sentinel-sandbox\logfile.txt" start`.
   If it is already running, do not start it again.

## 8-minute demo (timed)

| Minute | Show | Say | Fallback if it fails |
| --- | --- | --- | --- |
| 0:00–1:00 | DBA Overview tab. HEALTHY badge, 10 tables, 7,498 core records. | Phase 1 still works on the live Supabase project. These are the 1,000-row tables, not the 100,000-row sandbox. | Show `docs/phase2/baseline-evidence.md` and the health endpoint output. |
| 1:00–2:30 | RBAC Verifier tab, run the isolation tests. Then Data Viewer: switch the role to `app_readwrite`, open citizens, show the masked view banner and masked values. Switch back to `dba_admin` and show raw values. | The engine enforces the roles. The same table name reads masked for one role and raw for another, because the endpoint reads the compliance view for non-admin roles. | Use the recorded grant table in `docs/phase2/masking-evidence.md` and the 42501 proofs from Plan 4. |
| 2:30–4:00 | Performance tab. Point at the amber banner first, then Q1 cost 3001.32 to 12.08 and Q2 cost 5075.52 to 3591.20. | Measured in the sandbox at 100,000 rows. Never loaded on Supabase. The indexes were never created on Supabase. | Open `docs/performance_report.pdf` and the EXPLAIN files in `docs/phase2/explain-before/` and `explain-after/`. |
| 4:00–5:00 | Backup & Recovery tab. Latest manifest, SHA-256, schedule, PITR drill card. | The panel only reads manifests. It never runs a backup. The drill recovered all 500 committed rows. The whole incident took about 17 minutes, not 3. | Open `backups/restore_test.md` section 5. |
| 5:00–6:00 | Audit Trail tab. Show the DDL rows from the SQL Runner and the UPDATE row with `app_readwrite` as the database user. Expand one row and show old/new values. | Triggers write one faithful row per change. The audit table itself is not masked, by decision, and only `dba_admin` and `audit_readonly` can read it. | Open `docs/phase2/masking-evidence.md` and `docs/concurrency.md`. |
| 6:00–7:00 | SQL Runner. Type `DROP TABLE public.citizens;` as `dba_admin` and run it without ticking the checkbox. Show the 403 error. Then tick the checkbox only to show the button enables, and do NOT run it. Run `SELECT count(*) FROM public.citizens;` instead and show `audit_logged: true`. | The guardrail rejects unconfirmed destructive SQL before the engine sees it. A DELETE with a WHERE clause is normal DML and is not gated. | Show the Plan 0 live proofs in `docs/phase2/baseline-evidence.md`. |
| 7:00–8:00 | Performance tab. Click Explain with AI. Show the 503 message: the assistant is not configured because no real key exists. | The assistant explains evidence only. It never writes or executes SQL. A live explanation needs a real key in `.env`, which is optional and was not needed for any other proof. | Show the endpoint code in `server/src/index.ts` (`/api/ai/explain`) and the 503/400/502 paths that were proved. |

## 4-minute incident drill (timed, narrative + record)

Do NOT drop a live table during the defense. Present the drill from the
record, and re-run only the safe read-only checks live.

| Minute | Show | Say |
| --- | --- | --- |
| 0:00–1:00 | `backups/restore_test.md` section 5.1–5.2. Base backup 99,140 kB, WAL 0/04000028 to 0/04000160, then 500 permits inserted at T1. | The drill ran in a local sandbox, never on Supabase. |
| 1:00–2:30 | Section 5.2–5.3. The DROP, the archive anomaly, the failed first recovery, the manual WAL staging, the successful promotion at 21:05:19 with 1,500 permits and `pg_is_in_recovery()` false. | RPO 0 for committed rows. Replay and promote took about 3 seconds. The whole incident took about 17 minutes because the Windows archive/restore commands had to be diagnosed. Say both numbers, always. |
| 2:30–4:00 | Section 5.3 caveat and the schedule in section 7. | The archive/restore commands are not proven end to end. A clean 3-minute end-to-end claim needs the commands fixed and the drill re-run. The daily 02:00 backup task is installed; its first scheduled run is proved by a new manifest after 2026-12-07 02:00, which had not happened when this runbook was written. |

## Honest limits — say these if asked, do not improvise past them

- The 100,000-row data and the two Plan 2 indexes exist only in the sandbox.
  Supabase still has 1,000 rows per core table and no Plan 2 indexes.
- The scheduled backup had not run on schedule when this runbook was written.
  The task is installed and Ready; the proof is a manifest after 02:00.
- The AI assistant has never produced a live explanation. Its validation,
  503, and upstream-error paths are proved. No real Gemini key exists.
- `sql/02_etl_ingest.sql` was reported done in setup but its output was never
  pasted, so it is not output-verified. It is safe to re-run.
- The sandbox `archive_command` (cmd `copy`) is proven broken for the
  forward-slash paths PostgreSQL passes, and the PowerShell
  `restore_command` still mangles backslashes on history-file fetches.
  Both are documented in `backups/restore_test.md`.
- The `phase-2` branch is not merged into `main` yet. Merging is the last
  step of Plan 5, after the submission check.

## If something breaks live

1. Say what you see, in plain words. Do not guess a cause out loud.
2. Fall back to the evidence file named in the table above.
3. Do not run a fix command live unless it is a read-only SELECT or a
   server restart. Destructive commands stay in the runbook, not on screen.