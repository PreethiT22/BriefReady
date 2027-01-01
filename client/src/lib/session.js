import { sumPrivacy } from './privacy.js';

const KEY = 'briefready.session.v1';

// The current review is kept in this browser only, so it survives a refresh and you can return to client answers.
export function loadSession() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (s && typeof s.text === 'string' && s.result && Array.isArray(s.result.requirements) && Array.isArray(s.replies) && Array.isArray(s.changelog)) return s;
  } catch { /* unreadable or blocked storage */ }
  return null;
}

export function saveSession(session) {
  try {
    if (session === null) localStorage.removeItem(KEY);
    else if (!session.example) localStorage.setItem(KEY, JSON.stringify(session)); // saved examples are never stored
  } catch { /* storage full or blocked: the app keeps working without it */ }
}

// Fold a merge result (from a pasted reply or from the client's answers) into the session.
export function applyMerged(session, merged, replyText) {
  const { replyText: _r, answeredCount: _a, note: _n, ...rest } = merged;
  const changes = merged.changelog || [];
  return {
    ...session,
    replies: changes.length > 0 && replyText ? [...session.replies, replyText] : session.replies,
    changelog: [...session.changelog, ...changes],
    result: { ...session.result, ...rest, vagueTerms: session.result.vagueTerms, privacy: sumPrivacy(session.result.privacy, merged.privacy), supportCheck: session.result.supportCheck },
  };
}

export const formatWhen = (ts) => new Date(ts).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
export const formatDay = (ts) => new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
