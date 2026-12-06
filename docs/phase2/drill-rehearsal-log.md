# Project Sentinel — Drill Rehearsal Log

This log records the drills that were actually executed during Plans 1–3,
with their real timings. No drill was re-run for this log. A future dry run
must be appended below with its own date and timings, never by editing the
rows below.

## PITR incident drill — executed 2026-12-06, local sandbox only

Source: `backups/restore_test.md` section 5. Sandbox database
`sentinel_pitr` on port 5444. Base backup 99,140 kB, WAL start
0/04000028, end 0/04000160, timeline 1.

| Step | Time (Asia/Manila) | Result |
| --- | --- | --- |
| Base backup (`pg_basebackup`, `--checkpoint=fast`) | 20:46 | Completed, 99,140 kB |
| T1: 500 permits inserted and committed | 20:48:09 | Count 1,000 to 1,500 |
| Recovery target set | T1 + 10 s | 20:48:19.896207+08 |
| T2: `DROP TABLE public.business_permits;` | about 20:48:47 | Table gone in `sentinel_pitr` only |
| Server stopped, first recovery attempt | 20:56 | FAILED. Restore command could not fetch WAL (Windows `copy` and forward-slash paths). Log: `recovery_log.txt` |
| WAL segments staged manually, config fixed, second recovery attempt | 21:05:16–21:05:19 | Promoted, new timeline 2, ready 21:05:19 |
| Verification | 21:05:36 | 1,500 permits, `pg_is_in_recovery()` false. The DROP was not replayed. |

Measured: RPO 0 (all 500 committed T1 rows recovered). Replay-and-promote
about 3 seconds (21:05:16 to 21:05:19). Whole incident about 17 minutes
(20:48:47 to 21:05:36). The archive/restore commands were not proven end
to end; segments 4, 5, and 6 were staged by hand. A clean end-to-end
3-minute claim requires the commands to be fixed and the drill re-run.

## 100,000-row EXPLAIN rehearsal — executed 2026-12-06, sandbox only

Source: `docs/performance_report.md` and `docs/phase2/explain-before/`,
`explain-after/`, `explain-post-trigger/`.

| Step | Result |
| --- | --- |
| Distribution check on 1,000 rows | Frozen 2024/2025 queries returned 0 rows. Ranges moved to 2026 with Armand's approval. |
| Seed (`etl/perf_seed.ts`) | Permits and complaints 1,000 to 100,000 each. Database 12 MB to 64 MB. 7 orphan checks PASS. |
| BEFORE, 100,000 rows | Q1 cost 3001.32, median 93.383 ms. Q2 cost 5075.52, median 551.695 ms. |
| Indexes applied (`sql/05_performance.sql`) | Two covering indexes, 9,520 kB and 960 kB. No Phase 1 index dropped. |
| AFTER, 100,000 rows | Q1 cost 12.08, median 2.727 ms. Q2 cost 3591.20, median 85.424 ms. Result rows identical: Q1 50, Q2 48 groups. |
| Post-trigger re-measurement (Plan 3) | Q1 median 1.627 ms, Q2 median 90.498 ms. No read regression. |
| Performance test | `tests/performance.test.ts` 8 passed, 0 failed. |

## Concurrency harness rehearsal — executed 2026-12-06, sandbox only

Source: `docs/concurrency.md`, `tests/concurrency.test.ts`.

| Step | Result |
| --- | --- |
| First run | Hung. A `SET LOCAL lock_timeout` query queued behind a blocked `SELECT ... FOR UPDATE` on the same connection. The harness was stopped with Ctrl+C and the line removed. The sandbox server also went down and was restarted with automatic recovery. |
| Second run | 4 passed, 0 failed. Lost update proved (final fee 12,000, the +1,000 lost). `FOR UPDATE` fix proved (final fee 13,000). `REPEATABLE READ` stale writer failed with 40001. Retry from a fresh read succeeded (final fee 12,000). |

## Backup and restore rehearsal — executed 2026-12-06

Source: `backups/restore_test.md` sections 3–4.

| Step | Result |
| --- | --- |
| First restore of the Plan 0 dump | Failed with 73 errors: the `extensions` schema was missing. Prerequisite documented and applied. |
| Restore 1 (Plan 0 dump) | 7,512 core rows, 1 audit row, 7 orphan checks PASS. |
| Hardened script run | `sentinel_backup_20261206_204150.dump`, 588,273 bytes, 128 TOC entries, SHA-256 verified, manifest verified true. |
| Restore 2 (hardened-script dump) | 7,512 core rows, 2 audit rows, 7 orphan checks PASS. |
| Schedule installed | Task "Project Sentinel Backup", daily 02:00, Ready. Not yet run on schedule. First scheduled-run proof: a new manifest after 2026-12-07 02:00. |

## Future dry runs

Append a dated section here for each new dry run, with the same columns:
date, environment, steps, timings, and result. Do not overwrite the rows
above.