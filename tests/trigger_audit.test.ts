import { Pool } from 'pg';

const host = process.env.PERF_DB_HOST || 'localhost';
const port = Number(process.env.PERF_DB_PORT || '5444');
const database = process.env.PERF_DB_NAME || 'sentinel_test';
const user = process.env.PERF_DB_USER || 'postgres';
const password = process.env.PERF_DB_PASSWORD || '';

if (host.includes('supabase') || host.includes('pooler') || port === 6543) {
  console.error('REFUSED: trigger tests run against the sandbox test database only.');
  process.exit(2);
}

const pool = new Pool({ host: host, port: port, database: database, user: user, password: password ? password : undefined, ssl: false });
let passed = 0;
let failed = 0;

function check(name, ok, detail) {
  if (ok) { passed++; console.log('[PASS] ' + name + ' ' + detail); }
  else { failed++; console.log('[FAIL] ' + name + ' ' + detail); }
}

async function auditCount(client, recordId, action, afterId) {
  const r = await client.query('SELECT count(*) AS n FROM public.system_audit_logs WHERE record_id = $1 AND action_type = $2 AND audit_id > $3', [recordId, action, afterId]);
  return Number(r.rows[0].n);
}

async function main() {
  const client = await pool.connect();
  try {
    console.log('Target: ' + host + ':' + port + '/' + database);
    const base = await client.query('SELECT COALESCE(MAX(audit_id), 0) AS m FROM public.system_audit_logs');
    const afterId = Number(base.rows[0].m);
    const ins = await client.query("INSERT INTO public.citizens (philsys_id, first_name, last_name, date_of_birth, gender, civil_status, address_street, barangay, contact_number, email) VALUES ('PLAN3-TEST-001', 'Plan', 'Three', DATE '1990-01-01', 'MALE', 'SINGLE', '1 Test Street', 'Test Barangay', '+639171234567', 'plan3test001@example.com') RETURNING citizen_id");
    const cid = ins.rows[0].citizen_id;
    check('INSERT writes exactly one audit row', (await auditCount(client, cid, 'INSERT', afterId)) === 1, 'citizen=' + cid);
    const row1 = await client.query("SELECT audit_id, old_values, new_values, database_user FROM public.system_audit_logs WHERE record_id = $1 AND action_type = 'INSERT' AND audit_id > $2", [cid, afterId]);
    check('INSERT audit has new values and no old values', row1.rows[0].old_values === null && row1.rows[0].new_values.philsys_id === 'PLAN3-TEST-001', '');
    check('INSERT audit database_user is postgres', row1.rows[0].database_user === 'postgres', 'user=' + row1.rows[0].database_user);
    const beforeUpd = await client.query('SELECT updated_at::text AS u FROM public.citizens WHERE citizen_id = $1', [cid]);
    await client.query("UPDATE public.citizens SET last_name = 'ThreeUpdated' WHERE citizen_id = $1", [cid]);
    check('UPDATE writes exactly one audit row', (await auditCount(client, cid, 'UPDATE', afterId)) === 1, '');
    const upd = await client.query("SELECT old_values, new_values FROM public.system_audit_logs WHERE record_id = $1 AND action_type = 'UPDATE' AND audit_id > $2 ORDER BY audit_id DESC LIMIT 1", [cid, afterId]);
    check('UPDATE audit old and new last_name differ', upd.rows[0].old_values.last_name === 'Three' && upd.rows[0].new_values.last_name === 'ThreeUpdated', '');
    const afterUpd = await client.query('SELECT updated_at::text AS u FROM public.citizens WHERE citizen_id = $1', [cid]);
    check('Audit NEW updated_at equals the row updated_at after the timestamp trigger', new Date(upd.rows[0].new_values.updated_at).getTime() === new Date(afterUpd.rows[0].u).getTime(), 'audit=' + upd.rows[0].new_values.updated_at + ' row=' + afterUpd.rows[0].u);
    check('updated_at moved forward on UPDATE', afterUpd.rows[0].u >= beforeUpd.rows[0].u, '');
    await client.query("UPDATE public.citizens SET last_name = 'ThreeUpdated' WHERE citizen_id = $1", [cid]);
    check('No-change UPDATE still writes one audit row', (await auditCount(client, cid, 'UPDATE', afterId)) === 2, '');
    await client.query('BEGIN');
    await client.query("INSERT INTO public.citizens (philsys_id, first_name, last_name, date_of_birth, gender, civil_status, address_street, barangay, contact_number, email) VALUES ('PLAN3-TEST-002', 'Roll', 'Back', DATE '1990-01-01', 'MALE', 'SINGLE', '1 Test Street', 'Test Barangay', '+639171234568', 'plan3test002@example.com') RETURNING citizen_id");
    await client.query('ROLLBACK');
    const rb = await client.query("SELECT count(*) AS n FROM public.citizens WHERE philsys_id = 'PLAN3-TEST-002'");
    const rbAudit = await client.query("SELECT count(*) AS n FROM public.system_audit_logs WHERE new_values->>'philsys_id' = 'PLAN3-TEST-002' AND audit_id > $1", [afterId]);
    check('Rolled-back INSERT leaves no citizen and no audit row', Number(rb.rows[0].n) === 0 && Number(rbAudit.rows[0].n) === 0, '');
    const permit = await client.query('SELECT permit_id, fee_amount FROM public.business_permits ORDER BY permit_id LIMIT 1');
    const pid = permit.rows[0].permit_id;
    const fee = Number(permit.rows[0].fee_amount);
    await client.query('SET ROLE app_readwrite');
    await client.query('UPDATE public.business_permits SET fee_amount = $1 WHERE permit_id = $2', [fee + 1, pid]);
    await client.query('RESET ROLE');
    const appRow = await client.query("SELECT database_user FROM public.system_audit_logs WHERE record_id = $1 AND action_type = 'UPDATE' AND audit_id > $2 ORDER BY audit_id DESC LIMIT 1", [pid, afterId]);
    check('app_readwrite UPDATE succeeds and is audited as app_readwrite', appRow.rows.length === 1 && appRow.rows[0].database_user === 'app_readwrite', 'user=' + (appRow.rows.length ? appRow.rows[0].database_user : 'none'));
    await client.query('UPDATE public.business_permits SET fee_amount = $1 WHERE permit_id = $2', [fee, pid]);
    await client.query('SET ROLE audit_readonly');
    let denied = '';
    try {
      await client.query('UPDATE public.business_permits SET fee_amount = $1 WHERE permit_id = $2', [fee + 2, pid]);
    } catch (e) {
      denied = e.code || '';
    }
    await client.query('RESET ROLE');
    check('audit_readonly UPDATE fails with 42501', denied === '42501', 'code=' + denied);
    await client.query('SET ROLE app_readwrite');
    let delDenied = '';
    try {
      await client.query('DELETE FROM public.complaints WHERE complaint_id = (SELECT complaint_id FROM public.complaints LIMIT 1)');
    } catch (e) {
      delDenied = e.code || '';
    }
    await client.query('RESET ROLE');
    check('app_readwrite DELETE fails with 42501 before any trigger', delDenied === '42501', 'code=' + delDenied);
    await client.query('DELETE FROM public.citizens WHERE citizen_id = $1', [cid]);
    check('DELETE writes exactly one audit row with old values only', (await auditCount(client, cid, 'DELETE', afterId)) === 1, '');
    const del = await client.query("SELECT old_values, new_values FROM public.system_audit_logs WHERE record_id = $1 AND action_type = 'DELETE' AND audit_id > $2", [cid, afterId]);
    check('DELETE audit has old values and no new values', del.rows[0].old_values !== null && del.rows[0].new_values === null, '');
    console.log('Trigger tests: ' + passed + ' passed, ' + failed + ' failed');
    if (failed > 0) process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });