// Client reply merge and client answer-link merge.
// A client's answer is NEW EVIDENCE. It is verified against its own text, kept separate from the original
// request (source: "client_reply"), and every change is written to a changelog.
// The server is stateless: the caller sends the current requirements and everything is re-verified from the source texts.
import { MergeOutput } from '../schemas.js';
import { MERGE_PROMPT } from '../prompt.js';
import { callLLM } from './llm.js';
import { verifyRequirement, summarize } from './validator.js';
import { detectVague } from './vague.js';
import { applyEvidenceRules, isWeakAnswer } from './guards.js';
import { detectGaps, normalizeProjectType, checklistFor, topicFor } from './gaps.js';
import { buildOpenItems, buildQuestions, buildBrief, buildChecklist, questionLimit } from './generators.js';
import { createMasker, restoreItem } from './mask.js';
import { AnalysisError } from './analyze.js';

const stripFences = (raw) => raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
const topicOfReq = (r, checklist) => r.topic || topicFor(r.name, checklist) || 'ai:' + r.name.toLowerCase();

// Re-verify everything the caller sent, from the source texts. Nothing is trusted.
function rebuildState(stored, text, replies, checklist) {
  return stored.map((s) => {
    const keep = {
      source: s.source || 'original', replyRound: s.replyRound, topic: s.topic, supersedes: s.supersedes,
      answerKind: s.answerKind === 'option' || s.answerKind === 'typed' ? s.answerKind : undefined,
    };
    const sc = s.supportCheck && typeof s.supportCheck.verdict === 'string'
      ? { verdict: String(s.supportCheck.verdict).slice(0, 20), reason: String(s.supportCheck.reason || '').slice(0, 200) }
      : null;
    const base = { name: s.name, category: s.category, reason: s.reason, status: s.status === 'needs_review' ? 'unclear' : s.status, evidence: s.evidence ?? null };

    if (s.status === 'needs_review') {
      if (sc && s.evidence) { // held back by the support check: the quote is real, so keep it and keep the reason
        const v = verifyRequirement({ ...base, evidence: s.evidence }, text);
        if (v.span) return { ...v, ...keep, status: 'needs_review', supportCheck: sc, flags: [...v.flags, 'support_check'] };
      }
      return { ...verifyRequirement({ ...base, evidence: s.claimedEvidence ?? null }, text), ...keep, status: 'needs_review', evidence: null, claimedEvidence: s.claimedEvidence, flags: s.flags ?? ['evidence_not_verified'] };
    }
    if (s.status === 'missing') return { ...verifyRequirement(base, text), ...keep };
    const sourceText = keep.source === 'client_reply' ? replies[(s.replyRound || 1) - 1] : text;
    if (sourceText === undefined) {
      return { ...verifyRequirement({ ...base, evidence: null }, ''), ...keep, claimedEvidence: s.evidence ?? undefined };
    }
    let r = applyEvidenceRules({ ...verifyRequirement(base, sourceText), ...keep });
    if (sc && s.status === 'unclear' && r.status === 'unclear') r = { ...r, supportCheck: sc, flags: [...r.flags, 'support_check'] };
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
  const { questions, moreQuestions, text: questionsText } = buildQuestions(openItems, questionLimit(requirements.filter((r) => r.status === 'confirmed').length));
  return {
    openItems, questions, moreQuestions, gaps,
    outputs: { brief: buildBrief({ requirements, openItems }), checklist: buildChecklist({ requirements, openItems }), questions: questionsText },
  };
}

// An open question was answered with a verified, specific answer: move the matching item to Confirmed.
function settle({ requirements, open, v, round, checklist, extra = {}, at }) {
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
    ...extra,
  };
  const next = requirements.slice();
  if (idx >= 0) next[idx] = merged; else next.push(merged);
  const entry = { type: 'resolved', topic: open.topic, label: merged.name, before: merged.supersedes.status, beforeEvidence: merged.supersedes.evidence, after: 'confirmed', evidence: v.evidence, round, at };
  if (extra.via) entry.via = extra.via;
  return { requirements: next, entry };
}

// ---------------------------------------------------------------------------------------------
// Paste a reply: the AI proposes which questions it answers; code verifies every quote.
// ---------------------------------------------------------------------------------------------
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

  // Privacy shield: only the AI step sees masked text. Everything shown to the user is restored.
  const masker = input.mask === false ? null : createMasker();
  let mkReply = null;
  if (masker) {
    masker.mask(text);
    for (const r of replies) masker.mask(r);
    mkReply = masker.mask(reply);
  }
  const workReply = mkReply ? mkReply.masked : reply;
  const restore = (item) => (mkReply ? restoreItem(item, mkReply.tokens, masker.unmask) : item);

  const sent = before.openItems.slice(0, 12);
  const listRaw = sent.map((o) => '- topic "' + o.topic + '": ' + o.question + (o.quote ? ' (client earlier wrote: "' + o.quote + '")' : '')).join('\n');
  const list = masker ? masker.applyKnown(listRaw) : listRaw;
  const user = 'Open questions:\n' + list + '\n\n<reply>\n' + workReply + '\n</reply>';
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
    const v = restore(verifyRequirement({ name: open.label, status: 'confirmed', evidence: a.evidence, reason: a.summary }, workReply));
    if (v.status !== 'confirmed') {
      changelog.push({ type: 'unverified_answer', topic: a.topic, label: open.label, claimedEvidence: masker ? masker.unmask(a.evidence) : a.evidence, note: 'The quote was not found in the reply, so the item stays open.', at });
      continue;
    }
    if (a.outcome === 'partial' || isWeakAnswer(v.evidence)) {
      partials[a.topic] = { evidence: v.evidence, round };
      changelog.push({ type: 'partial_answer', topic: a.topic, label: open.label, evidence: v.evidence, round, note: 'Still vague or incomplete, so the item stays open.', at });
      continue;
    }
    const s = settle({ requirements, open, v, round, checklist, at });
    requirements = s.requirements;
    changelog.push(s.entry);
  }

  for (const add of parsed.additions) {
    const v = restore(verifyRequirement({ name: add.name, status: add.status, evidence: add.evidence, reason: add.reason }, workReply));
    if (v.status !== 'confirmed' && v.status !== 'unclear') {
      changelog.push({ type: 'unverified_addition', label: add.name, claimedEvidence: masker ? masker.unmask(add.evidence) : add.evidence, note: 'The quote was not found in the reply, so it was not added.', at });
      continue;
    }
    if (requirements.some((r) => r.status === 'confirmed' && r.name.toLowerCase() === add.name.toLowerCase())) continue;
    let status = v.status;
    if (status === 'confirmed' && isWeakAnswer(v.evidence)) status = 'unclear';
    const topic = topicFor(add.name, checklist) || 'ai:' + add.name.toLowerCase();
    requirements = [...requirements, { ...v, status, source: 'client_reply', replyRound: round, topic, supersedes: { status: 'absent', evidence: null } }];
    changelog.push({ type: 'added', label: add.name, after: status, evidence: v.evidence, round, at });
  }

  const after = recompute({ text, projectType, requirements, checklist, partials });
  return {
    projectType, round, requirements, ...after, changelog, summary: summarize(requirements),
    privacy: mkReply ? { masked: true, counts: mkReply.counts, total: mkReply.total } : { masked: false, counts: {}, total: 0 },
  };
}

// ---------------------------------------------------------------------------------------------
// Client answer link: the client picked or typed answers. No AI interpretation is involved:
// the client's own words become the evidence, matched to the open question they were given for.
// ---------------------------------------------------------------------------------------------
export function applyAnswers(input, answers, { now = () => new Date() } = {}) {
  const { text, replies } = input;
  const projectType = normalizeProjectType(input.projectType);
  const checklist = checklistFor(projectType);
  const round = replies.length + 1;
  let requirements = rebuildState(input.requirements, text, replies, checklist);
  const changelog = [];
  const partials = {};
  const at = now().toISOString();

  const before = recompute({ text, projectType, requirements, checklist, partials });
  const open = new Map(before.openItems.map((o) => [o.topic, o]));
  const usable = answers.filter((a) => open.has(a.topic) && typeof a.value === 'string' && a.value.trim());
  if (usable.length === 0) {
    return { projectType, round, requirements, ...before, changelog, summary: summarize(requirements), replyText: '', answeredCount: 0, note: 'No answer matches a question that is still open.' };
  }

  // the answers, one per line, become this round's "reply" text
  const replyText = usable.map((a) => a.value.trim()).join('\n');

  for (const a of usable) {
    const o = open.get(a.topic);
    const v = verifyRequirement({ name: o.label, status: 'confirmed', evidence: a.value.trim(), reason: 'Client answer' }, replyText);
    // A suggested option the client deliberately picked counts as an answer. Typed answers must be specific.
    const weak = a.kind === 'option' ? false : (v.evidence ? isWeakAnswer(v.evidence) : true);
    if (v.status !== 'confirmed' || weak) {
      partials[a.topic] = { evidence: a.value.trim(), round };
      changelog.push({ type: 'partial_answer', topic: a.topic, label: o.label, evidence: a.value.trim(), round, via: 'link', note: 'Still vague or too short to settle this, so the item stays open.', at });
      continue;
    }
    const s = settle({ requirements, open: o, v, round, checklist, at, extra: { answerKind: a.kind === 'option' ? 'option' : 'typed', via: 'link', reason: 'Answered by the client through the answer link.' } });
    requirements = s.requirements;
    changelog.push(s.entry);
  }

  const after = recompute({ text, projectType, requirements, checklist, partials });
  return { projectType, round, requirements, ...after, changelog, summary: summarize(requirements), replyText, answeredCount: usable.length };
}
