import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { analyze } from '../src/services/analyze.js';
import { scoreSample, aggregate, toMarkdown } from '../src/eval/score.js';

const TEXT = 'We run a photography studio and our customers keep asking for online bookings. We need a gallery page and a contact form.';
const llm = async () => JSON.stringify({ projectType: 'website', requirements: [
  { name: 'Gallery page', status: 'confirmed', evidence: 'a gallery page', reason: 'r' },
  { name: 'Online bookings', status: 'confirmed', evidence: 'our customers keep asking for online bookings', reason: 'r' },
] });
const supportLlm = async () => JSON.stringify({ verdicts: [{ id: 'c1', verdict: 'background', reason: 'Customer demand.' }] });

async function withServer(app, fn) {
  const server = app.listen(0);
  try { await fn('http://127.0.0.1:' + server.address().port); } finally { server.close(); }
}
const post = (base, url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const savedEnv = process.env.SUPPORT_CHECK;
afterEach(() => { if (savedEnv === undefined) delete process.env.SUPPORT_CHECK; else process.env.SUPPORT_CHECK = savedEnv; });

test('the analyze route passes the privacy and double-check choices on, and both default to on', async () => {
  const seen = [];
  const app = createApp({ analyzeFn: async (t, o) => { seen.push(o); return { ok: true }; }, clientDist: '/nonexistent' });
  await withServer(app, async (base) => {
    await post(base, '/api/analyze', { text: TEXT });
    await post(base, '/api/analyze', { text: TEXT, mask: false, check: false });
  });
  assert.deepEqual(seen, [{ mask: true, check: true }, { mask: false, check: false }]);
});

test('SUPPORT_CHECK=off is a kill switch that wins over a request for the double-check', async () => {
  process.env.SUPPORT_CHECK = 'off';
  let called = 0;
  const out = await analyze(TEXT, { llm, supportLlm: async () => { called++; return supportLlm(); }, check: true });
  assert.equal(called, 0);
  assert.equal(out.supportCheck.ran, false);
  assert.equal(out.requirements.find((r) => r.name === 'Online bookings').status, 'confirmed');
});

test('with the double-check on, the held-back item keeps its quote and gets a reason', async () => {
  delete process.env.SUPPORT_CHECK;
  const out = await analyze(TEXT, { llm, supportLlm, check: true });
  const held = out.requirements.find((r) => r.name === 'Online bookings');
  assert.equal(held.status, 'needs_review');
  assert.equal(held.evidence, 'our customers keep asking for online bookings'); // the client's real words are kept
  assert.equal(held.supportCheck.reason, 'Customer demand.');
  assert.deepEqual(out.supportCheck, { ran: true, checked: 2, held: 1 });
  assert.ok(!out.outputs.brief.split('## Unclear')[0].includes('online bookings'));
});

test('client answer links are on by default and can be switched off', async () => {
  const on = createApp({ clientDist: '/nonexistent' });
  const off = createApp({ clientDist: '/nonexistent', enableLinks: false });
  await withServer(on, async (base) => assert.equal((await post(base, '/api/links', { questions: [] })).status, 400)); // the route exists
  await withServer(off, async (base) => assert.equal((await post(base, '/api/links', { questions: [] })).status, 404)); // it does not
});

test('evaluation counts double-check holds separately from unverifiable quotes', async () => {
  delete process.env.SUPPORT_CHECK;
  const out = await analyze(TEXT, { llm, supportLlm, check: true });
  const row = scoreSample({ id: 's', text: TEXT, expected: { confirmed: ['a gallery page'], unclear: [] } }, out);
  assert.equal(row.heldBySupportCheck, 1);
  assert.equal(row.unverifiedClaimsCaught, 0);
  assert.equal(row.falseConfirmed.length, 0); // the held item is no longer Confirmed
  const md = toMarkdown([row], aggregate([row]), { model: 't', date: 'd', check: true });
  assert.match(md, /double-check/i);
});
