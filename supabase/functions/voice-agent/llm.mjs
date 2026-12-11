// ── voice-agent model adapter ─────────────────────────────────────────────
// ONE function, llmTurn, is the only place the assistant reaches a model.
// Its request and reply are the Anthropic Messages shape (system, messages
// with text / tool_use / tool_result blocks, tools with input_schema), which
// the rest of the function speaks. Today it calls the Anthropic API with the
// same ANTHROPIC_API_KEY secret ai-user uses.
//
// Moving to Bedrock later (2026-12-11, Lachy: "set up Claude first") changes
// this file only:
//   WMP_VOICE_PROVIDER = 'bedrock', WMP_VOICE_MODEL_ID = the au. inference
//   profile id, AWS_REGION = ap-southeast-2, AWS keys as function secrets.
// Bedrock's InvokeModel takes this same Messages body (with
// anthropic_version 'bedrock-2023-05-31' instead of the header, and the model
// in the URL), so the request translation is small; the SigV4 signing can
// reuse publish-rates/r2.mjs's s3Authorization with service 'bedrock'.
// Until that is built, 'bedrock' refuses with a plain error rather than
// silently falling back to the Anthropic API — a residency setting must
// never quietly not apply.

export const LLM_DEFAULT_MODEL = 'claude-haiku-4-5-20251001';

export function llmConfig(env) {
  const get = k => (env && typeof env.get === 'function') ? env.get(k) : (env || {})[k];
  return {
    provider: (get('WMP_VOICE_PROVIDER') || 'anthropic').toLowerCase(),
    model: get('WMP_VOICE_MODEL_ID') || LLM_DEFAULT_MODEL,
    apiKey: get('ANTHROPIC_API_KEY') || null,
    maxTokens: Math.min(2048, Number(get('WMP_VOICE_MAX_TOKENS')) || 700),
  };
}

// req: { system, messages, tools }. Returns { content, stop_reason,
// usage: { input_tokens, output_tokens } } or throws with a readable message.
export async function llmTurn(req, cfg, fetchImpl = fetch) {
  if (cfg.provider === 'anthropic') {
    if (!cfg.apiKey) throw new Error('ANTHROPIC_API_KEY secret not set');
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': cfg.apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: cfg.model, max_tokens: cfg.maxTokens, system: req.system, messages: req.messages, tools: req.tools }),
    });
    let j = null; try { j = await res.json(); } catch (_) { /* non-JSON */ }
    if (!res.ok) throw new Error((j && j.error && (j.error.message || j.error.type)) || `Anthropic API error ${res.status}`);
    return { content: j.content || [], stop_reason: j.stop_reason, usage: j.usage || { input_tokens: 0, output_tokens: 0 } };
  }
  if (cfg.provider === 'bedrock') throw new Error('WMP_VOICE_PROVIDER=bedrock is not built yet — unset it to use the Anthropic API.');
  throw new Error(`Unknown WMP_VOICE_PROVIDER "${cfg.provider}".`);
}

// The spoken text of a reply: its text blocks joined, markdown and symbols
// the system prompt forbids stripped in case one slips through.
export function llmSpeech(content) {
  const t = (content || []).filter(b => b && b.type === 'text').map(b => b.text).join(' ').trim();
  return t.replace(/[*_#`>]/g, '').replace(/m²/g, 'square metres').replace(/(\d)\s?%/g, '$1 percent').replace(/\s+/g, ' ').trim();
}
