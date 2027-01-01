// Thin wrapper around the AI provider so it can be swapped or mocked.
// Providers:
//   gemini : Google Gemini REST API           (GEMINI_API_KEY, GEMINI_MODEL)
//   openai : any OpenAI-compatible endpoint   (LLM_API_KEY, LLM_BASE_URL, LLM_MODEL)
//            e.g. Groq, OpenRouter, Cerebras, Mistral, or a local Ollama server
// The AI key stays on the server. Never log the request text.

const MOCK_RESPONSE = JSON.stringify({
  projectType: 'ecommerce',
  requirements: [
    { name: 'Product browsing', category: 'features', status: 'confirmed', evidence: 'Users should be able to browse products', reason: 'Stated explicitly.' },
    { name: 'Online payments', category: 'features', status: 'confirmed', evidence: 'Users should be able to make online payments', reason: 'Implied by purchasing.' }, // deliberately NOT in the request: the validator must catch it
    { name: 'Design expectations', category: 'design', status: 'unclear', evidence: 'modern', reason: "'Modern' has no agreed meaning." },
    { name: 'Delivery deadline', category: 'timeline', status: 'unclear', evidence: 'quickly', reason: 'No date is given.' },
    { name: 'Payment method', category: 'features', status: 'missing', evidence: null, reason: 'No payment method is mentioned.' },
  ],
});

async function postJson(url, headers, body, timeoutMs = 30000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      signal: controller.signal,
      body: JSON.stringify(body),
    });
    const raw = await res.text();
    return { ok: res.ok, status: res.status, raw };
  } finally {
    clearTimeout(timer);
  }
}

export async function callGemini({ system, user, model: modelOverride }) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error('GEMINI_API_KEY is not set');
  const model = modelOverride || process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const r = await postJson(
    'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
    { 'x-goog-api-key': key },
    {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { temperature: 0.1, responseMimeType: 'application/json' },
    }
  );
  if (!r.ok) throw new Error('LLM request failed (' + r.status + '): ' + r.raw.slice(0, 200));
  const data = JSON.parse(r.raw);
  const text = (data?.candidates?.[0]?.content?.parts ?? []).map((p) => p.text ?? '').join('');
  if (!text) throw new Error('LLM returned no text');
  return text;
}

const primaryCfg = () => ({ base: process.env.LLM_BASE_URL, model: process.env.LLM_MODEL, key: process.env.LLM_API_KEY });
const fallbackCfg = () => ({ base: process.env.FALLBACK_LLM_BASE_URL, model: process.env.FALLBACK_LLM_MODEL, key: process.env.FALLBACK_LLM_API_KEY });

export async function callOpenAICompatible({ system, user, model: modelOverride }, cfg = primaryCfg()) {
  const base = (cfg.base || '').replace(/\/+$/, '');
  const model = modelOverride || cfg.model;
  const key = cfg.key;
  if (!base || !model) throw new Error('LLM_BASE_URL and LLM_MODEL must be set for the openai provider');

  const headers = key ? { Authorization: 'Bearer ' + key } : {}; // local servers may need no key
  const body = {
    model,
    temperature: 0.1,
    messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    response_format: { type: 'json_object' },
  };

  let r = await postJson(base + '/chat/completions', headers, body);
  // Some free models do not support JSON mode: retry once without it (the prompt still demands JSON).
  if (!r.ok && r.status === 400 && /response_format|json/i.test(r.raw)) {
    delete body.response_format;
    r = await postJson(base + '/chat/completions', headers, body);
  }
  if (!r.ok) throw new Error('LLM request failed (' + r.status + '): ' + r.raw.slice(0, 200));
  const data = JSON.parse(r.raw);
  const text = data?.choices?.[0]?.message?.content;
  if (!text) throw new Error('LLM returned no text');
  return text;
}

// Mock for the merge step: answers the first open topic with the reply's first sentence.
function mockMerge({ user }) {
  const topic = /topic "([^"]+)"/.exec(user)?.[1];
  const reply = /<reply>\n([\s\S]*?)\n<\/reply>/.exec(user)?.[1] ?? '';
  const first = (reply.match(/[^.!?\n]+/) || [''])[0].trim().slice(0, 120);
  const answers = topic && first ? [{ topic, outcome: 'answered', evidence: first, summary: 'Mock answer.' }] : [];
  return JSON.stringify({ answers, additions: [] });
}

// Mock for the support check: every item is supported (the real check is what can hold things back).
function mockSupport({ user }) {
  const ids = [...user.matchAll(/id "([^"]+)"/g)].map((m) => m[1]);
  return JSON.stringify({ verdicts: ids.map((id) => ({ id, verdict: 'supported', reason: '' })) });
}

export async function callLLM(args) {
  if (process.env.MOCK_LLM === 'true') {
    if (/checking whether a quote supports/.test(args.system)) return mockSupport(args);
    return /client's reply to clarifying questions/.test(args.system) ? mockMerge(args) : MOCK_RESPONSE;
  }
  const provider = process.env.LLM_PROVIDER || (process.env.GEMINI_API_KEY ? 'gemini' : 'openai');
  try {
    return provider === 'gemini' ? await callGemini(args) : await callOpenAICompatible(args);
  } catch (primaryError) {
    const fb = fallbackCfg();
    if (!fb.base || !fb.model) throw primaryError;
    console.warn('Primary AI provider failed (' + String(primaryError.message).slice(0, 80) + '); trying fallback');
    return callOpenAICompatible({ ...args, model: undefined }, fb); // the override names a primary-provider model
  }
}

// The support check can use a different model (SUPPORT_CHECK_MODEL) so it is a more independent second opinion.
export const callSupportLLM = (args) => callLLM({ ...args, model: process.env.SUPPORT_CHECK_MODEL || undefined });
