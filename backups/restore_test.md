Project Sentinel: Database Backup & Restoration Testing Procedure

Course: COMP 018 - Database Administration | Institution: Polytechnic University of the Philippines - Unisan Campus
Instructor: Ryan P. Villalon
Domain: Municipal Public Services System

## 1. Objectives & Scope

This document outlines the standard operating procedures for verifying logical backup archives (pg_dump / pg_restore) and conducting the Point-in-Time Recovery (PITR) incident drill on the business_permits table. Every claim below is tied to a drill that actually ran on 2026-12-06. Nothing here is a template result.

## 2. Safety Policy
- Never restore into the live Supabase database. Restores go only into an isolated test database.
- Never drop or damage live production or development tables. The PITR drop ran only in the local sandbox drill database sentinel_pitr.
- Never run PITR recovery against Supabase or the pooler. PITR runs only in a local PostgreSQL sandbox cluster.
- Backups are logical dumps only. They do not replace the Supabase project's own backups.
## 3. Restore Prerequisite: Extensions Schema (proven 2026-12-06)

A fresh database must have the extensions schema before pg_restore, or every table that uses extensions.uuid_generate_v4() fails, and all data, constraints, indexes, and triggers after it fail too. The first restore attempt on 2026-12-06 failed with 73 errors for exactly this reason: the dump is --schema=public only, and Supabase already has the extensions schema while a fresh local database does not.

Run this in the empty target database before restoring:

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

On Windows PowerShell, run it from a .sql file with psql -f, not with psql -c, because the Windows command line strips the double quotes around "uuid-ossp" and PostgreSQL then reports a syntax error at the hyphen.

## 4. Logical Backup & Restore Verification Procedure
### 4.1 Capture a Logical Backup

On Windows (this project's machine), from the repository root:

powershell -ExecutionPolicy Bypass -File .\backups\backup_routine.ps1

On Linux / Git Bash:

./backups/backup_routine.sh

Both scripts: refuse to run twice at once (lockfile), dump with pg_dump --format=custom --compress=9 --schema=public, write a SHA-256 checksum file, re-verify the checksum, verify the archive with pg_restore --list, write a JSON manifest (timestamp, host, database, file, SHA-256, size, TOC entries, verified flag), and keep the latest 7 verified backups plus sentinel_backup_plan0.dump. A failed run deletes its partial files and appends to backups/backup_failures.log. Neither script prints a password. The PowerShell script reads DB_HOST, DB_PORT, DB_NAME, DB_USER, and DB_PASSWORD from the root .env; the shell script uses DATABASE_URL when set, otherwise builds it from the same DB_* variables.

This produces, for timestamp YYYYMMDD_HHMMSS:

- backups/sentinel_backup_<TIMESTAMP>.dump (custom compressed archive)
- backups/sentinel_backup_<TIMESTAMP>.dump.sha256 (integrity checksum)
- backups/sentinel_backup_<TIMESTAMP>.dump.manifest.json (backup manifest)
### 4.2 Verify Checksum Integrity
sha256sum -c backups/sentinel_backup_<TIMESTAMP>.dump.sha256

Expected Output: sentinel_backup_<TIMESTAMP>.dump: OK

### 4.3 Test Restoration into an Isolated Test Database
pg_restore --list backups/sentinel_backup_<TIMESTAMP>.dump

pg_restore --clean --if-exists --no-owner --no-privileges --dbname="$DATABASE_URL_TEST" backups/sentinel_backup_<TIMESTAMP>.dump
### 4.4 Proven Restores (2026-12-06, local sandbox, port 5444)

Sandbox: a separate local PostgreSQL 19.0 cluster at C:\Users\admin\sentinel-sandbox\data, user postgres, trust auth, port 5444. Ports 5433 and 5434 are blocked for user programs on this laptop (bind permission denied, proven with a TcpListener test); 5444 binds. The existing PostgreSQL service on port 5432 was not used, because its postgres password is not known.

- Restore 1, Plan 0 backup sentinel_backup_plan0.dump (120 TOC entries, SHA-256 7C1C4547A50AF458AD04E183FE86AE3ADD9E6C6A668B5ECF14485BC7FD326FCB): after the extensions prerequisite, pg_restore printed no errors. Verified: 12 departments, 500 facilities, 1000 each for assets, businesses, business_permits, citizens, complaints, service_requests, and staff (7512 core rows), 1 audit row (the backup predates the Plan 0 audit test row), 7 orphan checks at 0, PASS.
- Restore 2, hardened-script backup sentinel_backup_20261206_204150.dump (128 TOC entries, SHA-256 b0f5d2743c3f260a6f9eff1235ac77f43dc690fbe4d226f6874ed254aea01487, 588,273 bytes, manifest verified true): same counts, 2 audit rows (ETL row plus Plan 0 test row), 7 orphan checks at 0, PASS. The 128 vs 120 TOC difference is the ACL entries included in the new dump; --no-privileges correctly skips them on restore.
## 5. Dedicated PITR Incident Drill (business_permits)
### 5.1 Target Parameters
- Target Table: public.business_permits
- Target RTO: Within 3 minutes (180 seconds) for the replay-and-promote phase, once recovery starts with a working archive.
- Target RPO: 0 data loss for committed transactions prior to the incident timestamp.
- Environment: Dedicated local recovery sandbox only (PostgreSQL 19.0, port 5444, WAL archiving configured). Never Supabase.
### 5.2 Drill Execution Log (actual run, 2026-12-06, Asia/Manila)
T0 20:46  Base backup with pg_basebackup --wal-method=stream --checkpoint=fast. 99,140 kB. WAL start 0/04000028, end 0/04000160, timeline 1. Drill database sentinel_pitr held 1000 business_permits.
T1 20:48:09.896  500 new permits inserted and committed (BP-2026-900001..900500). Count after insert: 1500. Recovery target set to T1 + 10s: recovery_target_time = '2026-12-06 20:48:19.896207+08'.
T2 20:48:47  Disaster simulated, drill database only: DROP TABLE public.business_permits; Next count query: ERROR: relation "public.business_permits" does not exist.
T3 20:49:24  Sandbox server stopped (pg_ctl -m fast stop).
T4 20:50  Base backup copied to a separate recovery folder. WAL archive folder was found EMPTY: archive_command reported .done for segments 3-6, but no files landed. The segments were still in pg_wal and were copied manually into the archive folder. Windows pitfall, recorded honestly: cmd copy fails with "The syntax of the command is incorrect" when the destination path uses forward slashes, which is the form PostgreSQL passes as %p. That is why the first recovery attempt below failed, and why WAL was staged manually.
T5 20:56:45  First recovery attempt FAILED, honestly recorded: FATAL: recovery ended before configured recovery target was reached. Redo stopped at 0/05000028. The restore_command created garbage files named Usersadminsentinel-sandboxwal... in pg_wal. Recovery folder was cleaned, backup_label.old renamed back to backup_label, segments 4, 5, 6 staged directly into the recovery pg_wal, and restore_command changed to a PowerShell Copy-Item form.
T6 21:05:16  Second recovery attempt started, port 5445. 21:05:18 archive recovery complete, new timeline ID 2. 21:05:19 database system is ready to accept connections. pg_is_in_recovery() = false (promoted).
T7 21:05:36  Verified: SELECT count(*) FROM public.business_permits = 1500. The 500 T1 rows are present. The DROP was not replayed.
### 5.3 Measured RTO and RPO
- RPO: 0. All 500 committed T1 permits were recovered; no committed transaction before the target time was lost.
- RTO, replay phase: about 3 seconds from recovery start (21:05:16) to ready (21:05:19), which meets the 3-minute target for that phase.
- RTO, whole incident: NOT 3 minutes. Wall-clock time from the drop (20:48:47) to verified recovery (21:05:36) was about 17 minutes, because the archive_command / restore_command Windows quoting bug had to be diagnosed and WAL had to be staged manually. Do not claim a 3-minute end-to-end RTO from this drill. The bug and the manual staging are part of the drill record, and the archive/restore commands must be fixed and re-proven before a clean 3-minute end-to-end drill can be claimed.
## 6. Post-Restoration Verification Queries

Execute these assertions to confirm zero corruption after restoration:

SELECT * FROM public.v_table_row_counts ORDER BY table_name;
SELECT * FROM check_zero_orphan_records();
SELECT conname, contype FROM pg_constraint WHERE conrelid = 'public.business_permits'::regclass;
## 7. Schedule

Backups are intended to run daily at 02:00 local time on the Windows machine via Task Scheduler, running powershell -ExecutionPolicy Bypass -File <repo>\backups\backup_routine.ps1 from the repository root. The schedule was installed on 2026-12-06 with Register-ScheduledTask: task name "Project Sentinel Backup", State Ready, Enabled, daily at 02:00 local time, next run 2026-12-07 02:00. It has not run on schedule yet; the first scheduled-run manifest will be the proof that it ran, and must be checked after 02:00.
