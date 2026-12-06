-- Project Sentinel, Phase 2, Plan 2.
-- Performance indexes for the two frozen queries Q1 and Q2.
-- Sandbox / test database only for the 100k-row evidence.
-- CREATE INDEX CONCURRENTLY must run outside any transaction block.
-- Run this file with psql -f, never inside BEGIN/COMMIT.
-- After applying, run: ANALYZE public.business_permits; ANALYZE public.complaints;

-- Q1: permits by status + date range, joined to business and citizen.
-- Column order: permit_status (equality) first, issued_date (range + ORDER BY DESC)
-- second. B-tree order inside each status lets the planner walk issued_date
-- DESC and stop after LIMIT 50 instead of sorting all matching rows.
-- INCLUDE carries every business_permits column Q1 reads, so the permits
-- side can be an index-only scan with no heap fetch.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_permits_status_issued_covering
  ON public.business_permits (permit_status, issued_date DESC)
  INCLUDE (permit_number, fee_amount, business_id, citizen_id);

-- Q2: complaint workload by department + status + incident window.
-- Column order: department_id, status (GROUP BY) first, incident_date last.
-- Each (department_id, status) group is contiguous in the index and
-- incident_date is ordered inside it, so MIN/MAX come from the index and
-- the aggregation needs no sort. INCLUDE is not needed: all three
-- columns Q2 reads from complaints are already key columns.
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_complaints_dept_status_incident
  ON public.complaints (department_id, status, incident_date);

ANALYZE public.business_permits;
ANALYZE public.complaints;