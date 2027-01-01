// Client answer links.
// The freelancer creates a private link. The client opens it, sees ONLY the open questions, picks a suggested
// answer or types their own, and submits. The client never sees the request, the brief or anything else.
// Capabilities: the link id lets the client answer; the owner key (shown once, stored only as a hash) lets the
// freelancer read the answers, apply them and revoke the link.
import crypto from 'node:crypto';

export const newToken = () => crypto.randomBytes(18).toString('base64url');
export const hashKey = (k) => crypto.createHash('sha256').update(String(k)).digest('hex');
const DAY = 86400000;
const NEEDS_TEXT = /\(please/i; // options such as "Other (please describe)" must be completed by typing

export function ownerMatches(doc, key) {
  if (!key || typeof key !== 'string') return false;
  const a = Buffer.from(hashKey(key));
  const b = Buffer.from(doc.ownerHash);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function buildLinkDoc({ title, questions }, { ttlDays = 7, now = Date.now() } = {}) {
  const ttl = Math.min(Math.max(Number(ttlDays) || 7, 1), 30);
  const ownerKey = newToken();
  const doc = {
    id: newToken(),
    ownerHash: hashKey(ownerKey),
    title: title || '',
    questions: questions.map((q, i) => ({ id: 'q' + (i + 1), topic: q.topic, text: q.text, options: q.options || [], label: q.label || '' })),
    answers: [],
    submittedAt: null,
    submissions: 0,
    createdAt: now,
    expiresAt: now + ttl * DAY,       // the client can answer until here
    purgeAt: now + (ttl + 7) * DAY,   // the freelancer can still read answers for 7 more days
  };
  return { doc, ownerKey };
}

export const isExpired = (doc, now = Date.now()) => now >= doc.expiresAt;

// What the client is allowed to see.
export function publicView(doc) {
  const previous = {};
  for (const a of doc.answers) previous[a.questionId] = { option: a.option || null, text: a.kind === 'typed' ? a.value : '' };
  return {
    title: doc.title,
    expiresAt: doc.expiresAt,
    answered: doc.answers.length > 0,
    questions: doc.questions.map((q) => ({ id: q.id, text: q.text, options: q.options })),
    previous,
  };
}

const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();

export class AnswerError extends Error {}

// Check what the client submitted against the questions that were actually asked.
export function normalizeAnswers(doc, submitted) {
  const byId = new Map(doc.questions.map((q) => [q.id, q]));
  const out = new Map();
  for (const s of submitted) {
    const q = byId.get(s.questionId);
    if (!q) throw new AnswerError('That answer does not match a question.');
    const option = s.option ? clean(s.option) : '';
    const typed = clean(s.text);
    if (option && !q.options.includes(option)) throw new AnswerError('That option is not one of the choices.');
    if (!option && !typed) continue; // nothing answered for this question
    if (option && NEEDS_TEXT.test(option) && !typed) continue; // "Other (please describe)" without a description
    const kind = typed ? 'typed' : 'option';
    out.set(q.id, { questionId: q.id, topic: q.topic, value: typed || option, kind, option: option || null });
  }
  return [...out.values()];
}

// What the freelancer sees when checking for answers.
export function ownerView(doc, now = Date.now()) {
  const q = new Map(doc.questions.map((x) => [x.id, x]));
  return {
    status: doc.answers.length ? 'answered' : 'waiting',
    answeredCount: doc.answers.length,
    totalQuestions: doc.questions.length,
    submittedAt: doc.submittedAt,
    expiresAt: doc.expiresAt,
    expired: isExpired(doc, now),
    answers: doc.answers.map((a) => ({ ...a, question: q.get(a.questionId)?.text || '' })),
  };
}
