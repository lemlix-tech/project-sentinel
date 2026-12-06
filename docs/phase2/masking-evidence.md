# Project Sentinel — Masking Evidence (Plan 4)

## File and apply order

- sql/04_views_masking.sql applies after 01, 02, 03. Apply order
  for a fresh database: 01, 02, 03, 04, 05.
- Applied cleanly to the sandbox test database (localhost:5444,
  sentinel_test) and to Supabase (project pnovpuaofzlsswybxtxj)
  on 2026-12-06. Re-running the file is idempotent: functions
  replaced, views dropped and recreated, grants re-applied.

## Masking functions

- mask_email: first char + ***@ + domain. NULL stays NULL.
  Input without @ returns ***. Proved: juan@example.com maps
  to j***@example.com; juan and jose at the same domain map
  to the same masked form, so the mask is not reversible
  from the view output alone.
- mask_phone: +63****** + last 4 digits for inputs matching
  an optional + and at least 4 digits. Anything else returns
  +63**********, NULL stays NULL. Proved for +63 and 09 forms.
- mask_philsys: XXX-XX- + last 4 characters, or XXX-XX-****
  for shorter input. NULL stays NULL.
- mask_tin: ***-***- + last 4 characters, or ***-***-****
  for shorter input. NULL stays NULL. Note: if the last 4
  characters of a raw TIN include a dash, the masked form
  shows it, because the rule keeps exactly the last 4
  characters. That is the frozen rule, not a leak.
- Automated proof: tests/masking.test.ts, 20 passed, 0 failed,
  sandbox only.

## Role-by-role proof, Supabase 2026-12-06

- app_readwrite, view: SELECT from vw_citizens_compliance
  returned one masked row (PhilSys XXX-XX form, phone
  +63****** form, email ***@ form). No raw values are
  recorded in this file.
- app_readwrite, base table: SELECT from citizens failed
  with ERROR: permission denied for table citizens.
- audit_readonly, view: SELECT from vw_businesses_compliance
  returned one masked TIN in ***-***- form.
- audit_readonly, base table: SELECT from citizens failed
  with ERROR: permission denied for table citizens.
- dba_admin, base table: SELECT from citizens returned a
  raw row. Raw values are not recorded in this file.
- Sandbox proof, tests/masking.test.ts: app_readwrite base
  SELECT on citizens, businesses and staff all failed 42501;
  app_readwrite SELECT on system_audit_logs failed 42501;
  audit_readonly base SELECT failed 42501 and audit-log
  SELECT succeeded; INSERT and UPDATE through a view
  failed; staff view has no salary column.
- Sandbox note: the first view query failed because views
  run with the owner's privileges and, in the sandbox,
  dba_admin had no grant on tables owned by postgres. A
  sandbox-only grant to dba_admin fixed it. On Supabase
  dba_admin owns the tables, so no such grant was needed.

## Grant table, Supabase

Queried from information_schema.role_table_grants on
2026-12-06, 63 rows for the three roles on the seven
objects. Summary, no raw values:

- app_readwrite: citizens, businesses, staff = INSERT,
  UPDATE only, no SELECT. vw_citizens_compliance,
  vw_businesses_compliance, vw_staff_compliance = SELECT.
  system_audit_logs = INSERT only, no SELECT.
- audit_readonly: system_audit_logs = SELECT. All three
  views = SELECT. No rows at all for citizens,
  businesses or staff.
- dba_admin: all privileges, including SELECT, on all
  seven objects, as table and view owner.
- No raw PII is reachable via any grant created in this
  plan: the only SELECT paths for non-admin roles are
  the masked views and, for audit_readonly, the audit
  log, whose access rule is in compliance-decision.md.

## Default privileges

Reviewed pg_default_acl on Supabase on 2026-12-06: 24
rows, all Supabase platform defaults for postgres, anon,
authenticated, service_role and dashboard_user. None
grants anything to app_readwrite, audit_readonly or
dba_admin. No change was made. Future Sentinel objects
must still be granted explicitly in their own SQL file;
do not rely on defaults.

## Verification functions

check_zero_orphan_records() on Supabase after Plan 4:
7 relationships, 0 orphans, PASS on all 7. ETL
verification still passes as the privileged user.

## Consequence, recorded

The dashboard Data Viewer and the SQL Runner, which read
base tables as app_readwrite, will now fail on citizens,
businesses and staff with 42501 by design. Migrating
them to the views is Plan 5 work. Legitimate writes
through the base tables as app_readwrite (INSERT, UPDATE)
remain granted and were not tested as broken by this plan.

## Rollback

Run in this order, as the privileged user:

    DROP VIEW IF EXISTS public.vw_citizens_compliance;
    DROP VIEW IF EXISTS public.vw_businesses_compliance;
    DROP VIEW IF EXISTS public.vw_staff_compliance;
    DROP FUNCTION IF EXISTS public.mask_email(text);
    DROP FUNCTION IF EXISTS public.mask_phone(text);
    DROP FUNCTION IF EXISTS public.mask_philsys(text);
    DROP FUNCTION IF EXISTS public.mask_tin(text);
    GRANT SELECT ON public.citizens, public.businesses, public.staff TO app_readwrite;

The re-grant above restores exactly the Phase 1 SELECT
privileges from sql/01_schema_rbac.sql. The masking
functions and views leave no rows behind; audit rows
already written remain as history.