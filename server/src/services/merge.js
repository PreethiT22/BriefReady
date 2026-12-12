// Client reply merge.
// The client's reply is NEW EVIDENCE. It is verified against the reply text with the same
// deterministic validator, kept separate from the original request (source: "client_reply"),
// and every change is written to a changelog. State is stateless: the caller sends the
// current requirements, and everything is re-verified from the source texts.
import { MergeOutput } from '../schemas.js';
import { MERGE_PROMPT } from '../prompt.js';
import { callLLM } from './llm.js';
import { verifyRequirement, summarize, STOPWORDS } from './validator.js';
import { detectVague, isVagueOnly } from './vague.js';
import { detectGaps, normalizeProjectType, checklistFor, topicFor } from './gaps.js';
import { buildOpenItems, buildQuestions, buildBrief, buildChecklist } from './generators.js';
import { AnalysisError } from './analyze.js';

const stripFences = (raw) => raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
const topicOfReq = (r, checklist) => r.topic || topicFor(r.name, checklist) || 'ai:' + r.name.toLowerCase();

// Re-verify everything the caller sent, from the source texts. Nothing is trusted.
function rebuildState(stored, text, replies, checklist) {
  return stored.map((s) => {
    const keep = { source: s.source || 'original', replyRound: s.replyRound, topic: s.topic, supersedes: s.supersedes };
    const base = { name: s.name, category: s.category, reason: s.reason, status: s.status === 'needs_review' ? 'unclear' : s.status, evidence: s.evidence ?? null };
    if (s.status === 'needs_review') {
      return { ...verifyRequirement({ ...base, evidence: s.claimedEvidence ?? null }, text), ...keep, status: 'needs_review', evidence: null, claimedEvidence: s.claimedEvidence, flags: s.flags ?? ['evidence_not_verified'] };
    }
    if (s.status === 'missing') return { ...verifyRequirement(base, text), ...keep };
    const sourceText = keep.source === 'client_reply' ? replies[(s.replyRound || 1) - 1] : text;
    if (sourceText === undefined) {
      return { ...verifyRequirement({ ...base, evidence: null }, ''), ...keep, claimedEvidence: s.evidence ?? undefined };
    }
    let r = { ...verifyRequirement(base, sourceText), ...keep };
    if (r.status === 'confirmed' && r.evidence && isVagueOnly(r.evidence, STOPWORDS)) r = { ...r, status: 'unclear', flags: [...r.flags, 'vague_evidence'] };
    return r;
  });
}

function resolvedTopicsOf(requirements, checklist) {
  const set = new Set();
  for (const r of requirements) if (r.source === 'client_reply' && r.status === 'confirmed') set.add(topicOfReq(r, checklist));
  return set;
}

function recompute({ text, projectType, requirements, checklist, partials }) {
  const vague = detectVague(text);
  const gaps = detectGaps(projectType, text, requirements.filter((r) => r.source !== 'client_reply'), vague);
  const resolved = resolvedTopicsOf(requirements, checklist);
  const openItems = buildOpenItems({ requirements: requirements.filter((r) => r.source !== 'client_reply' || r.status !== 'confirmed'), vague, gaps, projectType, resolvedTopics: resolved })
    .map((o) => (partials[o.topic] ? { ...o, partialAnswer: partials[o.topic] } : o));
  const { questions, moreQuestions, text: questionsText } = buildQuestions(openItems);
  return {
    openItems, questions, moreQuestions, gaps,
    outputs: { brief: buildBrief({ requirements, openItems }), checklist: buildChecklist({ requirements, openItems }), questions: questionsText },
  };
}

export async function merge(input, { llm = callLLM, now = () => new Date() } = {}) {
  const { text, replies, reply } = input;
  const projectType = normalizeProjectType(input.projectType);
  const checklist = checklistFor(projectType);
  const round = replies.length + 1;
  let requirements = rebuildState(input.requirements, text, replies, checklist);
  const changelog = [];
  const partials = {};

  const before = recompute({ text, projectType, requirements, checklist, partials });
  if (before.openItems.length === 0) {
    return { projectType, round, requirements, ...before, changelog, summary: summarize(requirements), note: 'Nothing is left open, so no merge was needed.' };
  }

  // Ask the AI to read the reply against the open questions (it only proposes; code verifies)
  const sent = before.openItems.slice(0, 12);
  const list = sent.map((o) => '- topic "' + o.topic + '": ' + o.question + (o.quote ? ' (client earlier wrote: "' + o.quote + '")' : '')).join('\n');
  const user = 'Open questions:\n' + list + '\n\n<reply>\n' + reply + '\n</reply>';
  let parsed = null;
  let lastError = '';
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    const raw = await llm({ system: MERGE_PROMPT, user: attempt === 0 ? user : user + '\n\nYour previous reply was invalid (' + lastError + '). Return only valid JSON in the required shape.' });
    try { parsed = MergeOutput.parse(JSON.parse(stripFences(raw))); } catch (e) { lastError = String(e.message).replace(/\s+/g, ' ').slice(0, 200); }
  }
  if (!parsed) throw new AnalysisError('The AI response could not be validated. Please try again.');

  const at = now().toISOString();
  const sentTopics = new Set(sent.map((o) => o.topic));

  for (const a of parsed.answers) {
    if (!sentTopics.has(a.topic) || a.outcome === 'unanswered' || !a.evidence) continue;
    const open = sent.find((o) => o.topic === a.topic);
    const v = verifyRequirement({ name: open.label, status: 'confirmed', evidence: a.evidence, reason: a.summary }, reply);
    if (v.status !== 'confirmed') {
      changelog.push({ type: 'unverified_answer', topic: a.topic, label: open.label, claimedEvidence: a.evidence, note: 'The quote was not found in the reply, so the item stays open.', at });
      continue;
    }
    if (a.outcome === 'partial' || isVagueOnly(v.evidence, STOPWORDS)) {
      partials[a.topic] = { evidence: v.evidence, round };
      changelog.push({ type: 'partial_answer', topic: a.topic, label: open.label, evidence: v.evidence, round, note: 'Still vague or incomplete, so the item stays open.', at });
      continue;
    }
    const idx = requirements.findIndex((r) =>
      (r.status === 'unclear' && open.quote && r.evidence === open.quote) ||
      (r.status === 'missing' && topicFor(r.name, checklist) === open.topic));
    const prev = idx >= 0 ? requirements[idx] : null;
    const merged = {
      name: prev ? prev.name : open.label,
      category: prev?.category ?? 'general',
      reason: 'Answered by the client in their reply.',
      proposedStatus: 'confirmed',
      status: 'confirmed',
      evidence: v.evidence, span: v.span, matchType: v.matchType, flags: [],
      source: 'client_reply', replyRound: round, topic: open.topic,
      supersedes: { status: prev ? prev.status : 'absent', evidence: prev?.evidence ?? null },
    };
    if (idx >= 0) requirements[idx] = merged; else requirements = [...requirements, merged];
    changelog.push({ type: 'resolved', topic: open.topic, label: merged.name, before: merged.supersedes.status, beforeEvidence: merged.supersedes.evidence, after: 'confirmed', evidence: v.evidence, round, at });
  }

  for (const add of parsed.additions) {
    const v = verifyRequirement({ name: add.name, status: add.status, evidence: add.evidence, reason: add.reason }, reply);
    if (v.status !== 'confirmed' && v.status !== 'unclear') {
      changelog.push({ type: 'unverified_addition', label: add.name, claimedEvidence: add.evidence, note: 'The quote was not found in the reply, so it was not added.', at });
      continue;
    }
    if (requirements.some((r) => r.status === 'confirmed' && r.name.toLowerCase() === add.name.toLowerCase())) continue;
    let status = v.status;
    if (status === 'confirmed' && isVagueOnly(v.evidence, STOPWORDS)) status = 'unclear';
    const topic = topicFor(add.name, checklist) || 'ai:' + add.name.toLowerCase();
    requirements = [...requirements, { ...v, status, source: 'client_reply', replyRound: round, topic, supersedes: { status: 'absent', evidence: null } }];
    changelog.push({ type: 'added', label: add.name, after: status, evidence: v.evidence, round, at });
  }

  const after = recompute({ text, projectType, requirements, checklist, partials });
  return { projectType, round, requirements, ...after, changelog, summary: summarize(requirements) };
}
