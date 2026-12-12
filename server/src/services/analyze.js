import { ModelOutput } from '../schemas.js';
import { SYSTEM_PROMPT } from '../prompt.js';
import { callLLM } from './llm.js';
import { verifyRequirement, summarize, STOPWORDS } from './validator.js';
import { detectVague, isVagueOnly } from './vague.js';
import { detectGaps, normalizeProjectType } from './gaps.js';
import { buildOpenItems, buildQuestions, buildBrief, buildChecklist } from './generators.js';

export class AnalysisError extends Error {}

function stripFences(raw) {
  return raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
}

export async function analyze(text, { llm = callLLM } = {}) {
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

  const requirements = parsed.requirements
    .map((r) => verifyRequirement(r, text))
    .map((r) => {
      // A "confirmed" item whose only evidence is vague wording cannot be confirmed.
      if (r.status === 'confirmed' && r.evidence && isVagueOnly(r.evidence, STOPWORDS)) {
        return { ...r, status: 'unclear', flags: [...r.flags, 'vague_evidence'] };
      }
      return r;
    });

  const gaps = detectGaps(projectType, text, requirements, vague);
  const openItems = buildOpenItems({ requirements, vague, gaps, projectType });
  const { questions, moreQuestions, text: questionsText } = buildQuestions(openItems);

  return {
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
  };
}
