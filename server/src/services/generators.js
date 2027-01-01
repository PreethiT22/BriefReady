// Builds the brief, checklist and client questions.
// Hard rule: the "Confirmed" part of every output contains ONLY validated items, shown with the
// client's own quoted wording. Everything else is listed as "To be confirmed".
import { topicFor, checklistFor } from './gaps.js';

const KIND_PRIORITY = { timeline: 1, design: 2, scope: 2, quality: 3, technical: 3 };
const SOURCE_ORDER = { unclear: 0, vague: 1, gap: 2, ai: 3 };

function vagueQuestion(v, quote) {
  const w = quote || v.text;
  switch (v.kind) {
    case 'timeline': return 'You wrote "' + w + '". What is the deadline (a date, or a number of days or weeks)?';
    case 'design': return 'You described the design as "' + w + '". What should that look like?';
    case 'scope': return 'You wrote "' + w + '". Please list everything that should be included.';
    default: return 'You wrote "' + w + '". How will we know it meets that?';
  }
}

const topicOfVague = (v) => ({ timeline: 'timeline', design: 'design', scope: 'scope', quality: 'quality', technical: 'tech' }[v.kind] || 'vague:' + v.id);

export function buildOpenItems({ requirements, vague, gaps, projectType, resolvedTopics = new Set() }) {
  const checklist = checklistFor(projectType);
  const byId = Object.fromEntries(checklist.map((c) => [c.id, c]));
  const out = [];
  const coveredVague = new Set();

  // 1. Unclear items (client wording quoted). Use the vague-word options when the quote contains one.
  for (const r of requirements.filter((x) => x.status === 'unclear')) {
    const v = vague.find((x) => r.span && x.span.start >= r.span.start && x.span.end <= r.span.end);
    if (v) coveredVague.add(v);
    const topic = (v && topicOfVague(v)) || topicFor(r.name, checklist) || 'ai:' + r.name.toLowerCase();
    const cl = byId[topic];
    out.push({
      source: 'unclear', topic, label: r.name, quote: r.evidence,
      priority: (cl && cl.priority) || (v && KIND_PRIORITY[v.kind]) || 2,
      question: v ? vagueQuestion(v, r.evidence) : 'Please clarify "' + r.evidence + '" (' + r.name + ').',
      options: v ? v.options : [],
    });
  }

  // 2. Vague words the AI did not turn into an item (safety net)
  for (const v of vague) {
    if (coveredVague.has(v)) continue;
    const covered = requirements.some((r) => r.status === 'unclear' && r.span && v.span.start < r.span.end && r.span.start < v.span.end);
    if (covered) continue;
    out.push({ source: 'vague', topic: topicOfVague(v), label: 'Meaning of "' + v.text + '"', quote: v.text, priority: KIND_PRIORITY[v.kind] || 2, question: vagueQuestion(v), options: v.options });
  }

  // 3. Checklist topics the request never touches
  for (const g of gaps.filter((x) => x.status === 'absent')) {
    out.push({ source: 'gap', topic: g.id, label: g.label, quote: null, priority: g.priority, question: g.question, options: [] });
  }

  // 4. Decisions the AI says are missing
  for (const r of requirements.filter((x) => x.status === 'missing')) {
    const topic = topicFor(r.name, checklist) || 'ai:' + r.name.toLowerCase();
    out.push({ source: 'ai', topic, label: r.name, quote: null, priority: 2, question: 'Please confirm: ' + r.name + '.', options: [] });
  }

  // De-duplicate by topic: the first (most specific) entry wins
  const seen = new Set();
  const unique = out.filter((o) => (resolvedTopics.has(o.topic) || seen.has(o.topic) ? false : (seen.add(o.topic), true)));
  return unique.sort((a, b) => a.priority - b.priority || SOURCE_ORDER[a.source] - SOURCE_ORDER[b.source]);
}

// When most of a request is already confirmed there is less to ask, so the list stays short.
export function questionLimit(confirmedCount) {
  if (confirmedCount >= 8) return 4;
  if (confirmedCount >= 4) return 6;
  return 8;
}

export function buildQuestions(openItems, limit = 8) {
  const all = openItems.map((o, i) => ({
    id: 'q' + (i + 1), topic: o.topic, priority: o.priority, source: o.source,
    text: o.question, options: o.options, about: o.label,
  }));
  const questions = all.slice(0, limit);
  const text = questions
    .map((q, i) => (i + 1) + '. ' + q.text + (q.options.length ? '\n   Options: ' + q.options.join(' / ') : ''))
    .join('\n');
  return { questions, moreQuestions: Math.max(0, all.length - limit), text };
}

const confirmedOf = (reqs) => reqs.filter((r) => r.status === 'confirmed');
const attribution = (r) => {
  if (r.source !== 'client_reply') return 'client wrote';
  const verb = r.answerKind === 'option' ? 'client selected' : r.answerKind === 'typed' ? 'client answered' : 'client replied';
  return verb + (r.replyRound > 1 ? ' (round ' + r.replyRound + ')' : '');
};

export function buildBrief({ requirements, openItems }) {
  const confirmed = confirmedOf(requirements);
  const unclear = openItems.filter((o) => o.source === 'unclear' || o.source === 'vague');
  const tbc = openItems.filter((o) => o.source === 'gap' || o.source === 'ai');
  const lines = ['# Project brief (draft)', '', '## Confirmed requirements (stated by the client)'];
  if (confirmed.length === 0) lines.push('- None confirmed yet.');
  for (const r of confirmed) lines.push('- ' + r.name + ' - ' + attribution(r) + ': "' + r.evidence + '"');
  lines.push('', '## Unclear (client must define)');
  if (unclear.length === 0) lines.push('- None.');
  for (const o of unclear) lines.push('- ' + o.label + ' - client wrote: "' + o.quote + '" - To be confirmed');
  lines.push('', '## Not yet decided');
  if (tbc.length === 0) lines.push('- None.');
  for (const o of tbc) lines.push('- ' + o.label + ': To be confirmed');
  lines.push('', '_Draft for review. Nothing marked "To be confirmed" has been agreed with the client._');
  return lines.join('\n');
}

export function buildChecklist({ requirements, openItems }) {
  const confirmed = confirmedOf(requirements);
  const lines = ['# Deliverables checklist', '', '## Confirmed deliverables'];
  if (confirmed.length === 0) lines.push('- [ ] None confirmed yet');
  for (const r of confirmed) lines.push('- [ ] ' + r.name + ' (' + attribution(r) + ': "' + r.evidence + '")');
  lines.push('', '## To confirm with the client before starting');
  if (openItems.length === 0) lines.push('- [ ] Nothing outstanding');
  for (const o of openItems) lines.push('- [ ] ' + o.label + ': To be confirmed' + (o.quote ? ' (client wrote: "' + o.quote + '")' : ''));
  return lines.join('\n');
}
