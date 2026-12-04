import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseFile, validate, anonymize, qualityFlags } from '../lib/ingest.js';

process.env.AI_MODE = 'offline'; // never call a paid API from tests
const { analyze } = await import('../lib/analyze.js');

test('CSV handles quotes, commas and newlines in fields', () => {
  assert.deepEqual(parseCsv('a,b\n1,"x, ""y""\nz"\r\n'), [['a', 'b'], ['1', 'x, "y"\nz']]);
});

test('TXT lines become records', () => {
  assert.deepEqual(parseFile('s.txt', 'E1 | peer | Great | work\n\n'), [{ employee_id: 'E1', source: 'peer', comment: 'Great | work' }]);
});

test('validate skips bad rows and normalizes source and rating', () => {
  const { records, errors } = validate([
    { employee_id: 'E1', source: 'Direct Report', rating: '9', comment: 'ok' },
    { employee_id: '', comment: 'x' },
    { employee_id: 'E2', comment: '  ' },
  ]);
  assert.equal(records.length, 1);
  assert.equal(records[0].source, 'direct_report');
  assert.equal(records[0].rating, null);
  assert.equal(errors.length, 2);
});

test('anonymize masks emails, phones and known names', () => {
  const { text, count } = anonymize("Ask Priya Nair or Sara's team: a.b@x.com, 98765 43210. Priyanka stays.", ['Priya Nair', 'Sara Thomas']);
  assert.equal(text, "Ask [name] or [name]'s team: [email], [phone]. Priyanka stays.");
  assert.equal(count, 4);
});

test('quality flags catch personality, age and vague comments', () => {
  assert.deepEqual(qualityFlags('She is aggressive in meetings with the team').map((f) => f.type), ['personality']);
  assert.deepEqual(qualityFlags('He is too young to lead the reporting project').map((f) => f.type), ['age']);
  assert.deepEqual(qualityFlags('Good job.').map((f) => f.type), ['vague']);
  assert.deepEqual(qualityFlags('Clear specs that engineering can build from directly'), []);
});

test('offline analysis returns scores, themes and recommendations', async () => {
  const items = [
    { id: 1, source: 'manager', rating: 2, comment: 'Updates to stakeholders are late and unclear.' },
    { id: 2, source: 'peer', rating: 5, comment: 'Brilliant at debugging and very helpful.' },
  ];
  const { result, mode } = await analyze({ role: 'Engineer' }, items);
  assert.equal(mode, 'rules');
  assert.ok(result.by_source.manager < 0 && result.by_source.peer > 0);
  assert.ok(result.growth_areas.includes('Communication'));
  assert.equal(result.recommendations[0].theme, 'Communication');
});
