import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyRequirement, findRelated, normalizeWithMap } from '../src/services/validator.js';

const TEXT = 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.';
const item = (over) => ({ name: 'x', category: 'general', reason: 'r', status: 'confirmed', evidence: null, ...over });

test('exact quote is verified and positions are computed by code', () => {
  const r = verifyRequirement(item({ evidence: 'Users should be able to browse products' }), TEXT);
  assert.equal(r.status, 'confirmed');
  assert.equal(r.matchType, 'exact');
  assert.equal(TEXT.slice(r.span.start, r.span.end), 'Users should be able to browse products');
});

test('harmless whitespace, case and punctuation differences are accepted (normalised match)', () => {
  const r = verifyRequirement(item({ evidence: 'users  should be able to BROWSE products!' }), TEXT);
  assert.equal(r.status, 'confirmed');
  assert.equal(r.matchType, 'normalized');
  assert.equal(r.evidence, 'Users should be able to browse products'); // client's wording is returned
});

test('a hyphen in the original matches the same words written with a space', () => {
  const r = verifyRequirement(item({ evidence: 'e commerce website' }), TEXT);
  assert.equal(r.status, 'confirmed');
});

test('paraphrased quote is never Confirmed: related text is only a hint', () => {
  const r = verifyRequirement(item({ evidence: 'browse the products' }), TEXT);
  assert.equal(r.status, 'needs_review');
  assert.equal(r.evidence, null);
  assert.ok(r.relatedSpan, 'a related sentence should be suggested');
  assert.ok(r.flags.includes('evidence_not_verified'));
});

test('"online payments" is not supported by "purchase products"', () => {
  const t = 'Users should be able to purchase products.';
  const r = verifyRequirement(item({ evidence: 'Users should be able to make online payments' }), t);
  assert.equal(r.status, 'needs_review');
  assert.equal(r.evidence, null);
});

test('a quote that is not in the text at all is flagged', () => {
  const r = verifyRequirement(item({ evidence: 'must support Stripe checkout' }), TEXT);
  assert.equal(r.status, 'needs_review');
  assert.equal(r.relatedSpan, null);
});

test('a short fragment inside a longer word does not count ("ten" in "often")', () => {
  const r = verifyRequirement(item({ evidence: 'ten' }), 'We often change things.');
  assert.equal(r.status, 'needs_review');
});

test('too-short evidence is not accepted', () => {
  const r = verifyRequirement(item({ evidence: 'a' }), TEXT);
  assert.equal(r.status, 'needs_review');
});

test('unclear item with a real quote stays Unclear', () => {
  const r = verifyRequirement(item({ status: 'unclear', evidence: 'modern' }), TEXT);
  assert.equal(r.status, 'unclear');
  assert.equal(TEXT.slice(r.span.start, r.span.end), 'modern');
});

test('unclear item with an invented quote is flagged', () => {
  const r = verifyRequirement(item({ status: 'unclear', evidence: 'minimalist' }), TEXT);
  assert.equal(r.status, 'needs_review');
});

test('missing items never carry evidence', () => {
  const r = verifyRequirement(item({ status: 'missing', evidence: 'quickly' }), TEXT);
  assert.equal(r.status, 'missing');
  assert.equal(r.evidence, null);
  assert.ok(r.flags.includes('evidence_ignored_for_missing'));
});

test('confirmed with no evidence is flagged, not trusted', () => {
  const r = verifyRequirement(item({ evidence: null }), TEXT);
  assert.equal(r.status, 'needs_review');
  assert.ok(r.flags.includes('no_evidence'));
});

test('offsets stay correct with emoji and unicode before the quote', () => {
  const t = 'Hi \u{1F600} team,  we need a  CAFÉ menu page.';
  const r = verifyRequirement(item({ evidence: 'cafe menu page' }), t);
  assert.equal(r.status, 'needs_review'); // "cafe" is not "café": accents are not silently ignored
  const r2 = verifyRequirement(item({ evidence: 'café MENU page' }), t);
  assert.equal(r2.status, 'confirmed');
  assert.equal(t.slice(r2.span.start, r2.span.end), 'CAFÉ menu page');
});

test('normalizeWithMap keeps a valid map', () => {
  const { norm, map } = normalizeWithMap('  Hello,   World! ');
  assert.equal(norm, 'hello world');
  assert.equal(map.length, norm.length);
});

test('findRelated returns null when nothing is similar', () => {
  assert.equal(findRelated(TEXT, 'integrate with SAP ERP'), null);
});
