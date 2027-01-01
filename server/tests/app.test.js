import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';
import { createMemoryStore } from '../src/store.js';

const TEXT = 'Build a modern e-commerce website quickly. Users should be able to browse products and purchase them.';
const fakeResult = { projectType: 'ecommerce', requirements: [], summary: {} };

async function withServer(app, fn) {
  const server = app.listen(0);
  const base = 'http://127.0.0.1:' + server.address().port;
  try { await fn(base); } finally { server.close(); }
}
const post = (base, url, body) => fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

const mk = (over = {}) => createApp({ analyzeFn: async () => fakeResult, mergeFn: async () => fakeResult, clientDist: '/nonexistent', ...over });

test('security headers are set and x-powered-by is hidden', async () => {
  await withServer(mk(), async (base) => {
    const r = await fetch(base + '/api/health');
    assert.equal(r.status, 200);
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(r.headers.get('x-powered-by'), null);
    assert.equal((await r.json()).ok, true);
  });
});

test('invalid JSON gives a JSON 400, unknown API route gives a JSON 404', async () => {
  await withServer(mk(), async (base) => {
    const bad = await fetch(base + '/api/analyze', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{not json' });
    assert.equal(bad.status, 400);
    assert.equal((await bad.json()).error, 'Invalid JSON.');
    const nf = await fetch(base + '/api/nope');
    assert.equal(nf.status, 404);
    assert.equal((await nf.json()).error, 'Not found.');
  });
});

test('analyze and merge validate their input', async () => {
  await withServer(mk(), async (base) => {
    assert.equal((await post(base, '/api/analyze', { text: 'short' })).status, 400);
    assert.equal((await post(base, '/api/analyze', { text: 'x'.repeat(9000) })).status, 400);
    assert.equal((await post(base, '/api/merge', { text: TEXT })).status, 400);
    assert.equal((await post(base, '/api/merge', { text: TEXT, requirements: [{ name: 'a', status: 'confirmed' }], reply: '' })).status, 400);
    const ok = await post(base, '/api/merge', { text: TEXT, requirements: [{ name: 'a', status: 'unclear', evidence: 'modern' }], reply: 'Deliver by 20 January 2027.' });
    assert.equal(ok.status, 200);
  });
});

test('rate limit returns 429 with Retry-After', async () => {
  await withServer(mk({ aiLimit: { windowMs: 60000, max: 2 } }), async (base) => {
    assert.equal((await post(base, '/api/analyze', { text: TEXT })).status, 200);
    assert.equal((await post(base, '/api/analyze', { text: TEXT })).status, 200);
    const third = await post(base, '/api/analyze', { text: TEXT });
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) >= 1);
  });
});

test('daily AI cap returns 503 once exceeded and is shared by analyze and merge', async () => {
  await withServer(mk({ dailyCap: 2 }), async (base) => {
    assert.equal((await post(base, '/api/analyze', { text: TEXT })).status, 200);
    assert.equal((await post(base, '/api/merge', { text: TEXT, requirements: [{ name: 'a', status: 'unclear', evidence: 'modern' }], reply: 'Deliver by Friday please.' })).status, 200);
    assert.equal((await post(base, '/api/analyze', { text: TEXT })).status, 503);
  });
});

test('AI failures return a safe message and never echo the request text', async () => {
  const app = mk({ analyzeFn: async () => { throw new Error('boom: ' + TEXT); } });
  const log = console.error; console.error = () => {};
  try {
    await withServer(app, async (base) => {
      const r = await post(base, '/api/analyze', { text: TEXT });
      assert.equal(r.status, 500);
      const body = await r.text();
      assert.ok(!body.includes('modern'));
    });
  } finally { console.error = log; }
});

test('saved briefs: create, read, update (versioned), delete', async () => {
  await withServer(mk({ store: createMemoryStore() }), async (base) => {
    const c = await post(base, '/api/briefs', { title: 'Bakery', text: TEXT, state: { step: 1 } });
    assert.equal(c.status, 201);
    const { id } = await c.json();
    const g = await (await fetch(base + '/api/briefs/' + id)).json();
    assert.equal(g.state.step, 1);
    assert.equal(g.version, 1);
    const u = await fetch(base + '/api/briefs/' + id, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: { step: 2 } }) });
    assert.equal((await u.json()).version, 2);
    const g2 = await (await fetch(base + '/api/briefs/' + id)).json();
    assert.equal(g2.history.length, 1);
    assert.equal(g2.history[0].state.step, 1);
    assert.equal((await fetch(base + '/api/briefs/' + id, { method: 'DELETE' })).status, 204);
    assert.equal((await fetch(base + '/api/briefs/' + id)).status, 404);
    assert.equal((await fetch(base + '/api/briefs/bad!id')).status, 404);
  });
});

test('serves the built React app and falls back to index.html for client routes', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'br-dist-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<html><body>BriefReady UI</body></html>');
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1)');
  await withServer(mk({ clientDist: dir }), async (base) => {
    assert.match(await (await fetch(base + '/')).text(), /BriefReady UI/);
    assert.match(await (await fetch(base + '/review/123')).text(), /BriefReady UI/);
    assert.equal((await fetch(base + '/assets/app.js')).status, 200);
    assert.equal((await fetch(base + '/api/nope')).status, 404); // API 404s are never swallowed by the SPA fallback
  });
});
