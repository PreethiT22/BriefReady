import { ModelOutput } from '../schemas.js';
import { SYSTEM_PROMPT } from '../prompt.js';
import { callLLM, callSupportLLM } from './llm.js';
import { verifyRequirement, summarize } from './validator.js';
import { detectVague } from './vague.js';
import { applyEvidenceRules } from './guards.js';
import { detectGaps, normalizeProjectType } from './gaps.js';
import { buildOpenItems, buildQuestions, buildBrief, buildChecklist, questionLimit } from './generators.js';
import { createMasker, restoreResult } from './mask.js';
import { runSupportCheck } from './support.js';

export class AnalysisError extends Error {}

function stripFences(raw) {
  return raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

// options:
//   llm         the AI function (default: the configured provider)
//   mask        hide personal details before the AI sees the text (default true)
//   check       run the support check. SUPPORT_CHECK=off always turns it off (kill switch).
//   supportLlm  AI function for the support check (default: configured provider; skipped when a custom llm is given without one)
export async function analyze(original, opts = {}) {
  const { llm = callLLM } = opts;
  const useMask = opts.mask !== false;
  const useCheck = process.env.SUPPORT_CHECK === 'off' ? false : (opts.check ?? (!!opts.supportLlm || process.env.SUPPORT_CHECK === 'on'));
  const supportLlm = opts.supportLlm || (opts.llm ? null : callSupportLLM);

  // 1. Privacy shield: everything below works on the masked text. Results are restored at the end.
  const masker = useMask ? createMasker() : null;
  const mk = masker ? masker.mask(original) : null;
  const text = mk ? mk.masked : original;

  // 2. Ask the AI to propose requirements and quotes
  const baseUser = '<request>\n' + text + '\n</request>';
  let parsed = null;
  let lastError = '';
  for (let attempt = 0; attempt < 2 && !parsed; attempt++) {
    const user = attempt === 0
      ? baseUser
      : baseUser + '\n\nYour previous reply was invalid (' + lastError + '). Return only valid JSON in the required shape.';
    const raw = await llm({ system: SYSTEM_PROMPT, user });
    try {
      parsed = ModelOutput.parse(JSON.parse(stripFences(raw)));
    } catch (e) {
      lastError = String(e.message).replace(/\s+/g, ' ').slice(0, 200);
    }
  }
  if (!parsed) throw new AnalysisError('The AI response could not be validated. Please try again.');

  const projectType = normalizeProjectType(parsed.projectType);
  const vague = detectVague(text);

  // 3. Deterministic verification and evidence rules
  let requirements = parsed.requirements
    .map((r) => verifyRequirement(r, text))
    .map(applyEvidenceRules); // vague-only or undecided evidence cannot stay Confirmed

  // 4. Support check: a second opinion that can only make things more cautious
  let supportCheck = { ran: false, reason: 'off', checked: 0, held: 0 };
  if (useCheck && supportLlm) {
    const checked = await runSupportCheck(requirements, text, supportLlm);
    requirements = checked.requirements;
    supportCheck = checked.info;
  }

  // 5. Gaps, questions and documents
  const gaps = detectGaps(projectType, text, requirements, vague);
  const openItems = buildOpenItems({ requirements, vague, gaps, projectType });
  const { questions, moreQuestions, text: questionsText } = buildQuestions(openItems, questionLimit(requirements.filter((r) => r.status === 'confirmed').length));

  const result = {
    projectType,
    requirements,
    vagueTerms: vague.map((v) => ({ term: v.text, kind: v.kind, span: v.span, options: v.options })),
    gaps,
    openItems,
    questions,
    moreQuestions,
    outputs: {
      brief: buildBrief({ requirements, openItems }),
      checklist: buildChecklist({ requirements, openItems }),
      questions: questionsText,
    },
    summary: summarize(requirements),
    supportCheck,
    privacy: mk ? { masked: true, counts: mk.counts, total: mk.total } : { masked: false, counts: {}, total: 0 },
  };

  // 6. Put the real values back and move every position to the original text
  return mk ? restoreResult(result, mk.tokens, masker.unmask) : result;
}
