// ── voice-agent (v1, text) ────────────────────────────────────────────────
// The WMP setup assistant's brain: one Claude turn per call, reading and
// writing the session in wmp_setup_sessions. PWC staff only, checked here
// AND in the database (RLS + wp_voice_allow), never only in the UI.
//
// Phase 2 of the voice brief (2026-12-11): text first. Speech-to-text
// (voice-presign → Transcribe) and text-to-speech (voice-tts → Polly) come in
// Phase 3 and send this function the same final transcript text.
//
// The model is reached through llm.mjs only. Today: the Anthropic API with the
// ANTHROPIC_API_KEY secret ai-user already has. Bedrock later is a change to
// llm.mjs + secrets (see its header).
//
// Every query runs with the CALLER's token, so RLS applies; no service key.
//
// Secrets / env: ANTHROPIC_API_KEY (set), WMP_VOICE_MODEL_ID (optional,
// default claude-haiku-4-5-20251001), WMP_VOICE_PROVIDER (optional,
// 'anthropic'). Deploy: supabase functions deploy voice-agent (Verify JWT on).
// Needs sql/2026-12-11-wmp-voice-setup.sql.
//
// Body: { action, ... }
//   start   { project_id, prefill?, context? }  → resumes this staff member's
//           open session on the project, or creates one; runs the greeting
//   turn    { session_id, text }               → one conversational turn
//   set     { session_id, writes }             → typed edits from the setup
//           pane; saved at once, the assistant picks them up next turn
//   confirm { session_id, fields }            → ✓ on a prefilled / read-back value
//   pause   { session_id }
//   handoff { session_id }                     → only when complete; returns
//           the values for the browser to load into the generator
//   get     { session_id }

import { createClient } from "npm:@supabase/supabase-js@2";
import {
  getSetupState, wsuNewSession, wsuPrefill, wsuSetFields, wsuConfirm, wsuSchemaForClient, wsuSummary, WSU_FIELD, wsuSay,
} from "./setup.mjs";
import { wsuAgentTurn } from "./agent.mjs";
import { llmConfig, llmTurn } from "./llm.mjs";

const ADMIN_EMAIL = "lachy@prowaste.au";
const ALLOWED_ORIGINS = [
  "https://prowasteconsultants.github.io",
  "https://wasteplanner.au",
  "https://www.wasteplanner.au",
];
function corsHeaders(origin: string | null): Record<string, string> {
  const ok = origin && (ALLOWED_ORIGINS.includes(origin) ||
    origin.startsWith("http://localhost") || origin.startsWith("http://127.0.0.1"));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : ALLOWED_ORIGINS[0],
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Content-Type": "application/json",
  };
}
const json = (body: unknown, status: number, h: Record<string, string>) =>
  new Response(JSON.stringify(body), { status, headers: h });

const CAP_WORDS: Record<string, string> = {
  staff_only: "The WMP setup assistant is for Pro Waste staff.",
  disabled: "The WMP setup assistant is switched off (app_flags.wmp_voice_setup).",
  turn_cap: "You've reached today's limit of assistant turns. It resets at midnight Melbourne time.",
  audio_cap: "You've reached today's voice limit. It resets at midnight Melbourne time.",
};

// What the browser needs back after any action.
function view(row: any, extra: Record<string, unknown> = {}) {
  const session = { id: row.id, project_id: row.project_id, status: row.status, values: row.values,
    field_status: row.field_status, transcript: row.transcript, usage: row.usage, updated_at: row.updated_at };
  return { session, schema: wsuSchemaForClient(), setup_state: getSetupState(row, row.context), ...extra };
}

// The [start] note: what is already known, so the greeting can say it.
function startNote(s: any): string {
  const have = Object.keys(s.values || {}).filter((k) => WSU_FIELD[k])
    .map((k) => `${WSU_FIELD[k].label} ${wsuSay(WSU_FIELD[k], s.values[k])}`);
  return have.length ? `Prefilled from the project and plans: ${have.join("; ")}.` : "Nothing prefilled yet.";
}

Deno.serve(async (req) => {
  const cors = corsHeaders(req.headers.get("origin"));
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405, cors);

  const auth = req.headers.get("authorization") ?? "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Sign in first." }, 401, cors);
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });
  const { data: { user } } = await sb.auth.getUser(auth.slice(7));
  if (!user || (user as any).is_anonymous) return json({ error: "Sign in first." }, 401, cors);

  // Staff gate. profiles.is_staff is the rule (the admin address too, as in
  // ai-user) — never the email domain alone, which an unconfirmed sign-up
  // could claim.
  const { data: profile } = await sb.from("profiles").select("is_staff").eq("uuid", user.id).maybeSingle();
  const isStaff = profile?.is_staff === true || (user.email === ADMIN_EMAIL && !!user.email_confirmed_at);
  if (!isStaff) return json({ error: CAP_WORDS.staff_only }, 403, cors);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON body" }, 400, cors); }
  const action = String(body?.action || "");

  const load = async (id: string) => {
    const { data, error } = await sb.from("wmp_setup_sessions").select("*").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (!data || data.user_id !== user.id) throw new Error("Session not found.");
    return data;
  };
  const save = async (row: any) => {
    const { data, error } = await sb.from("wmp_setup_sessions").update({
      values: row.values, field_status: row.field_status, transcript: row.transcript, context: row.context,
      status: row.status, usage: row.usage, schema_version: row.schema_version,
    }).eq("id", row.id).select("*").single();
    if (error) throw new Error(error.message);
    return data;
  };
  // the daily cap + feature flag, asked of the database before a model call
  const allow = async () => {
    const { data, error } = await sb.rpc("wp_voice_allow", { p_audio_seconds: Number(body?.audio_seconds) || 0 });
    if (error) throw new Error(/function .* does not exist/i.test(error.message)
      ? "Run sql/2026-12-11-wmp-voice-setup.sql first." : error.message);
    return data as { ok: boolean; reason?: string };
  };
  const councilRows = async (s: any) => {
    if (!s.values?.council && !s.values?.state) return [];
    const { data } = await sb.from("council_guidelines")
      .select("council_key,council_name,doc_slot,version,superseded_at,created_at,updated_at,requirements");
    return data || [];
  };
  const cfg = llmConfig(Deno.env);
  const llm = (r: any) => llmTurn(r, cfg);

  // one model turn, with the cap check before and the usage record after
  const runTurn = async (row: any, text: string, kind: string) => {
    const a = await allow();
    if (!a?.ok) return { row, blocked: CAP_WORDS[a?.reason || "disabled"] || "Not allowed." };
    const rows = await councilRows(row);
    const t = await wsuAgentTurn(row, text, { ctx: row.context, llm, councilRows: rows, kind });
    const saved = await save({ ...t.session, id: row.id, status: t.finished ? "complete" : (t.session.status === "paused" ? "active" : t.session.status) });
    await sb.rpc("wp_voice_record", { p_turns: 1, p_audio_seconds: Number(body?.audio_seconds) || 0,
      p_tts_chars: 0, p_tokens_in: t.usage.tokens_in, p_tokens_out: t.usage.tokens_out });
    return { row: saved, turn: t };
  };
  const turnOut = (r: any) => r.blocked
    ? view(r.row, { blocked: r.blocked })
    : view(r.row, { speech: r.turn.speech, display_text: r.turn.display_text, fields_changed: r.turn.fields_changed,
        finished: r.turn.finished || null });

  try {
    if (action === "start") {
      const projectId = String(body.project_id || "");
      if (!projectId) return json({ error: "project_id is required." }, 400, cors);
      const context = body.context && typeof body.context === "object" ? body.context : {};
      const { data: open } = await sb.from("wmp_setup_sessions").select("*")
        .eq("project_id", projectId).eq("user_id", user.id).in("status", ["active", "paused", "complete"])
        .order("updated_at", { ascending: false }).limit(1);
      if (open && open[0]) {
        let row = { ...open[0], context: { ...(open[0].context || {}), ...context } };
        row = { ...row, ...wsuPrefill(row, body.prefill || {}).session, id: row.id };
        if (row.status === "paused") row.status = "active";
        const r = await runTurn(row, "Recap where we are in one sentence, then carry on.", "resume");
        return json(turnOut(r), 200, cors);
      }
      const fresh = wsuNewSession({ projectId, userId: user.id, prefill: body.prefill || {}, context });
      const { data: ins, error } = await sb.from("wmp_setup_sessions").insert({
        project_id: projectId, user_id: user.id, schema_version: fresh.schema_version, values: fresh.values,
        field_status: fresh.field_status, transcript: [], context, status: "active", usage: fresh.usage,
      }).select("*").single();
      if (error) throw new Error(/relation .* does not exist/i.test(error.message)
        ? "Run sql/2026-12-11-wmp-voice-setup.sql first." : error.message);
      const r = await runTurn(ins, startNote(ins), "start");
      return json(turnOut(r), 200, cors);
    }

    const row = await load(String(body.session_id || ""));
    if (action === "get") return json(view(row), 200, cors);

    if (action === "turn") {
      if (row.status === "handed_off") return json({ error: "This setup was already handed to the generator." }, 409, cors);
      const text = String(body.text || "").trim().slice(0, 2000);
      if (!text) return json({ error: "Say or type something first." }, 400, cors);
      const r = await runTurn(row, text, "user");
      return json(turnOut(r), 200, cors);
    }

    if (action === "set") {
      const r = wsuSetFields(row, body.writes, row.context, Date.now(), { manual: true });
      const note = r.changed.map((k: string) => `${WSU_FIELD[k].label}: ${r.session.field_status[k]?.s === "tbc" ? "TBC" : wsuSay(WSU_FIELD[k], r.session.values[k])}`).join("; ");
      if (note) r.session.transcript = (r.session.transcript || []).concat([{ role: "user", kind: "form", text: `[form] ${note}`, ts: Date.now(), fields: r.changed }]);
      if (r.session.status === "complete" && !getSetupState(r.session, row.context).isComplete) r.session.status = "active";
      const saved = await save({ ...r.session, id: row.id });
      return json(view(saved, { fields_changed: r.changed, errors: r.errors }), 200, cors);
    }

    if (action === "confirm") {
      const r = wsuConfirm(row, body.fields, Date.now());
      const note = r.changed.map((k: string) => `${WSU_FIELD[k].label} confirmed`).join("; ");
      if (note) r.session.transcript = (r.session.transcript || []).concat([{ role: "user", kind: "form", text: `[form] ${note}`, ts: Date.now(), fields: r.changed }]);
      const saved = await save({ ...r.session, id: row.id });
      return json(view(saved, { fields_changed: r.changed, errors: r.errors }), 200, cors);
    }

    if (action === "pause") {
      const saved = row.status === "active" ? await save({ ...row, status: "paused" }) : row;
      return json(view(saved), 200, cors);
    }

    if (action === "handoff") {
      const st = getSetupState(row, row.context);
      if (!st.isComplete) return json({ ...view(row), error: "Setup is not complete yet." }, 409, cors);
      const saved = await save({ ...row, status: "handed_off" });
      return json(view(saved, { summary: wsuSummary(saved) }), 200, cors);
    }

    return json({ error: `Unknown action "${action}".` }, 400, cors);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500, cors);
  }
});
