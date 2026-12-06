# Project Sentinel — Performance Report (Plan 2)

## Summary

Two frozen queries were measured on 100,000 rows in the local sandbox test
database only, before and after two new indexes. Q1 cost fell 99.6%.
Q2 cost fell 29.3% with no regression. The >50% target is met on Q1,
with no regression on Q2. No index was applied to the shared Supabase
database in this plan.

## Database and method

- Database: local PostgreSQL 19.0 sandbox, port 5444, database
  sentinel_test, on Armand's Windows laptop. Not Supabase.
- Data before seeding: 12 MB, 1,000 rows per core table.
- Data after seeding: 64 MB, 100,000 rows in business_permits and
  100,000 rows in complaints, 1,000 rows in each parent table.
- Seeding: etl/perf_seed.ts, batches of 1,000 in explicit transactions,
  deterministic numbers BP-2026-100000 to BP-2026-198999 and
  CMP-2026-100000 to CMP-2026-198999. Orphan checks: 7 checks, 0, PASS.
- Each EXPLAIN was run 3 times. Median execution time is reported.
  Cost is the planner total cost from the captured plan. Buffers are
  from run 1. No statement_timeout was set.
- Raw evidence: docs/phase2/explain-before/ (1,000 and 100,000 rows,
  text + JSON, 3 runs each) and docs/phase2/explain-after/
  (100,000 rows, text + JSON, 3 runs each).
- Programmatic check: tests/performance.test.ts, 8 passed, 0 failed.
  It asserts Index Only Scan, no Seq Scan, Q1 cost below 100,
  Q2 cost below 4000, Q1 50 rows, Q2 48 groups.

## Why the date ranges are 2026

The planning document froze Q1 in 2024 and Q2 in 2024-2025. The real
data has no dates in those years: every permit issued_date is
2026-01-15, complaints incident_date runs 2026-01-01 to 2026-09-28,
and both frozen queries returned 0 rows. The query shape is unchanged;
only the years were moved to 2026 to match the data distribution.
Seeded rows spread issued_date and incident_date across all of 2026.
Distribution on the original 1,000 rows: permits APPROVED 527,
REJECTED 167, SUBMITTED 151, UNDER_REVIEW 155.

## Q1 — Permits by status + date range, joined to owner and business

    SELECT bp.permit_number, b.business_name, c.last_name, bp.fee_amount, bp.issued_date
    FROM business_permits bp
    JOIN businesses b ON b.business_id = bp.business_id
    JOIN citizens c ON c.citizen_id = bp.citizen_id
    WHERE bp.permit_status = 'APPROVED'
      AND bp.issued_date BETWEEN DATE '2026-01-01' AND DATE '2026-12-31'
    ORDER BY bp.issued_date DESC
    LIMIT 50;

## Q2 — Complaint workload by department + status + incident window

    SELECT department_id, status, COUNT(*) AS complaint_count,
           MIN(incident_date) AS earliest_incident, MAX(incident_date) AS latest_incident
    FROM complaints
    WHERE incident_date BETWEEN DATE '2026-01-01' AND DATE '2026-12-31'
    GROUP BY department_id, status
    ORDER BY complaint_count DESC;

## Index DDL

See sql/05_performance.sql. Both indexes use CREATE INDEX CONCURRENTLY,
outside any transaction block, followed by ANALYZE.

- idx_permits_status_issued_covering on
  business_permits (permit_status, issued_date DESC)
  INCLUDE (permit_number, fee_amount, business_id, citizen_id).
  Equality column first, then the range and ORDER BY column, so the
  planner walks the index in order and stops at LIMIT 50. Size 9520 kB.
- idx_complaints_dept_status_incident on
  complaints (department_id, status, incident_date).
  GROUP BY columns first, then the date, so each group is contiguous,
  MIN/MAX come from index order, and no sort or heap scan is needed.
  Size 960 kB.

## Before / after, 100,000 rows

| Query | Before cost | After cost | Cost change | Before median time | After median time | Before scan | After scan | Rows |
| Q1 | 3001.32 | 12.08 | -99.6% | 93.383 ms | 2.727 ms | Bitmap Index Scan + heap, sort | Index Only Scan, no sort | 50 |
| Q2 | 5075.52 | 3591.20 | -29.3% | 551.695 ms | 85.424 ms | Parallel Seq Scan | Index Only Scan | 48 groups |

Buffers, run 1: Q1 shared hit 2020 before, 299 after. Q2 shared hit
2462 before, 129 after. Result row counts are identical before and
after: Q1 50 rows, Q2 48 groups. Q1 matches 25,277 APPROVED rows
before LIMIT 50.

## Before, 1,000 rows (for reference)

- Q1: Seq Scan on all three tables, cost 174.74, execution 11.662 ms,
  527 rows. Q2: Seq Scan on complaints, cost 77.32, execution
  2.369 ms, 48 groups. The 1,000-row plans are in
  docs/phase2/explain-before/ as q1_1000 and q2_1000 files.

## Redundancy decision

No Phase 1 index was dropped. The old idx_permits_status and
idx_complaints_dept_status still showed scans in pg_stat_user_indexes
in this session (8 and 1 scans), so redundancy is not proven by
EXPLAIN plus index usage in this drill. Re-check after a longer
workload before dropping either one. Rollback for the new indexes:

    DROP INDEX CONCURRENTLY IF EXISTS idx_permits_status_issued_covering;
    DROP INDEX CONCURRENTLY IF EXISTS idx_complaints_dept_status_incident;

## Cleanup

Seeded rows only, never the original 1,000 rows:

    node --experimental-strip-types etl/perf_seed.ts --cleanup

This deletes permit_number BP-2026-100000 to BP-2026-198999 and
complaint_ticket CMP-2026-100000 to CMP-2026-198999. Cleanup was not
run yet: the 100,000-row data stays in the sandbox test database for
Plan 3 re-measurement. No seeded rows were written to Supabase.

## Regression check

Re-run 2026-12-06 after Plan 2: npm run test 26 passed, 0 failed; npm run test:rbac 3 passed, 0 failed. Indexes were applied to the sandbox test database only, not to Supabase, so the Supabase counts are unchanged.

## Addendum — Post-trigger re-measurement (Plan 3)

Evidence: docs/phase2/explain-post-trigger/, 3 runs each, 100,000 rows,
sandbox test database only, triggers from sql/03_triggers_audit.sql live.

- Q1 median execution time: 1.627 ms, against 2.727 ms after the
  indexes in Plan 2. No regression. Cost unchanged from Plan 2.
- Q2 median execution time: 90.498 ms, against 85.424 ms after the
  indexes in Plan 2. No regression beyond run-to-run variation.
  Cost unchanged from Plan 2.
- Write cost, single run each, 100 rows, rolled back: UPDATE with
  the audit trigger 111.970 ms total, trigger time 60.054 ms for
  100 calls, about 0.60 ms per row, timestamp trigger 2.067 ms.
  Same UPDATE with the audit trigger disabled 17.128 ms total.
  This comparison is not clean: the second run was warmed by the
  first, and planning time differed by about 29 ms, so no
  percentage overhead is claimed from it. The trigger's own
  60 ms accounting is the direct number. If repeat runs show
  material overhead on the write path, the mitigation is to
  audit only changed columns on UPDATE, using a WHEN clause
  that compares OLD and NEW, rather than disabling auditing.
  That change was not made in Plan 3.
- DDL event trigger: proved in the sandbox and creation also
  succeeded on Supabase, probe removed from both. See
  docs/concurrency.md. Not part of sql/03_triggers_audit.sql.