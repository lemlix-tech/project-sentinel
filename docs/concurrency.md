# Project Sentinel — Concurrency (Plan 3)

## Standard

READ COMMITTED plus row locking is the project standard for
single-row updates. Use REPEATABLE READ plus retry only for
read-then-write snapshots where the read value must stay stable
for the whole transaction. Do not use REPEATABLE READ for
ordinary single-row updates.

## Pattern to copy: single-row update

    BEGIN;
    SELECT fee_amount FROM public.business_permits
    WHERE permit_id = $1
    FOR UPDATE;
    -- Decide the new value from the locked row you just read.
    UPDATE public.business_permits
    SET fee_amount = $2
    WHERE permit_id = $1;
    COMMIT;

The FOR UPDATE lock is held until COMMIT or ROLLBACK. A second
transaction that tries to lock the same row waits. It then reads
the committed value, so both increments survive. Keep the
transaction short: lock, decide, update, commit. Never hold a
row lock across user input or a network call.

## Pattern to copy: read-then-write snapshot with retry

    -- Attempt, up to 3 times:
    BEGIN ISOLATION LEVEL REPEATABLE READ;
    SELECT fee_amount FROM public.business_permits WHERE permit_id = $1;
    -- Decide the new value from the snapshot read.
    UPDATE public.business_permits SET fee_amount = $2 WHERE permit_id = $1;
    COMMIT;
    -- If the UPDATE fails with SQLSTATE 40001, ROLLBACK and retry
    -- the whole transaction from a fresh read. Never retry only
    -- the UPDATE, and never swallow 40001 as success.

## What was proved

Harness: tests/concurrency.test.ts, sandbox test database only,
controlled interleaving with waits, not a timing race. A dedicated
test permit row was created and deleted afterwards. 4 passed, 0 failed.

- Lost update: two transactions read fee 10000, one added 1000,
  the other added 2000, both committed without locking. Final fee
  12000. The +1000 was lost.
- SELECT FOR UPDATE: same starting fee, both increments applied
  in order. Final fee 13000. No lost update.
- REPEATABLE READ: a stale writer that read 10000 while another
  transaction committed 11000 failed on UPDATE with SQLSTATE
  40001, serialization failure. A retry from a fresh read
  succeeded. Final fee 12000.
- The audit trigger did not change these outcomes. Every committed
  UPDATE above left its audit row; the rolled-back 40001 attempt
  left none, because the audit insert rolls back with its
  transaction.

## What not to do

- Do not read a value, release the transaction, then UPDATE from
  the stale read. That is the lost-update pattern above.
- Do not use SELECT FOR UPDATE without a short transaction, and
  do not lock rows you will not update.
- Do not catch 40001 and continue as if the UPDATE succeeded.
- Do not disable the audit trigger to fix a concurrency problem.
  Locking and isolation are the fix; the trigger only records
  what committed.

## DDL auditing note

An event trigger for DDL was proved in the sandbox: CREATE TABLE
and DROP TABLE each wrote a DDL audit row, and the probe was
removed. On Supabase, creating the same probe event trigger
also succeeded, contrary to the expectation that it would be
denied. The probe trigger and function were removed from
Supabase and verified gone. DDL auditing by event trigger is
not part of sql/03_triggers_audit.sql. DDL done through the
SQL Runner is audited by the SQL Runner's own audit insert.