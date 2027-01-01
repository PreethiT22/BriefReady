import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/services/analyze.js';

const modelJson = (reqs, projectType = 'website') => JSON.stringify({ projectType, requirements: reqs });
const req = (name, status, evidence, reason = 'r') => ({ name, status, evidence, reason });

// ---------------- privacy shield ----------------
const PII_TEXT = 'Hi Priya,\nI run a bakery at 12 Gandhi Road. Please email priya.sharma@example.com about the gallery page. Call 98765 43210 for urgent things. Our old site is https://old-bakery.example.org.\nThanks,\nPriya Sharma';

test('the AI never receives the personal details, only placeholders', async () => {
  const prompts = [];
  const llm = async ({ user }) => { prompts.push(user); return modelJson([req('Gallery page', 'confirmed', 'about the gallery page')]); };
  await analyze(PII_TEXT, { llm });
  const sent = prompts.join('\n');
  for (const secret of ['Priya', 'Sharma', 'priya.sharma@example.com', '98765', 'Gandhi Road', 'old-bakery.example.org']) {
    assert.ok(!sent.includes(secret), 'leaked to the AI: ' + secret);
  }
  for (const token of ['[NAME_1]', '[EMAIL_1]', '[PHONE_1]', '[ADDRESS_1]', '[LINK_1]']) assert.ok(sent.includes(token), 'missing ' + token);
});

test('quotes that contain placeholders are verified, then restored with correct positions', async () => {
  const llm = async () => modelJson([
    req('Gallery page', 'confirmed', 'about the gallery page'),
    req('Contact email', 'confirmed', 'Please email [EMAIL_1] about the gallery page'),
  ]);
  const out = await analyze(PII_TEXT, { llm });
  for (const r of out.requirements) {
    assert.equal(r.status, 'confirmed');
    assert.equal(PII_TEXT.slice(r.span.start, r.span.end), r.evidence); // positions point at the ORIGINAL text
  }
  assert.equal(out.requirements[1].evidence, 'Please email priya.sharma@example.com about the gallery page');
  assert.ok(out.outputs.brief.includes('priya.sharma@example.com'));
});

test('no placeholder is left anywhere in the finished result', async () => {
  const llm = async () => modelJson([req('Contact email', 'confirmed', 'Please email [EMAIL_1] about the gallery page')]);
  const out = await analyze(PII_TEXT, { llm });
  assert.ok(!/\[(EMAIL|PHONE|LINK|ADDRESS|NAME)_\d+\]/.test(JSON.stringify(out)));
  assert.deepEqual(out.privacy.counts, { email: 1, link: 1, phone: 1, address: 1, name: 2 });
  assert.equal(out.privacy.masked, true);
});

test('masking can be switched off, and then the AI sees the original text', async () => {
  const prompts = [];
  const llm = async ({ user }) => { prompts.push(user); return modelJson([req('Gallery page', 'confirmed', 'about the gallery page')]); };
  const out = await analyze(PII_TEXT, { llm, mask: false });
  assert.ok(prompts[0].includes('priya.sharma@example.com'));
  assert.equal(out.privacy.masked, false);
});

test('the support check also receives masked text only', async () => {
  const supportPrompts = [];
  const llm = async () => modelJson([req('Contact email', 'confirmed', 'Please email [EMAIL_1] about the gallery page')]);
  const supportLlm = async ({ user }) => { supportPrompts.push(user); return JSON.stringify({ verdicts: [{ id: 'c0', verdict: 'supported', reason: '' }] }); };
  await analyze(PII_TEXT, { llm, supportLlm });
  assert.ok(supportPrompts[0].includes('[EMAIL_1]'));
  assert.ok(!supportPrompts[0].includes('priya.sharma@example.com'));
});

// ---------------- support check ----------------
const SHOP = 'We run a photography studio and our customers keep asking for online bookings. We need a gallery page and a contact form. We haven\'t decided on the database yet. Make it nice.';
const shopLlm = async () => modelJson([
  req('Gallery page', 'confirmed', 'a gallery page'),
  req('Contact form', 'confirmed', 'a contact form'),
  req('Online bookings', 'confirmed', 'our customers keep asking for online bookings'),
  req('Photography studio', 'confirmed', 'photography studio'),
  req('Overall quality', 'confirmed', 'Make it nice'),
  req('Database', 'unclear', 'haven\'t decided on the database yet'),
]);

test('support check holds back background, undecided and vague items and never promotes', async () => {
  const supportLlm = async () => JSON.stringify({ verdicts: [
    { id: 'c0', verdict: 'supported', reason: '' },
    { id: 'c1', verdict: 'supported', reason: '' },
    { id: 'c2', verdict: 'background', reason: 'Customer demand, not a request to build.' },
    { id: 'c3', verdict: 'background', reason: '' },
    { id: 'c4', verdict: 'vague', reason: 'Nice has no measure.' },
    { id: 'c9', verdict: 'supported', reason: 'unknown id is ignored' },
  ] });
  const out = await analyze(SHOP, { llm: shopLlm, supportLlm });
  const by = Object.fromEntries(out.requirements.map((r) => [r.name, r]));
  assert.equal(by['Gallery page'].status, 'confirmed');
  assert.equal(by['Contact form'].status, 'confirmed');
  assert.equal(by['Online bookings'].status, 'needs_review');
  assert.equal(by['Online bookings'].supportCheck.reason, 'Customer demand, not a request to build.');
  assert.ok(by['Online bookings'].flags.includes('support_check'));
  assert.equal(by['Photography studio'].status, 'needs_review');
  assert.equal(by['Photography studio'].supportCheck.reason, 'Background about the client, not something to build.'); // default reason
  assert.equal(by['Overall quality'].status, 'unclear');
  assert.equal(by['Database'].status, 'unclear'); // was never Confirmed, so it is untouched
  assert.deepEqual(out.supportCheck, { ran: true, checked: 5, held: 3 });
  assert.equal(out.summary.confirmed, 2);
  const confirmedSection = out.outputs.brief.split('## Unclear')[0];
  assert.ok(!confirmedSection.includes('online bookings'));
  assert.ok(confirmedSection.includes('a gallery page'));
});

test('only Confirmed items are sent to the support check', async () => {
  let sent = '';
  const supportLlm = async ({ user }) => { sent = user; return JSON.stringify({ verdicts: [] }); };
  await analyze(SHOP, { llm: shopLlm, supportLlm });
  const ids = [...sent.matchAll(/id "(c\d+)"/g)].map((m) => m[1]);
  assert.equal(ids.length, 5);
  assert.ok(!sent.includes('haven\'t decided on the database')); // the Unclear item is not sent
});

test('a verdict can never raise an item: "supported" for a non-confirmed id changes nothing', async () => {
  const supportLlm = async () => JSON.stringify({ verdicts: [{ id: 'c5', verdict: 'supported', reason: '' }, { id: 'c6', verdict: 'supported', reason: '' }] });
  const out = await analyze(SHOP, { llm: shopLlm, supportLlm });
  assert.equal(out.requirements.find((r) => r.name === 'Database').status, 'unclear');
});

test('if the check fails, results are kept and the app says it was skipped', async () => {
  const supportLlm = async () => { throw new Error('rate limited'); };
  const out = await analyze(SHOP, { llm: shopLlm, supportLlm });
  assert.equal(out.supportCheck.ran, false);
  assert.equal(out.supportCheck.reason, 'unavailable');
  assert.equal(out.requirements.find((r) => r.name === 'Online bookings').status, 'confirmed'); // unchanged, not hidden
});

test('garbage from the check is retried once, then applied', async () => {
  let calls = 0;
  const supportLlm = async () => (++calls === 1 ? 'not json' : JSON.stringify({ verdicts: [{ id: 'c2', verdict: 'background', reason: 'Motivation.' }] }));
  const out = await analyze(SHOP, { llm: shopLlm, supportLlm });
  assert.equal(calls, 2);
  assert.equal(out.requirements.find((r) => r.name === 'Online bookings').status, 'needs_review');
});

test('the check is skipped with check:false, and by default when a custom llm has no supportLlm', async () => {
  let called = 0;
  const supportLlm = async () => { called++; return JSON.stringify({ verdicts: [] }); };
  const off = await analyze(SHOP, { llm: shopLlm, supportLlm, check: false });
  assert.equal(called, 0);
  assert.equal(off.supportCheck.ran, false);
  const noSupport = await analyze(SHOP, { llm: shopLlm });
  assert.equal(noSupport.supportCheck.ran, false);
});

const savedEnv = { s: process.env.SUPPORT_CHECK, m: process.env.MOCK_LLM };
afterEach(() => {
  for (const [k, v] of [['SUPPORT_CHECK', savedEnv.s], ['MOCK_LLM', savedEnv.m]]) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
});

test('the support check is off by default and turned on with SUPPORT_CHECK=on', async () => {
  process.env.MOCK_LLM = 'true'; // the default provider is the built-in mock
  delete process.env.SUPPORT_CHECK;
  const off = await analyze('Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.');
  assert.equal(off.supportCheck.ran, false);
  process.env.SUPPORT_CHECK = 'on';
  const on = await analyze('Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.');
  assert.equal(on.supportCheck.ran, true);
  assert.equal(on.supportCheck.held, 0); // the mock approves everything
});
