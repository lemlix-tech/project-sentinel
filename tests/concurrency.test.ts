import { Pool } from 'pg';

const host = process.env.PERF_DB_HOST || 'localhost';
const port = Number(process.env.PERF_DB_PORT || '5444');
const database = process.env.PERF_DB_NAME || 'sentinel_test';
const user = process.env.PERF_DB_USER || 'postgres';
const password = process.env.PERF_DB_PASSWORD || '';

if (host.includes('supabase') || host.includes('pooler') || port === 6543) {
  console.error('REFUSED: concurrency harness runs against the sandbox test database only.');
  process.exit(2);
}

const pool = new Pool({ host: host, port: port, database: database, user: user, password: password ? password : undefined, ssl: false, max: 4 });
let passed = 0;
let failed = 0;

function check(name, ok, detail) {
  if (ok) { passed++; console.log('[PASS] ' + name + ' ' + detail); }
  else { failed++; console.log('[FAIL] ' + name + ' ' + detail); }
}

function sleep(ms) {
  return new Promise(function (resolve) { setTimeout(resolve, ms); });
}

async function feeOf(client, pid) {
  const r = await client.query('SELECT fee_amount FROM public.business_permits WHERE permit_id = $1', [pid]);
  return Number(r.rows[0].fee_amount);
}

async function setFee(client, pid, fee) {
  await client.query('UPDATE public.business_permits SET fee_amount = $1 WHERE permit_id = $2', [fee, pid]);
}

async function main() {
  const setup = await pool.connect();
  let pid = '';
  try {
    console.log('Target: ' + host + ':' + port + '/' + database);
    console.log('Interleaving is controlled with waits, not a timing race.');
    const biz = await setup.query('SELECT business_id, citizen_id FROM public.businesses ORDER BY business_id LIMIT 1');
    const ins = await setup.query("INSERT INTO public.business_permits (business_id, citizen_id, permit_number, permit_type, fee_amount, penalty_amount, payment_status, permit_status) VALUES ($1, $2, 'BP-2026-199999', 'NEW', 10000.00, 0.00, 'PENDING', 'SUBMITTED') RETURNING permit_id", [biz.rows[0].business_id, biz.rows[0].citizen_id]);
    pid = ins.rows[0].permit_id;
    const a = await pool.connect();
    const b = await pool.connect();
    try {
      await a.query('BEGIN');
      await b.query('BEGIN');
      const feeA = await feeOf(a, pid);
      const feeB = await feeOf(b, pid);
      await setFee(a, pid, feeA + 1000);
      await a.query('COMMIT');
      await setFee(b, pid, feeB + 2000);
      await b.query('COMMIT');
      const lost = await feeOf(setup, pid);
      check('Lost update: second writer overwrites the first', lost === 12000, 'final fee=' + lost + ' (10000 + 2000 only, the +1000 is lost)');
      await setFee(setup, pid, 10000);
      await a.query('BEGIN');
      await a.query('SELECT fee_amount FROM public.business_permits WHERE permit_id = $1 FOR UPDATE', [pid]);
      const bLocked = b.query('SELECT fee_amount FROM public.business_permits WHERE permit_id = $1 FOR UPDATE', [pid]);
      await sleep(300);
      
      const feeA2 = await feeOf(a, pid);
      await setFee(a, pid, feeA2 + 1000);
      await a.query('COMMIT');
      const bRow = await bLocked;
      const feeB2 = Number(bRow.rows[0].fee_amount);
      await setFee(b, pid, feeB2 + 2000);
      await b.query('COMMIT');
      const locked = await feeOf(setup, pid);
      check('SELECT FOR UPDATE: both increments survive', locked === 13000, 'final fee=' + locked);
      await setFee(setup, pid, 10000);
      await a.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      const feeA3 = await feeOf(a, pid);
      await b.query('BEGIN');
      await setFee(b, pid, 11000);
      await b.query('COMMIT');
      let code = '';
      try {
        await setFee(a, pid, feeA3 + 1000);
        await a.query('COMMIT');
      } catch (e) {
        code = e.code || '';
        await a.query('ROLLBACK');
      }
      check('REPEATABLE READ: stale writer fails with 40001', code === '40001', 'code=' + code);
      let retried = false;
      for (let attempt = 1; attempt <= 3 && !retried; attempt++) {
        await a.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
        try {
          const fresh = await feeOf(a, pid);
          await setFee(a, pid, fresh + 1000);
          await a.query('COMMIT');
          retried = true;
        } catch (e) {
          await a.query('ROLLBACK');
        }
      }
      const afterRetry = await feeOf(setup, pid);
      check('REPEATABLE READ retry succeeds on the fresh value', retried && afterRetry === 12000, 'final fee=' + afterRetry);
    } finally {
      a.release();
      b.release();
    }
    console.log('Concurrency tests: ' + passed + ' passed, ' + failed + ' failed');
    if (failed > 0) process.exit(1);
  } finally {
    if (pid) {
      await setup.query('DELETE FROM public.business_permits WHERE permit_id = $1', [pid]);
      await setup.query('DELETE FROM public.system_audit_logs WHERE record_id = $1', [pid]);
    }
    setup.release();
    await pool.end();
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });