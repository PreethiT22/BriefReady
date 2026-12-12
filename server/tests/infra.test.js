import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { createRateLimiter, createDailyCap } from '../src/limits.js';
import { createMemoryStore } from '../src/store.js';
import { callLLM } from '../src/services/llm.js';

function run(mw, ip = '1.1.1.1') {
  let status = 200; let nexted = false;
  const res = { set() {}, status(s) { status = s; return this; }, json() { return this; } };
  mw({ ip }, res, () => { nexted = true; });
  return { status, nexted };
}

test('rate limiter blocks after max and resets after the window', () => {
  let t = 0;
  const rl = createRateLimiter({ windowMs: 1000, max: 2, now: () => t });
  assert.ok(run(rl).nexted); assert.ok(run(rl).nexted);
  assert.equal(run(rl).status, 429);
  assert.ok(run(rl, '2.2.2.2').nexted); // other clients unaffected
  t = 1001;
  assert.ok(run(rl).nexted);
});

test('daily cap blocks after the cap and resets the next UTC day; 0 means unlimited', () => {
  let t = Date.parse('2026-12-12T10:00:00Z');
  const cap = createDailyCap({ cap: 2, now: () => t });
  assert.ok(run(cap).nexted); assert.ok(run(cap).nexted);
  assert.equal(run(cap).status, 503);
  t = Date.parse('2026-12-13T00:00:01Z');
  assert.ok(run(cap).nexted);
  const unlimited = createDailyCap({ cap: 0 });
  for (let i = 0; i < 50; i++) assert.ok(run(unlimited).nexted);
});

test('memory store expires briefs after the retention period and caps history', async () => {
  let t = 1_000_000;
  const store = createMemoryStore({ retentionDays: 1, now: () => t });
  const { id } = await store.create({ title: 't', text: 'x'.repeat(30), state: { n: 0 } });
  for (let i = 1; i <= 25; i++) await store.update(id, { n: i });
  const d = await store.get(id);
  assert.equal(d.version, 26);
  assert.equal(d.history.length, 20);
  t += 2 * 86400000;
  assert.equal(await store.get(id), null);
});

// ---- AI provider fallback ----
const realFetch = globalThis.fetch;
const saved = { ...process.env };
afterEach(() => { globalThis.fetch = realFetch; process.env = { ...saved }; });
const ok = (content) => ({ ok: true, status: 200, text: async () => JSON.stringify({ choices: [{ message: { content } }] }) });
const bad = (status) => ({ ok: false, status, text: async () => 'upstream error' });

function configure(withFallback) {
  delete process.env.MOCK_LLM;
  process.env.LLM_PROVIDER = 'openai';
  process.env.LLM_BASE_URL = 'https://primary.test/v1';
  process.env.LLM_MODEL = 'm1';
  if (withFallback) { process.env.FALLBACK_LLM_BASE_URL = 'https://fallback.test/v1'; process.env.FALLBACK_LLM_MODEL = 'm2'; }
  else { delete process.env.FALLBACK_LLM_BASE_URL; delete process.env.FALLBACK_LLM_MODEL; }
}

test('falls back to the second provider when the first fails', async () => {
  configure(true);
  const calls = [];
  globalThis.fetch = async (url) => { calls.push(url); return url.startsWith('https://primary.test') ? bad(429) : ok('{"from":"fallback"}'); };
  const out = await callLLM({ system: 's', user: 'u' });
  assert.equal(out, '{"from":"fallback"}');
  assert.ok(calls.some((u) => u.startsWith('https://fallback.test')));
});

test('without a fallback the original error is raised', async () => {
  configure(false);
  globalThis.fetch = async () => bad(500);
  await assert.rejects(() => callLLM({ system: 's', user: 'u' }), /500/);
});

test('mock mode answers the merge step without calling any AI', async () => {
  process.env.MOCK_LLM = 'true';
  globalThis.fetch = async () => { throw new Error('should not be called'); };
  const user = 'Open questions:\n- topic "timeline": When?\n\n<reply>\nPlease deliver by 20 January 2027. Thanks.\n</reply>';
  const out = JSON.parse(await callLLM({ system: "You help a freelancer read a client's reply to clarifying questions.", user }));
  assert.equal(out.answers[0].topic, 'timeline');
  assert.equal(out.answers[0].evidence, 'Please deliver by 20 January 2027');
});
