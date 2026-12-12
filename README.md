# BriefReady

Paste a client's project request. BriefReady marks what is **Confirmed**, **Unclear** or **Missing**, ties every point to the client's own quoted words, and drafts a brief, checklist and questions. When the client replies, paste the reply in and the brief updates.

## The idea in one paragraph
The AI only *proposes* requirements and quotes. Deterministic code decides what counts as Confirmed: every quote must be found in the original text (exact or normalised match, positions computed by code). Fuzzy similarity is only a hint and never confirms anything. A client reply is treated as new evidence, verified against the reply text, kept separate from the original request, and logged in a changelog.

## Folders
- `server/` Express API (analysis, validator, gap checklists, generators, reply merge, rate limits, optional saving)
- `client/` React interface (Vite). In production Express serves the built client, so it deploys as one service.

## Run it locally
```
# terminal 1: the API
cd server
npm install
cp .env.example .env        # Windows PowerShell: copy .env.example .env
# add your AI provider key in .env (Groq, OpenRouter, Gemini...). Or set MOCK_LLM=true to try it with no key
npm test
npm run dev

# terminal 2: the interface
cd client
npm install
npm run dev                 # opens http://localhost:5173 and proxies /api to port 5000
```

## What is tested
`cd server && npm test` runs 67 tests: the evidence validator, vague-word detection, gap checklists, brief and question generation, reply merge (including tampered input), rate limits, security headers, saving, static hosting and the fallback AI provider.

## Evaluation (for your Round 2 numbers)
1. `cd server && cp eval/samples.example.json eval/samples.json`
2. Replace the examples with 15 to 20 of **your own** requests and **your own** labels (every labelled phrase must appear in the text exactly).
3. Use a real model (not `MOCK_LLM`) and run `npm run eval`. It writes `eval/report.md`.
4. Report only what it prints. "False Confirmed" means a Confirmed item that does not match anything you labelled as an explicit requirement. It is a measure on your sample set, not a general accuracy claim.

## Saved examples on the landing page
They live in `client/src/examples/`. The shipped ones were generated with scripted model replies (the verification, gaps and documents are produced by the real pipeline). Before you submit, regenerate them with your own model: `cd server && npm run examples`, then rebuild the client.

## Deploy (Render, one web service)
1. Push this repository to GitHub (check that `.env` is not committed).
2. Render: New, Web Service, connect the repo.
3. Build command: `npm run build`    Start command: `npm start`
4. Environment variables: your AI provider settings from `server/.env.example`, plus `TRUST_PROXY=1`, `DAILY_AI_CALL_CAP=300` (protects a free AI quota), and optionally `FALLBACK_LLM_*` and `MONGODB_URI`.
5. After deploying, open `/api/health` to confirm it is up, then run one real request on the live link in an incognito window.
Free instances sleep when idle, so open the link a few minutes before anyone reviews it.

## Privacy and limits (say this in your submission)
- Pasted text is sent to the configured AI service. Free tiers may use prompts to improve their models, so use sample requests for demos.
- Nothing is saved unless the user chooses to save. Saved briefs expire after `RETENTION_DAYS` (default 30).
- Gap checklists are keyword-based: "mentioned" does not mean the detail is specified, and "absent" never means the client excluded it.
- AI models can misread context. Every output is a draft that needs human review and client agreement.
- Basic privacy handling only (API key stays on the server, minimal data sent, no unnecessary storage). Automated masking of personal details is planned for Round 3.
