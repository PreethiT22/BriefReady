// Extra rules that stop weak evidence from being treated as a confirmed requirement.
// The validator proves a quote EXISTS in the text. These rules help with whether it SUPPORTS a requirement.
import { isVagueOnly } from './vague.js';
import { STOPWORDS } from './validator.js';

// The client is saying a decision has NOT been made (or leaves it to us).
const UNDECIDED = new RegExp(
  '(?:\\b(?:haven[\'\u2019]?t|have\\s+not|hasn[\'\u2019]?t|has\\s+not|not)\\s+(?:yet\\s+|really\\s+)?(?:decided|sure|certain|finali[sz]ed|determined|chosen|picked|selected)\\b' +
  '|\\b(?:undecided|to\\s+be\\s+decided|tbd|tbc|to\\s+be\\s+confirmed|unsure|not\\s+sure|(?:don[\'\u2019]?t|do\\s+not)\\s+know|no\\s+idea|maybe|perhaps|not\\s+yet|open\\s+to\\s+(?:suggestions|ideas|advice)|up\\s+to\\s+you|whatever\\s+(?:works|you\\s+think))\\b)',
  'i'
);

export const isUndecided = (evidence) => UNDECIDED.test(evidence || '');

// An answer or piece of evidence that does not settle anything.
export const isWeakAnswer = (evidence) => isVagueOnly(evidence, STOPWORDS) || isUndecided(evidence);

// A "confirmed" item cannot stay confirmed if its only support is vague wording or an undecided statement.
export function applyEvidenceRules(r) {
  if (r.status === 'confirmed' && r.evidence) {
    if (isVagueOnly(r.evidence, STOPWORDS)) return { ...r, status: 'unclear', flags: [...r.flags, 'vague_evidence'] };
    if (isUndecided(r.evidence)) return { ...r, status: 'unclear', flags: [...r.flags, 'undecided_statement'] };
  }
  return r;
}
