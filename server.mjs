import { calendarPeriods, startOf, periodRange, taskFrequency, canPunchOn } from './src/periods.js';
import { createServer } from 'node:http';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve, dirname, extname, sep } from 'node:path';
import { pathToFileURL } from 'node:url';

const connectionString = process.env.GMS_DATABASE_URL;
const onVercel = process.env.VERCEL === '1';
const schema = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
    password TEXT NOT NULL, role TEXT NOT NULL, temporary INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id), taskDate TEXT NOT NULL,
    taskType TEXT NOT NULL, taskName TEXT NOT NULL, maxPoints REAL NOT NULL,
    allowedMins REAL NOT NULL, received REAL NOT NULL, done REAL NOT NULL DEFAULT 0,
    actualMins REAL NOT NULL DEFAULT 0, remarks TEXT NOT NULL DEFAULT '',
    completionDate TEXT NOT NULL DEFAULT '', shiftStart TEXT NOT NULL DEFAULT '',
    shiftEnd TEXT NOT NULL DEFAULT '', updatedAt TEXT, revision INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS audits (
    id INTEGER PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id),
    auditDate TEXT NOT NULL, cycle TEXT NOT NULL, description TEXT NOT NULL, penaltyPoints REAL NOT NULL
  );
  CREATE TABLE IF NOT EXISTS performance_reset_log (
    id INTEGER PRIMARY KEY, cutoff TEXT NOT NULL, performed_at TEXT NOT NULL,
    actor TEXT NOT NULL, task_rows INTEGER NOT NULL, punches INTEGER NOT NULL,
    marks INTEGER NOT NULL, deductions INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS performance_history (
    id INTEGER PRIMARY KEY CHECK (id=1), cutoff TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS app_migrations (name TEXT PRIMARY KEY);
  CREATE TABLE IF NOT EXISTS assignment_pauses (
    id INTEGER PRIMARY KEY, assignmentId INTEGER NOT NULL REFERENCES tasks(id),
    pausedOn TEXT NOT NULL, resumedOn TEXT
  );
  CREATE UNIQUE INDEX IF NOT EXISTS assignment_one_open_pause
    ON assignment_pauses(assignmentId) WHERE resumedOn IS NULL;
  CREATE TABLE IF NOT EXISTS employee_leaves (
    id INTEGER PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users(id),
    leaveFrom TEXT NOT NULL, leaveTo TEXT NOT NULL,
    CHECK (leaveFrom <= leaveTo), UNIQUE(userId, leaveFrom, leaveTo)
  );
  CREATE TABLE IF NOT EXISTS holidays (
    holidayDate TEXT PRIMARY KEY, name TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS tasks_user_date ON tasks(userId, taskDate);
  CREATE INDEX IF NOT EXISTS audits_user_date ON audits(userId, auditDate);
`;
const pastTaskCondition = `WHERE historyCleared=0 AND taskDate < CASE
    WHEN cadence='Weekly' THEN ?
    WHEN cadence='Monthly' THEN ?
    WHEN cadence='Yearly' THEN ?
    ELSE ? END
    AND NOT (deleted=0 AND updatedAt IS NULL AND repeatDaily=0 AND repeatSource IS NULL AND carrySource IS NULL
      AND (COALESCE(cadence,'')='Once' OR (cadence IS NULL AND taskType<>'Daily Task')))`;
const clearPastTaskPerformance = `
  UPDATE tasks SET historyCleared=1, done=0, actualMins=0, remarks='',
    completionDate='', shiftStart='', shiftEnd='', updatedAt=NULL, awardedMarks=NULL,
    dailyPunch=0, punchStatus=NULL, workStartDate=NULL, latePunchOn=NULL,
    carryDate=CASE WHEN carryDate>=? THEN carryDate ELSE NULL END, revision=revision+1
  ${pastTaskCondition}
`;
const saveHistoryCutoff = `INSERT INTO performance_history(id,cutoff) VALUES(1,?)
  ON CONFLICT(id) DO UPDATE SET cutoff=excluded.cutoff`;
const historyResetDates = cutoff => [startOf('Weekly', cutoff), startOf('Monthly', cutoff), startOf('Yearly', cutoff), cutoff];
const historyResetPreview = `SELECT COUNT(*) AS task_rows, COUNT(updatedAt) AS punches, COUNT(awardedMarks) AS marks,
    (SELECT COUNT(*) FROM audits WHERE auditDate<?) AS deductions FROM tasks ${pastTaskCondition}`;
const historyResetLog = `INSERT INTO performance_reset_log(cutoff,performed_at,actor,task_rows,punches,marks,deductions)
  VALUES(?,?,?,?,?,?,?)`;
const historyResetStatements = cutoff => [
  [clearPastTaskPerformance, [cutoff, ...historyResetDates(cutoff)]],
  ['DELETE FROM audits WHERE auditDate<?', [cutoff]],
  [saveHistoryCutoff, [cutoff]]
];

const indiaDate = now => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
const categories = ['Daily Task', 'Assign by BM Sir', 'LM Sir', 'Other'];
const taskFields = [
  'userId', 'taskDate', 'taskType', 'taskName', 'maxPoints', 'allowedMins',
  'actualMins', 'completionDate', 'shiftStart', 'shiftEnd', 'updatedAt',
  'latePunchOn', 'leaveFrom', 'leaveTo', 'holidayDate', 'auditDate', 'penaltyPoints', 'awardedMarks', 'repeatDaily', 'repeatSource', 'dailyPunch', 'punchStatus', 'carryDate', 'carrySource', 'repeatFrom', 'assignedBy', 'workStartDate', 'permanentCompletedOn', 'defaultMarks', 'archivedOn', 'archivedEmail', 'resetRequested'
];

// Restore the daily schedule for Atul Kumar's existing daily assignments.
const restoreAtulSchedule = `
  UPDATE tasks SET repeatDaily=1,cadence='Daily',
    repeatFrom=CASE WHEN taskDate>'2026-12-05' THEN taskDate ELSE '2026-12-05' END,
    revision=revision+1
  WHERE id IN (
    SELECT id FROM (
      SELECT t.id,t.repeatDaily,
        ROW_NUMBER() OVER (
          PARTITION BY t.userId,LOWER(TRIM(t.taskName))
          ORDER BY t.repeatDaily DESC,t.taskDate DESC,t.id DESC
        ) AS position
      FROM tasks t JOIN users u ON u.id=t.userId
      WHERE u.role='Employee' AND LOWER(TRIM(u.name))='atul kumar'
        AND t.taskType='Daily Task' AND t.deleted=0
        AND t.repeatSource IS NULL AND t.carrySource IS NULL
        AND (t.assignedBy IS NULL OR t.assignedBy<>u.name OR EXISTS (
          SELECT 1 FROM users a WHERE a.role='Admin' AND a.name=t.assignedBy
        ))
    ) AS candidates WHERE position=1 AND repeatDaily=0
  );
`;
const claimAtulMigration = "INSERT INTO app_migrations(name) VALUES('restore_atul_daily_schedule') ON CONFLICT(name) DO NOTHING";

const claimScoreRepair = "INSERT INTO app_migrations(name) VALUES('repair_missing_completion_marks') ON CONFLICT(name) DO NOTHING";
const repairCompletionMarks = `
  UPDATE tasks AS entry
  SET awardedMarks=COALESCE((
    SELECT CASE WHEN COALESCE(root.defaultMarks, prior.defaultMarks)>entry.maxPoints THEN entry.maxPoints
      ELSE COALESCE(root.defaultMarks, prior.defaultMarks) END
    FROM tasks AS prior LEFT JOIN tasks AS root ON root.id=prior.repeatSource
    WHERE prior.id=COALESCE(entry.repeatSource,entry.carrySource,entry.id)
  ),entry.maxPoints),revision=revision+1
  WHERE entry.deleted=0 AND entry.updatedAt IS NOT NULL AND entry.awardedMarks IS NULL
    AND (entry.punchStatus='Completed' OR
      (entry.punchStatus IS NULL AND entry.received>0 AND entry.done>=entry.received))
`;

const claimAnjaliEmailCorrection = "INSERT INTO app_migrations(name) VALUES('correct_anjali_login_email') ON CONFLICT(name) DO NOTHING";
const correctAnjaliEmail = `
  UPDATE users SET email='office.4@mrengineers.com'
  WHERE role='Employee' AND archivedOn IS NULL AND LOWER(TRIM(name))='anjali'
    AND email='offife.4@mrengineers.com'
    AND NOT EXISTS (SELECT 1 FROM users AS existing WHERE existing.email='office.4@mrengineers.com')
`;

const claimHrAdmin = `
  INSERT INTO app_migrations(name)
  SELECT 'grant_hr_admin'
  WHERE EXISTS (SELECT 1 FROM users WHERE email='hr@mrengineers.com' AND archivedOn IS NULL)
  ON CONFLICT(name) DO NOTHING
`;
const grantHrAdmin = `
  UPDATE users SET role='Admin'
  WHERE email='hr@mrengineers.com' AND role='Employee' AND archivedOn IS NULL
`;

async function connect() {
  if (connectionString) {
    const { Pool } = await import('pg');
    const databaseUrl = new URL(connectionString);
    const supabase = databaseUrl.hostname.endsWith('.supabase.co')
      || databaseUrl.hostname.endsWith('.supabase.com');
    const options = { connectionString, max: 3, connectionTimeoutMillis: 5000 };
    if (supabase) {
      // node-postgres replaces explicit TLS options when these URL parameters are present.
      for (const parameter of ['sslmode', 'sslcert', 'sslkey', 'sslrootcert', 'ssl']) {
        databaseUrl.searchParams.delete(parameter);
      }
      options.connectionString = databaseUrl.href;
      options.ssl = {
        ca: readFileSync(new URL('./certificates/supabase-root.crt', import.meta.url), 'utf8'),
        rejectUnauthorized: true
      };
    }
    const pool = new Pool(options);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query("SELECT pg_advisory_xact_lock(hashtext('gms_schema_setup'))");
      await client.query('CREATE SCHEMA IF NOT EXISTS gms');
      await client.query('REVOKE ALL ON SCHEMA gms FROM PUBLIC');
      await client.query('SET LOCAL search_path TO gms');
      await client.query(schema.replaceAll('id INTEGER PRIMARY KEY', 'id INTEGER GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY')
        .replaceAll('expires INTEGER', 'expires BIGINT').replaceAll(' REAL ', ' DOUBLE PRECISION '));
      await client.query('ALTER TABLE gms.users ADD COLUMN IF NOT EXISTS archivedOn TEXT, ADD COLUMN IF NOT EXISTS archivedEmail TEXT, ADD COLUMN IF NOT EXISTS usedResetCode TEXT, ADD COLUMN IF NOT EXISTS resetRequested INTEGER NOT NULL DEFAULT 0');
      await client.query('ALTER TABLE gms.tasks ADD COLUMN IF NOT EXISTS awardedMarks DOUBLE PRECISION, ADD COLUMN IF NOT EXISTS latePunchOn TEXT, ADD COLUMN IF NOT EXISTS historyCleared INTEGER NOT NULL DEFAULT 0');
      await client.query('ALTER TABLE gms.tasks ADD COLUMN IF NOT EXISTS repeatDaily INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS repeatSource INTEGER REFERENCES gms.tasks(id), ADD COLUMN IF NOT EXISTS deleted INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS dailyPunch INTEGER NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS punchStatus TEXT, ADD COLUMN IF NOT EXISTS carryDate TEXT, ADD COLUMN IF NOT EXISTS carrySource INTEGER REFERENCES gms.tasks(id), ADD COLUMN IF NOT EXISTS cadence TEXT, ADD COLUMN IF NOT EXISTS repeatFrom TEXT, ADD COLUMN IF NOT EXISTS assignedBy TEXT, ADD COLUMN IF NOT EXISTS workStartDate TEXT, ADD COLUMN IF NOT EXISTS permanentCompletedOn TEXT, ADD COLUMN IF NOT EXISTS defaultMarks DOUBLE PRECISION');
      await client.query('CREATE UNIQUE INDEX IF NOT EXISTS tasks_carry_source ON gms.tasks(carrySource)');
      await client.query('CREATE UNIQUE INDEX IF NOT EXISTS tasks_repeat_date ON gms.tasks(repeatSource, taskDate)');
      if ((await client.query(claimAtulMigration)).rowCount) await client.query(restoreAtulSchedule);
      if ((await client.query(claimScoreRepair)).rowCount) await client.query(repairCompletionMarks);
      if ((await client.query(claimAnjaliEmailCorrection)).rowCount) await client.query(correctAnjaliEmail);
      if ((await client.query(claimHrAdmin)).rowCount) await client.query(grantHrAdmin);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      client.release();
      await pool.end().catch(() => {});
      throw error;
    }
    client.release();
    const query = async (sql, args) => {
      let index = 0;
      const statement = sql
        .replace(/\b(users|sessions|tasks|audits|holidays|assignment_pauses|employee_leaves|performance_history|performance_reset_log)\b/g, 'gms.$1')
        .replaceAll('gms.users.', 'users.')
        .replaceAll('gms.sessions.', 'sessions.')
        .replace(/\?/g, () => '$' + ++index);
      const result = await pool.query(statement, args);
      for (const row of result.rows) {
        for (const field of taskFields) {
          const key = field.toLowerCase();
          if (Object.hasOwn(row, key)) {
            row[field] = row[key];
            delete row[key];
          }
        }
      }
      return { rows: result.rows, changes: result.rowCount };
    };
    query.resetPerformance = async (cutoff, actor) => {
      const connection = await pool.connect();
      try {
        await connection.query('BEGIN');
        await connection.query('SET LOCAL search_path TO gms');
        await connection.query('LOCK TABLE tasks, audits IN SHARE ROW EXCLUSIVE MODE');
        const execute = (statement, args) => {
          let index = 0;
          return connection.query(statement.replace(/\?/g, () => '$' + ++index), args);
        };
        const { rows: [counts] } = await execute(historyResetPreview, [cutoff, ...historyResetDates(cutoff)]);
        for (const [statement, args] of historyResetStatements(cutoff)) await execute(statement, args);
        const performed_at = new Date().toISOString();
        await execute(historyResetLog, [cutoff, performed_at, actor, counts.task_rows, counts.punches, counts.marks, counts.deductions]);
        await connection.query('COMMIT');
        return { cutoff, performed_at, actor, ...counts };
      } catch (error) {
        await connection.query('ROLLBACK');
        throw error;
      } finally {
        connection.release();
      }
    };
    return query;
  }
  if (onVercel) throw new Error('Set GMS_DATABASE_URL for Vercel.');
  const database = resolve(process.env.GMS_DB || 'data/gms.sqlite');
  mkdirSync(dirname(database), { recursive: true });
  const db = new DatabaseSync(database);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;' + schema);
  const userColumns = new Set(db.prepare('PRAGMA table_info(users)').all().map(column => column.name));
  if (!userColumns.has('archivedOn')) db.exec('ALTER TABLE users ADD COLUMN archivedOn TEXT');
  if (!userColumns.has('resetRequested')) db.exec('ALTER TABLE users ADD COLUMN resetRequested INTEGER NOT NULL DEFAULT 0');
  if (!userColumns.has('usedResetCode')) db.exec('ALTER TABLE users ADD COLUMN usedResetCode TEXT');
  if (!userColumns.has('archivedEmail')) db.exec('ALTER TABLE users ADD COLUMN archivedEmail TEXT');
  const columns = new Set(db.prepare('PRAGMA table_info(tasks)').all().map(column => column.name));
  if (!columns.has('historyCleared')) db.exec('ALTER TABLE tasks ADD COLUMN historyCleared INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('latePunchOn')) db.exec('ALTER TABLE tasks ADD COLUMN latePunchOn TEXT');
  if (!columns.has('awardedMarks')) db.exec('ALTER TABLE tasks ADD COLUMN awardedMarks REAL');
  if (!columns.has('repeatDaily')) db.exec('ALTER TABLE tasks ADD COLUMN repeatDaily INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('repeatSource')) db.exec('ALTER TABLE tasks ADD COLUMN repeatSource INTEGER REFERENCES tasks(id)');
  if (!columns.has('deleted')) db.exec('ALTER TABLE tasks ADD COLUMN deleted INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('dailyPunch')) db.exec('ALTER TABLE tasks ADD COLUMN dailyPunch INTEGER NOT NULL DEFAULT 0');
  if (!columns.has('punchStatus')) db.exec('ALTER TABLE tasks ADD COLUMN punchStatus TEXT');
  if (!columns.has('carryDate')) db.exec('ALTER TABLE tasks ADD COLUMN carryDate TEXT');
  if (!columns.has('carrySource')) db.exec('ALTER TABLE tasks ADD COLUMN carrySource INTEGER REFERENCES tasks(id)');
  if (!columns.has('cadence')) db.exec('ALTER TABLE tasks ADD COLUMN cadence TEXT');
  if (!columns.has('repeatFrom')) db.exec('ALTER TABLE tasks ADD COLUMN repeatFrom TEXT');
  if (!columns.has('workStartDate')) db.exec('ALTER TABLE tasks ADD COLUMN workStartDate TEXT');
  if (!columns.has('defaultMarks')) db.exec('ALTER TABLE tasks ADD COLUMN defaultMarks REAL');
  if (!columns.has('permanentCompletedOn')) db.exec('ALTER TABLE tasks ADD COLUMN permanentCompletedOn TEXT');
  if (!columns.has('assignedBy')) db.exec('ALTER TABLE tasks ADD COLUMN assignedBy TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS tasks_carry_source ON tasks(carrySource)');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS tasks_repeat_date ON tasks(repeatSource, taskDate)');
  db.exec('BEGIN IMMEDIATE');
  try {
    if (db.prepare(claimAtulMigration).run().changes) db.exec(restoreAtulSchedule);
    if (db.prepare(claimScoreRepair).run().changes) db.exec(repairCompletionMarks);
    if (db.prepare(claimAnjaliEmailCorrection).run().changes) db.exec(correctAnjaliEmail);
    if (db.prepare(claimHrAdmin).run().changes) db.exec(grantHrAdmin);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  const query = (sql, args) => {
    const statement = db.prepare(sql);
    return sql.startsWith('SELECT') ? { rows: statement.all(...args) } : statement.run(...args);
  };
  query.resetPerformance = (cutoff, actor) => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const counts = db.prepare(historyResetPreview).get(cutoff, ...historyResetDates(cutoff));
      for (const [statement, args] of historyResetStatements(cutoff)) db.prepare(statement).run(...args);
      const performed_at = new Date().toISOString();
      db.prepare(historyResetLog).run(cutoff, performed_at, actor, counts.task_rows, counts.punches, counts.marks, counts.deductions);
      db.exec('COMMIT');
      return { cutoff, performed_at, actor, ...counts };
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  };
  return query;
}

let ready;
function initialize() {
  ready ??= (async () => {
    const query = await connect();
    if (!(await query("SELECT id FROM users WHERE role = 'Admin'", [])).rows.length) {
      if (!process.env.GMS_ADMIN_EMAIL || !process.env.GMS_ADMIN_PASSWORD) {
        throw new Error('Set GMS_ADMIN_EMAIL and GMS_ADMIN_PASSWORD for the first startup.');
      }
      await query("INSERT INTO users(email,name,password,role) VALUES(?,?,?,'Admin') ON CONFLICT (email) DO NOTHING", [
        email(process.env.GMS_ADMIN_EMAIL), process.env.GMS_ADMIN_NAME || 'GMS Administrator',
        passwordHash(password(process.env.GMS_ADMIN_PASSWORD))
      ]);
    }
    return query;
  })().catch(error => {
    ready = undefined;
    throw error;
  });
  return ready;
}
const run = async (sql, ...args) => (await initialize())(sql, args);
const all = async (sql, ...args) => (await run(sql, ...args)).rows;
const one = async (sql, ...args) => (await all(sql, ...args))[0];
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

function passwordHash(password, salt = randomBytes(16).toString('hex')) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
function checkPassword(password, stored) {
  const expected = stored || dummyPassword;
  return timingSafeEqual(Buffer.from(expected), Buffer.from(passwordHash(password, expected.split(':')[0]))) && !!stored;
}
const dummyPassword = passwordHash(randomBytes(32).toString('hex'));
function email(value) {
  if (typeof value !== 'string' || value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())) fail(400, 'Enter a valid email address.');
  return value.trim().toLowerCase();
}
function password(value, minimum = 12) {
  if (typeof value !== 'string' || value.length < minimum || value.length > 128) fail(400, 'Use ' + minimum + ' to 128 characters for the password.');
  return value;
}
const sessionAge = 12 * 60 * 60;
const sessionKey = token => createHash('sha256').update(token).digest('hex');
const secure = process.env.GMS_SECURE_COOKIE !== '0';
const cookie = (token, age, sameSite = 'Strict') => `gms_session=${token}; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=${age}${secure ? '; Secure' : ''}`;
const loginAttempts = new Map();
const cleanup = setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of loginAttempts) if (entry.until < now) loginAttempts.delete(key);
  if (ready) run('DELETE FROM sessions WHERE expires <= ?', now).catch(console.error);
}, 60_000);
cleanup.unref();

function limitLogin(key, maximum) {
  const now = Date.now();
  const entry = loginAttempts.get(key);
  if (!entry || entry.until <= now) {
    if (loginAttempts.size >= 10000) fail(429, 'Try again later.');
    loginAttempts.set(key, { count: 1, until: now + 900_000 });
  } else if (++entry.count > maximum) fail(429, 'Too many sign-in attempts. Try again in 15 minutes.');
}
function date(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(400, 'Enter a valid date.');
  const parsed = new Date(value);
  if (!Number.isFinite(+parsed) || parsed.toISOString().slice(0, 10) !== value) fail(400, 'Enter a valid date.');
  return value;
}
function number(value, label, min = 0, max = 1_000_000) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(400, `Check ${label}.`);
  return value;
}
function time(value) {
  if (value === '') return '';
  if (typeof value !== 'string' || !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value)) fail(400, 'Enter a valid shift time.');
  return value;
}
function label(value, title, max = 200, optional = false) {
  if (typeof value !== 'string' || value.length > max || (!optional && !value.trim())) fail(400, `Check ${title}.`);
  return value.trim();
}
function send(res, data, status = 200) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
async function body(req) {
  if (req.headers['content-type']?.split(';')[0] !== 'application/json') fail(415, 'Expected JSON.');
  let size = 0;
  if (req.body !== undefined) {
    const input = typeof req.body === 'string' || Buffer.isBuffer(req.body)
      ? req.body.toString() : JSON.stringify(req.body);
    if (Buffer.byteLength(input) > 16384) fail(413, 'Request too large.');
    return parseBody(input);
  }
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16384) fail(413, 'Request too large.');
    chunks.push(chunk);
  }
  return parseBody(Buffer.concat(chunks).toString());
}
function parseBody(input) {
  try {
    const value = JSON.parse(input);
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail(400, 'Expected an object.');
    return value;
  } catch { fail(400, 'Invalid JSON request.'); }
}
const dualAccessEmail = 'pc.2@mrengineers.com';
const hasPersonalWork = (role, email) => role === 'Admin' && email === dualAccessEmail;
const profile = ({ id, email, name, role, temporary }) =>
  ({ id, email, name, role, temporary, personalWork: hasPersonalWork(role, email) });
async function employee(id, includeDualAccess = true, includeArchived = false) {
  const person = Number.isInteger(id) && await one('SELECT role,email,archivedOn FROM users WHERE id=?', id);
  if (!person || (!includeArchived && person.archivedOn) || (person.role !== 'Employee' && !(includeDualAccess && hasPersonalWork(person.role, person.email)))) {
    fail(400, 'Select an employee.');
  }
  return id;
}
function pausedAssignment(dateExpression) {
  return `EXISTS (
    SELECT 1 FROM assignment_pauses AS pause
    WHERE pause.assignmentId=COALESCE(tasks.repeatSource,tasks.id)
      AND ${dateExpression
        ? `pause.pausedOn<=${dateExpression} AND (pause.resumedOn IS NULL OR pause.resumedOn>${dateExpression})`
        : 'pause.resumedOn IS NULL'}
  )`;
}

const googleClientId = process.env.GMS_GOOGLE_CLIENT_ID;
const googleClientSecret = process.env.GMS_GOOGLE_CLIENT_SECRET;
const googleCallback = (process.env.GMS_ORIGIN || 'https://employee-performance-black.vercel.app').replace(/\/$/, '') + '/api/google/callback';

function googleCookie(value, age) {
  return `gms_google_flow=${value}; HttpOnly; SameSite=Lax; Path=/api/google; Max-Age=${age}${secure ? '; Secure' : ''}`;
}

function redirect(res, location) {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  res.end();
}

async function googleSignIn(req, res, url) {
  if (!googleClientId || !googleClientSecret) return redirect(res, '/?google=setup');
  if (url.pathname === '/api/google/start') {
    const state = randomBytes(32).toString('hex');
    const verifier = randomBytes(32).toString('base64url');
    const authorize = new URL('https://accounts.google.com/o/oauth2/v2/auth');
    authorize.search = new URLSearchParams({
      client_id: googleClientId, redirect_uri: googleCallback, response_type: 'code',
      scope: 'openid email', state, prompt: 'select_account',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256'
    }).toString();
    res.setHeader('Set-Cookie', googleCookie(state + '.' + verifier, 600));
    return redirect(res, authorize.href);
  }
  const flow = /(?:^|;\s*)gms_google_flow=([a-f0-9]{64})\.([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '');
  res.setHeader('Set-Cookie', googleCookie('', 0));
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!flow || !code || !state || !/^[a-f0-9]{64}$/.test(state) ||
      !timingSafeEqual(Buffer.from(flow[1]), Buffer.from(state))) return redirect(res, '/?google=retry');
  try {
    const exchange = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', signal: AbortSignal.timeout(8000),
      body: new URLSearchParams({ code, client_id: googleClientId, client_secret: googleClientSecret,
        redirect_uri: googleCallback, grant_type: 'authorization_code', code_verifier: flow[2] })
    });
    if (!exchange.ok) return redirect(res, '/?google=retry');
    const { access_token: accessToken } = await exchange.json();
    if (typeof accessToken !== 'string' || !accessToken) return redirect(res, '/?google=retry');
    const identity = await fetch('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { Authorization: 'Bearer ' + accessToken }, signal: AbortSignal.timeout(8000)
    });
    if (!identity.ok) return redirect(res, '/?google=retry');
    const google = await identity.json();
    const address = typeof google.email === 'string' ? google.email.toLowerCase() : '';
    const domain = address.split('@')[1];
    // Google is authoritative for Gmail and for emails on the matching Workspace domain.
    if (google.email_verified !== true || !domain ||
        (domain !== 'gmail.com' && google.hd?.toLowerCase() !== domain)) return redirect(res, '/?google=account');
    const account = await one('SELECT id,temporary FROM users WHERE email=? AND archivedOn IS NULL', address);
    if (!account) return redirect(res, '/?google=account');
    if (account.temporary) return redirect(res, '/?google=activate');
    const token = randomBytes(32).toString('hex');
    await run('INSERT INTO sessions VALUES(?,?,?)', sessionKey(token), account.id, Date.now() + sessionAge * 1000);
    res.setHeader('Set-Cookie', [googleCookie('', 0), cookie(token, sessionAge, 'Lax')]);
    return redirect(res, '/');
  } catch {
    return redirect(res, '/?google=retry');
  }
}

async function api(req, res, url) {
  const route = req.method + ' ' + url.pathname;
  if (route === 'GET /api/google/start' || route === 'GET /api/google/callback') return googleSignIn(req, res, url);
  if (req.method !== 'GET' && req.headers.origin) {
    const origin = process.env.GMS_ORIGIN || `${secure ? 'https' : 'http'}://${req.headers.host}`;
    if (req.headers.origin !== origin) fail(403, 'Request origin is not allowed.');
  }
  const rawToken = /(?:^|;\s*)gms_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  const key = rawToken && sessionKey(rawToken);
  const user = key && await one('SELECT users.* FROM users JOIN sessions ON users.id=sessions.userId WHERE token=? AND expires>? AND users.archivedOn IS NULL', key, Date.now());
  if (route === 'POST /api/password-reset-request') {
    limitLogin('employee-reset:' + req.socket.remoteAddress, 10);
    const input = await body(req);
    const address = email(input.email);
    await run("UPDATE users SET resetRequested=1 WHERE email=? AND role='Employee' AND archivedOn IS NULL", address);
    return send(res, {});
  }
  if (route === 'POST /api/admin/password-reset') {
    limitLogin('admin-reset:' + req.socket.remoteAddress, 10);
    const input = await body(req);
    const configured = process.env.GMS_ADMIN_RESET_CODE ?? '';
    const [expires, secret] = configured.split('.');
    const address = process.env.GMS_ADMIN_EMAIL?.trim().toLowerCase() || 'pc.2@mrengineers.com';
    if (!/^\d{13}\.[a-f0-9]{64}$/.test(configured) || Number(expires) <= Date.now() ||
        typeof input.code !== 'string' || !/^[a-f0-9]{64}$/.test(input.code) ||
        !timingSafeEqual(Buffer.from(secret), Buffer.from(input.code))) {
      fail(400, 'The recovery code is invalid or expired. Ask the Vercel project owner for a new code.');
    }
    const next = password(input.next);
    const codeHash = sessionKey(secret);
    const account = await one("SELECT id FROM users WHERE email=? AND role='Admin' AND archivedOn IS NULL", address);
    if (!account) fail(400, 'The configured admin account was not found.');
    const result = await run(`UPDATE users SET password=?,temporary=0,usedResetCode=?
      WHERE id=? AND role='Admin' AND archivedOn IS NULL AND (usedResetCode IS NULL OR usedResetCode<>?)`,
      passwordHash(next), codeHash, account.id, codeHash);
    if (!result.changes) fail(400, 'This recovery code has already been used.');
    await run('DELETE FROM sessions WHERE userId=?', account.id);
    res.setHeader('Set-Cookie', cookie('', 0));
    return send(res, {});
  }
  if (route === 'POST /api/login') {
    const input = await body(req);
    const loginEmail = email(input.email);
    limitLogin('ip:' + req.socket.remoteAddress, 250);
    limitLogin('email:' + loginEmail, 15);
    const account = await one('SELECT * FROM users WHERE email=? AND archivedOn IS NULL', loginEmail);
    if (typeof input.password !== 'string' || input.password.length > 128 || !checkPassword(input.password, account?.password)) fail(401, 'Incorrect email or password.');
    loginAttempts.delete('email:' + loginEmail);
    const token = randomBytes(32).toString('hex');
    await run('INSERT INTO sessions VALUES(?,?,?)', sessionKey(token), account.id, Date.now() + sessionAge * 1000);
    res.setHeader('Set-Cookie', cookie(token, sessionAge));
    return send(res, profile(account));
  }
  if (route === 'GET /api/me') return send(res, user ? profile(user) : null);
  if (!user) fail(401, 'Sign in to continue.');
  if (route === 'POST /api/logout') {
    await run('DELETE FROM sessions WHERE token=?', key);
    res.setHeader('Set-Cookie', cookie('', 0));
    return send(res, {});
  }
  if (route === 'POST /api/password') {
    const input = await body(req);
    if (typeof input.current !== 'string' || input.current.length > 128 || !checkPassword(input.current, user.password)) fail(400, 'Current password is incorrect.');
    const next = password(input.next, user.role === 'Employee' ? 8 : 12);
    if (next === input.current) fail(400, 'Choose a different password.');
    await run('UPDATE users SET password=?, temporary=0, resetRequested=0 WHERE id=?', passwordHash(next), user.id);
    await run('DELETE FROM sessions WHERE userId=? AND token<>?', user.id, key);
    return send(res, profile({ ...user, temporary: 0 }));
  }
  if (user.temporary) fail(403, 'Change your temporary password first.');
  const personalWork = hasPersonalWork(user.role, user.email);
  const admin = user.role === 'Admin' && !(personalWork && url.searchParams.get('view') === 'mine');
  // Earlier self-added rows stored the employee name as their assigner.
  const assigned = admin ? '' : " AND (assignedBy IS NULL OR assignedBy<>? OR EXISTS (SELECT 1 FROM users WHERE role='Admin' AND name=?))";
  const assignerArgs = admin ? [] : [user.name, user.name];
  if (route === 'GET /api/data') {
    const from = date(url.searchParams.get('from'));
    const to = date(url.searchParams.get('to'));
    if (from > to) fail(400, 'From date must be on or before To date.');
    const selection = url.searchParams.get('employee');
    if (selection && !admin) fail(403, 'Admin access required.');
    const owner = selection ? await employee(Number(selection), true, true) : admin ? null : user.id;
    const scope = owner === null ? '' : ' AND userId=?';
    const args = owner === null ? [from, to] : [from, to, owner];
    const today = indiaDate(new Date());
    const cutoff = to < today ? to : today;
    const historyCutoff = (await one('SELECT cutoff FROM performance_history WHERE id=1'))?.cutoff;
    const repeatScope = owner === null ? [] : [owner];
    const first = await one('SELECT MIN(COALESCE(repeatFrom, taskDate)) AS first FROM tasks WHERE repeatDaily=1 AND deleted=0' + scope, ...repeatScope);
    if (first.first && first.first <= (admin ? cutoff : today)) {
      const start = from > first.first ? from : first.first;
      for (const cadence of calendarPeriods) {
        const firstKeptDay = historyCutoff ? startOf(cadence, historyCutoff) : start;
        let day = startOf(cadence, start > firstKeptDay ? start : firstKeptDay);
        const dates = [];
        while (day <= cutoff) {
          if (day >= start) dates.push(day);
          const next = new Date(periodRange(cadence, day)[1] + 'T00:00:00Z');
          next.setUTCDate(next.getUTCDate() + 1);
          day = next.toISOString().slice(0, 10);
        }
        if (!admin) {
          const currentStart = startOf(cadence, today);
          if (!dates.includes(currentStart)) dates.push(currentStart);
        }
        for (let offset = 0; offset < dates.length; offset += 90) {
          const batch = dates.slice(offset, offset + 90);
          const dateRows = batch.map(() => 'SELECT CAST(? AS TEXT) AS day, CAST(? AS TEXT) AS periodEnd').join(' UNION ALL ');
          await run(`INSERT INTO tasks(userId,taskDate,taskType,taskName,maxPoints,allowedMins,received,repeatSource,cadence,assignedBy)
            SELECT userId,day,taskType,taskName,maxPoints,allowedMins,0,id,?,assignedBy FROM tasks
            CROSS JOIN (${dateRows}) AS scheduled
            WHERE repeatDaily=1 AND deleted=0 AND taskDate<day AND COALESCE(repeatFrom,taskDate)<=day
              AND NOT EXISTS (SELECT 1 FROM performance_history WHERE id=1 AND cutoff>periodEnd)
              AND COALESCE(cadence,'Daily')=? AND (permanentCompletedOn IS NULL OR day<permanentCompletedOn)
              AND NOT EXISTS (SELECT 1 FROM users AS archived WHERE archived.id=tasks.userId AND archived.archivedOn<=day) AND NOT ${pausedAssignment('day')}${scope}
            ON CONFLICT(repeatSource,taskDate) DO NOTHING`, cadence, ...batch.flatMap(day => [day, periodRange(cadence, day)[1]]), cadence, ...repeatScope);
        }
      }
    }
    const carryScope = admin ? 'carryDate BETWEEN ? AND ?' : '(carryDate BETWEEN ? AND ? OR carryDate=?)';
    const carryArgs = admin ? args : [from, to, today, owner];
    await run(`INSERT INTO tasks(userId,taskDate,taskType,taskName,maxPoints,allowedMins,received,carrySource,assignedBy)
      SELECT userId,carryDate,taskType,taskName,maxPoints,allowedMins,0,id,assignedBy FROM tasks
      WHERE deleted=0 AND ${carryScope}${scope}${assigned}
      ON CONFLICT(carrySource) DO NOTHING`, ...carryArgs, ...assignerArgs);
    const holidays = await all('SELECT * FROM holidays WHERE holidayDate BETWEEN ? AND ? OR holidayDate=? ORDER BY holidayDate', from, to, today);
    const leaves = await all(
      'SELECT * FROM employee_leaves WHERE (leaveFrom<=? AND leaveTo>=? OR leaveFrom<=? AND leaveTo>=?)' + scope,
      to, from, today, today, ...repeatScope);
    const isOnLeave = (userId, day) => leaves.some(leave =>
      leave.userId === userId && leave.leaveFrom <= day && day <= leave.leaveTo);
    const leaveApplies = task => !['Weekly', 'Monthly', 'Yearly'].includes(taskFrequency(task)) &&
      isOnLeave(task.userId, task.taskDate);
    const holidayDates = new Set(holidays.map(holiday => holiday.holidayDate));
    const earliestActiveDate = [startOf('Yearly', today), startOf('Weekly', today)].sort()[0];
    const completedSchedule = `EXISTS (SELECT 1 FROM tasks AS source
      WHERE source.id=COALESCE(tasks.repeatSource,tasks.id) AND source.permanentCompletedOn IS NOT NULL)`;
    const activeTasks = admin ? [] : (await all(
      `SELECT * FROM tasks WHERE deleted=0 AND historyCleared=0 AND updatedAt IS NULL AND NOT ${completedSchedule} AND NOT ${pausedAssignment('tasks.taskDate')} AND NOT ${pausedAssignment()}
       AND (taskDate>=? OR cadence='Once' OR (cadence IS NULL AND taskType<>'Daily Task'))
       AND taskDate<=? AND userId=?` + assigned +
      ' ORDER BY taskDate DESC,id DESC', earliestActiveDate, today, owner, ...assignerArgs
    )).filter(task =>
      canPunchOn(task, today) && !leaveApplies(task) &&
      (taskFrequency(task) !== 'Daily' || !holidayDates.has(today)));
    const tasks = await all(`SELECT *, CASE WHEN ${completedSchedule} THEN 1 ELSE 0 END AS schedulecompleted
      FROM tasks WHERE deleted=0 AND historyCleared=0 AND taskDate BETWEEN ? AND ? AND (updatedAt IS NOT NULL OR NOT ${pausedAssignment('tasks.taskDate')})` + scope + assigned + ' ORDER BY taskDate DESC,id DESC', ...args, ...assignerArgs);
    for (const task of tasks) {
      const dueDate = taskFrequency(task) ? periodRange(taskFrequency(task), task.taskDate)[1] : task.taskDate;
      task.canLatePunch = !admin && !task.updatedAt && !task.schedulecompleted && !leaveApplies(task) &&
        dueDate < today && (taskFrequency(task) !== 'Daily' || !holidayDates.has(task.taskDate));
      task.missed = !task.updatedAt && (!task.permanentCompletedOn || task.taskDate < task.permanentCompletedOn) && taskFrequency(task) === 'Daily' &&
        task.taskDate < today && !holidayDates.has(task.taskDate);
    }
    return send(res, {
      holidays,
      onLeaveToday: !admin && isOnLeave(owner, today),
      accounts: admin && url.searchParams.get('accounts') === '1'
        ? await all('SELECT id,name,COALESCE(archivedEmail,email) AS email,role,temporary,archivedOn,resetRequested FROM users WHERE archivedOn IS NULL ORDER BY name,email') : [],
      markAssignments: admin && url.searchParams.get('markAssignments') === '1' ? await all(`SELECT *
        FROM tasks WHERE deleted=0 AND repeatSource IS NULL AND carrySource IS NULL
        ORDER BY userId,taskName,id`) : [],
      schedules: admin && url.searchParams.get('schedules') === '1' ? await all(`SELECT *,
        CASE WHEN ${pausedAssignment()} THEN 1 ELSE 0 END AS paused
        FROM tasks WHERE deleted=0 AND repeatDaily=1 AND repeatSource IS NULL AND permanentCompletedOn IS NULL
          AND NOT EXISTS (SELECT 1 FROM users AS archived WHERE archived.id=tasks.userId AND archived.archivedOn IS NOT NULL)
        ORDER BY userId,taskName,id`) : [],
      people: admin ? await all("SELECT id,name,COALESCE(archivedEmail,email) AS email,archivedOn FROM users WHERE role='Employee' OR (role='Admin' AND email=?) ORDER BY name,email", dualAccessEmail) : [profile(user)],
      activeTasks,
      tasks: tasks.filter(task => !leaveApplies(task)),
      leaveTasks: tasks.filter(leaveApplies),
      audits: (await all('SELECT * FROM audits WHERE auditDate BETWEEN ? AND ?' + scope + ' ORDER BY auditDate DESC,id DESC', ...args))
        .filter(audit => !isOnLeave(audit.userId, audit.auditDate))
    });
  }
  const missedReason = /^\/api\/tasks\/(\d+)\/missed-reason$/.exec(url.pathname);
  if (req.method === 'PATCH' && missedReason) {
    if (admin && !personalWork) fail(403, 'The assigned employee must enter the reason.');
    const task = await one('SELECT * FROM tasks WHERE deleted=0 AND historyCleared=0 AND id=? AND userId=?' + assigned,
      Number(missedReason[1]), user.id, ...assignerArgs);
    if (!task) fail(404, 'Task not found.');
    if (task.updatedAt || taskFrequency(task) !== 'Daily' || task.taskDate >= indiaDate(new Date()) ||
      await one('SELECT 1 FROM holidays WHERE holidayDate=?', task.taskDate)) {
      fail(400, 'This task is not a missed daily task.');
    }
    const input = await body(req);
    const result = await run('UPDATE tasks SET remarks=?,revision=revision+1 WHERE id=? AND revision=? AND deleted=0 AND updatedAt IS NULL',
      label(input.reason, 'reason', 2000), task.id, number(input.revision, 'revision'));
    if (!result.changes) fail(409, 'This task changed. Refresh before saving again.');
    return send(res, {});
  }
  const progress = /^\/api\/tasks\/(\d+)\/progress$/.exec(url.pathname);
  if (req.method === 'PATCH' && progress) {
    const task = await one('SELECT * FROM tasks WHERE deleted=0 AND historyCleared=0 AND id=?' + assigned, Number(progress[1]), ...assignerArgs);
    if (!task || (!admin && task.userId !== user.id)) fail(404, 'Task not found.');
    const schedule = task.repeatSource == null ? task : await one('SELECT permanentCompletedOn FROM tasks WHERE id=?', task.repeatSource);
    if (schedule?.permanentCompletedOn) fail(409, 'This assignment is permanently completed.');
    const input = await body(req);
    const simple = input.workStartDate !== undefined;
    const tracked = !!taskFrequency(task) || simple || !!task.punchStatus;
    const now = new Date();
    const today = indiaDate(now);
    const frequency = taskFrequency(task);
    const dueDate = frequency ? periodRange(frequency, task.taskDate)[1] : task.taskDate;
    const latePunch = !admin && simple && dueDate < today;
    if ((!admin || task.userId === user.id) && frequency === 'Daily' &&
      await one('SELECT 1 FROM holidays WHERE holidayDate=?', task.taskDate)) fail(400, 'Daily tasks are skipped on holidays.');
    if (!admin && !['Weekly', 'Monthly', 'Yearly'].includes(taskFrequency(task)) &&
      await one('SELECT 1 FROM employee_leaves WHERE userId=? AND leaveFrom<=? AND leaveTo>=?', task.userId, task.taskDate, task.taskDate)) {
      fail(409, 'This task falls on a recorded leave date.');
    }
    if (tracked && task.updatedAt) fail(409, 'This punch is already submitted and locked.');
    if (tracked && !latePunch && !canPunchOn(task, today)) fail(400, 'Punching is available during the scheduled task period (IST).');
    const received = simple ? task.received || 1 : tracked ? number(input.received, 'received quantity') : task.received;
    const done = simple ? (input.punchStatus === 'Completed' ? received : 0)
      : number(input.done, 'completed quantity', 0, received);
    const punchStatus = tracked ? input.punchStatus ?? (done >= received ? 'Completed' : 'Pending') : null;
    if (tracked && !['Completed', 'Pending', 'On hold', 'Carried forward'].includes(punchStatus)) fail(400, 'Select a task status.');
    if (punchStatus === 'Completed' && done !== received) fail(400, 'Completed quantity must match received quantity.');
    const remarks = label(input.remarks ?? '', latePunch ? 'reason for late punch' : 'remarks', 2000,
      !latePunch && (!tracked || punchStatus === 'Completed'));
    const carryDate = punchStatus === 'Carried forward' ? date(input.carryDate) : null;
    if (carryDate && carryDate <= today) fail(400, 'Choose a carry-forward date after today.');
    const completion = simple ? date(input.completionDate) : tracked ? today : input.completionDate ? date(input.completionDate) : '';
    if (completion && completion < task.taskDate) fail(400, 'Completion date must be on or after the task date.');
    const startDate = simple ? date(input.workStartDate) : tracked ? today : '';
    const start = time(input.shiftStart ?? '');
    const end = time(input.shiftEnd ?? '');
    const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(now);
    const fromTime = startDate + 'T' + start;
    const tillTime = completion + 'T' + end;
    if (simple && (startDate < task.taskDate || startDate > completion)) fail(400, 'Enter valid From and Till dates.');
    if (simple && (start || end) && (!start || !end || fromTime >= tillTime)) {
      fail(400, 'Enter both times with Till after From, or leave both blank.');
    }
    if (!simple && tracked && (done > 0 || start || end) && (!start || !end || start >= end)) fail(400, 'Enter a work start and a later work end.');
    if (!simple && start && end && start > end) fail(400, 'Work end must be on or after work start.');
    if (tracked && tillTime > today + 'T' + clock) fail(400, 'Till date and time cannot be in the future (IST).');
    const actual = tracked ? (start && end ? (Date.parse(tillTime + ':00Z') - Date.parse(fromTime + ':00Z')) / 60000 : 0)
      : number(input.actualMins, 'actual minutes');
    const defaultMarks = task.repeatSource == null && task.carrySource == null ? task.defaultMarks
      : (await one(`SELECT COALESCE(root.defaultMarks, prior.defaultMarks) AS defaultMarks
          FROM tasks AS prior LEFT JOIN tasks AS root ON root.id=prior.repeatSource
          WHERE prior.id=?`, task.repeatSource ?? task.carrySource))?.defaultMarks;
    const awardedMarks = task.awardedMarks ?? (done >= received && (punchStatus === 'Completed' || (!tracked && received > 0))
      ? Math.min(defaultMarks ?? task.maxPoints, task.maxPoints) : null);
    const result = await run(`UPDATE tasks SET received=?,done=?,actualMins=?,remarks=?,completionDate=?,shiftStart=?,shiftEnd=?,updatedAt=?,
      dailyPunch=?,awardedMarks=?,punchStatus=?,carryDate=?,workStartDate=?,latePunchOn=COALESCE(latePunchOn,?),revision=revision+1 WHERE id=? AND revision=? AND NOT EXISTS (
      SELECT 1 FROM tasks AS source WHERE source.id=COALESCE(tasks.repeatSource,tasks.id) AND source.permanentCompletedOn IS NOT NULL
    ) AND NOT ${pausedAssignment('tasks.taskDate')} AND NOT ${pausedAssignment()}${tracked ? ' AND updatedAt IS NULL' : ''}`,
      received, done, actual, remarks,
      completion, start, end, now.toISOString(), tracked ? 1 : 0, awardedMarks, punchStatus, carryDate, startDate || null, latePunch ? today : null,
      task.id, number(input.revision, 'revision'));
    if (!result.changes) fail(409, 'This task changed or its assignment is disabled. Refresh before saving again.');
    return send(res, {});
  }
  if (!admin) fail(403, 'Admin access required.');
  if (route === 'GET /api/performance-reset') {
    const cutoff = indiaDate(new Date());
    const [preview, history] = await Promise.all([
      one(historyResetPreview, cutoff, ...historyResetDates(cutoff)),
      all('SELECT * FROM performance_reset_log ORDER BY id DESC LIMIT 50')
    ]);
    return send(res, { cutoff, preview, history });
  }
  if (route === 'POST /api/performance-reset') {
    const input = await body(req);
    const cutoff = indiaDate(new Date());
    if (input.cutoff !== cutoff) fail(400, 'The IST date changed. Refresh this page and try again.');
    if (input.confirmation !== 'CLEAR PAST PERFORMANCE') fail(400, 'Type CLEAR PAST PERFORMANCE to confirm.');
    return send(res, await (await initialize()).resetPerformance(cutoff, user.name));
  }
  if (route === 'GET /api/leaves') {
    return send(res, await all('SELECT * FROM employee_leaves ORDER BY leaveFrom DESC,id DESC'));
  }
  if (route === 'POST /api/leaves') {
    const input = await body(req);
    const userId = await employee(Number(input.userId));
    const from = date(input.leaveFrom);
    const to = date(input.leaveTo);
    if (from > to) fail(400, 'To date must be on or after From date.');
    await run(`INSERT INTO employee_leaves(userId,leaveFrom,leaveTo) VALUES(?,?,?)
      ON CONFLICT(userId,leaveFrom,leaveTo) DO NOTHING`, userId, from, to);
    return send(res, {});
  }
  const leave = /^\/api\/leaves\/(\d+)$/.exec(url.pathname);
  if (req.method === 'DELETE' && leave) {
    await run('DELETE FROM employee_leaves WHERE id=?', Number(leave[1]));
    return send(res, {});
  }
  if (route === 'GET /api/holidays') {
    return send(res, await all('SELECT * FROM holidays ORDER BY holidayDate DESC'));
  }
  if (route === 'POST /api/holidays') {
    const input = await body(req);
    await run(`INSERT INTO holidays(holidayDate,name) VALUES(?,?)
      ON CONFLICT(holidayDate) DO UPDATE SET name=excluded.name`,
      date(input.holidayDate), label(input.name, 'holiday name'));
    return send(res, {});
  }
  const holiday = /^\/api\/holidays\/(\d{4}-\d{2}-\d{2})$/.exec(url.pathname);
  if (req.method === 'DELETE' && holiday) {
    await run('DELETE FROM holidays WHERE holidayDate=?', date(holiday[1]));
    return send(res, {});
  }
  if (route === 'POST /api/accounts') {
    const input = await body(req);
    const address = email(input.email);
    if (await one('SELECT id FROM users WHERE email=?', address)) fail(409, 'An account already uses this email.');
    if (!['Employee', 'Admin'].includes(input.role)) fail(400, 'Select a role.');
    await run('INSERT INTO users(email,name,password,role) VALUES(?,?,?,?)',
      address, label(input.name, 'name'), passwordHash(password(input.password, input.role === 'Employee' ? 8 : 12)), input.role);
    return send(res, {}, 201);
  }
  const archiveEmployee = /^\/api\/employees\/(\d+)\/archive$/.exec(url.pathname);
  if (req.method === 'PATCH' && archiveEmployee) {
    const id = Number(archiveEmployee[1]);
    const result = await run(`UPDATE users SET archivedEmail=email,email=?,archivedOn=?
      WHERE id=? AND role='Employee' AND archivedOn IS NULL`,
      'archived-' + id + '-' + randomBytes(12).toString('hex') + '@archive.invalid', indiaDate(new Date()), id);
    if (!result.changes) fail(404, 'Active employee account not found.');
    await run('DELETE FROM sessions WHERE userId=?', id);
    return send(res, {});
  }
  if (route === 'PATCH /api/accounts/hr-admin-password') {
    if (user.email !== dualAccessEmail) fail(403, 'Primary admin access required.');
    const input = await body(req);
    const account = await one("SELECT id FROM users WHERE email=? AND role='Admin' AND archivedOn IS NULL", 'hr@mrengineers.com');
    if (!account) fail(404, 'Active HR admin account not found.');
    const next = passwordHash(password(input.password, 12));
    const result = await run("UPDATE users SET password=?,temporary=0,resetRequested=0 WHERE id=? AND email=? AND role='Admin' AND archivedOn IS NULL",
      next, account.id, 'hr@mrengineers.com');
    if (!result.changes) fail(409, 'HR admin account changed. Try again.');
    await run('DELETE FROM sessions WHERE userId=?', account.id);
    return send(res, {});
  }
  const reset = /^\/api\/employees\/(\d+)\/password$/.exec(url.pathname);
  if (req.method === 'PATCH' && reset) {
    const id = await employee(Number(reset[1]), false);
    const input = await body(req);
    await run('UPDATE users SET password=?, temporary=1, resetRequested=0 WHERE id=?', passwordHash(password(input.password, 8)), id);
    await run('DELETE FROM sessions WHERE userId=?', id);
    return send(res, {});
  }
  const assignmentActivity = /^\/api\/tasks\/(\d+)\/assignment-activity$/.exec(url.pathname);
  if (req.method === 'PATCH' && assignmentActivity) {
    const input = await body(req);
    if (typeof input.active !== 'boolean') fail(400, 'Select Active or Disabled.');
    const id = Number(assignmentActivity[1]);
    if (!await one(`SELECT id FROM tasks WHERE id=? AND deleted=0 AND repeatDaily=1
      AND repeatSource IS NULL AND permanentCompletedOn IS NULL`, id)) fail(404, 'Recurring assignment not found.');
    const today = indiaDate(new Date());
    if (input.active) {
      await run('UPDATE assignment_pauses SET resumedOn=? WHERE assignmentId=? AND resumedOn IS NULL', today, id);
    } else {
      await run(`INSERT INTO assignment_pauses(assignmentId,pausedOn) VALUES(?,?)
        ON CONFLICT(assignmentId) WHERE resumedOn IS NULL DO NOTHING`, id, today);
    }
    return send(res, {});
  }
  const completeAssignment = /^\/api\/tasks\/(\d+)\/complete-assignment$/.exec(url.pathname);
  if (req.method === 'PATCH' && completeAssignment) {
    const task = await one('SELECT id,repeatSource FROM tasks WHERE id=? AND deleted=0', Number(completeAssignment[1]));
    if (!task) fail(404, 'Task not found.');
    const result = await run(`UPDATE tasks SET permanentCompletedOn=?,revision=revision+1
      WHERE id=? AND deleted=0 AND permanentCompletedOn IS NULL`,
      indiaDate(new Date()), task.repeatSource ?? task.id);
    if (!result.changes) fail(409, 'This assignment is already completed or unavailable.');
    return send(res, {});
  }
  const defaultMarking = /^\/api\/tasks\/(\d+)\/default-marks$/.exec(url.pathname);
  if (req.method === 'PATCH' && defaultMarking) {
    const input = await body(req);
    const task = await one(`SELECT id,maxPoints FROM tasks WHERE id=? AND deleted=0
      AND repeatSource IS NULL AND carrySource IS NULL`, Number(defaultMarking[1]));
    if (!task) fail(404, 'Assignment not found.');
    const marks = input.defaultMarks === null ? null : number(input.defaultMarks, 'default marks', 0, task.maxPoints);
    const result = await run('UPDATE tasks SET defaultMarks=?,revision=revision+1 WHERE id=? AND deleted=0 AND revision=?',
      marks, task.id, number(input.revision, 'revision'));
    if (!result.changes) fail(409, 'This assignment changed. Refresh before saving again.');
    return send(res, {});
  }
  const marking = /^\/api\/tasks\/(\d+)\/marks$/.exec(url.pathname);
  if (req.method === 'PATCH' && marking) {
    const input = await body(req);
    const task = await one('SELECT id,maxPoints FROM tasks WHERE deleted=0 AND id=?', Number(marking[1]));
    if (!task) fail(404, 'Task not found.');
    const marks = input.awardedMarks === null ? null : number(input.awardedMarks, 'awarded marks', 0, task.maxPoints);
    const result = await run('UPDATE tasks SET awardedMarks=?,revision=revision+1 WHERE deleted=0 AND id=? AND revision=?',
      marks, task.id, number(input.revision, 'revision'));
    if (!result.changes) fail(409, 'This task changed. Refresh before saving again.');
    return send(res, {});
  }
  const edit = /^\/api\/tasks\/(\d+)$/.exec(url.pathname);
  if (req.method === 'DELETE' && edit) {
    const input = await body(req);
    const id = Number(edit[1]);
    const result = await run(`UPDATE tasks SET deleted=1,revision=revision+1
      WHERE id=? AND revision=? AND deleted=0`, id, number(input.revision, 'revision'));
    if (!result.changes) fail(409, 'This task changed. Refresh before deleting.');
    return send(res, {});
  }
  if (route === 'POST /api/tasks' || (req.method === 'PATCH' && edit)) {
    const input = await body(req);
    if (!categories.includes(input.taskType)) fail(400, 'Select a task category.');
    const values = [date(input.taskDate), input.taskType, label(input.taskName, 'task name'),
      number(input.maxPoints, 'maximum points'), number(input.allowedMins, 'allowed minutes', 1),
      number(input.received, 'received quantity')];
    const marks = input.awardedMarks == null ? input.awardedMarks
      : number(input.awardedMarks, 'awarded marks', 0, values[3]);
    if (input.frequency !== undefined && ![...calendarPeriods, 'Once'].includes(input.frequency)) fail(400, 'Select a task frequency.');
    if (edit) {
      const id = Number(edit[1]);
      const task = await one('SELECT * FROM tasks WHERE deleted=0 AND id=?', id);
      if (!task) fail(404, 'Task not found.');
      if (task.updatedAt && taskFrequency(task) &&
        (values[0] !== task.taskDate || values[1] !== task.taskType || values[5] !== task.received)) {
        fail(400, 'Date, category and quantity are locked after a daily punch.');
      }
      if (task.done > values[5]) fail(400, 'Received quantity cannot be lower than completed quantity.');
      if (task.completionDate && task.completionDate < values[0]) fail(400, 'Task date cannot be after the completion date.');
      const savedMarks = marks === undefined ? task.awardedMarks : marks;
      if (savedMarks != null && savedMarks > values[3]) fail(400, 'Awarded marks cannot exceed max points.');
      if ((task.repeatDaily || task.repeatSource != null) && values[0] !== task.taskDate) fail(400, 'The date of a recurring task cannot be changed.');
      const assignedFrequency = task.repeatDaily ? taskFrequency(task) : 'Once';
      const frequency = input.frequency ?? (input.repeatDaily === undefined ? assignedFrequency
        : input.repeatDaily && input.taskType === 'Daily Task' ? 'Daily' : 'Once');
      const repeats = task.repeatSource == null && frequency !== 'Once';
      const cadence = task.repeatSource != null ? task.cadence : frequency;
      const repeatFrom = repeats && frequency !== assignedFrequency ? indiaDate(new Date()) : task.repeatFrom;
      const result = await run(`UPDATE tasks SET taskDate=?,taskType=?,taskName=?,maxPoints=?,allowedMins=?,received=?,awardedMarks=?,
        repeatDaily=?,cadence=?,repeatFrom=?,historyCleared=CASE WHEN ?>= ? THEN 0 ELSE historyCleared END,defaultMarks=CASE WHEN defaultMarks>? THEN ? ELSE defaultMarks END,revision=revision+1 WHERE id=? AND revision=?`,
        ...values, savedMarks, repeats ? 1 : 0, cadence, repeatFrom, values[0], indiaDate(new Date()), values[3], values[3], id, number(input.revision, 'revision'));
      if (!result.changes) fail(409, 'This task changed. Refresh before saving again.');
    } else {
      const frequency = input.frequency ?? (input.taskType === 'Daily Task' && input.repeatDaily !== false ? 'Daily' : 'Once');
      await run('INSERT INTO tasks(userId,taskDate,taskType,taskName,maxPoints,allowedMins,received,awardedMarks,repeatDaily,cadence,assignedBy) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        await employee(input.userId), ...values, marks ?? null, frequency === 'Once' ? 0 : 1, frequency, user.name);
    }
    return send(res, {});
  }
  if (route === 'POST /api/audits') {
    const input = await body(req);
    const auditDate = date(input.auditDate);
    const day = new Date(auditDate + 'T00:00:00Z').getUTCDay();
    const cycle = input.cycle ?? (day >= 1 && day <= 3 ? 'Cycle 1 (Mon–Wed)' : 'Cycle 2 (Thu–Sat)');
    if (!['Cycle 1 (Mon–Wed)', 'Cycle 2 (Thu–Sat)'].includes(cycle)) fail(400, 'Select an audit cycle.');
    await run('INSERT INTO audits(userId,auditDate,cycle,description,penaltyPoints) VALUES(?,?,?,?,?)',
      await employee(input.userId), auditDate, cycle, label(input.description, 'audit description', 2000),
      number(input.penaltyPoints, 'deduction', 0.01));
    return send(res, {}, 201);
  }
  fail(404, 'Page not found.');
}

const dist = resolve('dist');
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
export async function handleRequest(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
  try {
    const url = new URL(req.url, 'http://internal');
    if (url.pathname.startsWith('/api/')) {
      await initialize();
      return await api(req, res, url);
    }
    if (req.method !== 'GET') fail(405, 'Method not allowed.');
    const path = resolve(dist, '.' + (url.pathname === '/' ? '/index.html' : url.pathname));
    if (!path.startsWith(dist + sep)) fail(404, 'Page not found.');
    const content = readFileSync(path);
    res.setHeader('Content-Type', types[extname(path)] || 'application/octet-stream');
    res.setHeader('Cache-Control', path.endsWith('.html') ? 'no-cache' : 'public, max-age=31536000, immutable');
    res.end(content);
  } catch (error) {
    const status = error.status || (error.code === 'ENOENT' ? 404 : 500);
    if (status === 500) console.error(error);
    if (!res.headersSent) send(res, { error: error.status ? error.message : status === 404 ? 'Page not found.' : 'The server could not complete the request.' }, status);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) createServer(handleRequest).listen(Number(process.env.PORT || 3000), process.env.HOST || '127.0.0.1', () => console.log('GMS server ready'));
