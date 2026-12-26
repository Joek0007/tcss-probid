// r497: ProBid sends email through here — the Mailgun key lives only in public.company_secrets (no app access).
// The caller must be signed in (the gateway checks the JWT) and allowed to send this kind of document:
// app_send_allowed(purpose) runs as the caller, with the same permission keys + default roles as PERM_DEFS.
// The app builds the same multipart form it always sent to Mailgun; it is passed on unchanged (not parsed).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY     = Deno.env.get("SUPABASE_ANON_KEY")!;
const PURPOSES = ["quote", "invoice", "ms_invoice", "po", "rfq", "lead", "wt_report"];   // r515: lead sheet; r664: Work Tracking progress report
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function out(status: number, o: any) {
  return new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return out(405, { message: "POST only" });
  // r515: read the whole upload FIRST — answering before the body is read left the browser hanging on "Sending…"
  // (live 12/17: an early "Unknown purpose" refusal never reached the screen).
  const buf = await req.arrayBuffer();
  const purpose = new URL(req.url).searchParams.get("purpose") || "";
  if (!PURPOSES.includes(purpose)) return out(400, { message: "Unknown purpose" });
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return out(401, { message: "Sign in first" });

  // 1. Is THIS person allowed to send this kind of email? (runs as the caller)
  const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
  const { data: allowed, error: pErr } = await asUser.rpc("app_send_allowed", { p_purpose: purpose });
  if (pErr) return out(401, { message: "Sign in again (" + pErr.message + ")" });
  if (allowed !== true) return out(403, { message: "You don't have permission to send this" });

  // 1b. r637: a quote that needs internal approval (e.g. below its job type's margin floor) never leaves unapproved —
  // the same rule the database uses for Sent / Won and the customer's approval link (app_qa_blocks).
  if (purpose === "quote") {
    const qid = new URL(req.url).searchParams.get("quote") || "";
    if (!/^[0-9a-f-]{36}$/i.test(qid)) return out(400, { message: "Save the quote before emailing it (and refresh ProBid if it's out of date)." });
    const { data: blocks, error: bErr } = await asUser.rpc("app_qa_blocks", { p_quote: qid });
    if (bErr) return out(400, { message: "Could not check the quote's approval (" + bErr.message + ")" });
    if (blocks === true) return out(403, { message: "This quote needs approval before it can be sent — use Request approval." });
  }

  // 2. Key + sending domain (server only)
  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: sec } = await sb.from("company_secrets").select("value").eq("name", "mgKey").maybeSingle();
  const { data: cs } = await sb.from("company_settings").select("settings_json").limit(1).maybeSingle();
  const s = (cs && cs.settings_json) || {};
  const key = (sec && sec.value) || String(s.mgKey || "");   // old settings copy only until the move runs
  const fromDom = String(s.mgFrom || "").replace(/.*@/, "").replace(/[>\s].*$/, "");
  const domain = (String(s.mgDomain || "").trim() || fromDom).toLowerCase();
  if (!key) return out(400, { message: "Mailgun key not set — Settings → Email sending" });
  if (!domain) return out(400, { message: "Sending domain not set — Settings → Email sending" });

  // 3. Forward the form unread
  const ct = req.headers.get("Content-Type") || "";
  if (!ct.startsWith("multipart/form-data")) return out(400, { message: "Expected a form" });
  if (buf.byteLength > 24 * 1024 * 1024) return out(413, { message: "Email too large (over 24 MB)" });
  const mg = await fetch("https://api.mailgun.net/v3/" + domain + "/messages", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa("api:" + key), "Content-Type": ct },
    body: buf,
  });
  const text = await mg.text();
  let body: any; try { body = JSON.parse(text); } catch (_) { body = { message: text.slice(0, 300) }; }
  return out(mg.status, body);
});

