import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createMemoryStore } from '../src/store.js';
import { analyze } from '../src/services/analyze.js';
import { applyAnswers, merge } from '../src/services/merge.js';
import { buildLinkDoc, normalizeAnswers, ownerMatches, publicView, AnswerError } from '../src/services/links.js';

const TEXT = 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.';
const modelJson = (reqs) => JSON.stringify({ projectType: 'ecommerce', requirements: reqs });
const BASE = [
  { name: 'Product browsing', status: 'confirmed', evidence: 'Users should be able to browse products', reason: 'r' },
  { name: 'Design expectations', status: 'unclear', evidence: 'modern', reason: 'r' },
  { name: 'Delivery deadline', status: 'unclear', evidence: 'quickly', reason: 'r' },
  { name: 'Payment method', status: 'missing', evidence: null, reason: 'r' },
];
const first = () => analyze(TEXT, { llm: async () => modelJson(BASE) });

// ---------------- link rules ----------------
const QS = [
  { topic: 'timeline', text: 'You wrote "quickly". What is the deadline?', options: ['Within 1 week', 'A specific date (please give it)'] },
  { topic: 'payments', text: 'Which payment methods should be supported?', options: [] },
];
const mkDoc = () => buildLinkDoc({ title: 'Shop', questions: QS }, { ttlDays: 7, now: 1_000_000 });

test('a link stores only a hash of the owner key and lasts the chosen time', () => {
  const { doc, ownerKey } = mkDoc();
  assert.ok(ownerKey.length >= 20 && doc.id.length >= 20);
  assert.ok(!JSON.stringify(doc).includes(ownerKey));
  assert.equal(ownerMatches(doc, ownerKey), true);
  assert.equal(ownerMatches(doc, 'wrong'), false);
  assert.equal(ownerMatches(doc, ''), false);
  assert.equal(doc.expiresAt, 1_000_000 + 7 * 86400000);
  assert.ok(doc.purgeAt > doc.expiresAt);
});

test('the client view shows only the questions and options', () => {
  const { doc } = mkDoc();
  const v = publicView(doc);
  assert.deepEqual(Object.keys(v).sort(), ['answered', 'expiresAt', 'previous', 'questions', 'title']);
  assert.deepEqual(v.questions.map((q) => Object.keys(q).sort()), [['id', 'options', 'text'], ['id', 'options', 'text']]);
  assert.ok(!JSON.stringify(v).includes('topic')); // internal fields never reach the client
});

test('answers are checked against the questions that were asked', () => {
  const { doc } = mkDoc();
  const a = normalizeAnswers(doc, [
    { questionId: 'q1', option: 'Within 1 week' },
    { questionId: 'q2', text: '  Stripe   and\nUPI ' },
  ]);
  assert.deepEqual(a.map((x) => [x.questionId, x.value, x.kind]), [['q1', 'Within 1 week', 'option'], ['q2', 'Stripe and UPI', 'typed']]);
  assert.throws(() => normalizeAnswers(doc, [{ questionId: 'q9', text: 'x' }]), AnswerError);
  assert.throws(() => normalizeAnswers(doc, [{ questionId: 'q1', option: 'Within 1 year' }]), AnswerError);
});

test('"please describe" options need typed text, and empty answers are skipped', () => {
  const { doc } = mkDoc();
  assert.equal(normalizeAnswers(doc, [{ questionId: 'q1', option: 'A specific date (please give it)' }]).length, 0);
  const typed = normalizeAnswers(doc, [{ questionId: 'q1', option: 'A specific date (please give it)', text: 'by 20 January 2027' }]);
  assert.equal(typed[0].value, 'by 20 January 2027');
  assert.equal(typed[0].kind, 'typed');
  assert.equal(normalizeAnswers(doc, [{ questionId: 'q2', text: '   ' }]).length, 0);
});

// ---------------- applying answers (no AI) ----------------
test('client answers move items to Confirmed using the client\'s own words, with no AI call', async () => {
  const f = await first();
  const answers = [
    { topic: 'timeline', value: 'by 20 January 2027', kind: 'typed' },
    { topic: 'design', value: 'Minimal and clean', kind: 'option' },
    { topic: 'payments', value: 'Stripe and UPI', kind: 'typed' },
  ];
  const out = applyAnswers({ text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [] }, answers, { now: () => new Date('2026-12-14T09:00:00Z') });
  const by = Object.fromEntries(out.requirements.map((r) => [r.name, r]));
  assert.equal(by['Delivery deadline'].status, 'confirmed');
  assert.equal(by['Delivery deadline'].evidence, 'by 20 January 2027');
  assert.equal(by['Delivery deadline'].supersedes.evidence, 'quickly');
  assert.equal(by['Delivery deadline'].answerKind, 'typed');
  assert.equal(by['Design expectations'].answerKind, 'option');
  assert.equal(by['Payment method'].evidence, 'Stripe and UPI');
  assert.equal(out.answeredCount, 3);
  assert.equal(out.replyText, 'by 20 January 2027\nMinimal and clean\nStripe and UPI');
  for (const r of out.requirements.filter((x) => x.source === 'client_reply')) assert.equal(out.replyText.slice(r.span.start, r.span.end), r.evidence);
  assert.equal(out.changelog.filter((c) => c.type === 'resolved').length, 3);
  assert.ok(out.changelog.every((c) => c.via === 'link'));
  assert.match(out.outputs.brief, /client answered: "by 20 January 2027"/);
  assert.match(out.outputs.brief, /client selected: "Minimal and clean"/);
});

test('picking a suggested option settles the item, even if its words look vague when typed', async () => {
  const f = await first();
  const pick = applyAnswers({ text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [] }, [{ topic: 'design', value: 'Minimal and clean', kind: 'option' }]);
  assert.equal(pick.requirements.find((r) => r.name === 'Design expectations').status, 'confirmed');
  const typed = applyAnswers({ text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [] }, [{ topic: 'design', value: 'Minimal and clean', kind: 'typed' }]);
  assert.equal(typed.requirements.find((r) => r.name === 'Design expectations').status, 'unclear'); // typed vague wording stays open
});

test('vague or too-short answers stay open, and answers for closed topics are ignored', async () => {
  const f = await first();
  const answers = [
    { topic: 'timeline', value: 'soon', kind: 'typed' },
    { topic: 'payments', value: 'ok', kind: 'typed' },
    { topic: 'not-a-topic', value: 'Whatever you like', kind: 'typed' },
  ];
  const out = applyAnswers({ text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [] }, answers);
  assert.deepEqual(out.changelog.map((c) => c.type), ['partial_answer', 'partial_answer']);
  assert.ok(out.openItems.some((o) => o.topic === 'timeline'));
  assert.equal(out.answeredCount, 2);
});

test('link answers and pasted replies work together over several rounds', async () => {
  const f = await first();
  const r1 = applyAnswers({ text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [] }, [{ topic: 'timeline', value: 'by 20 January 2027', kind: 'typed' }]);
  const llm = async () => JSON.stringify({ answers: [{ topic: 'payments', outcome: 'answered', evidence: 'Stripe and UPI', summary: 's' }], additions: [] });
  const r2 = await merge({ text: TEXT, projectType: f.projectType, requirements: r1.requirements, replies: [r1.replyText], reply: 'We will use Stripe and UPI.' }, { llm });
  const by = Object.fromEntries(r2.requirements.map((r) => [r.name, r]));
  assert.equal(by['Delivery deadline'].status, 'confirmed'); // round 1 (link) item re-verified against its reply text
  assert.equal(by['Delivery deadline'].replyRound, 1);
  assert.equal(by['Payment method'].replyRound, 2);
});

test('applying answers cannot be forged by sending a fake reply text', async () => {
  const f = await first();
  const fake = { name: 'Ghost', status: 'confirmed', evidence: 'anything at all', source: 'client_reply', replyRound: 1, answerKind: 'typed' };
  const out = applyAnswers({ text: TEXT, projectType: f.projectType, requirements: [...f.requirements, fake], replies: [] }, [{ topic: 'timeline', value: 'by 20 January 2027', kind: 'typed' }]);
  assert.equal(out.requirements.find((r) => r.name === 'Ghost').status, 'needs_review');
});

// ---------------- merge keeps support-check results and masks the reply ----------------
test('items held back by the support check survive a later merge with their reason', async () => {
  const f = await analyze(TEXT, {
    llm: async () => modelJson([...BASE, { name: 'Online store', status: 'confirmed', evidence: 'e-commerce website', reason: 'r' }]),
    supportLlm: async () => JSON.stringify({ verdicts: [{ id: 'c1', verdict: 'background', reason: 'Just the type of site.' }] }),
  });
  const held = f.requirements.find((r) => r.name === 'Online store');
  assert.equal(held.status, 'needs_review');
  const out = applyAnswers({ text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [] }, [{ topic: 'timeline', value: 'by 20 January 2027', kind: 'typed' }]);
  const after = out.requirements.find((r) => r.name === 'Online store');
  assert.equal(after.status, 'needs_review');
  assert.equal(after.supportCheck.reason, 'Just the type of site.');
  assert.equal(after.evidence, 'e-commerce website');
});

test('the AI reading a reply never sees personal details, and the answer is restored', async () => {
  const f = await first();
  const REPLY = 'Hi Priya, deliver by 20 January 2027. Call 98765 43210 if anything is unclear. Payments through Stripe and UPI.';
  let sent = '';
  const llm = async ({ user }) => {
    sent = user;
    return JSON.stringify({ answers: [{ topic: 'timeline', outcome: 'answered', evidence: 'deliver by 20 January 2027', summary: 's' }], additions: [{ name: 'Phone contact', status: 'confirmed', evidence: 'Call [PHONE_1] if anything is unclear', reason: 'r' }] });
  };
  const out = await merge({ text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [], reply: REPLY }, { llm });
  assert.ok(!sent.includes('Priya') && !sent.includes('98765'));
  assert.ok(sent.includes('[NAME_1]') && sent.includes('[PHONE_1]'));
  const phone = out.requirements.find((r) => r.name === 'Phone contact');
  assert.equal(phone.evidence, 'Call 98765 43210 if anything is unclear');
  assert.equal(REPLY.slice(phone.span.start, phone.span.end), phone.evidence);
  assert.equal(out.requirements.find((r) => r.name === 'Delivery deadline').evidence, 'deliver by 20 January 2027');
  assert.ok(!/\[(EMAIL|PHONE|LINK|ADDRESS|NAME)_\d+\]/.test(JSON.stringify(out)));
});

// ---------------- HTTP ----------------
async function withApp(fn, over = {}) {
  const store = createMemoryStore();
  const f = await first();
  const app = createApp({ store, enableLinks: true, clientDist: '/nonexistent', generalLimit: { windowMs: 60000, max: 500 }, ...over });
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  const j = (path, method = 'GET', body, headers = {}) => fetch(base + path, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: body ? JSON.stringify(body) : undefined });
  try { await fn({ j, f, store }); } finally { server.close(); }
}

test('HTTP: create a link, the client answers, the owner reads and applies the answers', async () => {
  await withApp(async ({ j, f }) => {
    const c = await j('/api/links', 'POST', { title: 'Shop', questions: QS });
    assert.equal(c.status, 201);
    const { id, ownerKey, path, durable } = await c.json();
    assert.equal(path, '/answer/' + id);
    assert.equal(durable, false); // in-memory store

    const pub = await (await j('/api/links/' + id + '/public')).json();
    assert.equal(pub.questions.length, 2);
    assert.equal(pub.answered, false);
    assert.ok(!JSON.stringify(pub).includes(ownerKey));

    // the owner cannot be impersonated
    assert.equal((await j('/api/links/' + id + '/answers', 'GET', null, { 'x-owner-key': 'wrong' })).status, 404);
    assert.equal((await j('/api/links/' + id + '/answers')).status, 404);
    const waiting = await (await j('/api/links/' + id + '/answers', 'GET', null, { 'x-owner-key': ownerKey })).json();
    assert.equal(waiting.status, 'waiting');

    const sub = await j('/api/links/' + id + '/answers', 'POST', { answers: [{ questionId: 'q1', text: 'by 20 January 2027' }, { questionId: 'q2', text: 'Stripe and UPI' }] });
    assert.equal(sub.status, 200);
    const seen = await (await j('/api/links/' + id + '/answers', 'GET', null, { 'x-owner-key': ownerKey })).json();
    assert.equal(seen.status, 'answered');
    assert.equal(seen.answeredCount, 2);
    assert.equal(seen.answers[0].question, QS[0].text);

    const applied = await j('/api/links/' + id + '/apply', 'POST', { text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [] }, { 'x-owner-key': ownerKey });
    assert.equal(applied.status, 200);
    const body = await applied.json();
    assert.equal(body.answeredCount, 2);
    assert.equal(body.requirements.find((r) => r.name === 'Delivery deadline').status, 'confirmed');
    assert.equal(body.replyText, 'by 20 January 2027\nStripe and UPI');
    // applying needs the owner key too
    assert.equal((await j('/api/links/' + id + '/apply', 'POST', { text: TEXT, projectType: f.projectType, requirements: f.requirements, replies: [] })).status, 404);
  });
});

test('HTTP: bad submissions are rejected, expired links are gone, owners can revoke', async () => {
  let t = 1_000_000_000_000;
  const store = createMemoryStore({ now: () => t }); // the store and the app share one fake clock
  await withApp(async ({ j }) => {
    const { id, ownerKey } = await (await j('/api/links', 'POST', { questions: QS })).json();
    assert.equal((await j('/api/links/' + id + '/answers', 'POST', { answers: [{ questionId: 'q9', text: 'x' }] })).status, 400);
    assert.equal((await j('/api/links/' + id + '/answers', 'POST', { answers: [{ questionId: 'q1', option: 'Within 1 year' }] })).status, 400);
    assert.equal((await j('/api/links/' + id + '/answers', 'POST', { answers: [{ questionId: 'q1', text: '   ' }] })).status, 400);
    assert.equal((await j('/api/links/not-a-real-id/public')).status, 404);
    assert.equal((await j('/api/links', 'POST', { questions: [] })).status, 400);

    t += 8 * 86400000; // eight days later: expired for the client, still readable by the owner
    assert.equal((await j('/api/links/' + id + '/public')).status, 410);
    assert.equal((await j('/api/links/' + id + '/answers', 'POST', { answers: [{ questionId: 'q1', text: 'by Friday' }] })).status, 410);
    assert.equal((await j('/api/links/' + id + '/answers', 'GET', null, { 'x-owner-key': ownerKey })).status, 200);

    assert.equal((await j('/api/links/' + id, 'DELETE', null, { 'x-owner-key': 'wrong' })).status, 404);
    assert.equal((await j('/api/links/' + id, 'DELETE', null, { 'x-owner-key': ownerKey })).status, 204);
    assert.equal((await j('/api/links/' + id + '/public')).status, 404);
  }, { now: () => t, store });
});

test('HTTP: mask preview shows what would be hidden and never calls the AI', async () => {
  await withApp(async ({ j }) => {
    const r = await j('/api/mask-preview', 'POST', { text: 'Hi Priya,\nMail priya@example.com please.' });
    const body = await r.json();
    assert.ok(!body.masked.includes('priya@example.com') && !body.masked.includes('Priya'));
    assert.equal(body.total, 2);
    assert.equal((await j('/api/mask-preview', 'POST', { text: '  ' })).status, 400);
  });
});
