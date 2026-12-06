# Project Sentinel: Academic Live Defense Checklists

**Course:** COMP 018 - Database Administration | **Institution:** Polytechnic University of the Philippines - Unisan Campus  
**Instructor:** Ryan P. Villalon  
**Domain:** Municipal Public Services System (Quezon Province / Unisan Locale)  

---

## Part 1: Phase 1 Live Defense Checklist

| Item # | Required Defense Demonstration | Verification Command / UI Location | Target Evidence / Expected Outcome | Status |
| :---: | :--- | :--- | :--- | :---: |
| **1.1** | **3NF Relational Schema & ERD** | UI: *DBA Overview* & `docs/architecture.md` | 10 interconnected tables, explicit PKs, FKs, and CHECK constraints. | **READY** |
| **1.2** | **Web-Based DBA Dashboard** | UI: `http://localhost:5173` | Real-time health badge, latency ms, active sessions, and dark/light mode. | **READY** |
| **1.3** | **Database Role Isolation** | UI: *RBAC Verifier* tab (`/api/rbac/verify`) | Real engine-level grants on `dba_admin`, `app_readwrite`, and `audit_readonly`. | **READY** |
| **1.4** | **Real Permission-Denied Demonstration** | UI: *RBAC Verifier* Test 1 or SQL: `SET ROLE audit_readonly; INSERT INTO citizens...;` | PostgreSQL engine returns `ERROR: 42501 permission denied for table citizens`. | **READY** |
| **1.5** | **Transactional ETL Ingestion** | CLI: `npm run etl:import` | Atomic batch ingestion with Philippine phone/email cleansing and rollback on failure. | **READY** |
| **1.6** | **Core Table Row Counts (> 500 records)** | SQL Runner: `SELECT * FROM verify_core_table_counts();` | All core municipal tables show row counts >= 1,000 records. | **READY** |
| **1.7** | **Zero Orphan Foreign Keys** | SQL Runner: `SELECT * FROM check_zero_orphan_records();` | Zero orphan references across all 7 parent-child relationships. | **READY** |
| **1.8** | **AI-Generated Defect #1 Presentation** | Review `AI_AUDIT.md` (Defect 01) | Explain AI's catastrophic cascade delete & `GRANT ALL` hazard and the human correction. | **READY** |

---

## Part 2: Phase 2 Live Defense Preview Checklist

| Item # | Phase 2 Defense Item | Verification Method | Status |
| :---: | :--- | :--- | :---: |
| **2.1** | Automated Full Backup Execution | CLI: `backups/backup_routine.ps1` (Windows; the `.sh` twin exists but was not run on this machine). Latest manifest: `sentinel_backup_20261206_204150.dump`, SHA-256 verified, 128 TOC entries. Daily 02:00 scheduled task installed 2026-12-06; first scheduled-run proof pending after 2026-12-07 02:00. | **READY** |
| **2.2** | Verified Database Restoration | Two proven restores into isolated `sentinel_test` (Plan 0 dump: 7512 rows, 1 audit row; hardened-script dump: 7512 rows, 2 audit rows; 7 orphan checks PASS both times). Extensions prerequisite documented in `backups/restore_test.md` section 3. | **READY** |
| **2.3** | PITR Incident Drill | Sandbox drill 2026-12-06: 500 T1 rows recovered, RPO 0, replay-and-promote about 3 seconds. Whole incident about 17 minutes including manual WAL staging; the archive/restore commands are NOT proven end to end. Do not claim a 3-minute end-to-end RTO. Full record: `backups/restore_test.md` section 5. | **READY WITH CAVEAT** |
| **2.4** | 100k Record Performance Optimization | Sandbox only, 100,000 rows per table, never on Supabase. Q1 cost 3001.32 to 12.08, Q2 cost 5075.52 to 3591.20, result rows unchanged. Evidence: `docs/performance_report.md`, `docs/performance_report.pdf`, `docs/phase2/explain-before/`, `explain-after/`. Dashboard: Performance tab. | **READY** |
| **2.5** | DML Audit Triggers | AFTER INSERT/UPDATE/DELETE triggers on 5 tables; live Supabase proof audit_id 3 (app_readwrite UPDATE, old/new fees). DDL event-trigger auditing was probed and deliberately NOT kept; the SQL Runner audit insert is the DDL record. Evidence: `docs/concurrency.md`, `tests/trigger_audit.test.ts` 14/14. | **READY** |
| **2.6** | PII Masking Views & Data Protection | Views are `vw_citizens_compliance`, `vw_businesses_compliance`, `vw_staff_compliance` (staff view has no salary). Live role proofs for all 3 roles; masking tests 20/20. Decision record: `docs/phase2/compliance-decision.md` (masking, no encryption/hashing). Dashboard: Compliance Views tab. | **READY** |
| **2.7** | Complete 3 AI Defects in `AI_AUDIT.md` | Review Defects 01, 02, and 03 | **READY** |
| **2.8** | Dashboard Evidence Panels & Explain-Only AI Assistant | UI: Performance, Backup & Recovery, Compliance Views tabs; `POST /api/ai/explain` | Panels live at `http://localhost:5173` and label sandbox evidence honestly. AI explains Plan 2 evidence only, never executes SQL. No real GEMINI_API_KEY exists yet; the endpoint returns 503 not configured, which is the proved path. A live explanation needs a real key in `.env`. | **READY** |
