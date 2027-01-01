import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { AnalyzeInput, MergeInput, SaveBriefInput, UpdateBriefInput, LinkCreateInput, AnswerSubmitInput, ApplyAnswersInput } from './schemas.js';
import { analyze, AnalysisError } from './services/analyze.js';
import { merge, applyAnswers } from './services/merge.js';
import { createMasker } from './services/mask.js';
import { buildLinkDoc, ownerMatches, isExpired, publicView, normalizeAnswers, ownerView, AnswerError } from './services/links.js';
import { createRateLimiter, createDailyCap } from './limits.js';
import { createMemoryStore, isValidId } from './store.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export function createApp({
  analyzeFn = analyze,
  mergeFn = merge,
  applyFn = applyAnswers,
  store = createMemoryStore(),
  clientDist = process.env.CLIENT_DIST || path.resolve(here, '../../client/dist'),
  aiLimit = { windowMs: 60000, max: Number(process.env.RATE_LIMIT_PER_MIN) || 10 },
  generalLimit = { windowMs: 60000, max: 60 },
  dailyCap = Number(process.env.DAILY_AI_CALL_CAP) || 0,
  linkTtlDays = Number(process.env.LINK_TTL_DAYS) || 7,
  enableLinks = process.env.ENABLE_LINKS !== 'false', // set ENABLE_LINKS=false to switch client answer links off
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
      res.json(await analyzeFn(input.data.text, { mask: input.data.mask, check: input.data.check }));
    } catch (e) { fail(res, e); }
  });

  app.post('/api/merge', ...aiGuard, async (req, res) => {
    const input = MergeInput.safeParse(req.body);
    if (!input.success) return res.status(400).json({ error: input.error.issues[0].message });
    try {
      res.json(await mergeFn(input.data));
    } catch (e) { fail(res, e); }
  });

  // ----- privacy shield preview: what would be hidden before the AI sees the text (no AI call) -----
  app.post('/api/mask-preview', generalGuard, (req, res) => {
    const text = req.body && typeof req.body.text === 'string' ? req.body.text.slice(0, 8000) : '';
    if (!text.trim()) return res.status(400).json({ error: 'Nothing to preview.' });
    const r = createMasker().mask(text);
    res.json({ masked: r.masked, counts: r.counts, total: r.total });
  });

  if (enableLinks) {
    // ----- client answer links -----
    const ownerKeyOf = (req) => req.get('x-owner-key') || '';
    const notFound = (res) => res.status(404).json({ error: 'This link was not found.' });
    const getOwned = async (req, res) => {
      if (!isValidId(req.params.id)) { notFound(res); return null; }
      const doc = await store.getLink(req.params.id);
      if (!doc || !ownerMatches(doc, ownerKeyOf(req))) { notFound(res); return null; }
      return doc;
    };

    app.post('/api/links', generalGuard, async (req, res) => {
      const input = LinkCreateInput.safeParse(req.body);
      if (!input.success) return res.status(400).json({ error: input.error.issues[0].message });
      try {
        const { doc, ownerKey } = buildLinkDoc(input.data, { ttlDays: linkTtlDays, now: now() });
        await store.createLink(doc);
        res.status(201).json({ id: doc.id, ownerKey, path: '/answer/' + doc.id, expiresAt: doc.expiresAt, questionCount: doc.questions.length, durable: store.kind === 'mongo' });
      } catch (e) { fail(res, e); }
    });

    app.get('/api/links/:id/public', generalGuard, async (req, res) => {
      if (!isValidId(req.params.id)) return notFound(res);
      try {
        const doc = await store.getLink(req.params.id);
        if (!doc) return notFound(res);
        if (isExpired(doc, now())) return res.status(410).json({ error: 'This link has expired. Please ask for a new one.' });
        res.json(publicView(doc));
      } catch (e) { fail(res, e); }
    });

    app.post('/api/links/:id/answers', generalGuard, async (req, res) => {
      const input = AnswerSubmitInput.safeParse(req.body);
      if (!input.success || !isValidId(req.params.id)) return res.status(400).json({ error: 'Please check your answers and try again.' });
      try {
        const doc = await store.getLink(req.params.id);
        if (!doc) return notFound(res);
        if (isExpired(doc, now())) return res.status(410).json({ error: 'This link has expired. Please ask for a new one.' });
        const answers = normalizeAnswers(doc, input.data.answers);
        if (answers.length === 0) return res.status(400).json({ error: 'Please answer at least one question.' });
        await store.saveAnswers(doc.id, answers, now());
        res.json({ ok: true, saved: answers.length });
      } catch (e) {
        if (e instanceof AnswerError) return res.status(400).json({ error: e.message });
        fail(res, e);
      }
    });

    app.get('/api/links/:id/answers', generalGuard, async (req, res) => {
      try {
        const doc = await getOwned(req, res);
        if (doc) res.json(ownerView(doc, now()));
      } catch (e) { fail(res, e); }
    });

    // Apply the client's answers to the brief. No AI is used: their own words become the evidence.
    app.post('/api/links/:id/apply', generalGuard, async (req, res) => {
      const input = ApplyAnswersInput.safeParse(req.body);
      if (!input.success) return res.status(400).json({ error: input.error.issues[0].message });
      try {
        const doc = await getOwned(req, res);
        if (!doc) return;
        res.json(applyFn(input.data, doc.answers));
      } catch (e) { fail(res, e); }
    });

    app.delete('/api/links/:id', generalGuard, async (req, res) => {
      try {
        const doc = await getOwned(req, res);
        if (!doc) return;
        await store.removeLink(doc.id);
        res.status(204).end();
      } catch (e) { fail(res, e); }
    });
  }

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
