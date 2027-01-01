import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/services/analyze.js';
import { scoreSample, aggregate, locate, toMarkdown } from '../src/eval/score.js';

const TEXT = 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.';
const llm = async () => JSON.stringify({ projectType: 'ecommerce', requirements: [
  { name: 'Browsing', status: 'confirmed', evidence: 'Users should be able to browse products', reason: 'r' },
  { name: 'Invented', status: 'confirmed', evidence: 'must support gift cards', reason: 'guess' },
  { name: 'Design', status: 'unclear', evidence: 'modern', reason: 'r' },
] });

test('scoring: false confirmed, recall and caught claims are computed against your labels', async () => {
  const sample = { id: 's1', text: TEXT, expected: { confirmed: ['Users should be able to browse products', 'purchase them'], unclear: ['modern', 'quickly'] } };
  const row = scoreSample(sample, await analyze(TEXT, { llm }));
  assert.equal(row.confirmed, 1);
  assert.equal(row.falseConfirmed.length, 0);
  assert.equal(row.confirmedHit, 1);
  assert.deepEqual(row.missedConfirmed, ['purchase them']);
  assert.equal(row.unclearHit, 2); // "quickly" is found by the vague-word detector
  assert.equal(row.unverifiedClaimsCaught, 1); // the invented gift-card claim
  assert.equal(row.quotesVerbatim, true);
  const agg = aggregate([row]);
  assert.equal(agg.falseConfirmedRate, 0);
  assert.equal(agg.confirmedRecall, 0.5);
  assert.match(toMarkdown([row], agg, { model: 'test', date: '2026-12-12' }), /False Confirmed/);
});

test('scoring counts a Confirmed item that matches none of your labels as a false confirmation', async () => {
  const sample = { id: 's2', text: TEXT, expected: { confirmed: ['purchase them'], unclear: [] } };
  const row = scoreSample(sample, await analyze(TEXT, { llm }));
  assert.equal(row.falseConfirmed.length, 1);
  assert.equal(aggregate([row]).falseConfirmedRate, 1);
});

test('labels must exist in the request text', () => {
  assert.throws(() => locate(TEXT, 'not in the text'), /not found/);
});
