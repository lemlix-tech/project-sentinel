# Project Sentinel — Compliance Decision (Plan 4)

## Decision

Phase 2 uses masking plus least-privilege grants. It does not
add encrypted columns, and it does not hash identifiers.
pgcrypto is enabled in sql/01_schema_rbac.sql but remains
unused, by decision, not by oversight.

## Why not encryption in Phase 2

Adding pgp_sym_encrypt columns for PhilSys ID and TIN would
break the things that already depend on those columns:
UNIQUE constraints, CHECK format constraints, ETL cleansing,
joins on those columns, and the masking views in
sql/04_views_masking.sql. Reversible encryption also needs
key management that does not exist in this repo: there is
no Supabase Vault usage and no application key procedure.
Inventing a key in .env mid-plan would be worse than the
current position, because a lost or leaked key would lock
out or expose every identifier at once. If the instructor
requires encryption before the defense, the plan must be
re-scoped first. No encryption scheme was invented here.

## Why not hashing

Hashing is one-way. The municipality must be able to read
PhilSys IDs and TINs back for its own records, so a hash
cannot replace the stored identifier. Hashing is the wrong
tool for identifiers that must remain readable by
dba_admin. Masking keeps the raw value readable only by
dba_admin and shows everyone else a form that cannot be
reversed from the view output alone.

## What masking plus grants does, honestly

- Non-admin roles read PII only through the three
  compliance views, masked as frozen in
  sql/04_views_masking.sql. They have no SELECT on the
  base citizens, businesses or staff tables.
- dba_admin retains raw access as owner. Anyone with the
  dba_admin or database password can still read raw PII.
  Masking is an access control, not encryption at rest.
  It does not protect data from a database administrator
  or from anyone holding those credentials.
- Transport is TLS through the Supabase pooler with
  sslmode require in the connection settings. Secrets
  live only in the local .env, never in git, never in
  the frontend. Role passwords are set with the psql
  password prompt and are never pasted in chat.

## Audit-log PII trade-off, frozen

system_audit_logs old_values and new_values contain raw
PII, because Plan 3 triggers record the full OLD and NEW
rows. That is deliberate: the audit log must remain a
faithful record, and masking inside it would destroy the
evidence it exists to keep. Instead, read access is
restricted: dba_admin and audit_readonly only, never
app_readwrite, proved by the grant table in
masking-evidence.md. The honest defense answer is: yes,
the audit log contains raw PII, and only the two roles
above can read it. A masked audit view was not added,
because Plan 5 does not need to show audit rows to
app_readwrite. Retention and deletion of audit rows are
not defined in Phase 2 and must be decided before any
real personal data is loaded; the current data is
synthetic.

## Follow-up encryption plan, separate scope

If encryption is required later, it is a separate plan,
not a hidden subtask here. It needs, in order: key
management (Supabase Vault or an application key
procedure with rotation and backup), a dual-column
migration (new encrypted column beside the raw column,
backfill, verification, then raw-column removal),
a re-keying procedure, updated ETL cleansing and
validation, updated masking views over the decrypted
values for dba_admin only, and a new round of role
verification. Estimated as its own plan. Do not start
it by adding one encrypted column.

## Default privileges

Reviewed on Supabase on 2026-12-06: 24 rows in
pg_default_acl, all Supabase platform defaults, none
for the Sentinel roles. No change made. Future objects
are granted explicitly in their own SQL files.