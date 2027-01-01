import { z } from 'zod';

// What we ask the AI to return. The AI only PROPOSES; the validator decides.
export const ModelRequirement = z.object({
  name: z.string().min(1).max(120),
  category: z.string().max(60).optional().default('general'),
  status: z.enum(['confirmed', 'unclear', 'missing']),
  evidence: z.string().max(400).nullable(),
  reason: z.string().max(400),
});

export const ModelOutput = z.object({
  projectType: z.string().max(60),
  requirements: z.array(ModelRequirement).min(1).max(40),
});

// What the API accepts from the client.
export const AnalyzeInput = z.object({
  text: z.string().trim().min(20, 'Please paste a longer request (at least 20 characters).').max(8000, 'Request is too long (max 8000 characters).'),
  mask: z.boolean().default(true),
  check: z.boolean().default(true),
});

// ---------- client reply merge ----------
export const StoredRequirement = z.object({
  name: z.string().min(1).max(120),
  category: z.string().max(60).optional(),
  reason: z.string().max(400).optional(),
  status: z.enum(['confirmed', 'unclear', 'missing', 'needs_review']),
  evidence: z.string().max(400).nullable().optional(),
  claimedEvidence: z.string().max(400).optional(),
  source: z.enum(['original', 'client_reply']).optional(),
  replyRound: z.number().int().min(1).max(10).optional(),
  topic: z.string().max(80).optional(),
}).passthrough();

export const MergeInput = z.object({
  text: z.string().trim().min(20).max(8000),
  projectType: z.string().max(60).default('other'),
  requirements: z.array(StoredRequirement).min(1).max(60),
  replies: z.array(z.string().max(4000)).max(9).default([]),
  reply: z.string().trim().min(3, 'Please paste the client\'s reply.').max(4000, 'The reply is too long (max 4000 characters).'),
  mask: z.boolean().default(true),
});

export const MergeOutput = z.object({
  answers: z.array(z.object({
    topic: z.string().max(80),
    outcome: z.enum(['answered', 'partial', 'unanswered']),
    evidence: z.string().max(400).nullable(),
    summary: z.string().max(300).default(''),
  })).max(30),
  additions: z.array(z.object({
    name: z.string().min(1).max(120),
    status: z.enum(['confirmed', 'unclear']),
    evidence: z.string().min(1).max(400),
    reason: z.string().max(300).default(''),
  })).max(10).default([]),
});

// ---------- saved briefs ----------
export const SaveBriefInput = z.object({
  title: z.string().trim().max(120).optional(),
  text: z.string().trim().min(20).max(8000),
  state: z.record(z.any()),
});
export const UpdateBriefInput = z.object({ state: z.record(z.any()) });

// ---------- support check ----------
export const SupportOutput = z.object({
  verdicts: z.array(z.object({
    id: z.string().max(20),
    verdict: z.enum(['supported', 'background', 'undecided', 'vague', 'mismatch']),
    reason: z.string().max(200).default(''),
  })).max(60),
});

// ---------- client answer links ----------
export const LinkCreateInput = z.object({
  title: z.string().trim().max(120).optional(),
  questions: z.array(z.object({
    topic: z.string().trim().min(1).max(80),
    text: z.string().trim().min(1).max(400),
    options: z.array(z.string().trim().min(1).max(120)).max(6).default([]),
    label: z.string().trim().max(120).optional(),
  })).min(1, 'There are no open questions to send.').max(12),
});

export const AnswerSubmitInput = z.object({
  answers: z.array(z.object({
    questionId: z.string().max(20),
    option: z.string().max(120).optional(),
    text: z.string().max(400).optional(),
  })).min(1).max(12),
});

export const ApplyAnswersInput = MergeInput.omit({ reply: true });
