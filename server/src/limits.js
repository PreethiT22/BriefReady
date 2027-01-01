// Simple in-memory protections. Good enough for a single free-tier instance.

export function createRateLimiter({ windowMs = 60000, max = 10, now = () => Date.now() } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const t = now();
    if (hits.size > 5000) for (const [k, v] of hits) if (v.resetAt <= t) hits.delete(k);
    const key = req.ip || 'unknown';
    let h = hits.get(key);
    if (!h || h.resetAt <= t) { h = { count: 0, resetAt: t + windowMs }; hits.set(key, h); }
    h.count += 1;
    if (h.count > max) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((h.resetAt - t) / 1000))));
      return res.status(429).json({ error: 'Too many requests. Please wait a minute and try again.' });
    }
    next();
  };
}

// Protects a free AI quota from being drained. cap <= 0 means unlimited.
export function createDailyCap({ cap = 0, now = () => Date.now() } = {}) {
  let day = new Date(now()).toISOString().slice(0, 10);
  let count = 0;
  return (_req, res, next) => {
    if (cap <= 0) return next();
    const today = new Date(now()).toISOString().slice(0, 10);
    if (today !== day) { day = today; count = 0; }
    if (count >= cap) return res.status(503).json({ error: 'The demo has reached its daily limit. Please try again tomorrow.' });
    count += 1;
    next();
  };
}
