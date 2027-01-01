// Privacy shield. Personal details are replaced with placeholders such as [EMAIL_1] BEFORE text goes to the AI,
// and restored in the results. What it hides: emails, links, phone numbers, street addresses that contain a
// street word (Street, Road, Nagar...), and names in greetings ("Hi Priya,"), "my name is ..." and signatures.
// What it does NOT do: it cannot find every name or every address. It never claims to remove all personal data.

const STREET_WORDS = ['Street', 'St', 'Road', 'Rd', 'Avenue', 'Ave', 'Lane', 'Ln', 'Nagar', 'Colony', 'Marg', 'Boulevard', 'Blvd', 'Drive', 'Dr', 'Layout', 'Cross', 'Main'];
const STREET_ALT = STREET_WORDS.flatMap((w) => [w, w.toLowerCase(), w.toUpperCase()]).join('|');

const RE = {
  email: /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu,
  link: /\b(?:https?:\/\/|www\.)[^\s<>"')\]]+/giu,
  phone: /(?<![\p{L}\p{N}])\+?\d[\d\s().-]{7,18}\d(?![\p{L}\p{N}])/gu,
  address: new RegExp('\\b\\d{1,5}[A-Za-z]?(?:[-/]\\d{1,4})?,?\\s+(?:\\p{Lu}[\\p{L}.\'\u2019-]*\\s+){1,4}(?:' + STREET_ALT + ')\\b\\.?', 'gu'),
  greeting: /^[ \t]*(?:Hi|Hii+|Hello|Hey|Dear|hi|hii+|hello|hey|dear)[ \t]+((?:(?:Mr|Mrs|Ms|Dr|Prof)\.?[ \t]+)?\p{Lu}[\p{L}'\u2019-]+(?:[ \t]+\p{Lu}[\p{L}'\u2019-]+){0,2})[ \t]*(?=[,:!]|\r?\n|$)/gmu,
  myName: /\b[Mm]y name is[ \t]+(\p{Lu}[\p{L}'\u2019-]+(?:[ \t]+\p{Lu}[\p{L}'\u2019-]+){0,2})/gu,
  signature: /(?:^|\n)[ \t]*(?:Best regards|Kind regards|Warm regards|With regards|Thanks and regards|Thanks & regards|Yours sincerely|Yours truly|Regards|Thanks|Thank you|Cheers|Sincerely|Best)[ \t]*[,!.]?[ \t]*\r?\n[ \t]*(\p{Lu}[\p{L}'\u2019.-]+(?:[ \t]+\p{Lu}[\p{L}'\u2019.-]+){0,2})[ \t]*(?=\r?\n|$)/gu,
};
const NOT_NAMES = new Set(['team', 'all', 'everyone', 'there', 'folks', 'guys', 'sir', 'madam', 'friends', 'sirs', 'maam', 'studio', 'support']);
const PRIORITY = { email: 5, link: 4, phone: 3, address: 2, name: 1 };
const LABEL = { email: 'EMAIL', link: 'LINK', phone: 'PHONE', address: 'ADDRESS', name: 'NAME' };
const TOKEN_RE = /\[(EMAIL|LINK|PHONE|ADDRESS|NAME)_(\d+)\]/g;

function digitsOf(s) { return s.replace(/\D/g, ''); }

function detect(text) {
  const found = [];
  for (const m of text.matchAll(RE.email)) found.push({ type: 'email', start: m.index, end: m.index + m[0].length });
  for (const m of text.matchAll(RE.link)) {
    const trimmed = m[0].replace(/[.,;:!?]+$/, '');
    found.push({ type: 'link', start: m.index, end: m.index + trimmed.length });
  }
  for (const m of text.matchAll(RE.phone)) {
    const n = digitsOf(m[0]).length;
    if (n < 10 || n > 15) continue;
    if (/^\d{4}[-/.]\d{2}[-/.]\d{2}/.test(m[0])) continue; // a date, not a phone number
    found.push({ type: 'phone', start: m.index, end: m.index + m[0].length });
  }
  for (const m of text.matchAll(RE.address)) found.push({ type: 'address', start: m.index, end: m.index + m[0].length });
  const nameMatch = (m, group) => {
    const name = group.trim();
    if (NOT_NAMES.has(name.toLowerCase())) return;
    const at = m.index + m[0].lastIndexOf(group);
    found.push({ type: 'name', start: at, end: at + group.length });
  };
  for (const m of text.matchAll(RE.greeting)) nameMatch(m, m[1]);
  for (const m of text.matchAll(RE.myName)) nameMatch(m, m[1]);
  for (const m of text.matchAll(RE.signature)) nameMatch(m, m[1]);

  // keep non-overlapping matches, preferring the higher priority
  found.sort((a, b) => a.start - b.start || PRIORITY[b.type] - PRIORITY[a.type] || (b.end - b.start) - (a.end - a.start));
  const kept = [];
  for (const f of found) {
    const clash = kept.find((k) => f.start < k.end && k.start < f.end);
    if (!clash) kept.push(f);
    else if (PRIORITY[f.type] > PRIORITY[clash.type]) kept.splice(kept.indexOf(clash), 1, f);
  }
  return kept.sort((a, b) => a.start - b.start);
}

export function createMasker() {
  const byValue = new Map(); // "type|original" -> token
  const byToken = new Map(); // token -> { type, original }
  const counters = {};

  function tokenFor(type, original) {
    const key = type + '|' + original;
    if (byValue.has(key)) return byValue.get(key);
    counters[type] = (counters[type] || 0) + 1;
    const token = '[' + LABEL[type] + '_' + counters[type] + ']';
    byValue.set(key, token);
    byToken.set(token, { type, original });
    return token;
  }

  function mask(text) {
    const spans = detect(text);
    let masked = '';
    let cursor = 0;
    const tokens = [];
    const counts = { email: 0, link: 0, phone: 0, address: 0, name: 0 };
    for (const s of spans) {
      masked += text.slice(cursor, s.start);
      const original = text.slice(s.start, s.end);
      const token = tokenFor(s.type, original);
      tokens.push({ token, type: s.type, original, start: masked.length, end: masked.length + token.length, origStart: s.start, origEnd: s.end });
      masked += token;
      counts[s.type] += 1;
      cursor = s.end;
    }
    masked += text.slice(cursor);
    return { masked, tokens, counts, total: tokens.length };
  }

  const unmask = (str) => (typeof str === 'string' ? str.replace(TOKEN_RE, (t) => (byToken.has(t) ? byToken.get(t).original : t)) : str);

  // Replace already-known personal values inside a snippet (used for quotes taken from text we masked earlier).
  function applyKnown(str) {
    let out = str;
    const known = [...byToken.entries()].sort((a, b) => b[1].original.length - a[1].original.length);
    for (const [token, { original }] of known) out = out.split(original).join(token);
    return out;
  }

  return { mask, unmask, applyKnown };
}

// Convert a position in the masked text back to the original text.
export function toOriginal(tokens, pos, isEnd) {
  let shift = 0;
  for (const t of tokens) {
    if (pos >= t.end) shift += (t.origEnd - t.origStart) - (t.end - t.start);
    else if (pos > t.start) return isEnd ? t.origEnd : t.origStart;
    else break;
  }
  return pos + shift;
}

export const remapSpan = (span, tokens) => (span ? { start: toOriginal(tokens, span.start, false), end: toOriginal(tokens, span.end, true) } : span);

// Put the real values back into a finished result: unmask every string and move every span to original positions.
export function restoreResult(value, tokens, unmask) {
  const walk = (v) => {
    if (typeof v === 'string') return unmask(v);
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object') {
      const out = {};
      for (const [k, x] of Object.entries(v)) {
        if ((k === 'span' || k === 'relatedSpan') && x && typeof x.start === 'number') out[k] = remapSpan(x, tokens);
        else out[k] = walk(x);
      }
      return out;
    }
    return v;
  };
  return walk(value);
}

// Same for one verified item whose evidence was matched against masked text.
export function restoreItem(item, tokens, unmask) {
  return restoreResult(item, tokens, unmask);
}
