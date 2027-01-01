import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isUndecided, applyEvidenceRules } from '../src/services/guards.js';
import { analyze } from '../src/services/analyze.js';
import { merge } from '../src/services/merge.js';
import { questionLimit } from '../src/services/generators.js';
import { SYSTEM_PROMPT, MERGE_PROMPT } from '../src/prompt.js';

test('undecided statements are recognised', () => {
  for (const t of [
    "We haven't decided on the database yet",
    'we have not decided which hosting to use',
    "Not sure yet about the design",
    'maybe a blog page later',
    'up to you',
    'Colour scheme: TBD',
    "I don\u2019t know how many pages",
    'open to suggestions',
  ]) assert.equal(isUndecided(t), true, t);
});

test('normal requirements are not mistaken for undecided statements', () => {
  for (const t of [
    'must use PostgreSQL',
    'Mayberry Cafe website',
    'Users should be able to browse products',
    'finish by 15 January 2027',
    'We will send the photos and logo',
    'class booking',
  ]) assert.equal(isUndecided(t), false, t);
});

test('a confirmed item backed by an undecided statement is downgraded to unclear', () => {
  const r = applyEvidenceRules({ status: 'confirmed', evidence: "We haven't decided on the database yet", flags: [] });
  assert.equal(r.status, 'unclear');
  assert.ok(r.flags.includes('undecided_statement'));
  assert.equal(applyEvidenceRules({ status: 'confirmed', evidence: 'must use PostgreSQL', flags: [] }).status, 'confirmed');
});

test('pipeline: the "database undecided" case no longer reaches the Confirmed part of the brief', async () => {
  const text = "We need an inventory web app for our shop. We haven't decided on the database yet. Staff should log in with a password.";
  const llm = async () => JSON.stringify({ projectType: 'web_app', requirements: [
    { name: 'Inventory web app', status: 'confirmed', evidence: 'inventory web app', reason: 'r' },
    { name: 'Database', status: 'confirmed', evidence: "We haven't decided on the database yet", reason: 'r' },
    { name: 'Staff login', status: 'confirmed', evidence: 'Staff should log in with a password', reason: 'r' },
  ] });
  const out = await analyze(text, { llm });
  const db = out.requirements.find((r) => r.name === 'Database');
  assert.equal(db.status, 'unclear');
  const confirmedSection = out.outputs.brief.split('## Unclear')[0];
  assert.ok(!confirmedSection.includes('decided on the database'));
  assert.ok(out.outputs.brief.includes('decided on the database')); // still shown, under Unclear
  assert.equal(out.summary.confirmed, 2);
});

test('reply merge: "we haven\'t decided" is partial even if the AI calls it answered', async () => {
  const text = 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.';
  const first = await analyze(text, { llm: async () => JSON.stringify({ projectType: 'ecommerce', requirements: [
    { name: 'Product browsing', status: 'confirmed', evidence: 'Users should be able to browse products', reason: 'r' },
    { name: 'Delivery deadline', status: 'unclear', evidence: 'quickly', reason: 'r' },
  ] }) });
  const llm = async () => JSON.stringify({ answers: [{ topic: 'timeline', outcome: 'answered', evidence: "we haven't decided on a date", summary: 's' }], additions: [] });
  const out = await merge({ text, projectType: 'ecommerce', requirements: first.requirements, replies: [], reply: "Sorry, we haven't decided on a date." }, { llm });
  assert.equal(out.changelog[0].type, 'partial_answer');
  assert.ok(out.openItems.some((o) => o.topic === 'timeline'));
});

test('question list gets shorter when most of the request is already confirmed', () => {
  assert.equal(questionLimit(0), 8);
  assert.equal(questionLimit(3), 8);
  assert.equal(questionLimit(4), 6);
  assert.equal(questionLimit(7), 6);
  assert.equal(questionLimit(8), 4);
  assert.equal(questionLimit(20), 4);
});

test('pipeline: a detailed request gets at most 4 questions and the rest are counted as held back', async () => {
  const text = 'Build a bakery website. Pages: Home, Menu, Contact, About. The menu lists cakes with prices. Deliver by 15 January 2027. We send photos. We send the logo. Use green and white. Host it on our own server. Budget is 20000 rupees.';
  const quotes = ['Pages: Home, Menu, Contact, About', 'The menu lists cakes with prices', 'by 15 January 2027', 'We send photos', 'We send the logo', 'green and white', 'Host it on our own server', 'Budget is 20000 rupees'];
  const llm = async () => JSON.stringify({ projectType: 'website', requirements: quotes.map((q, i) => ({ name: 'Item ' + i, status: 'confirmed', evidence: q, reason: 'r' })) });
  const out = await analyze(text, { llm });
  assert.equal(out.summary.confirmed, 8);
  assert.ok(out.questions.length <= 4);
  assert.ok(out.moreQuestions >= 0);
});

test('prompts contain the new rules', () => {
  assert.match(SYSTEM_PROMPT, /undecided, unknown or left open/);
  assert.match(SYSTEM_PROMPT, /background facts/);
  assert.match(MERGE_PROMPT, /"partial", never "answered"/);
});
