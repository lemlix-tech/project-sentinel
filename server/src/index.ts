import express, { Request, Response } from 'express';
import cors from 'cors';
import * as fs from 'fs';
import * as path from 'path';
import { pool, auditPool, adminPool, executeAsRole } from './db';

const app = express();
const PORT = process.env.PORT || 3001;

app.use(cors({
  origin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  credentials: true
}));
app.use(express.json());

const VALID_ROLES = ['dba_admin', 'app_readwrite', 'audit_readonly'] as const;
type Plan5Role = (typeof VALID_ROLES)[number];

function rolePoolFor(role: Plan5Role): any {
  if (role === 'dba_admin') return adminPool;
  if (role === 'audit_readonly') return auditPool;
  return pool;
}

const VIEW_FOR_TABLE: Record<string, string> = {
  citizens: 'vw_citizens_compliance',
  businesses: 'vw_businesses_compliance',
  staff: 'vw_staff_compliance'
};

const SEARCH_COLUMNS: Record<string, string[]> = {
  departments: ['department_code', 'department_name', 'location'],
  staff: ['employee_number', 'first_name', 'last_name', 'email', 'job_title'],
  citizens: ['first_name', 'middle_name', 'last_name', 'barangay', 'city_municipality', 'province', 'email', 'contact_number', 'philsys_id'],
  businesses: ['business_name', 'trade_name', 'registration_number', 'business_type', 'address_street', 'barangay'],
  business_permits: ['permit_number', 'permit_type', 'permit_status', 'payment_status'],
  complaints: ['complaint_ticket', 'incident_location', 'category', 'description', 'priority', 'status'],
  service_requests: ['request_ticket', 'service_type', 'description', 'urgency', 'status'],
  facilities: ['facility_code', 'facility_name', 'facility_type', 'location_address', 'barangay', 'status'],
  assets: ['asset_tag', 'asset_name', 'category', 'condition'],
  system_audit_logs: ['table_name', 'action_type', 'database_user', 'application_user', 'status', 'query_text']
};

function escapeLike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_');
}

async function queryWithTimeout(dbPool: any, text: string, params: any[], timeoutMs: number) {
  const client = await dbPool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SET LOCAL statement_timeout = ' + Math.floor(timeoutMs));
    const result = await client.query(text, params);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch {}
    throw err;
  } finally {
    client.release();
  }
}

// Approved table whitelist to strictly prevent SQL injection in data viewer
const ALLOWED_TABLES = [
  'departments', 'staff', 'citizens', 'businesses', 'business_permits',
  'complaints', 'service_requests', 'facilities', 'assets', 'system_audit_logs'
];

// ------------------------------------------------------------------------------
// 1. HEALTH & TELEMETRY ENDPOINTS
// ------------------------------------------------------------------------------
app.get('/api/health', async (req: Request, res: Response) => {
  const start = Date.now();
  
  try {
    const dbRes = await pool.query('SELECT current_database() as db, version() as version, now() as db_time;');
    const latency = Date.now() - start;
    res.json({
      status: 'HEALTHY',
      latency_ms: latency,
      database: dbRes.rows[0].db,
      version: dbRes.rows[0].version,
      server_time: new Date().toISOString(),
      database_time: dbRes.rows[0].db_time
    });
  } catch (err: any) {
    res.status(503).json({
      status: 'DOWN',
      latency_ms: Date.now() - start,
      error: err.message
    });
  }
});

app.get('/api/telemetry/sessions', async (req: Request, res: Response) => {
  try {
    const query = `
      SELECT 
        pid,
        usename,
        client_addr,
        application_name,
        state,
        backend_start,
        COALESCE(EXTRACT(EPOCH FROM (now() - query_start)) * 1000, 0)::int AS duration_ms,
        query
      FROM pg_stat_activity
      WHERE datname = current_database()
      ORDER BY backend_start DESC;
    `;
    const result = await pool.query(query);
    res.json({ sessions: result.rows, count: result.rowCount });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/telemetry/queries', async (req: Request, res: Response) => {
  try {
    // Attempt to query pg_stat_statements if available
    const query = `
      SELECT 
        query,
        calls,
        total_exec_time::numeric(10,2) AS total_time_ms,
        mean_exec_time::numeric(10,2) AS mean_time_ms,
        rows
      FROM pg_stat_statements
      ORDER BY mean_exec_time DESC
      LIMIT 15;
    `;
    const result = await pool.query(query);
    res.json({ queries: result.rows });
  } catch (err: any) {
    // Graceful fallback if pg_stat_statements is not yet populated
    res.json({ queries: [], notice: 'pg_stat_statements not active or empty: ' + err.message });
  }
});

app.get('/api/telemetry/storage', async (req: Request, res: Response) => {
  try {
    const sizeRes = await pool.query(`SELECT pg_size_pretty(pg_database_size(current_database())) as total_size, pg_database_size(current_database()) as size_bytes;`);
    
    const tableRes = await pool.query(`
      SELECT 
        c.relname AS table_name,
        c.reltuples::bigint AS estimated_rows,
        pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size,
        pg_total_relation_size(c.oid) AS size_bytes
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r'
      ORDER BY pg_total_relation_size(c.oid) DESC;
    `);

    res.json({
      total_db_size: sizeRes.rows[0].total_size,
      total_db_bytes: sizeRes.rows[0].size_bytes,
      tables: tableRes.rows
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

// ------------------------------------------------------------------------------
// 2. SCHEMA EXPLORER & DATA VIEWER
// ------------------------------------------------------------------------------
app.get('/api/schema/tables', async (req: Request, res: Response) => {
  try {
    const query = `
      SELECT 
        t.table_name,
        json_agg(json_build_object(
          'column_name', c.column_name,
          'data_type', c.data_type,
          'is_nullable', c.is_nullable,
          'column_default', c.column_default
        ) ORDER BY c.ordinal_position) AS columns
      FROM information_schema.tables t
      JOIN information_schema.columns c 
        ON t.table_name = c.table_name AND t.table_schema = c.table_schema
      WHERE t.table_schema = 'public' AND t.table_type = 'BASE TABLE'
      GROUP BY t.table_name
      ORDER BY t.table_name;
    `;
    const result = await pool.query(query);
    res.json({ tables: result.rows });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/data/:table', async (req: Request, res: Response) => {
  const table = req.params.table;
  if (!ALLOWED_TABLES.includes(table)) {
    return res.status(400).json({ error: `Table '${table}' is not in the authorized public catalog.` });
  }

  const requestedRole = String(req.query.role || 'app_readwrite');
  if (!VALID_ROLES.includes(requestedRole as Plan5Role)) {
    return res.status(400).json({ error: `Role '${requestedRole}' is not a Sentinel database role.` });
  }
  const role = requestedRole as Plan5Role;

  const limit = Math.min(Number(req.query.limit) || 25, 100);
  const offset = Number(req.query.offset) || 0;
  const search = req.query.search ? String(req.query.search).trim() : '';

  const source = role === 'dba_admin' ? table : (VIEW_FOR_TABLE[table] || table);
  const isAuditLog = table === 'system_audit_logs';
  if (isAuditLog && role === 'app_readwrite') {
    return res.status(403).json({ error: 'app_readwrite cannot read system_audit_logs. Use dba_admin or audit_readonly.' });
  }
  const queryPool = isAuditLog ? auditPool : rolePoolFor(role);

  const whereParts: string[] = [];
  const params: any[] = [];
  if (search) {
    const pattern = '%' + escapeLike(search) + '%';
    const columns = SEARCH_COLUMNS[table] || [];
    const orParts = columns.map((col) => {
      params.push(pattern);
      return `CAST(${col} AS TEXT) ILIKE $${params.length} ESCAPE '\\'`;
    });
    if (orParts.length > 0) {
      whereParts.push('(' + orParts.join(' OR ') + ')');
    }
  }
  const whereClause = whereParts.length > 0 ? ' WHERE ' + whereParts.join(' AND ') : '';
  const countParams = params.slice();
  params.push(limit, offset);
  const countQuery = `SELECT count(*) FROM public.${source}${whereClause};`;
  const dataQuery = `SELECT * FROM public.${source}${whereClause} LIMIT $${params.length - 1} OFFSET $${params.length};`;

  try {
    const [countRes, dataRes] = await Promise.all([
      queryWithTimeout(queryPool, countQuery, countParams, 10000),
      queryWithTimeout(queryPool, dataQuery, params, 10000)
    ]);

    res.json({
      table,
      source,
      role,
      masked: source !== table,
      total_records: Number(countRes.rows[0].count),
      limit,
      offset,
      data: dataRes.rows
    });
  } catch (err: any) {
    const denied = err.code === '42501' || String(err.message || '').includes('permission denied');
    res.status(denied ? 403 : 500).json({ error: err.message });
  }
});

// ------------------------------------------------------------------------------
// 3. SQL RUNNER WITH AUDIT & ROLE CLASSIFICATION
// ------------------------------------------------------------------------------
app.post('/api/sql/execute', async (req: Request, res: Response) => {
  const { sql, role = 'dba_admin', applicationUser = 'DBA Administrator', confirmDestructive = false } = req.body;

  if (!sql || typeof sql !== 'string') {
    return res.status(400).json({ error: 'SQL statement is required.' });
  }

  const trimmedSql = sql.trim();
  const isDangerous = /^\s*(drop|truncate|alter)\b/i.test(trimmedSql);
  const isReadOnly = /^select\s+/i.test(trimmedSql);
  const withoutTrailingSemicolon = trimmedSql.replace(/;\s*$/, '');
    if (withoutTrailingSemicolon.includes(';')) {
    console.warn('[SQL Runner] Rejected multi-statement SQL.');
    return res.status(400).json({ error: 'Multi-statement SQL is not allowed. Send one statement at a time.' });
}
if (isDangerous && confirmDestructive !== true) {
  console.warn('[SQL Runner] Rejected unconfirmed destructive SQL.');
    return res.status(403).json({ error: 'Destructive SQL requires confirmDestructive: true.' });
}

  // Role Gate
  if (role === 'audit_readonly' && !isReadOnly) {
    return res.status(403).json({
      error: 'Permission Denied: Auditor role is restricted to read-only SELECT queries.'
    });
  }

  let auditLogged = true; 
  const start = Date.now();
  try {
    // Execute query as chosen database role
    const dbRes = await executeAsRole(role as any, trimmedSql);
    const duration = Date.now() - start;

    // Log to system audit trail
  await pool.query(`
     INSERT INTO public.system_audit_logs (table_name, action_type, query_text, application_user, database_user, status)
     VALUES ('SQL_RUNNER', 'DDL', $1, $2, $3, 'SUCCESS');
    `, [trimmedSql, applicationUser, role]).catch((auditErr: any) => { auditLogged = false; console.error('[Audit Log] Failed to write audit record:', auditErr.message); });

    res.json({
      success: true,
      execution_time_ms: duration,
      audit_logged: auditLogged,
      rowCount: dbRes.rowCount,
      rows: dbRes.rows
    });
  } catch (err: any) {
    // Log failed/denied attempt
    await pool.query(`
      INSERT INTO public.system_audit_logs (table_name, action_type, query_text, application_user, database_user, status)
      VALUES ('SQL_RUNNER', 'ACCESS_DENIED', $1, $2, $3, 'FAILED');
    `, [trimmedSql, applicationUser, role]).catch((auditErr: any) => { auditLogged = false; console.error('[Audit Log] Failed to write audit record:', auditErr.message); });

    res.status(400).json({
      success: false,
      code: err.code,
      error: err.message,
      detail: err.detail
    });
  }
});

// ------------------------------------------------------------------------------
// 4. LIVE DEFENSE RBAC ISOLATION TEST SUITE
// ------------------------------------------------------------------------------
app.post('/api/rbac/verify', async (req: Request, res: Response) => {
  console.log('[RBAC Verification] Executing live database role isolation tests...');
  const results: any[] = [];

  // Test 1: audit_readonly attempts INSERT (Must fail with 42501 permission denied)
  try {
    await executeAsRole('audit_readonly', `
      INSERT INTO public.citizens (first_name, last_name, philsys_id, date_of_birth, gender, civil_status, address_street, barangay, contact_number, email)
      VALUES ('Unauthorized', 'Auditor', 'PHL-TEST-999', '1990-01-01', 'MALE', 'SINGLE', '123 Fake St', 'Poblacion', '+639170000000', 'audit.unauth@mail.ph');
    `);
    results.push({
      test: 'audit_readonly INSERT test',
      expected: 'ERROR: 42501 permission denied',
      actual: 'INSERT SUCCEEDED (SECURITY FAILURE)',
      passed: false
    });
  } catch (err: any) {
    results.push({
      test: 'audit_readonly INSERT test',
      expected: 'ERROR: 42501 permission denied',
      actual: `Engine Code ${err.code}: ${err.message}`,
      passed: err.code === '42501' || err.message.includes('permission denied')
    });
  }

  // Test 2: app_readwrite attempts DROP TABLE (Must fail with 42501 must be owner/permission denied)
  try {
    await executeAsRole('app_readwrite', 'DROP TABLE public.complaints;');
    results.push({
      test: 'app_readwrite DROP TABLE test',
      expected: 'ERROR: 42501 must be owner / permission denied',
      actual: 'DROP SUCCEEDED (SECURITY FAILURE)',
      passed: false
    });
  } catch (err: any) {
    results.push({
      test: 'app_readwrite DROP TABLE test',
      expected: 'ERROR: 42501 must be owner / permission denied',
      actual: `Engine Code ${err.code}: ${err.message}`,
      passed: err.code === '42501' || err.message.includes('must be owner') || err.message.includes('permission denied')
    });
  }

  // Test 3: dba_admin executes administrative query (Must succeed)
  try {
    const adminRes = await executeAsRole('dba_admin', 'SELECT count(*) as total_citizens FROM public.citizens;');
    results.push({
      test: 'dba_admin administrative SELECT count(*)',
      expected: 'SUCCESS',
      actual: `Success: ${adminRes.rows[0].total_citizens} citizens verified`,
      passed: true
    });
  } catch (err: any) {
    results.push({
      test: 'dba_admin administrative query',
      expected: 'SUCCESS',
      actual: `Failed: ${err.message}`,
      passed: false
    });
  }

  res.json({
    timestamp: new Date().toISOString(),
    overall_status: results.every(r => r.passed) ? 'PASSED' : 'FAILED',
    tests: results
  });
});

// ------------------------------------------------------------------------------
// 5. AUDIT LOGS ENDPOINT
// ------------------------------------------------------------------------------
// ------------------------------------------------------------------------------
// 5. PLAN 5 READ-ONLY EVIDENCE ENDPOINTS
// Performance and backup evidence was measured in the sandbox test database
// (sentinel_test, 100,000 rows). It is returned as recorded evidence, not as
// a live EXPLAIN against Supabase, where the 100k seed data was never loaded.
// ------------------------------------------------------------------------------
const PERFORMANCE_EVIDENCE = {
  measured_in: 'sandbox sentinel_test (localhost:5444), 100,000 rows per table',
  applied_to_supabase: false,
  source_files: ['docs/performance_report.md', 'docs/phase2/explain-before/', 'docs/phase2/explain-after/'],
  database_size_mb: { before: 12, after: 64 },
  rows_per_table: { before: 1000, after: 100000 },
  queries: [
    {
      id: 'Q1',
      name: 'Approved permits by issue date (joined to business and citizen)',
      result_rows: 50,
      before: { total_cost: 3001.32, median_ms: 93.383, scan: 'Bitmap Index Scan + Bitmap Heap Scan, then Sort' },
      after: { total_cost: 12.08, median_ms: 2.727, scan: 'Index Only Scan, no Sort, Heap Fetches 0' }
    },
    {
      id: 'Q2',
      name: 'Complaint workload by department and status, 2026',
      result_rows: 48,
      before: { total_cost: 5075.52, median_ms: 551.695, scan: 'Parallel Seq Scan' },
      after: { total_cost: 3591.2, median_ms: 85.424, scan: 'Index Only Scan + GroupAggregate' }
    }
  ],
  indexes: [
    {
      name: 'idx_permits_status_issued_covering',
      definition: 'business_permits (permit_status, issued_date DESC) INCLUDE (permit_number, fee_amount, business_id, citizen_id)',
      size_kb: 9520,
      rollback: 'DROP INDEX IF EXISTS public.idx_permits_status_issued_covering;'
    },
    {
      name: 'idx_complaints_dept_status_incident',
      definition: 'complaints (department_id, status, incident_date)',
      size_kb: 960,
      rollback: 'DROP INDEX IF EXISTS public.idx_complaints_dept_status_incident;'
    }
  ]
};

app.get('/api/performance/summary', async (req: Request, res: Response) => {
  res.json(PERFORMANCE_EVIDENCE);
});

app.get('/api/performance/indexes', async (req: Request, res: Response) => {
  const requestedRole = String(req.query.role || 'dba_admin');
  if (!VALID_ROLES.includes(requestedRole as Plan5Role)) {
    return res.status(400).json({ error: `Role '${requestedRole}' is not a Sentinel database role.` });
  }
  let live: any[] = [];
  let liveNotice = '';
  try {
    const result = await queryWithTimeout(
      rolePoolFor(requestedRole as Plan5Role),
      `SELECT indexname, tablename, indexdef FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('idx_permits_status_issued_covering', 'idx_complaints_dept_status_incident') ORDER BY indexname;`,
      [],
      10000
    );
    live = result.rows;
    if (live.length === 0) {
      liveNotice = 'No Plan 2 indexes found in this database. They were created in the sandbox only, not on Supabase.';
    }
  } catch (err: any) {
    liveNotice = 'Live index lookup failed: ' + err.message;
  }
  res.json({ evidence: PERFORMANCE_EVIDENCE.indexes, live, live_notice: liveNotice });
});

app.get('/api/backups/status', async (req: Request, res: Response) => {
  const candidateDirs = [
    path.resolve(__dirname, '../../backups'),
    path.resolve(process.cwd(), 'backups'),
    path.resolve(process.cwd(), '../backups')
  ];
  let backupsDir = '';
  let files: string[] = [];
  for (const dir of candidateDirs) {
    try {
      const found = fs.readdirSync(dir)
        .filter((f) => f.startsWith('sentinel_backup_') && f.endsWith('.manifest.json'))
        .sort()
        .reverse();
      if (found.length > 0) {
        backupsDir = dir;
        files = found;
        break;
      }
    } catch {}
  }
  let manifests: any[] = [];
  let notice = '';
  for (const file of files.slice(0, 7)) {
    try {
      const rawText = fs.readFileSync(path.join(backupsDir, file), 'utf8').replace(/^\uFEFF/, '');
manifests.push(JSON.parse(rawText));
} catch (parseErr: any) {
console.error('[Backups] Could not parse manifest ' + file + ': ' + parseErr.message);
}

  }
  if (manifests.length === 0) {
    notice = 'No backup manifests found. Folders checked: ' + candidateDirs.join(' | ');
  }
  res.json({
    backups_dir: backupsDir || null,
    latest: manifests[0] || null,
    manifests,
    notice,
    schedule: {
      task_name: 'Project Sentinel Backup',
      frequency: 'Daily 02:00 Asia/Manila',
      installed: '2026-12-06',
      first_scheduled_run_proof: 'Pending. Check for a new manifest after 2026-12-07 02:00.'
    },
    pitr_drill: {
      date: '2026-12-06',
      database: 'sandbox sentinel_pitr (localhost:5444)',
      rpo: '0 committed rows lost (500 of 500 T1 permits recovered)',
      replay_and_promote_seconds: 3,
      whole_incident_minutes: 17,
      caveat: 'Archive and restore commands were not proven end to end. WAL was staged manually. See backups/restore_test.md section 5.'
    }
  });
});

const ALLOWED_COMPLIANCE_VIEWS = ['vw_citizens_compliance', 'vw_businesses_compliance', 'vw_staff_compliance'] as const;
const COMPLIANCE_BASE_TABLE: Record<string, string> = {
  vw_citizens_compliance: 'citizens',
  vw_businesses_compliance: 'businesses',
  vw_staff_compliance: 'staff'
};

app.get('/api/compliance/:view', async (req: Request, res: Response) => {
  const view = req.params.view;
  if (!ALLOWED_COMPLIANCE_VIEWS.includes(view as any)) {
    return res.status(400).json({ error: `View '${view}' is not a compliance view.` });
  }
  const requestedRole = String(req.query.role || 'app_readwrite');
  if (!VALID_ROLES.includes(requestedRole as Plan5Role)) {
    return res.status(400).json({ error: `Role '${requestedRole}' is not a Sentinel database role.` });
  }
  const role = requestedRole as Plan5Role;
  const limit = Math.min(Number(req.query.limit) || 25, 100);
  const offset = Number(req.query.offset) || 0;
  const search = req.query.search ? String(req.query.search).trim() : '';

  const whereParts: string[] = [];
  const params: any[] = [];
  if (search) {
    const pattern = '%' + escapeLike(search) + '%';
    const columns = SEARCH_COLUMNS[COMPLIANCE_BASE_TABLE[view]] || [];
    const orParts = columns.map((col) => {
      params.push(pattern);
      return `CAST(${col} AS TEXT) ILIKE $${params.length} ESCAPE '\\'`;
    });
    if (orParts.length > 0) {
      whereParts.push('(' + orParts.join(' OR ') + ')');
    }
  }
  const whereClause = whereParts.length > 0 ? ' WHERE ' + whereParts.join(' AND ') : '';
  const countParams = params.slice();
  params.push(limit, offset);
  const countQuery = `SELECT count(*) FROM public.${view}${whereClause};`;
  const dataQuery = `SELECT * FROM public.${view}${whereClause} LIMIT $${params.length - 1} OFFSET $${params.length};`;

  try {
    const [countRes, dataRes] = await Promise.all([
      queryWithTimeout(rolePoolFor(role), countQuery, countParams, 10000),
      queryWithTimeout(rolePoolFor(role), dataQuery, params, 10000)
    ]);
    res.json({
      view,
      role,
      masked: true,
      total_records: Number(countRes.rows[0].count),
      limit,
      offset,
      data: dataRes.rows
    });
  } catch (err: any) {
    const denied = err.code === '42501' || String(err.message || '').includes('permission denied');
    res.status(denied ? 403 : 500).json({ error: err.message });
  }
});



app.get('/api/audit/logs', async (req: Request, res: Response) => {
  try {
    const limit = Math.min(Number(req.query.limit) || 50, 200);
    const result = await auditPool.query(`
      SELECT * FROM public.system_audit_logs
      ORDER BY timestamp DESC
      LIMIT $1;
    `, [limit]);
    res.json({ logs: result.rows });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/ai/explain', async (req: Request, res: Response) => {
  const planId = req.body ? req.body.planId : undefined;
  const question = req.body && typeof req.body.question === 'string' ? req.body.question.trim() : '';
  if (planId !== 'Q1' && planId !== 'Q2') {
    return res.status(400).json({ error: 'planId must be Q1 or Q2.' });
  }
  if (question.length > 500) {
    return res.status(400).json({ error: 'Question is too long. Keep it under 500 characters.' });
  }
  if (/(drop|truncate|alter|delete|insert|update|create|grant|revoke|;|--)/i.test(question)) {
    return res.status(400).json({ error: 'Questions cannot contain SQL or SQL keywords. Ask about the evidence only.' });
  }
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({ error: 'AI DBA Assistant is not configured. Set GEMINI_API_KEY in the server .env and restart the server.' });
  }
  const query = PERFORMANCE_EVIDENCE.queries.find((q) => q.id === planId);
  const prompt = [
    'You are an explain-only database assistant for Project Sentinel.',
    'Explain only the performance evidence below. Never write SQL, never suggest SQL to run, never invent numbers, and never mention personal data.',
    'Evidence was measured in the sandbox test database with 100,000 rows per table. The indexes were not applied to Supabase.',
    'Query ' + planId + ': ' + (query ? query.name : '') + '.',
    'Before: total cost ' + (query ? query.before.total_cost : '') + ', median ' + (query ? query.before.median_ms : '') + ' ms, scan: ' + (query ? query.before.scan : '') + '.',
    'After: total cost ' + (query ? query.after.total_cost : '') + ', median ' + (query ? query.after.median_ms : '') + ' ms, scan: ' + (query ? query.after.scan : '') + '.',
    'Indexes: ' + PERFORMANCE_EVIDENCE.indexes.map((i) => i.name + ' (' + i.definition + ', ' + i.size_kb + ' kB)').join('; ') + '.',
    question ? 'User question: ' + question : 'Explain what changed and why, in plain language, in at most 5 short sentences.'
  ].join('\n');
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 20000);
    const aiRes = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.2, maxOutputTokens: 600 }
      }),
      signal: controller.signal
    });
    clearTimeout(timeout);
    if (!aiRes.ok) {
      return res.status(502).json({ error: 'AI service returned HTTP ' + aiRes.status + '. Try again later.' });
    }
    const aiJson: any = await aiRes.json();
    const explanation = aiJson && aiJson.candidates && aiJson.candidates[0] && aiJson.candidates[0].content && aiJson.candidates[0].content.parts && aiJson.candidates[0].content.parts[0] ? aiJson.candidates[0].content.parts[0].text : '';
    if (!explanation) {
      return res.status(502).json({ error: 'AI service returned no explanation.' });
    }
    res.json({ planId, explanation, model: 'gemini-2.0-flash', evidence_only: true });
  } catch (err: any) {
    res.status(502).json({ error: 'AI request failed: ' + err.message });
  }
});
app.listen(PORT, () => {
  console.log(`[Project Sentinel Server] Privileged DBA Proxy running on http://localhost:${PORT}`);
});
