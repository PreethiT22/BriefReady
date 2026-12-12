import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, AnalysisError } from '../src/services/analyze.js';
import { createApp } from '../src/app.js';

const TEXT = 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.';

const goodJson = JSON.stringify({
  projectType: 'ecommerce',
  requirements: [
    { name: 'Product browsing', status: 'confirmed', evidence: 'Users should be able to browse products', reason: 'Stated.' },
    { name: 'Online payments', status: 'confirmed', evidence: 'Users should be able to make online payments', reason: 'Guess.' },
    { name: 'Design', status: 'unclear', evidence: 'modern', reason: 'Vague.' },
    { name: 'Payment method', status: 'missing', evidence: null, reason: 'Not mentioned.' },
  ],
});

test('pipeline downgrades the AI claim that is not in the request', async () => {
  const out = await analyze(TEXT, { llm: async () => goodJson });
  const byName = Object.fromEntries(out.requirements.map((r) => [r.name, r]));
  assert.equal(byName['Product browsing'].status, 'confirmed');
  assert.equal(byName['Online payments'].status, 'needs_review');
  assert.equal(byName['Design'].status, 'unclear');
  assert.equal(byName['Payment method'].status, 'missing');
  assert.deepEqual(out.summary, { confirmed: 1, unclear: 1, missing: 1, needs_review: 1 });
});

test('AI-supplied positions are ignored: positions come from code', async () => {
  const withFake = JSON.stringify({
    projectType: 'other',
    requirements: [{ name: 'x', status: 'confirmed', evidence: 'purchase them', reason: 'r', span: { start: 0, end: 5 } }],
  });
  const out = await analyze(TEXT, { llm: async () => withFake });
  const s = out.requirements[0].span;
  assert.equal(TEXT.slice(s.start, s.end), 'purchase them');
});

test('invalid AI output is retried once, then recovers', async () => {
  let calls = 0;
  const llm = async () => (++calls === 1 ? 'not json at all' : '```json\n' + goodJson + '\n```');
  const out = await analyze(TEXT, { llm });
  assert.equal(calls, 2);
  assert.equal(out.requirements.length, 4);
});

test('repeated invalid AI output raises AnalysisError', async () => {
  await assert.rejects(() => analyze(TEXT, { llm: async () => '{"nope":true}' }), AnalysisError);
});

test('HTTP: rejects short input, returns analysis for valid input', async () => {
  const app = createApp({ analyzeFn: (t) => analyze(t, { llm: async () => goodJson }) });
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const bad = await fetch(base + '/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: 'hi' }) });
    assert.equal(bad.status, 400);
    const ok = await fetch(base + '/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: TEXT }) });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.summary.needs_review, 1);
  } finally {
    server.close();
  }
});
