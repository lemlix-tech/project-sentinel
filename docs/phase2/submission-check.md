# Project Sentinel — Phase 2 Submission Check

Checked: 2026-12-07, on branch `phase-2` at commit `86793bc`, before the
Plan 5 commit. Commands were run by Armand on his Windows laptop and the
output was pasted in chat. Anything marked PENDING is still open and must
not be claimed as done.

## 1. Repository and branch state

- Branch: `phase-2`. HEAD: `86793bc plan4: masked compliance views, tighter
  RBAC, compliance decision`. `main` is untouched at `f180cb0` and is not
  merged yet. Merging is the last step of Plan 5.
- `git status --short` before the Plan 5 commit showed exactly:
  - 9 modified files: `AI_AUDIT.md`, `README.md`, `app/src/App.tsx`,
    `app/src/components/Sidebar.tsx`, `app/src/views/DataViewerView.tsx`,
    `app/src/views/SqlRunnerView.tsx`, `docs/architecture.md`,
    `docs/live_defense_checklist.md`, `server/src/index.ts`.
  - 9 new files: `app/src/views/PerformanceView.tsx`,
    `app/src/views/BackupRecoveryView.tsx`,
    `app/src/views/ComplianceView.tsx`, `docs/architecture_erd.svg`,
    `docs/generate_erd_svg.py`, `docs/generate_performance_pdf.py`,
    `docs/performance_report.pdf`, `docs/phase2/defense-runbook.md`,
    `docs/phase2/drill-rehearsal-log.md`.
  - 18 modified `etl/data/*` files, uncommitted by design (regenerated
    data). They are NOT part of the Plan 5 commit.
  - No `.env`, no `.dump`, no manifest, no checksum, no key file in the
    status output. All are gitignored.

## 2. Secret scan

- `git ls-files` matched no `.env`, `.dump`, `GEMINI`, private-key, or
  `.pem` file.
- A content scan of tracked files for `AIza`, `DB_PASSWORD=`, and
  `DB_PASS_ADMIN=` found only placeholders:
  `.env.example:17 DB_PASSWORD=replace_with_database_password`,
  `.env.example:32 DB_PASS_ADMIN=your_admin_role_password`,
  `README.md:111 DB_PASSWORD=your_database_password`,
  `README.md:115 DB_PASS_ADMIN=your_admin_role_password`.
  No real password or key is in the repository. The real `.env` lives
  only on the laptop, gitignored, and was never screenshotted again after
  the 2026-12-06 rotation.

## 3. Build and tests (run 2026-12-07)

- `npm run build`: server `tsc` clean, app `tsc && vite build`, 1,601
  modules transformed, built in 13.08 s, no errors.
- `npm run test`: 26 assertions passed, 0 failed. All 10 tables exist,
  7 orphan checks PASS, counts: departments 12, facilities 500, all
  other core tables 1,000.
- `npm run test:rbac`: 3 assertions passed, 0 failed. Tests 1–2 pass via
  42501 at the `SET ROLE` step; direct role logins were proved
  separately in Plans 0, 3, and 4.
- Sandbox-only suites (not wired into `npm run test`, run against
  `sentinel_test` on port 5444): `tests/performance.test.ts` 8/0,
  `tests/trigger_audit.test.ts` 14/14, `tests/masking.test.ts` 20/20,
  `tests/concurrency.test.ts` 4/4. These were last run on 2026-12-06
  and were not re-run for this check, because they need the sandbox
  cluster running.

## 4. Activity-sheet coverage (Section 5.1, Phase 2 scope)

| Requirement | Where it lives | State |
| --- | --- | --- |
| Verified backup before changes, restore proved | `backups/restore_test.md`, `backups/backup_routine.ps1` | Done, 2 restores proved |
| PITR drill with RPO/RTO record | `backups/restore_test.md` section 5, `docs/phase2/drill-rehearsal-log.md` | Done with caveat (see section 5) |
| 100k-row EXPLAIN baseline and indexes | `docs/performance_report.md`, `docs/performance_report.pdf`, `sql/05_performance.sql` | Done, sandbox only |
| Audit triggers and concurrency standard | `sql/03_triggers_audit.sql`, `docs/concurrency.md` | Done |
| Masked views and least-privilege grants | `sql/04_views_masking.sql`, `docs/phase2/compliance-decision.md` | Done |
| Zero-blind-trust AI audit, 3 defects | `AI_AUDIT.md` Defects 01–03 | Done |
| Dashboard surfaces Plans 1–4 | Performance, Backup & Recovery, Compliance Views tabs | Done, live-checked 2026-12-07 |
| Explain-only AI assistant | `POST /api/ai/explain` in `server/src/index.ts` | Done, key pending (see section 5) |
| ERD and architecture | `docs/architecture.md` section 3 (Mermaid), `docs/architecture_erd.svg` | Done, 14 FKs verified against `sql/01_schema_rbac.sql` |
| Defense checklist and runbook | `docs/live_defense_checklist.md` Part 2, `docs/phase2/defense-runbook.md` | Done |

## 5. Open items — PENDING, do not claim as done

1. **Scheduled backup proof.** The daily 02:00 task is installed and
   Ready. Its first scheduled run had not happened when this check was
   written (before 02:00 on 2026-12-07). Proof: a new manifest after
   02:00, plus `Get-ScheduledTaskInfo` showing a LastRunTime.
2. **Gemini key.** No real `GEMINI_API_KEY` exists. The `.env` value was
   a 24-character placeholder, emptied on 2026-12-07. The endpoint's
   503, 400, and 502 paths are proved. A live AI explanation needs a
   real key created in Google AI Studio and placed in `.env` by Armand.
   Optional for every other proof.
3. **Team roster.** `docs/team_roster.md` still lists `zxnen` plus two
   placeholders. Complete it only with names and student IDs Armand
   supplies. Never invent people.
4. **`sql/02_etl_ingest.sql` output.** Reported done in setup, never
   output-verified. Safe to re-run (`CREATE OR REPLACE` only).
5. **Archive/restore commands.** The sandbox `archive_command` and the
   PowerShell `restore_command` are not proven end to end. A clean
   end-to-end 3-minute PITR claim needs both fixed and the drill re-run.
6. **Sandbox cleanup.** The 100,000 seeded rows are still in
   `sentinel_test`. Cleanup is available (`etl/perf_seed.ts --cleanup`)
   and was deliberately not run, so the data stays for re-measurement.
   The seed was never placed on Supabase or any shared database.
7. **Merge.** The `phase-2` branch is not merged into `main` yet. Merge
   only after this check is committed and pushed, via a pull request.
   Session 4 (live defense and final submission) comes after the merge.

## 6. How to regenerate the generated files

- PDF: `python docs/generate_performance_pdf.py` (needs reportlab:
  `pip install reportlab`). Regenerate whenever
  `docs/performance_report.md` changes.
- ERD SVG: `python docs/generate_erd_svg.py`. Regenerate whenever the
  Mermaid block in `docs/architecture.md` section 3 changes.