import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { AnalyzeInput, MergeInput, SaveBriefInput, UpdateBriefInput } from './schemas.js';
import { analyze, AnalysisError } from './services/analyze.js';
import { merge } from './services/merge.js';
import { createRateLimiter, createDailyCap } from './limits.js';
import { createMemoryStore, isValidId } from './store.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp({
  analyzeFn = analyze,
  mergeFn = merge,
  store = createMemoryStore(),
  clientDist = process.env.CLIENT_DIST || path.resolve(here, '../../client/dist'),
  aiLimit = { windowMs: 60000, max: Number(process.env.RATE_LIMIT_PER_MIN) || 10 },
  generalLimit = { windowMs: 60000, max: 60 },
  dailyCap = Number(process.env.DAILY_AI_CALL_CAP) || 0,
  now = () => Date.now(),
} = {}) {
  const app = express();
  const tp = process.env.TRUST_PROXY;
  if (tp) app.set('trust proxy', /^\d+$/.test(tp) ? Number(tp) : tp);

  app.use(helmet({ contentSecurityPolicy: { useDefaults: true, directives: { 'upgrade-insecure-requests': null } } }));
  app.use(cors({ origin: process.env.CLIENT_ORIGIN || true }));
  app.use(express.json({ limit: '300kb' }));

  const aiGuard = [createRateLimiter({ ...aiLimit, now }), createDailyCap({ cap: dailyCap, now })];
  const generalGuard = createRateLimiter({ ...generalLimit, now });

  app.get('/api/health', (_req, res) => res.json({ ok: true, mock: process.env.MOCK_LLM === 'true', storage: store.kind }));

  app.post('/api/analyze', ...aiGuard, async (req, res) => {
    const input = AnalyzeInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.issues[0].message });
    try {
      res.json(await analyzeFn(input.data.text));
    } catch (e) { fail(res, e); }
  });

  app.post('/api/merge', ...aiGuard, async (req, res) => {
    const input = MergeInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.issues[0].message });
    try {
      res.json(await mergeFn(input.data));
    } catch (e) { fail(res, e); }
  });

  // ----- optional saving (only when the user clicks Save) -----
  app.post('/api/briefs', generalGuard, async (req, res) => {
    const input = SaveBriefInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.issues[0].message });
    try { res.status(201).json(await store.create(input.data)); } catch (e) { fail(res, e); }
  });
  app.get('/api/briefs/:id', generalGuard, async (req, res) => {
    if (!isValidId(req.params.id)) return res.status(404).json({ error: 'Brief not found.' });
    try {
      const d = await store.get(req.params.id);
      d ? res.json(d) : res.status(404).json({ error: 'Brief not found.' });
    } catch (e) { fail(res, e); }
  });
  app.put('/api/briefs/:id', generalGuard, async (req, res) => {
    const input = UpdateBriefInput.safeParse(req.body);
    if (!input.success || !isValidId(req.params.id)) return res.status(400).json({ error: 'Invalid request.' });
    try {
      const d = await store.update(req.params.id, input.data.state);
      d ? res.json({ id: req.params.id, version: d.version }) : res.status(404).json({ error: 'Brief not found.' });
    } catch (e) { fail(res, e); }
  });
  app.delete('/api/briefs/:id', generalGuard, async (req, res) => {
    if (!isValidId(req.params.id)) return res.status(404).json({ error: 'Brief not found.' });
    try { (await store.remove(req.params.id)) ? res.status(204).end() : res.status(404).json({ error: 'Brief not found.' }); } catch (e) { fail(res, e); }
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Not found.' }));

  // ----- serve the built React app from the same service (one deployment) -----
  if (clientDist && fs.existsSync(path.join(clientDist, 'index.html'))) {
    app.use(express.static(clientDist));
    app.get(/^\/(?!api\/).*/, (_req, res) => res.sendFile(path.join(clientDist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON.' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Request is too large.' });
    console.error('unhandled error:', err.message);
    res.status(500).json({ error: 'Something went wrong.' });
  });

  return app;
}

function fail(res, e) {
  if (e instanceof AnalysisError) return res.status(502).json({ error: e.message });
  console.error('request failed:', e.message); // never log request text
  res.status(500).json({ error: 'Something went wrong while processing the request.' });
}
