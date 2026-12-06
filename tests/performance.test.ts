import { Pool } from 'pg';

const host = process.env.PERF_DB_HOST || 'localhost';
const port = Number(process.env.PERF_DB_PORT || '5444');
const database = process.env.PERF_DB_NAME || 'sentinel_test';
const user = process.env.PERF_DB_USER || 'postgres';
const password = process.env.PERF_DB_PASSWORD || '';

if (host.includes('supabase') || host.includes('pooler') || port === 6543) {
  console.error('REFUSED: performance test runs against the sandbox test database only.');
  process.exit(2);
}

const pool = new Pool({ host: host, port: port, database: database, user: user, password: password ? password : undefined, ssl: false });

const q1 = "SELECT bp.permit_number, b.business_name, c.last_name, bp.fee_amount, bp.issued_date FROM business_permits bp JOIN businesses b ON b.business_id = bp.business_id JOIN citizens c ON c.citizen_id = bp.citizen_id WHERE bp.permit_status = 'APPROVED' AND bp.issued_date BETWEEN DATE '2026-01-01' AND DATE '2026-12-31' ORDER BY bp.issued_date DESC LIMIT 50";
const q2 = "SELECT department_id, status, COUNT(*) AS complaint_count, MIN(incident_date) AS earliest_incident, MAX(incident_date) AS latest_incident FROM complaints WHERE incident_date BETWEEN DATE '2026-01-01' AND DATE '2026-12-31' GROUP BY department_id, status ORDER BY complaint_count DESC";

function walk(node, out) {
  out.push(node);
  const plans = node.Plans || [];
  for (const p of plans) walk(p, out);
}

async function explain(client, sql) {
  const r = await client.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql);
  return r.rows[0]['QUERY PLAN'][0].Plan;
}

async function main() {
  const client = await pool.connect();
  let passed = 0;
  let failed = 0;
  function check(name, ok, detail) {
    if (ok) { passed++; console.log('[PASS] ' + name + ' ' + detail); }
    else { failed++; console.log('[FAIL] ' + name + ' ' + detail); }
  }
  try {
    console.log('Target: ' + host + ':' + port + '/' + database);
    const p1 = await explain(client, q1);
    const nodes1 = [];
    walk(p1, nodes1);
    check('Q1 uses Index Only Scan', nodes1.some(function (n) { return n['Node Type'] === 'Index Only Scan'; }), 'cost=' + p1['Total Cost']);
    check('Q1 has no Seq Scan', !nodes1.some(function (n) { return n['Node Type'] === 'Seq Scan'; }), '');
    check('Q1 total cost below 100', p1['Total Cost'] < 100, 'cost=' + p1['Total Cost']);
    check('Q1 returns 50 rows', p1['Actual Rows'] === 50, 'rows=' + p1['Actual Rows']);
    const p2 = await explain(client, q2);
    const nodes2 = [];
    walk(p2, nodes2);
    check('Q2 uses Index Only Scan', nodes2.some(function (n) { return n['Node Type'] === 'Index Only Scan'; }), 'cost=' + p2['Total Cost']);
    check('Q2 has no Seq Scan', !nodes2.some(function (n) { return n['Node Type'] === 'Seq Scan'; }), '');
    check('Q2 total cost below 4000', p2['Total Cost'] < 4000, 'cost=' + p2['Total Cost']);
    check('Q2 returns 48 groups', p2['Actual Rows'] === 48, 'rows=' + p2['Actual Rows']);
    console.log('Performance tests: ' + passed + ' passed, ' + failed + ' failed');
    if (failed > 0) process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });