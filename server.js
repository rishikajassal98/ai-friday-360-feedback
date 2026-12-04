import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { extname, join, normalize } from 'node:path';
import { parseFile, validate, anonymize, qualityFlags } from './lib/ingest.js';
import { analyze, AI_ENABLED, MODEL } from './lib/analyze.js';

const ROOT = import.meta.dirname;
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1'; // local only by default: feedback is confidential

const db = new DatabaseSync(process.env.DB_PATH || join(ROOT, 'feedback.db'));
db.exec(`
CREATE TABLE IF NOT EXISTS employees (id TEXT PRIMARY KEY, name TEXT, role TEXT, department TEXT);
CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY, employee_id TEXT, source TEXT, rating REAL,
  comment TEXT, flags TEXT, date TEXT, origin TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS analyses (employee_id TEXT PRIMARY KEY, result TEXT, mode TEXT, feedback_count INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS actions (id INTEGER PRIMARY KEY, employee_id TEXT, title TEXT, detail TEXT, theme TEXT,
  status TEXT DEFAULT 'todo', due TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT);
CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, ts TEXT DEFAULT CURRENT_TIMESTAMP, actor TEXT, action TEXT, employee_id TEXT, detail TEXT);
`);

const audit = (actor, action, employeeId, detail) =>
  db.prepare('INSERT INTO audit (actor, action, employee_id, detail) VALUES (?, ?, ?, ?)')
    .run(actor, action, employeeId ?? null, JSON.stringify(detail));

function transaction(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

function ingest(filename, raw, actor) {
  const { records, errors } = validate(raw);
  // Names known so far, so a reviewer named in someone else's comment is masked too.
  // shortcut: only names of stored employees and reviewers in this upload are known; connect the HR directory for full coverage.
  const known = [...db.prepare('SELECT name FROM employees').all().map((r) => r.name),
    ...records.flatMap((r) => [r.employee_name, r.reviewer])];
  let masked = 0;
  transaction(() => {
    const upsertEmp = db.prepare(`INSERT INTO employees (id, name, role, department) VALUES (?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET name = coalesce(excluded.name, name), role = coalesce(excluded.role, role),
      department = coalesce(excluded.department, department)`);
    const addFb = db.prepare('INSERT INTO feedback (employee_id, source, rating, comment, flags, date, origin) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const r of records) {
      upsertEmp.run(r.employee_id, r.employee_name, r.role, r.department);
      const { text, count } = anonymize(r.comment, known);
      masked += count;
      // The reviewer's identity is dropped here and never stored
      addFb.run(r.employee_id, r.source, r.rating, text, JSON.stringify(qualityFlags(text)), r.date, filename);
    }
  });
  const summary = { file: filename, accepted: records.length, rejected: errors.length, pii_masked: masked,
    reviewer_identities_dropped: records.filter((r) => r.reviewer).length };
  audit(actor, 'ingest', null, { ...summary, errors: errors.slice(0, 20) });
  return { ...summary, errors };
}

function employeeList() {
  const rows = db.prepare(`SELECT e.*, count(f.id) AS feedback_count, group_concat(DISTINCT f.source) AS sources,
      sum(CASE WHEN f.flags != '[]' THEN 1 ELSE 0 END) AS flagged
    FROM employees e LEFT JOIN feedback f ON f.employee_id = e.id GROUP BY e.id ORDER BY e.id`).all();
  return rows.map((e) => {
    const a = db.prepare('SELECT result, feedback_count FROM analyses WHERE employee_id = ?').get(e.id);
    const acts = db.prepare(`SELECT count(*) AS total, sum(status = 'done') AS done FROM actions WHERE employee_id = ?`).get(e.id);
    const r = a && JSON.parse(a.result);
    return { ...e, sources: e.sources ? e.sources.split(',') : [], overall: r?.overall ?? null,
      growth_areas: r?.growth_areas ?? [], stale: a ? a.feedback_count !== e.feedback_count : null,
      actions_total: acts.total, actions_done: acts.done ?? 0 };
  });
}

function overview() {
  const employees = employeeList();
  const themes = {};
  for (const { result } of db.prepare('SELECT result FROM analyses').all()) {
    for (const t of JSON.parse(result).themes) {
      const s = (themes[t.name] ??= { name: t.name, employees: 0, mentions: 0, sentiment: 0 });
      s.employees++; s.mentions += t.evidence_ids.length; s.sentiment += t.sentiment;
    }
  }
  const counts = db.prepare(`SELECT count(*) AS feedback, sum(flags != '[]') AS flagged FROM feedback`).get();
  const acts = db.prepare(`SELECT count(*) AS total, sum(status = 'done') AS done FROM actions`).get();
  return {
    employees, feedback: counts.feedback, flagged: counts.flagged ?? 0,
    actions_total: acts.total, actions_done: acts.done ?? 0,
    themes: Object.values(themes).map((t) => ({ ...t, sentiment: Math.round((t.sentiment / t.employees) * 100) / 100 }))
      .sort((a, b) => a.sentiment - b.sentiment),
  };
}

function employeeDetail(id) {
  const employee = db.prepare('SELECT * FROM employees WHERE id = ?').get(id);
  if (!employee) return null;
  const feedback = db.prepare('SELECT id, source, rating, comment, flags, date FROM feedback WHERE employee_id = ? ORDER BY id').all(id)
    .map((f) => ({ ...f, flags: JSON.parse(f.flags) }));
  const a = db.prepare('SELECT * FROM analyses WHERE employee_id = ?').get(id);
  const actions = db.prepare('SELECT * FROM actions WHERE employee_id = ? ORDER BY id').all(id);
  return { employee, feedback, actions,
    analysis: a && { ...JSON.parse(a.result), mode: a.mode, created_at: a.created_at, stale: a.feedback_count !== feedback.length } };
}

async function runAnalysis(id, actor) {
  const emp = db.prepare('SELECT role, department FROM employees WHERE id = ?').get(id);
  if (!emp) return null;
  // Only role, department and anonymized comments leave this server. No names, no reviewer identities.
  const items = db.prepare('SELECT id, source, rating, comment FROM feedback WHERE employee_id = ? ORDER BY id').all(id);
  if (!items.length) return null;
  const { result, mode, meta } = await analyze({ role: emp.role, department: emp.department }, items);
  db.prepare('INSERT OR REPLACE INTO analyses VALUES (?, ?, ?, ?, ?)').run(id, JSON.stringify(result), mode, items.length, new Date().toISOString());
  audit(actor, 'analyze', id, { mode, ...meta });
  return employeeDetail(id);
}

// ---- HTTP ----
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.txt': 'text/plain' };

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  let size = 0; const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > 10 * 1024 * 1024) throw Object.assign(new Error('Body larger than 10 MB'), { status: 413 });
    chunks.push(c);
  }
  try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; }
  catch { throw Object.assign(new Error('Body must be valid JSON'), { status: 400 }); }
}

async function api(req, res, path) {
  const actor = String(req.headers['x-user'] || 'demo-hr').slice(0, 64);
  const m = (pattern) => path.match(pattern);
  let p;

  if (req.method === 'GET' && path === '/api/status') return send(res, 200, { ai: AI_ENABLED, model: AI_ENABLED ? MODEL : null });
  if (req.method === 'GET' && path === '/api/overview') return send(res, 200, overview());
  if (req.method === 'GET' && path === '/api/audit') {
    return send(res, 200, db.prepare('SELECT * FROM audit ORDER BY id DESC LIMIT 200').all().map((a) => ({ ...a, detail: JSON.parse(a.detail) })));
  }
  if (req.method === 'POST' && path === '/api/feedback') {
    // Either {filename, content} for a file, or a JSON array of feedback records
    const body = await readJson(req);
    let raw, name;
    try {
      if (Array.isArray(body)) { raw = body; name = 'api.json'; }
      else { name = String(body.filename || 'upload.txt').slice(0, 100); raw = parseFile(name, String(body.content ?? '')); }
    } catch (e) { return send(res, 400, { error: e.message }); }
    return send(res, 200, ingest(name, raw, actor));
  }
  if (req.method === 'POST' && path === '/api/sample') {
    const results = [];
    for (const f of ['performance_reviews.json', 'peer_inputs.csv', 'pulse_survey.txt']) {
      if (db.prepare('SELECT 1 FROM feedback WHERE origin = ? LIMIT 1').get(f)) continue; // already loaded
      results.push(ingest(f, parseFile(f, await readFile(join(ROOT, 'data', f), 'utf8')), actor));
    }
    return send(res, 200, results);
  }
  if ((p = m(/^\/api\/employees\/([\w-]+)$/))) {
    if (req.method === 'GET') { const d = employeeDetail(p[1]); return d ? send(res, 200, d) : send(res, 404, { error: 'Not found' }); }
    if (req.method === 'DELETE') {
      // Right to erasure: remove everything held about this employee, keep an audit record of the deletion
      transaction(() => { for (const t of ['feedback', 'analyses', 'actions']) db.prepare(`DELETE FROM ${t} WHERE employee_id = ?`).run(p[1]);
        db.prepare('DELETE FROM employees WHERE id = ?').run(p[1]); });
      audit(actor, 'erase_employee_data', p[1], {});
      return send(res, 200, { ok: true });
    }
  }
  if (req.method === 'POST' && (p = m(/^\/api\/employees\/([\w-]+)\/analyze$/))) {
    const d = await runAnalysis(p[1], actor);
    return d ? send(res, 200, d) : send(res, 404, { error: 'No feedback for this employee' });
  }
  if (req.method === 'POST' && (p = m(/^\/api\/employees\/([\w-]+)\/actions$/))) {
    const b = await readJson(req);
    if (!b.title) return send(res, 400, { error: 'title is required' });
    const due = b.weeks ? new Date(Date.now() + Number(b.weeks) * 7 * 864e5).toISOString().slice(0, 10) : null;
    const r = db.prepare('INSERT INTO actions (employee_id, title, detail, theme, due) VALUES (?, ?, ?, ?, ?)')
      .run(p[1], String(b.title).slice(0, 200), String(b.detail || '').slice(0, 2000), b.theme || null, due);
    audit(actor, 'action_created', p[1], { action_id: Number(r.lastInsertRowid), title: b.title });
    return send(res, 200, { id: Number(r.lastInsertRowid) });
  }
  if (req.method === 'PATCH' && (p = m(/^\/api\/actions\/(\d+)$/))) {
    const { status } = await readJson(req);
    if (!['todo', 'doing', 'done'].includes(status)) return send(res, 400, { error: 'status must be todo, doing or done' });
    const row = db.prepare('SELECT employee_id FROM actions WHERE id = ?').get(p[1]);
    if (!row) return send(res, 404, { error: 'Not found' });
    db.prepare('UPDATE actions SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(status, p[1]);
    audit(actor, 'action_status', row.employee_id, { action_id: Number(p[1]), status });
    return send(res, 200, { ok: true });
  }
  send(res, 404, { error: 'Unknown endpoint' });
}

createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  try {
    if (path.startsWith('/api/')) return await api(req, res, path);
    const file = normalize(join(ROOT, 'public', path === '/' ? 'index.html' : path));
    if (!file.startsWith(join(ROOT, 'public'))) return send(res, 403, { error: 'Forbidden' });
    const body = await readFile(file).catch(() => null);
    if (!body) return send(res, 404, { error: 'Not found' });
    res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(body);
  } catch (e) {
    console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Server error' });
  }
}).listen(PORT, HOST, () => {
  console.log(`360 Feedback running at http://${HOST}:${PORT}  (AI: ${AI_ENABLED ? MODEL : 'offline rules'})`);
});
