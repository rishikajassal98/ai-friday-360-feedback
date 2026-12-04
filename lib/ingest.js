// Parsing, validation, anonymization and rule-based comment checks.
// Everything here runs before any data is stored or sent to an AI model.

export const SOURCES = ['self', 'peer', 'manager', 'direct_report', 'survey', 'other'];

// Parse a JSON, CSV or TXT upload into raw records. Format comes from the file extension.
export function parseFile(filename, content) {
  const ext = filename.toLowerCase().split('.').pop();
  if (ext === 'json') {
    const data = JSON.parse(content);
    if (!Array.isArray(data)) throw new Error('JSON must be an array of feedback objects');
    return data;
  }
  if (ext === 'csv') {
    const [header, ...rows] = parseCsv(content);
    if (!header) return [];
    const keys = header.map((h) => h.trim().toLowerCase());
    return rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i]])));
  }
  if (ext === 'txt') {
    // One entry per line: employee_id | source | comment
    return content.split(/\r?\n/).filter((l) => l.trim()).map((line) => {
      const [employee_id, source, ...rest] = line.split('|').map((s) => s.trim());
      return { employee_id, source, comment: rest.join(' | ') };
    });
  }
  throw new Error(`Unsupported file type ".${ext}". Use .json, .csv or .txt`);
}

// RFC 4180 CSV: quoted fields, escaped quotes, commas and newlines inside quotes.
export function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((f) => f !== '')) rows.push(row);
  return rows;
}

// Validate and normalize raw records. Invalid rows are skipped and reported, never half-stored.
export function validate(raw) {
  const records = [], errors = [];
  raw.forEach((r, i) => {
    const id = String(r?.employee_id ?? '').trim();
    const comment = String(r?.comment ?? '').trim();
    if (!/^[\w-]{1,32}$/.test(id)) return errors.push(`Row ${i + 1}: missing or invalid employee_id`);
    if (!comment) return errors.push(`Row ${i + 1}: empty comment`);
    if (comment.length > 5000) return errors.push(`Row ${i + 1}: comment longer than 5000 characters`);
    let source = String(r.source ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_');
    if (!SOURCES.includes(source)) source = 'other';
    const n = Number(r.rating);
    const rating = r.rating !== undefined && r.rating !== '' && n >= 1 && n <= 5 ? n : null;
    const clean = (v) => (v ? String(v).trim().slice(0, 120) : null);
    records.push({
      employee_id: id, comment, source, rating,
      employee_name: clean(r.employee_name), role: clean(r.role), department: clean(r.department),
      reviewer: clean(r.reviewer), date: clean(r.date),
    });
  });
  return { records, errors };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Mask emails, phone numbers and any known person name. Returns masked text and how many items were masked.
export function anonymize(text, knownNames = []) {
  let count = 0;
  const sub = (re, label) => { text = text.replace(re, () => { count++; return label; }); };
  sub(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]');
  sub(/\+?\d[\d\s-]{7,}\d/g, '[phone]');
  const parts = new Set();
  for (const name of knownNames) {
    if (!name || name.includes('@') || name.toLowerCase() === 'anon') continue;
    parts.add(name.trim());
    for (const p of name.trim().split(/\s+/)) if (p.length >= 3) parts.add(p);
  }
  // Longest first so "Priya Nair" is masked before "Priya"
  for (const p of [...parts].sort((a, b) => b.length - a.length)) {
    sub(new RegExp(`(?<![\\w'])${escape(p)}(?![\\w])`, 'gi'), '[name]');
  }
  sub(/\[name\](\s+\[name\])+/g, '[name]');
  return { text, count };
}

// Deterministic, explainable checks for feedback that is hard to act on or uses biased language.
const RULES = [
  { type: 'personality', re: /\b(aggressive|abrasive|bossy|emotional|shrill|pushy|attitude|temperament|too nice)\b/i,
    why: 'Describes personality instead of behavior. Words like this show up more often in reviews of women and minorities.',
    fix: 'Describe the specific behavior, when it happened and its effect on the work.' },
  { type: 'age', re: /\b(too (young|old)|young for|old for|generation)\b/i,
    why: 'Refers to age, which is a protected characteristic.',
    fix: 'Name the skill or experience that is missing and how it could be built.' },
  { type: 'fit', re: /\b(culture fit|not a fit|lacks polish|not leadership material)\b/i,
    why: 'Vague judgement that can hide bias.',
    fix: 'Say which expectation was not met, with an example.' },
];

export function qualityFlags(comment) {
  const flags = RULES.filter((r) => r.re.test(comment)).map(({ type, why, fix }) => ({ type, why, fix }));
  if (comment.split(/\s+/).filter(Boolean).length < 6) {
    flags.push({ type: 'vague', why: 'Too short to act on.', fix: 'Add one concrete example and what impact it had.' });
  }
  return flags;
}
