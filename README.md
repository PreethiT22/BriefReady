# BriefReady

Paste a client's project request. BriefReady marks what is **Confirmed**, **Unclear** or **Missing**, ties every point to the client's own quoted words, and drafts a brief, checklist and questions. The client can answer through a private link, or you paste their reply, and the brief updates with a record of what changed.

## The idea in one paragraph
The AI only *proposes* requirements and quotes. Deterministic code decides what counts as Confirmed: every quote must be found in the original text (exact or normalised match, positions computed by code). Fuzzy similarity is only a hint and never confirms anything. A second-pass check can only make things stricter. Client answers are treated as new evidence, kept separate from the original request, and logged in a changelog.

## Features
- Evidence-verified review: Confirmed, Unclear, Missing, and "Needs your review" for AI claims that could not be verified
- Marked-up view of the client's words with linked margin notes; vague words spotted live while typing
- Project-type gap checklists (topics the request never mentions, never treated as "excluded")
- Brief, checklist and prioritised client questions (shorter when most of a request is clear), all editable and copyable
- **Privacy shield:** emails, links, phone numbers, street addresses and names in greetings and signatures are replaced with placeholders before the AI sees the text, with a preview, and restored in the results
- **Double-check:** a second AI pass re-reads Confirmed items and can only hold back or soften them, with a reason shown for each
- **Client answer link:** a private, expiring page where the client sees only the questions and picks or types answers; you add them to the brief in one click
- **Client reply merge:** paste a reply and verified answers move items to Confirmed, with a changelog; works over several rounds
- Your review is kept in this browser (local storage) so a refresh brings it back
- Saved examples on the landing page; rate limiting, a daily AI-call cap, security headers, provider fallback

## Folders
- `server/` Express API and all the logic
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
npm run dev                 # http://localhost:5173, proxies /api to port 5000
```

## What is tested
`cd server && npm test` runs 116 tests: the evidence validator, vague words, gap checklists, generators, reply merge (including tampered input), the privacy shield, the double-check, client answer links, rate limits, security headers, saving, static hosting and provider fallback. The interface was also exercised end to end in real browsers (freelancer and client in separate sessions).

## Evaluation (for your own numbers)
1. `cd server && cp eval/samples.example.json eval/samples.json`
2. Replace the examples with 15 to 20 of **your own** requests and **your own** labels (every labelled phrase must appear in the text exactly).
3. Use a real model (not `MOCK_LLM`).
4. Baseline without the double-check: `EVAL_CHECK=off npm run eval` (PowerShell: `$env:EVAL_CHECK="off"; npm run eval`)
5. With the double-check: `npm run eval`
6. Reports are saved as `eval/report-baseline.md` and `eval/report-with-check.md`. Report only what they print, for both runs, and describe "False Confirmed" as a measure on your sample set, not a general accuracy claim.

## Saved examples on the landing page
They live in `client/src/examples/`. The shipped ones were made with scripted model replies (verification, gaps and documents come from the real pipeline). Regenerate them with your own model before you submit: `cd server && npm run examples`, then rebuild the client.

## Deploy (Render, one web service)
1. Push this repository to GitHub (check that `.env` is not committed).
2. Render: New, Web Service, connect the repo.
3. Build command: `npm run build`    Start command: `npm start`
4. Environment variables: your AI provider settings from `server/.env.example`, plus `TRUST_PROXY=1` and `DAILY_AI_CALL_CAP=300` (protects a free AI quota). Add `MONGODB_URI` so client answer links survive restarts (then run `npm run check:mongo` in `server/` once to prove it works). Optional: `FALLBACK_LLM_*`, `SUPPORT_CHECK=off`, `ENABLE_LINKS=false`.
5. Open `/api/health`, then run one real request on the live link in an incognito window.
Free instances sleep when idle, so open the link a few minutes before anyone reviews it.

## Privacy and limits (say this in your submission)
- Pasted text is sent to the configured AI service, after the privacy shield. The shield is pattern-based: it will not catch every name or address, and it does not claim to remove all personal data. Free AI tiers may use prompts to improve their models, so use sample requests for demos.
- The review is stored in the browser's local storage on that device only. Nothing is saved on the server unless a client answer link or a saved brief is used; those expire.
- Client answer links are unguessable but not password-protected: anyone with the link can answer. Without a database they disappear when the server restarts.
- The validator proves a quote exists, not that it supports the requirement. The double-check reduces this but does not remove it.
- Not handled: contradictions between statements, a client changing their mind after an item is Confirmed, languages other than English, relative deadlines such as "next Friday".
- Every output is a draft that needs human review and client agreement.
