import { Pool } from 'pg';

const host = process.env.PERF_DB_HOST || 'localhost';
const port = Number(process.env.PERF_DB_PORT || '5444');
const database = process.env.PERF_DB_NAME || 'sentinel_test';
const user = process.env.PERF_DB_USER || 'postgres';
const password = process.env.PERF_DB_PASSWORD || '';
const allowShared = process.env.PERF_ALLOW_SHARED_DB === 'yes';

if (!allowShared && (host.includes('supabase') || host.includes('pooler') || port === 6543)) {
  console.error('REFUSED: perf_seed will not run against the shared Supabase database.');
  process.exit(2);
}

const TARGET = 100000;
const pool = new Pool({ host: host, port: port, database: database, user: user, password: password ? password : undefined, ssl: false });
const cleanupMode = process.argv.includes('--cleanup');

const permitSql = "INSERT INTO public.business_permits (permit_id, business_id, citizen_id, permit_number, permit_type, fee_amount, penalty_amount, payment_status, permit_status, issued_date, expiry_date, approved_by_staff_id) SELECT extensions.uuid_generate_v4(), b.business_id, b.citizen_id, 'BP-2026-' || LPAD((100000 + s.gs)::text, 6, '0'), CASE WHEN s.gs % 3 = 0 THEN 'NEW' WHEN s.gs % 3 = 1 THEN 'RENEWAL' ELSE 'SPECIAL' END, (2500 + (s.gs % 20000))::numeric(10,2), 0.00, CASE WHEN s.st = 'APPROVED' THEN 'PAID' WHEN s.st = 'REJECTED' THEN 'OVERDUE' ELSE 'PENDING' END, s.st, CASE WHEN s.st = 'APPROVED' THEN s.d ELSE NULL END, CASE WHEN s.st = 'APPROVED' THEN s.d + 365 ELSE NULL END, NULL FROM (SELECT gs, CASE WHEN gs % 4 = 0 THEN 'APPROVED' WHEN gs % 4 = 1 THEN 'SUBMITTED' WHEN gs % 4 = 2 THEN 'UNDER_REVIEW' ELSE 'REJECTED' END AS st, DATE '2026-01-01' + (gs % 365) AS d FROM generate_series($1::int, $2::int) AS gs) s JOIN (SELECT business_id, citizen_id, ROW_NUMBER() OVER (ORDER BY business_id) - 1 AS rn FROM public.businesses) b ON b.rn = s.gs % 1000 ON CONFLICT (permit_number) DO NOTHING";

const complaintSql = "INSERT INTO public.complaints (complaint_id, complaint_ticket, citizen_id, department_id, assigned_staff_id, incident_date, incident_location, category, description, priority, status, resolution_notes, resolved_at) SELECT extensions.uuid_generate_v4(), 'CMP-2026-' || LPAD((100000 + gs)::text, 6, '0'), c.citizen_id, d.department_id, NULL, DATE '2026-01-01' + (gs % 365), 'Seeded location ' || gs, CASE WHEN gs % 7 = 0 THEN 'SANITATION' WHEN gs % 7 = 1 THEN 'NOISE' WHEN gs % 7 = 2 THEN 'TRAFFIC' WHEN gs % 7 = 3 THEN 'PUBLIC_SAFETY' WHEN gs % 7 = 4 THEN 'ADMINISTRATIVE' WHEN gs % 7 = 5 THEN 'ENVIRONMENTAL' ELSE 'OTHER' END, 'Seeded complaint ' || gs, CASE WHEN gs % 4 = 0 THEN 'LOW' WHEN gs % 4 = 1 THEN 'MEDIUM' WHEN gs % 4 = 2 THEN 'HIGH' ELSE 'CRITICAL' END, CASE WHEN gs % 4 = 0 THEN 'FILED' WHEN gs % 4 = 1 THEN 'INVESTIGATING' WHEN gs % 4 = 2 THEN 'ACTION_TAKEN' ELSE 'RESOLVED' END, NULL, NULL FROM generate_series($1::int, $2::int) AS gs JOIN (SELECT citizen_id, ROW_NUMBER() OVER (ORDER BY citizen_id) - 1 AS rn FROM public.citizens) c ON c.rn = gs % 1000 JOIN (SELECT department_id, ROW_NUMBER() OVER (ORDER BY department_id) - 1 AS rn FROM public.departments) d ON d.rn = gs % 12 ON CONFLICT (complaint_ticket) DO NOTHING";

async function counts(client) {
  const r = await client.query("SELECT (SELECT count(*) FROM public.business_permits) AS permits, (SELECT count(*) FROM public.complaints) AS complaints, (SELECT count(*) FROM public.businesses) AS businesses, (SELECT count(*) FROM public.citizens) AS citizens, (SELECT count(*) FROM public.departments) AS departments");
  return r.rows[0];
}

async function dbSize(client) {
  const r = await client.query("SELECT pg_size_pretty(pg_database_size(current_database())) AS size");
  return r.rows[0].size;
}

async function main() {
  const client = await pool.connect();
  try {
    console.log('Target: ' + host + ':' + port + '/' + database + ' as ' + user);
    console.log('Before: size=' + (await dbSize(client)) + ' counts=' + JSON.stringify(await counts(client)));
    if (cleanupMode) {
      await client.query('BEGIN');
      const p = await client.query("DELETE FROM public.business_permits WHERE permit_number >= 'BP-2026-100000' AND permit_number <= 'BP-2026-198999'");
      const c = await client.query("DELETE FROM public.complaints WHERE complaint_ticket >= 'CMP-2026-100000' AND complaint_ticket <= 'CMP-2026-198999'");
      await client.query('COMMIT');
      console.log('Cleanup deleted permits=' + p.rowCount + ' complaints=' + c.rowCount);
      console.log('After cleanup: size=' + (await dbSize(client)) + ' counts=' + JSON.stringify(await counts(client)));
      return;
    }
    const before = await counts(client);
    if (Number(before.businesses) !== 1000 || Number(before.citizens) !== 1000 || Number(before.departments) !== 12) {
      console.error('REFUSED: expected 1000 businesses, 1000 citizens, 12 departments before seeding.');
      process.exit(2);
    }
    for (let start = 0; start < 99000; start += 1000) {
      await client.query('BEGIN');
      try {
        await client.query(permitSql, [start, start + 999]);
        await client.query(complaintSql, [start, start + 999]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw e;
      }
      if ((start + 1000) % 10000 === 0) console.log('Seeded batches up to index ' + (start + 999));
    }
    await client.query('ANALYZE public.business_permits');
    await client.query('ANALYZE public.complaints');
    const after = await counts(client);
    console.log('After: size=' + (await dbSize(client)) + ' counts=' + JSON.stringify(after));
    const orphans = await client.query('SELECT * FROM public.check_zero_orphan_records()');
    console.log('Orphan checks: ' + JSON.stringify(orphans.rows));
    if (Number(after.permits) !== TARGET || Number(after.complaints) !== TARGET) {
      console.error('FAILED: expected 100000 rows in each target table.');
      process.exit(1);
    }
    console.log('Seed complete. Cleanup: node --experimental-strip-types etl/perf_seed.ts --cleanup');
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });