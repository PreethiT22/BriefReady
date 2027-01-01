# BriefReady server (Round 2)

Turns a pasted client request into a reviewed brief. The AI proposes requirements and quotes;
deterministic code decides what counts as Confirmed.

## Run
    npm install
    cp .env.example .env      # add your provider key (never commit .env)
    npm test
    MOCK_LLM=true npm run dev # full pipeline without calling the AI
    npm run dev               # real AI

## Try it
    curl -X POST localhost:5000/api/analyze -H "Content-Type: application/json" \
      -d '{"text":"Build a modern e-commerce website quickly. Users should be able to browse products and purchase them."}'

## How verification works (src/services/validator.js)
1. The AI returns a status and a quoted phrase for each requirement.
2. Code looks for the quote in the original text: exact match, then a normalised match
   (case, spacing and punctuation only, on whole-word boundaries). Positions are computed by code.
3. Fuzzy similarity is only a hint (`relatedSpan`). It never makes anything Confirmed.
4. If the quote cannot be verified, the item becomes `needs_review` and cannot enter the brief.
5. Evidence shown to the user is always the client's own wording from the original text.

## Statuses returned
confirmed, unclear, missing, needs_review (the AI's claim could not be verified)

## AI providers
Set `LLM_PROVIDER` to `gemini` or `openai` (any OpenAI-compatible API: Groq, OpenRouter, Cerebras, Mistral, local Ollama).
See `.env.example`. Provider and model are configuration only; the validator does not depend on which model is used.

## What /api/analyze returns
- `requirements`: each item with status (confirmed, unclear, missing, needs_review), the client's own quoted evidence and code-computed positions
- `vagueTerms`: vague words found by code (for example "modern", "ASAP"), with suggested options
- `gaps`: project-type checklist topics marked absent, mentioned or partial (keyword check only; "absent" never means "excluded")
- `questions` and `moreQuestions`: a short, prioritised, de-duplicated list (top 8) for the client
- `outputs.brief`, `outputs.checklist`, `outputs.questions`: copy-ready text. The Confirmed part contains only validated items, quoted from the original request.

## Known limitations
- Gap checklists use keyword matching, so "mentioned" does not mean the detail is specified.
- Topic matching between AI-written item names and checklist topics is a heuristic.
- Free AI models can produce more unverifiable quotes; these land in `needs_review`.

## Double-check, client answer links and saved reviews
- **Double-check (support check):** a second AI pass re-reads every Confirmed item. It can only hold an item back or soften it, never promote it. Switch it off for everyone with `SUPPORT_CHECK=off`. To compare, run `EVAL_CHECK=off npm run eval` (baseline) and `npm run eval` (with the double-check); the reports are saved as `eval/report-baseline.md` and `eval/report-with-check.md`.
- **Client answer links:** `POST /api/links` creates a private link. The client opens `/answer/<id>`, sees only the questions, and submits. The freelancer reads and applies the answers with the owner key (shown once, stored only as a hash). Links need a database to survive restarts: set `MONGODB_URI`, then run `npm run check:mongo` to prove it works. Switch the feature off with `ENABLE_LINKS=false`.
- **Saved reviews:** the interface keeps the current review in the browser's local storage (this browser only) so a refresh or a later visit brings it back. Starting a new request replaces it.
