import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { callOpenAICompatible } from '../src/services/llm.js';

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

const reply = (obj, status = 200) => ({ ok: status < 400, status, text: async () => (typeof obj === 'string' ? obj : JSON.stringify(obj)) });

function env() {
  process.env.LLM_BASE_URL = 'https://api.example.com/v1/';
  process.env.LLM_MODEL = 'test-model';
  process.env.LLM_API_KEY = 'secret';
}

test('openai-compatible call sends the right request and reads the reply', async () => {
  env();
  let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return reply({ choices: [{ message: { content: '{"ok":true}' } }] }); };
  const out = await callOpenAICompatible({ system: 'S', user: 'U' });
  assert.equal(out, '{"ok":true}');
  assert.equal(seen.url, 'https://api.example.com/v1/chat/completions');
  assert.equal(seen.init.headers.Authorization, 'Bearer secret');
  const body = JSON.parse(seen.init.body);
  assert.equal(body.model, 'test-model');
  assert.equal(body.messages[0].role, 'system');
  assert.equal(body.messages[1].content, 'U');
});

test('retries without JSON mode when the model does not support it', async () => {
  env();
  const bodies = [];
  globalThis.fetch = async (_u, init) => {
    bodies.push(JSON.parse(init.body));
    return bodies.length === 1
      ? reply({ error: { message: 'response_format is not supported by this model' } }, 400)
      : reply({ choices: [{ message: { content: '{"ok":true}' } }] });
  };
  const out = await callOpenAICompatible({ system: 'S', user: 'U' });
  assert.equal(out, '{"ok":true}');
  assert.ok(bodies[0].response_format);
  assert.equal(bodies[1].response_format, undefined);
});

test('other errors are surfaced without the request text', async () => {
  env();
  globalThis.fetch = async () => reply({ error: 'rate limited' }, 429);
  await assert.rejects(() => callOpenAICompatible({ system: 'S', user: 'SECRET CLIENT TEXT' }), (e) => /429/.test(e.message) && !/SECRET CLIENT TEXT/.test(e.message));
});

test('missing configuration gives a clear error', async () => {
  delete process.env.LLM_BASE_URL; delete process.env.LLM_MODEL;
  await assert.rejects(() => callOpenAICompatible({ system: 'S', user: 'U' }), /LLM_BASE_URL/);
});
