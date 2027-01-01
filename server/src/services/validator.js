// Deterministic evidence verification.
// The AI only PROPOSES a status and a quote. This code decides what is true.
// Rules:
//  - Only an exact or normalised match to the client's real text can support Confirmed or Unclear.
//  - Fuzzy "related text" is a hint for the human reviewer and NEVER confirms anything.
//  - Positions (start/end) are computed here, never taken from the AI.

export const STOPWORDS = new Set([
  'a', 'an', 'the', 'and', 'or', 'to', 'of', 'in', 'on', 'for', 'be', 'is', 'are', 'was', 'it',
  'should', 'must', 'can', 'able', 'will', 'we', 'i', 'you', 'them', 'they', 'with', 'that', 'this', 'as', 'at',
]);

// Lowercase letters/digits, every run of anything else becomes ONE space.
// map[i] = index in the ORIGINAL string of normalised char i.
export function normalizeWithMap(s) {
  let out = '';
  const map = [];
  let prevSpace = true; // drops leading separators
  let i = 0;
  for (const ch of s) {
    if (/[\p{L}\p{N}]/u.test(ch)) {
      const low = ch.toLowerCase();
      for (let k = 0; k < low.length; k++) { out += low[k]; map.push(i); }
      prevSpace = false;
    } else if (!prevSpace) {
      out += ' ';
      map.push(i);
      prevSpace = true;
    }
    i += ch.length;
  }
  if (out.endsWith(' ')) { out = out.slice(0, -1); map.pop(); }
  return { norm: out, map };
}

const isWordChar = (ch) => !!ch && /[\p{L}\p{N}]/u.test(ch);

function findExact(text, quote) {
  const q = quote.trim();
  if (normalizeWithMap(q).norm.length < 3) return null; // too short to be meaningful evidence
  let from = 0;
  let idx;
  while ((idx = text.indexOf(q, from)) !== -1) {
    const end = idx + q.length;
    // the match must not start or end in the middle of a word
    const prevChar = idx === 0 ? '' : text[idx - 1];
    const nextChar = end >= text.length ? '' : text[end];
    const startsOk = !isWordChar(q[0]) || !isWordChar(prevChar);
    const endsOk = !isWordChar(q[q.length - 1]) || !isWordChar(nextChar);
    if (startsOk && endsOk) return { start: idx, end };
    from = idx + 1;
  }
  return null;
}

function findNormalized(text, quote) {
  const T = normalizeWithMap(text);
  const Q = normalizeWithMap(quote).norm;
  if (Q.length < 3) return null; // too short to be meaningful evidence
  let from = 0;
  let idx;
  while ((idx = T.norm.indexOf(Q, from)) !== -1) {
    const afterIdx = idx + Q.length;
    const startsOnWord = idx === 0 || T.norm[idx - 1] === ' ';
    const endsOnWord = afterIdx === T.norm.length || T.norm[afterIdx] === ' ';
    if (startsOnWord && endsOnWord) {
      const start = T.map[idx];
      const lastOrig = T.map[afterIdx - 1];
      const cp = text.codePointAt(lastOrig);
      const end = lastOrig + (cp > 0xffff ? 2 : 1);
      return { start, end };
    }
    from = idx + 1;
  }
  return null;
}

function contentTokens(s) {
  return new Set(
    normalizeWithMap(s).norm.split(' ').filter((w) => w.length > 1 && !STOPWORDS.has(w))
  );
}

// A HINT only: the sentence in the request most similar to the AI's claimed quote.
export function findRelated(text, quote, threshold = 0.4) {
  const q = contentTokens(quote);
  if (q.size === 0) return null;
  let best = null;
  const re = /[^.!?\n]+[.!?]*/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    const sentence = m[0];
    const t = contentTokens(sentence);
    if (t.size === 0) continue;
    let inter = 0;
    for (const w of q) if (t.has(w)) inter++;
    const score = inter / (q.size + t.size - inter);
    if (score >= threshold && (!best || score > best.score)) {
      best = { start: m.index, end: m.index + sentence.trimEnd().length, score: Number(score.toFixed(2)) };
    }
  }
  return best;
}

export function verifyRequirement(item, text) {
  const base = {
    name: item.name,
    category: item.category ?? 'general',
    reason: item.reason,
    proposedStatus: item.status,
  };

  if (item.status === 'missing') {
    return {
      ...base,
      status: 'missing',
      evidence: null,
      span: null,
      matchType: 'none',
      flags: item.evidence ? ['evidence_ignored_for_missing'] : [],
    };
  }

  const quote = (item.evidence ?? '').trim();
  if (!quote) {
    return { ...base, status: 'needs_review', evidence: null, span: null, matchType: 'none', flags: ['no_evidence'] };
  }

  let span = findExact(text, quote);
  let matchType = 'exact';
  if (!span) {
    span = findNormalized(text, quote);
    matchType = 'normalized';
  }

  if (span) {
    return {
      ...base,
      status: item.status, // 'confirmed' or 'unclear', now backed by real text
      evidence: text.slice(span.start, span.end), // always the CLIENT'S wording, never the AI's
      span,
      matchType,
      flags: [],
    };
  }

  // Not verifiable: never Confirmed or Unclear. Flag for a human.
  const related = findRelated(text, quote);
  return {
    ...base,
    status: 'needs_review',
    evidence: null,
    claimedEvidence: quote,
    span: null,
    relatedSpan: related,
    matchType: 'none',
    flags: ['evidence_not_verified'],
  };
}

export function summarize(items) {
  const s = { confirmed: 0, unclear: 0, missing: 0, needs_review: 0 };
  for (const it of items) s[it.status] += 1;
  return s;
}
