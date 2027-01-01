import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze, AnalysisError } from '../src/services/analyze.js';
import { merge } from '../src/services/merge.js';

const TEXT = 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.';
const modelJson = (reqs) => JSON.stringify({ projectType: 'ecommerce', requirements: reqs });
const BASE = [
  { name: 'Product browsing', status: 'confirmed', evidence: 'Users should be able to browse products', reason: 'r' },
  { name: 'Online payments', status: 'confirmed', evidence: 'Users should be able to make online payments', reason: 'guess' },
  { name: 'Design expectations', status: 'unclear', evidence: 'modern', reason: 'r' },
  { name: 'Delivery deadline', status: 'unclear', evidence: 'quickly', reason: 'r' },
  { name: 'Payment method', status: 'missing', evidence: null, reason: 'r' },
];
const first = () => analyze(TEXT, { llm: async () => modelJson(BASE) });
const mergeLLM = (obj) => async () => JSON.stringify(obj);
const input = (f, reply, extra = {}) => ({ text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [], reply, ...extra });
const REPLY = 'Please deliver by 20 January 2027. Use our green and white brand colours. Payments via Stripe and UPI.';
const GOOD = { answers: [
  { topic: 'timeline', outcome: 'answered', evidence: 'by 20 January 2027', summary: 's' },
  { topic: 'design', outcome: 'answered', evidence: 'green and white brand colours', summary: 's' },
  { topic: 'payments', outcome: 'answered', evidence: 'Stripe and UPI', summary: 's' },
], additions: [] };

test('verified answers resolve open items and are tagged as client reply', async () => {
  const f = await first();
  const out = await merge(input(f, REPLY), { llm: mergeLLM(GOOD), now: () => new Date('2026-12-12T10:00:00Z') });
  const by = Object.fromEntries(out.requirements.map((r) => [r.name, r]));
  assert.equal(by['Delivery deadline'].status, 'confirmed');
  assert.equal(by['Delivery deadline'].source, 'client_reply');
  assert.equal(by['Delivery deadline'].evidence, 'by 20 January 2027');
  assert.equal(by['Delivery deadline'].supersedes.evidence, 'quickly');
  assert.equal(by['Payment method'].evidence, 'Stripe and UPI');
  assert.equal(by['Product browsing'].source, 'original'); // original evidence stays separate
  const resolved = out.changelog.filter((c) => c.type === 'resolved');
  assert.equal(resolved.length, 3);
  assert.equal(resolved[0].at, '2026-12-12T10:00:00.000Z');
  const topics = out.openItems.map((o) => o.topic);
  for (const t of ['timeline', 'design', 'payments']) assert.ok(!topics.includes(t), t + ' should be resolved');
  assert.match(out.outputs.brief, /client replied: "Stripe and UPI"/);
  assert.match(out.outputs.brief, /client wrote: "Users should be able to browse products"/);
  assert.ok(!out.outputs.brief.includes('quickly'));
});

test('quotes the AI invents are rejected and the item stays open', async () => {
  const f = await first();
  const llm = mergeLLM({ answers: [{ topic: 'timeline', outcome: 'answered', evidence: 'by next Friday', summary: 's' }], additions: [] });
  const out = await merge(input(f, REPLY), { llm });
  assert.equal(out.changelog[0].type, 'unverified_answer');
  assert.ok(out.openItems.some((o) => o.topic === 'timeline'));
  assert.ok(!out.outputs.brief.includes('next Friday'));
  assert.equal(out.requirements.find((r) => r.name === 'Delivery deadline').status, 'unclear');
});

test('a vague answer ("soon") is partial and does not resolve the item', async () => {
  const f = await first();
  const llm = mergeLLM({ answers: [{ topic: 'timeline', outcome: 'answered', evidence: 'soon', summary: 's' }], additions: [] });
  const out = await merge(input(f, 'We need it soon, thanks for asking.'), { llm });
  assert.equal(out.changelog[0].type, 'partial_answer');
  const item = out.openItems.find((o) => o.topic === 'timeline');
  assert.ok(item);
  assert.equal(item.partialAnswer.evidence, 'soon');
});

test('AI "partial" outcome never resolves even with a real quote', async () => {
  const f = await first();
  const llm = mergeLLM({ answers: [{ topic: 'payments', outcome: 'partial', evidence: 'Stripe and UPI', summary: 's' }], additions: [] });
  const out = await merge(input(f, REPLY), { llm });
  assert.equal(out.changelog[0].type, 'partial_answer');
  assert.ok(out.openItems.some((o) => o.topic === 'payments'));
});

test('verified additions are added; unverified additions are dropped', async () => {
  const f = await first();
  const llm = mergeLLM({ answers: [], additions: [
    { name: 'Blog section', status: 'confirmed', evidence: 'add a blog section', reason: 'r' },
    { name: 'Podcast page', status: 'confirmed', evidence: 'add a podcast page', reason: 'r' },
  ] });
  const out = await merge(input(f, 'Also please add a blog section to the site.'), { llm });
  const blog = out.requirements.find((r) => r.name === 'Blog section');
  assert.equal(blog.source, 'client_reply');
  assert.equal(blog.status, 'confirmed');
  assert.ok(!out.requirements.some((r) => r.name === 'Podcast page'));
  assert.ok(out.changelog.some((c) => c.type === 'unverified_addition'));
});

test('tampered state is re-verified: fake confirmed evidence is flagged', async () => {
  const f = await first();
  const fake = { name: 'Secret feature', status: 'confirmed', evidence: 'must integrate with SAP', source: 'original' };
  const out = await merge(input({ projectType: f.projectType, requirements: [...f.requirements, fake] }, REPLY), { llm: mergeLLM(GOOD) });
  const r = out.requirements.find((x) => x.name === 'Secret feature');
  assert.equal(r.status, 'needs_review');
  assert.ok(!out.outputs.brief.includes('SAP'));
});

test('a reply-sourced item with no matching reply text cannot stay confirmed', async () => {
  const f = await first();
  const fake = { name: 'Ghost', status: 'confirmed', evidence: 'anything at all', source: 'client_reply', replyRound: 1 };
  const out = await merge(input({ projectType: f.projectType, requirements: [...f.requirements, fake] }, REPLY), { llm: mergeLLM(GOOD) });
  assert.equal(out.requirements.find((x) => x.name === 'Ghost').status, 'needs_review');
});

test('second round: earlier reply items are re-verified against the earlier reply', async () => {
  const f = await first();
  const r1 = await merge(input(f, REPLY), { llm: mergeLLM(GOOD) });
  const reply2 = 'Our budget is 50,000 rupees.';
  const llm2 = mergeLLM({ answers: [{ topic: 'budget', outcome: 'answered', evidence: 'budget is 50,000 rupees', summary: 's' }], additions: [] });
  const r2 = await merge({ text: TEXT, projectType: f.projectType, requirements: r1.requirements, replies: [REPLY], reply: reply2 }, { llm: llm2 });
  assert.equal(r2.round, 2);
  const by = Object.fromEntries(r2.requirements.map((r) => [r.name, r]));
  assert.equal(by['Delivery deadline'].status, 'confirmed'); // round 1 item survives re-verification
  assert.equal(by['Delivery deadline'].replyRound, 1);
  const budget = r2.requirements.find((r) => r.replyRound === 2);
  assert.equal(budget.evidence, 'budget is 50,000 rupees');
  assert.match(r2.outputs.brief, /client replied \(round 2\): "budget is 50,000 rupees"/);
});

test('if round 1 is not supplied, round 1 reply items are downgraded (cannot be verified)', async () => {
  const f = await first();
  const r1 = await merge(input(f, REPLY), { llm: mergeLLM(GOOD) });
  const llm2 = mergeLLM({ answers: [], additions: [] });
  const r2 = await merge({ text: TEXT, projectType: f.projectType, requirements: r1.requirements, replies: [], reply: 'Thanks!' }, { llm: llm2 });
  assert.equal(r2.requirements.find((r) => r.name === 'Delivery deadline').status, 'needs_review');
});

test('every quote in merged outputs exists in its source text', async () => {
  const f = await first();
  const out = await merge(input(f, REPLY), { llm: mergeLLM(GOOD) });
  for (const m of out.outputs.brief.matchAll(/client wrote: "([^"]+)"/g)) assert.ok(TEXT.includes(m[1]));
  for (const m of out.outputs.brief.matchAll(/client replied(?: \(round \d+\))?: "([^"]+)"/g)) assert.ok(REPLY.includes(m[1]));
});

test('unknown topics from the AI are ignored; invalid AI output raises AnalysisError', async () => {
  const f = await first();
  const out = await merge(input(f, REPLY), { llm: mergeLLM({ answers: [{ topic: 'nonsense', outcome: 'answered', evidence: 'Stripe and UPI', summary: 's' }], additions: [] }) });
  assert.equal(out.changelog.length, 0);
  await assert.rejects(() => merge(input(f, REPLY), { llm: async () => 'garbage' }), AnalysisError);
});
