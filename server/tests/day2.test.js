import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectVague, isVagueOnly } from '../src/services/vague.js';
import { detectGaps, checklistFor, topicFor, normalizeProjectType } from '../src/services/gaps.js';
import { STOPWORDS } from '../src/services/validator.js';
import { analyze } from '../src/services/analyze.js';

const TEXT = 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.';

const modelJson = (reqs, projectType = 'ecommerce') => JSON.stringify({ projectType, requirements: reqs });
const base = [
  { name: 'Product browsing', status: 'confirmed', evidence: 'Users should be able to browse products', reason: 'r' },
  { name: 'Online payments', status: 'confirmed', evidence: 'Users should be able to make online payments', reason: 'guess' },
  { name: 'Design expectations', status: 'unclear', evidence: 'modern', reason: 'r' },
  { name: 'Delivery deadline', status: 'unclear', evidence: 'quickly', reason: 'r' },
  { name: 'Payment method', status: 'missing', evidence: null, reason: 'r' },
];

test('vague detector finds terms with code-computed positions', () => {
  const v = detectVague(TEXT);
  assert.deepEqual(v.map((x) => x.text), ['modern', 'quickly']);
  for (const x of v) assert.equal(TEXT.slice(x.span.start, x.span.end), x.text);
});

test('longer vague phrase wins over a shorter one inside it', () => {
  const t = 'We need this as soon as possible please.';
  const v = detectVague(t);
  assert.equal(v.length, 1);
  assert.equal(v[0].text.toLowerCase(), 'as soon as possible');
});

test('vague words are matched on whole words only', () => {
  assert.equal(detectVague('The fastener and the soonest date').length, 0);
});

test('isVagueOnly: "modern" is vague-only, "modern e-commerce website" is not', () => {
  assert.equal(isVagueOnly('modern', STOPWORDS), true);
  assert.equal(isVagueOnly('as soon as possible', STOPWORDS), true);
  assert.equal(isVagueOnly('modern e-commerce website', STOPWORDS), false);
});

test('a confirmed item backed only by a vague word is downgraded to unclear', async () => {
  const llm = async () => modelJson([{ name: 'Design', status: 'confirmed', evidence: 'modern', reason: 'r' }]);
  const out = await analyze(TEXT, { llm });
  assert.equal(out.requirements[0].status, 'unclear');
  assert.ok(out.requirements[0].flags.includes('vague_evidence'));
});

test('gap detection: absent, mentioned and partial are distinguished', () => {
  const t = 'Build an online shop. Customers pay with Stripe. Make it look nice.';
  const gaps = Object.fromEntries(detectGaps('ecommerce', t, [], detectVague(t)).map((g) => [g.id, g]));
  assert.equal(gaps.payments.status, 'mentioned');
  assert.equal(gaps.shipping.status, 'absent');
  assert.equal(gaps.budget.status, 'absent');
});

test('gap detection: keyword in a sentence with a vague word is partial', () => {
  const t = 'We need a quick checkout for our shop.';
  const gaps = Object.fromEntries(detectGaps('ecommerce', t, [], detectVague(t)).map((g) => [g.id, g]));
  assert.equal(gaps.checkout.status, 'partial');
});

test('project type is normalised and unknown types fall back to generic checklist', () => {
  assert.equal(normalizeProjectType('E-Commerce'), 'ecommerce'); // tolerant of case and hyphen
  assert.equal(normalizeProjectType('blockchain'), 'other'); // unknown type -> generic checklist
  assert.ok(checklistFor('something weird').some((c) => c.id === 'timeline'));
});

test('topicFor maps an AI item name to the matching checklist topic', () => {
  const cl = checklistFor('ecommerce');
  assert.equal(topicFor('Payment method', cl), 'payments');
  assert.equal(topicFor('Delivery deadline', cl), 'timeline');
});

test('full pipeline: brief never contains the unverified AI claim', async () => {
  const out = await analyze(TEXT, { llm: async () => modelJson(base) });
  assert.ok(!out.outputs.brief.includes('online payments'));
  assert.ok(!out.outputs.checklist.includes('online payments'));
  assert.ok(out.outputs.brief.includes('Users should be able to browse products'));
});

test('every quote shown in the brief and checklist exists in the original text', async () => {
  const out = await analyze(TEXT, { llm: async () => modelJson(base) });
  for (const doc of [out.outputs.brief, out.outputs.checklist]) {
    for (const m of doc.matchAll(/client wrote: "([^"]+)"/g)) {
      assert.ok(TEXT.includes(m[1]), 'quote not in request: ' + m[1]);
    }
  }
});

test('confirmed section lists only validated items', async () => {
  const out = await analyze(TEXT, { llm: async () => modelJson(base) });
  const confirmedSection = out.outputs.brief.split('## Unclear')[0];
  assert.ok(confirmedSection.includes('Product browsing'));
  assert.ok(!confirmedSection.includes('Online payments'));
});

test('questions are prioritised, de-duplicated by topic and capped', async () => {
  const out = await analyze(TEXT, { llm: async () => modelJson(base) });
  const topics = out.questions.map((q) => q.topic);
  assert.equal(new Set(topics).size, topics.length);
  assert.ok(out.questions.length <= 8);
  const priorities = out.questions.map((q) => q.priority);
  assert.deepEqual(priorities, [...priorities].sort((a, b) => a - b));
  // the deadline is asked once, using the client's own word
  const deadline = out.questions.filter((q) => q.topic === 'timeline');
  assert.equal(deadline.length, 1);
  assert.match(deadline[0].text, /quickly/);
  assert.ok(out.questions.some((q) => q.topic === 'payments'));
});

test('a vague word the AI missed still produces a question', async () => {
  const t = 'We need a simple website ASAP for our bakery. Pages: Home, Menu, Contact.';
  const out = await analyze(t, { llm: async () => modelJson([{ name: 'Pages', status: 'confirmed', evidence: 'Pages: Home, Menu, Contact', reason: 'r' }], 'website') });
  const texts = out.questions.map((q) => q.text).join(' | ');
  assert.match(texts, /ASAP/);
  assert.match(texts, /simple/);
});

test('absent topics are never described as excluded or out of scope', async () => {
  const out = await analyze(TEXT, { llm: async () => modelJson(base) });
  const all = out.outputs.brief + out.outputs.checklist;
  assert.ok(!/out of scope|excluded|not included/i.test(all));
});
