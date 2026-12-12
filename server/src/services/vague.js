// Deterministic vague-word detector. Positions are computed here, from the client's real text.
// The "options" are SUGGESTED answers a client can pick from. They are never treated as facts.

const TERMS = [
  { id: 'modern', pattern: 'modern', kind: 'design', options: ['Minimal and clean', 'Bold and colourful', 'Matches an existing brand or reference site', 'Other (please describe)'] },
  { id: 'simple', pattern: 'simple|clean|minimal', kind: 'design', options: ['Few pages and features (please list them)', 'Standard layout with basic styling', 'Other (please describe)'] },
  { id: 'look', pattern: 'professional|beautiful|attractive|stunning|premium|nice[- ]looking|high[- ]quality', kind: 'design', options: ['I will share 2 to 3 example sites I like', 'Use my existing brand guidelines', 'Designer chooses and I review', 'Other (please describe)'] },
  { id: 'speed', pattern: 'as soon as possible|asap|quickly|quick|fast|soon|urgent(?:ly)?|immediately|rush', kind: 'timeline', options: ['Within 1 week', 'Within 2 weeks', 'Within 1 month', 'A specific date (please give it)'] },
  { id: 'usable', pattern: 'user[- ]friendly|intuitive|easy to use', kind: 'quality', options: ['Works well on mobile and desktop', 'Tested with a few real users before launch', 'Other (please describe)'] },
  { id: 'tech', pattern: 'scalable|robust|secure|reliable|flexible', kind: 'technical', options: ['Expected number of users (please state)', 'Specific security needs, such as logins, payments or personal data', 'Other (please describe)'] },
  { id: 'open', pattern: 'etc\\.?|and so on|and more|something like|similar to', kind: 'scope', options: [] },
];

export function detectVague(text) {
  const all = [];
  for (const t of TERMS) {
    const re = new RegExp('\\b(?:' + t.pattern + ')(?![\\p{L}\\p{N}])', 'giu');
    for (const m of text.matchAll(re)) {
      all.push({ id: t.id, kind: t.kind, options: t.options, text: m[0], span: { start: m.index, end: m.index + m[0].length } });
    }
  }
  // prefer longer matches ("as soon as possible" over "soon"); drop overlaps
  all.sort((a, b) => (b.span.end - b.span.start) - (a.span.end - a.span.start));
  const kept = [];
  for (const m of all) {
    if (!kept.some((k) => m.span.start < k.span.end && k.span.start < m.span.end)) kept.push(m);
  }
  return kept.sort((a, b) => a.span.start - b.span.start);
}

// True when the quote consists only of vague wording (so it cannot be Confirmed).
export function isVagueOnly(quote, stopwords) {
  const found = detectVague(quote);
  if (found.length === 0) return false;
  let rest = quote;
  for (const f of [...found].sort((a, b) => b.span.start - a.span.start)) {
    rest = rest.slice(0, f.span.start) + ' ' + rest.slice(f.span.end);
  }
  const words = rest.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1 && !stopwords.has(w));
  return words.length === 0;
}
