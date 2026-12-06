# Project Sentinel: AI Audit & Zero-Blind-Trust Defect Log (`AI_AUDIT.md`)

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon | **Project:** Project Sentinel - Web-Based DBA Administration and Audit Suite  
**Zero-Blind-Trust Policy:** All AI-generated database queries, schemas, permission grants, triggers, and backend code are strictly reviewed, tested in isolated environments, and corrected prior to production application.

---

## Audit Summary Tracker

| Defect # | Phase | Category | Description | Status | Verification |
| :---: | :---: | :--- | :--- | :---: | :--- |
| **01** | Phase 1 | **Security & Referential Integrity** | Overly permissive role privileges (`GRANT ALL`), catastrophic cascade delete on citizens/permits, and missing numeric constraints. | **RESOLVED** | Verified via `sql/01_schema_rbac.sql` & SQL test suite |
| **02** | Phase 2 | **Security & View Privilege Model** | Masking views failed for every role in the sandbox because the view owner had no base-table grants. The owner-privilege precondition was missing from the first draft. | **RESOLVED** | Verified via `tests/masking.test.ts` (20/20) and live Supabase role proofs |
| **03** | Phase 2 | **Performance Evidence Integrity** | Frozen 2024/2025 query date ranges returned 0 rows on the 2026 ETL data. An EXPLAIN baseline on empty results would have measured nothing. | **RESOLVED** | Verified via distribution check and `docs/performance_report.md` |

---

## AI Defect 01: Overly Permissive Role Privileges & Foreign Key Cascade Hazard

### 1. Major Prompts Used
```text
"Generate a PostgreSQL 15+ relational schema for a Municipal Public Services System with 10 tables:
departments, staff, citizens, businesses, business_permits, complaints, service_requests, facilities,
assets, and system_audit_logs. Also generate 3 database roles: dba_admin, app_readwrite, and audit_readonly
with appropriate grants."
```

### 2. Original Raw AI-Generated Output (Excerpt)
```sql
-- AI-Generated Roles and Grants
CREATE ROLE dba_admin WITH LOGIN PASSWORD 'admin123';
CREATE ROLE app_readwrite WITH LOGIN PASSWORD 'app123';
CREATE ROLE audit_readonly WITH LOGIN PASSWORD 'audit123';

GRANT ALL PRIVILEGES ON DATABASE postgres TO app_readwrite;
GRANT ALL ON SCHEMA public TO app_readwrite;
GRANT ALL ON ALL TABLES IN SCHEMA public TO app_readwrite;

GRANT SELECT ON ALL TABLES IN SCHEMA public TO audit_readonly;

-- AI-Generated Table Excerpt with Cascade Delete
CREATE TABLE citizens (
    citizen_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    first_name VARCHAR(100),
    last_name VARCHAR(100),
    contact_number VARCHAR(50),
    email VARCHAR(100),
    created_at TIMESTAMP DEFAULT now()
);

CREATE TABLE business_permits (
    permit_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    business_id UUID,
    citizen_id UUID REFERENCES citizens(citizen_id) ON DELETE CASCADE,
    permit_number VARCHAR(50),
    fee_amount NUMERIC,
    status VARCHAR(50),
    issued_date DATE
);
```

### 3. Identified Defects
1. **Critical Privilege Escalation:** `GRANT ALL ON ALL TABLES ... TO app_readwrite;` grants full DDL and destruction privileges (`DROP TABLE`, `TRUNCATE`, `ALTER TABLE`) to standard application users. This completely destroys role isolation and violates the principle of least privilege.
2. **Catastrophic Referential Integrity Hazard:** `ON DELETE CASCADE` on `citizens(citizen_id)` in `business_permits` and `complaints`. In a municipal legal framework, deleting a citizen profile must NEVER automatically purge official issued business permits, tax liabilities, or criminal complaint records. Such actions must be restricted (`ON DELETE RESTRICT`) to preserve public records.
3. **Missing Constraints & Data Corruption Risks:** `fee_amount NUMERIC` lacks a `CHECK (fee_amount >= 0)` constraint, allowing negative financial figures; `contact_number` allows unformatted text strings; `permit_number` lacks uniqueness checks.

### 4. Technical Explanation
- In PostgreSQL, `GRANT ALL` on tables includes `DROP`, `TRUNCATE`, `REFERENCES`, and `TRIGGER` rights. An operational account should only possess DML execution rights (`SELECT`, `INSERT`, `UPDATE`).
- Under Philippine municipal governance and standard accounting standards (LGU financial regulations), issued permits represent legal public instruments. Cascading deletes violate public record retention policies and destroy audit trails.
- Without database-level `CHECK` constraints, application bugs or bad ETL scripts can persist negative fees or arbitrary invalid statuses into the database.

### 5. Security and Performance Impact
- **Security:** Any compromised application connection could execute `TRUNCATE TABLE citizens;` or `DROP TABLE business_permits;`, causing catastrophic unrecoverable data loss.
- **Integrity:** Deleting an obsolete citizen record purges active business permits, producing phantom financial revenue records and untraceable municipal licenses.

### 6. Testing Procedure
1. Execute the raw AI script in a test schema.
2. Authenticate as `app_readwrite` and attempt to drop a table:
   ```sql
   SET ROLE app_readwrite;
   DROP TABLE business_permits;
   ```
   *Result with Raw AI Output:* Table was successfully dropped! (FAILED SECURITY CHECK).
3. Insert a business permit with negative fee:
   ```sql
   INSERT INTO business_permits (fee_amount) VALUES (-15000.00);
   ```
   *Result with Raw AI Output:* Negative fee accepted (FAILED INTEGRITY CHECK).
4. Delete a citizen with active permits:
   ```sql
   DELETE FROM citizens WHERE citizen_id = '...';
   ```
   *Result with Raw AI Output:* Active legal permits were silently deleted (FAILED REFERENTIAL CHECK).

### 7. Human-Verified Correction
The schema and roles were completely refactored in `sql/01_schema_rbac.sql`:
```sql
-- 1. Corrected Principle of Least Privilege
REVOKE ALL ON SCHEMA public FROM app_readwrite;
GRANT USAGE ON SCHEMA public TO app_readwrite;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO app_readwrite;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO app_readwrite;
-- Explicitly ensure DROP and TRUNCATE are revoked
REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM app_readwrite;

-- 2. Enforced Legal Retention (ON DELETE RESTRICT)
ALTER TABLE business_permits
    DROP CONSTRAINT IF EXISTS business_permits_citizen_id_fkey,
    ADD CONSTRAINT business_permits_citizen_id_fkey
    FOREIGN KEY (citizen_id) REFERENCES citizens(citizen_id)
    ON DELETE RESTRICT
    ON UPDATE CASCADE;

-- 3. Enforced Financial & Data Validation Constraints
ALTER TABLE business_permits
    ADD CONSTRAINT chk_permit_fee_positive CHECK (fee_amount >= 0),
    ADD CONSTRAINT chk_permit_number_format CHECK (permit_number ~* '^BP-[0-9]{4}-[0-9]{6}$'),
    ADD CONSTRAINT uq_permit_number UNIQUE (permit_number);

ALTER TABLE citizens
    ADD CONSTRAINT chk_citizen_contact CHECK (contact_number ~* '^(\+639|09)[0-9]{9}$'),
    ADD CONSTRAINT chk_citizen_email CHECK (email ~* '^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$');
```

### 8. Verification Evidence
- **RBAC Denial Assertion:** When `app_readwrite` attempts `DROP TABLE business_permits;`, PostgreSQL responds:
  `ERROR: 42501: must be owner of table business_permits`.
- **Constraint Rejection Assertion:** Inserting `fee_amount = -500.00` raises:
  `ERROR: 23514: new row for relation "business_permits" violates check constraint "chk_permit_fee_positive"`.
- **Referential Integrity Assertion:** Deleting a citizen with active permits raises:
  `ERROR: 23503: update or delete on table "citizens" violates foreign key constraint "business_permits_citizen_id_fkey" on table "business_permits"`.
- Verified and preserved in test execution logs.


---

## AI Defect 02: Masking Views Failed for Every Role — View Owner Privilege Precondition Missing

### 1. Major Prompts Used
```text
"Draft sql/04_views_masking.sql with immutable masking functions and three
read-only compliance views (citizens, businesses, staff), using the frozen
masking formats, and revoke base-table SELECT from app_readwrite."
```

### 2. Original Raw AI-Generated Output (Excerpt)
```sql
CREATE VIEW public.vw_citizens_compliance AS
    SELECT citizen_id, mask_philsys(philsys_id) AS philsys_id, ...
    FROM public.citizens;
ALTER VIEW public.vw_citizens_compliance OWNER TO dba_admin;
GRANT SELECT ON public.vw_citizens_compliance TO app_readwrite, audit_readonly;
REVOKE SELECT ON public.citizens FROM app_readwrite;
```

### 3. Identified Defects
1. **Missing owner-privilege precondition:** the draft granted SELECT on the views but never checked whether the view owner could read the base tables. In PostgreSQL a view runs with the owner's privileges, not the caller's. In the sandbox the tables were owned by `postgres` (restored with `--no-owner`), and `dba_admin` had no grant on them at all.
2. **Silent total failure, not a leak:** the first masking test run failed with `ERROR: 42501: permission denied for table citizens` even for `postgres`, the superuser, because the view owner could not read the base table. Masking failed closed, which is safe, but every reporting read through the views was broken, and the draft gave no diagnostic for why.
3. **Wrong fix temptation:** the obvious quick fix, granting the owner broad rights without recording it, would have hidden the precondition and made the sandbox and Supabase setups silently different.

### 4. Technical Explanation
- A view is not a copy of data. Each query through a view re-runs the view's SELECT as the view owner. `GRANT SELECT ON view` alone is never enough when the owner lacks base-table access.
- On Supabase this precondition holds automatically, because `dba_admin` owns the tables. In a restored sandbox it does not, because roles are cluster-level and are not carried by a `--no-owner --no-privileges` restore.

### 5. Security and Performance Impact
- **Availability:** all masked reporting reads failed in the sandbox until the precondition was fixed. A defense demo built on the first draft would have shown an error instead of masked rows.
- **Integrity of the audit trail:** if the fix had been applied by re-granting base-table SELECT to the callers instead of to the owner, the Plan 4 revokes would have been undone and raw PII would have been readable again.

### 6. Testing Procedure
1. Apply `sql/04_views_masking.sql` to the sandbox and run `tests/masking.test.ts`.
   *Result with the first draft:* the very first view query failed with 42501 for table citizens, before any role check ran.
2. Grant the owner base-table access in the sandbox only, re-run the test.
   *Result:* 20 passed, 0 failed.

### 7. Human-Verified Correction
- Sandbox-only grant, outside the repo: `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO dba_admin` plus sequence usage, in the sandbox only.
- No change to `sql/04_views_masking.sql` was needed on Supabase, where the owner already owns the tables. The precondition and the sandbox difference are recorded in `docs/phase2/masking-evidence.md`, not hidden.
- The grant table was re-verified on Supabase after the fix: `app_readwrite` has INSERT/UPDATE only on base tables and SELECT only on views; `audit_readonly` has no base-table rows.

### 8. Verification Evidence
- `tests/masking.test.ts`: 20 passed, 0 failed, including masked view reads for both non-admin roles, 42501 on every base-table SELECT, and failed writes through views.
- Live Supabase proofs 2026-12-06: masked view row for `app_readwrite`, masked TIN for `audit_readonly`, 42501 on base tables for both, raw row for `dba_admin`. No raw values are recorded in the evidence file.

---

## AI Defect 03: Frozen Performance Queries Returned Zero Rows on the Real Data

### 1. Major Prompts Used
```text
"Freeze the two Phase 2 performance queries from the plan: Q1 approved permits
with issued_date in 2024, Q2 complaints with incident_date in 2024 to 2025.
Capture EXPLAIN before and after indexing at 100,000 rows."
```

### 2. Original Raw AI-Generated Output (Excerpt)
```sql
-- Q1 (as frozen in the first plan draft)
WHERE permit_status = 'APPROVED'
  AND issued_date BETWEEN DATE '2024-01-01' AND DATE '2024-12-31';

-- Q2 (as frozen in the first plan draft)
WHERE incident_date BETWEEN DATE '2024-01-01' AND DATE '2025-12-31';
```

### 3. Identified Defects
1. **Date ranges assumed, never checked:** the plan froze 2024/2025 ranges without a distribution check. The ETL generator writes permits with `issued_date` only in 2026 (every permit dated 2026-01-15) and complaints with `incident_date` only in 2026 (January to September). Both frozen queries returned **0 rows** on the real 1,000-row data.
2. **A baseline on empty results proves nothing:** EXPLAIN costs and timings for zero matching rows would have looked excellent and said nothing about real query performance. Any "improvement" measured from that baseline would have been fabricated evidence, not a measurement.
3. **Seed design would have repeated the error:** seeding 99,000 more rows with the same 2024-shaped dates would have produced a 100,000-row table that the frozen queries still could not see.

### 4. Technical Explanation
- Planner cost and execution time depend on how many rows match. A query that matches nothing scans cheaply and returns nothing; comparing two empty-result plans cannot show whether an index helps real workloads.
- The correct order is distribution first, freeze second: count rows by status, take MIN/MAX of the date columns, then choose ranges that actually match rows, keeping the query shape identical.

### 5. Security and Performance Impact
- **Evidence integrity:** presenting a 0-row baseline as a performance result would have misled the defense and hidden the real cost of the queries on 100,000 rows.
- **No data risk:** the defect affected measurement only. No data was changed by the frozen queries, which are SELECTs.

### 6. Testing Procedure
1. Run the distribution check on `sentinel_test` before freezing anything:
   *Result:* 12 MB database; permit statuses APPROVED 527, REJECTED 167, SUBMITTED 151, UNDER_REVIEW 155; every `issued_date` = 2026-01-15; complaints `incident_date` 2026-01-01 to 2026-09-28; both frozen queries returned 0 rows.
2. Move the ranges to 2026, keeping the exact query shape, and re-run:
   *Result:* Q1 matched 527 rows, Q2 produced 48 department/status groups.

### 7. Human-Verified Correction
- The ranges were changed to `DATE '2026-01-01'` to `DATE '2026-12-31'` for both queries, with the join, grouping, ordering and LIMIT unchanged, on Armand's approval.
- `etl/perf_seed.ts` spreads seeded dates across all of 2026 (`DATE '2026-01-01' + (gs % 365)`), so the 100,000-row measurements exercise the full range.
- The correction is recorded in `docs/performance_report.md` and in the Plan 2 evidence, not silently edited in the plan.

### 8. Verification Evidence
- Before, 100,000 rows: Q1 cost 3001.32, median 93.383 ms; Q2 cost 5075.52, median 551.695 ms. After indexes: Q1 cost 12.08, median 2.727 ms; Q2 cost 3591.20, median 85.424 ms. Result rows identical before and after: Q1 50 rows, Q2 48 groups.
- `tests/performance.test.ts`: 8 passed, 0 failed, asserting Index Only Scans, no Seq Scans, and the same result counts.
