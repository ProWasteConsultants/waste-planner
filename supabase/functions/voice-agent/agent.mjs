// ── voice-agent: one conversational turn (pure apart from the injected model)
// The transcript is the conversation's memory; the session's values and
// field_status are the truth. Each turn: the user's words (or a [start] /
// [resume] / [form] note) go to Claude with the setup_state recomputed from
// the session; Claude's tool calls run through wsuRunTool (server-validated
// writes); the loop ends on a reply with no tool call. Tested with a scripted
// model in tests/wmp-voice-setup.test.js.

import { WSU_TOOLS, WSU_SYSTEM, getSetupState, wsuRunTool, wsuStateForModel, wsuClone } from './setup.mjs';
import { llmSpeech } from './llm.mjs';

export const WSU_HISTORY_TURNS = 16;
export const WSU_MAX_TOOL_ROUNDS = 6;

// Anthropic messages from the transcript: user/assistant text only, roles
// alternating (consecutive same-role turns are joined), starting with a user.
export function wsuHistoryMessages(transcript, limit = WSU_HISTORY_TURNS) {
  const turns = (transcript || []).filter(t => t && (t.role === 'user' || t.role === 'assistant') && t.text).slice(-limit);
  const out = [];
  for (const t of turns) {
    const last = out[out.length - 1];
    if (last && last.role === t.role) last.content += '\n' + t.text;
    else out.push({ role: t.role, content: t.text });
  }
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

// kind: 'user' (spoken/typed words) · 'start' · 'resume' · 'form' (a note of
// a manual edit, already saved). Returns the turn output the brief asks for:
// { speech, display_text, fields_changed, setup_state } plus the session.
export async function wsuAgentTurn(session, text, opts) {
  const { ctx, llm, councilRows = [], now = Date.now(), kind = 'user' } = opts || {};
  let s = wsuClone(session);
  const say = kind === 'user' ? String(text || '').trim() : `[${kind}] ${String(text || '').trim()}`.trim();
  if (!say) throw new Error('Nothing to send.');
  s.transcript = (s.transcript || []).concat([{ role: 'user', kind, text: say, ts: now }]);

  const messages = wsuHistoryMessages(s.transcript);
  // the state rides the newest user message, so the model always works from it
  const last = messages[messages.length - 1];
  last.content = `${last.content}\n\n<setup_state>${wsuStateForModel(getSetupState(s, ctx), s)}</setup_state>`;

  const usage = { tokens_in: 0, tokens_out: 0 };
  const changed = new Set();
  let reply = null, finished = null;
  for (let round = 0; round < WSU_MAX_TOOL_ROUNDS; round++) {
    const r = await llm({ system: WSU_SYSTEM, messages, tools: WSU_TOOLS });
    usage.tokens_in += (r.usage && r.usage.input_tokens) || 0;
    usage.tokens_out += (r.usage && r.usage.output_tokens) || 0;
    const calls = (r.content || []).filter(b => b && b.type === 'tool_use');
    if (!calls.length) { reply = r.content; break; }
    messages.push({ role: 'assistant', content: r.content });
    const results = [];
    for (const c of calls) {
      const out = wsuRunTool(c.name, c.input, s, ctx, { councilRows }, now);
      s = out.session;
      (out.changed || []).forEach(k => changed.add(k));
      if (c.name === 'finish_setup' && out.result && out.result.ok) finished = out.result.summary;
      results.push({ type: 'tool_result', tool_use_id: c.id, content: JSON.stringify(out.result) });
    }
    messages.push({ role: 'user', content: results });
    // keep the last text the model wrote alongside its tool calls, in case
    // the loop runs out before a plain reply
    const txt = (r.content || []).filter(b => b.type === 'text');
    if (txt.length) reply = txt;
  }
  let speech = llmSpeech(reply);
  if (!speech) speech = 'Sorry, I lost my place. Could you say that again?';
  const state = getSetupState(s, ctx);
  s.transcript.push({ role: 'assistant', text: speech, ts: now, fields: Array.from(changed) });
  s.usage = { ...(s.usage || {}), tokens_in: ((s.usage || {}).tokens_in || 0) + usage.tokens_in,
    tokens_out: ((s.usage || {}).tokens_out || 0) + usage.tokens_out, turns: ((s.usage || {}).turns || 0) + 1 };
  return { session: s, speech, display_text: speech, fields_changed: Array.from(changed), setup_state: state, finished, usage };
}
