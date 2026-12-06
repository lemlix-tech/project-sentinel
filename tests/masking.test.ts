import { Pool } from 'pg';

const host = process.env.PERF_DB_HOST || 'localhost';
const port = Number(process.env.PERF_DB_PORT || '5444');
const database = process.env.PERF_DB_NAME || 'sentinel_test';
const user = process.env.PERF_DB_USER || 'postgres';
const password = process.env.PERF_DB_PASSWORD || '';

if (host.includes('supabase') || host.includes('pooler') || port === 6543) {
  console.error('REFUSED: masking tests run against the sandbox test database only.');
  process.exit(2);
}

const pool = new Pool({ host: host, port: port, database: database, user: user, password: password ? password : undefined, ssl: false });
let passed = 0;
let failed = 0;

function check(name, ok, detail) {
  if (ok) { passed++; console.log('[PASS] ' + name + ' ' + detail); }
  else { failed++; console.log('[FAIL] ' + name + ' ' + detail); }
}

async function one(client, sql, params) {
  const r = await client.query(sql, params || []);
  return r.rows[0];
}

async function failsWith(client, sql, params) {
  try {
    await client.query(sql, params || []);
    return '';
  } catch (e) {
    return e.code || 'ERROR';
  }
}

async function main() {
  const client = await pool.connect();
  try {
    console.log('Target: ' + host + ':' + port + '/' + database);
    const m = await one(client, "SELECT public.mask_email('juan@example.com') AS e, public.mask_email(NULL) AS en, public.mask_email('no-at-sign') AS eb, public.mask_phone('+639171234567') AS p, public.mask_phone('09171234567') AS p2, public.mask_phone('abc') AS pb, public.mask_phone(NULL) AS pn, public.mask_philsys('PSN-1234-567890') AS ps, public.mask_philsys('AB') AS pss, public.mask_tin('123-456-7890') AS t, public.mask_tin('AB') AS ts");
    check('Email mask format', m.e === 'j***@example.com', 'got=' + m.e);
    check('Email NULL stays NULL', m.en === null, '');
    check('Email without @ stays masked, never raw', m.eb === '***', 'got=' + m.eb);
    check('Phone mask keeps last 4 only', m.p === '+63******4567' && m.p2 === '+63******4567', 'got=' + m.p + ' / ' + m.p2);
    check('Unparseable phone stays masked', m.pb === '+63**********' && m.pn === null, 'got=' + m.pb);
    check('PhilSys mask keeps last 4 only', m.ps === 'XXX-XX-7890' && m.pss === 'XXX-XX-****', 'got=' + m.ps);
    check('TIN mask keeps last 4 only', m.t === '***-***-7890' && m.ts === '***-***-****', 'got=' + m.t);
    const irr = await one(client, "SELECT public.mask_email('juan@example.com') AS a, public.mask_email('jose@example.com') AS b");
    check('Two raw emails map to one masked form, not reversible', irr.a === irr.b && irr.a !== 'juan@example.com', 'got=' + irr.a);
    const cols = await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'vw_staff_compliance'");
    const names = cols.rows.map(function (r) { return r.column_name; });
    check('Staff view hides salary column', !names.includes('salary') && names.includes('email'), 'columns=' + names.join(','));
    const sample = await one(client, 'SELECT philsys_id, contact_number, email FROM public.vw_citizens_compliance LIMIT 1');
    check('Citizens view sample is masked', sample.philsys_id.startsWith('XXX-XX-') && sample.contact_number.startsWith('+63******') && sample.email.includes('***@'), 'philsys=' + sample.philsys_id + ' phone=' + sample.contact_number + ' email=' + sample.email);
    await client.query('SET ROLE app_readwrite');
    const appView = await one(client, 'SELECT email FROM public.vw_citizens_compliance LIMIT 1');
    check('app_readwrite reads the masked view', appView.email.includes('***@'), 'email=' + appView.email);
    const appBase = await failsWith(client, 'SELECT citizen_id FROM public.citizens LIMIT 1');
    check('app_readwrite base citizens SELECT fails 42501', appBase === '42501', 'code=' + appBase);
    const appBiz = await failsWith(client, 'SELECT business_id FROM public.businesses LIMIT 1');
    check('app_readwrite base businesses SELECT fails 42501', appBiz === '42501', 'code=' + appBiz);
    const appStaff = await failsWith(client, 'SELECT staff_id FROM public.staff LIMIT 1');
    check('app_readwrite base staff SELECT fails 42501', appStaff === '42501', 'code=' + appStaff);
    const appAudit = await failsWith(client, 'SELECT audit_id FROM public.system_audit_logs LIMIT 1');
    check('app_readwrite cannot read system_audit_logs', appAudit === '42501', 'code=' + appAudit);
    const viewIns = await failsWith(client, "INSERT INTO public.vw_citizens_compliance (first_name, last_name) VALUES ('X', 'Y')");
    check('INSERT through a view fails', viewIns !== '', 'code=' + viewIns);
    const viewUpd = await failsWith(client, "UPDATE public.vw_citizens_compliance SET first_name = 'X' WHERE citizen_id = (SELECT citizen_id FROM public.vw_citizens_compliance LIMIT 1)");
    check('UPDATE through a view fails', viewUpd !== '', 'code=' + viewUpd);
    await client.query('RESET ROLE');
    await client.query('SET ROLE audit_readonly');
    const audView = await one(client, 'SELECT tin_number FROM public.vw_businesses_compliance LIMIT 1');
    check('audit_readonly reads the masked businesses view', audView.tin_number.startsWith('***-***-'), 'tin=' + audView.tin_number);
    const audBase = await failsWith(client, 'SELECT citizen_id FROM public.citizens LIMIT 1');
    check('audit_readonly base citizens SELECT fails 42501', audBase === '42501', 'code=' + audBase);
    const audLogs = await one(client, 'SELECT count(*) AS n FROM public.system_audit_logs');
    check('audit_readonly still reads system_audit_logs', Number(audLogs.n) >= 0, 'rows=' + audLogs.n);
    await client.query('RESET ROLE');
    console.log('Masking tests: ' + passed + ' passed, ' + failed + ' failed');
    if (failed > 0) process.exit(1);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch(function (e) { console.error(e); process.exit(1); });