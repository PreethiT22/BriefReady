// Support check: a second, independent look at every Confirmed item.
// It asks: does the quote, read in its sentence, really state something the client wants?
// It can only make output MORE cautious: a Confirmed item can be downgraded, nothing is ever promoted,
// and items that are not Confirmed are never sent. If the check fails, results are kept and the app says it was skipped.
import { SupportOutput } from '../schemas.js';
import { SUPPORT_PROMPT } from '../prompt.js';

const stripFences = (raw) => raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');

// verdict -> what happens to the item
const OUTCOME = {
  background: { status: 'needs_review', reason: 'Background about the client, not something to build.' },
  mismatch: { status: 'needs_review', reason: 'The quote does not say what the label claims.' },
  undecided: { status: 'unclear', reason: 'The client has not decided this yet.' },
  vague: { status: 'unclear', reason: 'Too vague to act on without asking.' },
};

function sentenceAround(text, index) {
  const re = /[^.!?\n]+[.!?]*/g;
  let m;
  while ((m = re.exec(text)) !== null) {
    if (index >= m.index && index < m.index + m[0].length) return m[0].trim().slice(0, 400);
  }
  return text.slice(0, 200);
}

export async function runSupportCheck(requirements, text, llm) {
  const candidates = requirements
    .map((r, index) => ({ r, index }))
    .filter(({ r }) => r.status === 'confirmed' && r.evidence && r.span);
  if (candidates.length === 0) return { requirements, info: { ran: true, checked: 0, held: 0 } };

  const items = candidates.map(({ r }, i) => ({ id: 'c' + i, label: r.name, quote: r.evidence, sentence: sentenceAround(text, r.span.start) }));
  const list = items.map((it) => 'id "' + it.id + '"\n  label: ' + it.label + '\n  quote: "' + it.quote + '"\n  sentence: "' + it.sentence + '"').join('\n');
  const user = '<items>\n' + list + '\n</items>';

  let parsed = null;
  let lastError = '';
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    try {
      const raw = await llm({ system: SUPPORT_PROMPT, user: attempt === 0 ? user : user + '\n\nYour previous reply was invalid (' + lastError + '). Return only valid JSON in the required shape.' });
      parsed = SupportOutput.parse(JSON.parse(stripFences(raw)));
    } catch (e) {
      lastError = String(e.message).replace(/\s+/g, ' ').slice(0, 160);
    }
  }
  if (!parsed) return { requirements, info: { ran: false, reason: 'unavailable', checked: 0, held: 0 } };

  const byId = new Map(parsed.verdicts.map((v) => [v.id, v]));
  const out = requirements.slice();
  let held = 0;
  candidates.forEach(({ r, index }, i) => {
    const v = byId.get('c' + i);
    const outcome = v && OUTCOME[v.verdict];
    if (!outcome) return; // supported, missing verdict, or anything unexpected: unchanged
    held += 1;
    out[index] = {
      ...r,
      status: outcome.status,
      flags: [...r.flags, 'support_check'],
      supportCheck: { verdict: v.verdict, reason: (v.reason || '').trim() || outcome.reason },
    };
  });
  return { requirements: out, info: { ran: true, checked: candidates.length, held } };
}
