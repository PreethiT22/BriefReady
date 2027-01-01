import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkSupport } from '../src/services/supportCheck.js';
import { analyze } from '../src/services/analyze.js';

const TEXT = 'We want customers to have a smoother shopping experience. Users should be able to browse products.';
const requirement = (overrides = {}) => ({
  name: 'Online payments',
  category: 'features',
  reason: 'The AI inferred checkout functionality.',
  proposedStatus: 'confirmed',
  status: 'confirmed',
  evidence: 'a smoother shopping experience',
  span: { start: 13, end: 41 },
  matchType: 'exact',
  flags: [],
  ...overrides,
});
const response = (assessments) => JSON.stringify({ assessments });

test('preserves Confirmed when verified evidence directly supports the requirement', async () => {
  const item = requirement({ name: 'Product browsing', evidence: 'browse products', span: { start: 88, end: 102 } });
  const out = await checkSupport({
    requirements: [item], text: TEXT,
    llm: async () => response([{ index: 0, verdict: 'supported', reason: 'The quote explicitly states product browsing.' }]),
  });
  assert.equal(out[0].status, 'confirmed');
  assert.equal(out[0].supportCheck.verdict, 'supported');
});

test('downgrades a verbatim quote that does not establish the proposed requirement', async () => {
  const out = await checkSupport({
    requirements: [requirement()], text: TEXT,
    llm: async () => response([{ index: 0, verdict: 'unsupported', reason: 'A smoother experience does not specify online payments.' }]),
  });
  assert.equal(out[0].status, 'needs_review');
  assert.equal(out[0].supportCheck.verdict, 'unsupported');
  assert.ok(out[0].flags.includes('support_check_unsupported'));
  assert.equal(out[0].evidence, 'a smoother shopping experience');
});

test('downgrades uncertain semantic support to Needs review', async () => {
  const out = await checkSupport({
    requirements: [requirement()], text: TEXT,
    llm: async () => response([{ index: 0, verdict: 'uncertain', reason: 'The statement is too broad.' }]),
  });
  assert.equal(out[0].status, 'needs_review');
  assert.equal(out[0].supportCheck.verdict, 'uncertain');
});

test('never promotes Unclear or Missing requirements', async () => {
  const items = [
    requirement({ status: 'unclear', evidence: 'a smoother shopping experience' }),
    requirement({ status: 'missing', evidence: null, span: null }),
  ];
  let called = false;
  const out = await checkSupport({ requirements: items, text: TEXT, llm: async () => { called = true; return '{}'; } });
  assert.equal(called, false);
  assert.deepEqual(out, items);
});

test('fails closed if the model omits a candidate assessment', async () => {
  const items = [requirement(), requirement({ name: 'Mobile app', evidence: 'browse products' })];
  const out = await checkSupport({
    requirements: items, text: TEXT,
    llm: async () => response([{ index: 0, verdict: 'supported', reason: 'Directly stated.' }]),
  });
  assert.ok(out.every((item) => item.status === 'needs_review'));
  assert.ok(out.every((item) => item.supportCheck.verdict === 'uncertain'));
});

test('analysis runs support check after quote validation and excludes downgraded items from confirmed output', async () => {
  const model = JSON.stringify({
    projectType: 'ecommerce',
    requirements: [
      { name: 'Online payments', status: 'confirmed', evidence: 'a smoother shopping experience', reason: 'Inferred.' },
      { name: 'Product browsing', status: 'confirmed', evidence: 'browse products', reason: 'Stated.' },
    ],
  });
  const out = await analyze(TEXT, {
    llm: async ({ system }) => {
      if (/independent evidence-support reviewer/i.test(system)) {
        return response([
          { index: 0, verdict: 'unsupported', reason: 'The quote does not specify a payment method or payment feature.' },
          { index: 1, verdict: 'supported', reason: 'The quote explicitly says users can browse products.' },
        ]);
      }
      return model;
    },
  });
  const byName = Object.fromEntries(out.requirements.map((item) => [item.name, item]));
  assert.equal(byName['Online payments'].status, 'needs_review');
  assert.equal(byName['Product browsing'].status, 'confirmed');
  assert.equal(out.summary.needs_review, 1);
  assert.equal(out.summary.confirmed, 1);
  assert.ok(out.outputs.brief.includes('## Needs review (not confirmed)'));
  assert.ok(out.outputs.brief.includes('Online payments'));
  assert.ok(!out.outputs.brief.split('## Confirmed requirements')[1].split('## Needs review')[0].includes('Online payments'));
  assert.ok(out.outputs.brief.includes('Product browsing'));
});
