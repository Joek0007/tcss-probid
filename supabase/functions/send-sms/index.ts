// r497: ProBid sends texts through here — the ClickSend login/key live only in public.company_secrets.
// Body: { to, message, purpose: 'sms_dispatch' | 'sms_test' }. The caller must be allowed (app_send_allowed).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ANON_KEY     = Deno.env.get("SUPABASE_ANON_KEY")!;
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
  if (req.method !== "POST") return out(405, { ok: false, message: "POST only" });
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return out(401, { ok: false, message: "Sign in first" });
  let b: any = {}; try { b = await req.json(); } catch (_) { return out(400, { ok: false, message: "Bad request" }); }
  const purpose = String(b.purpose || "");
  if (!["sms_dispatch", "sms_test"].includes(purpose)) return out(400, { ok: false, message: "Unknown purpose" });
  let d = String(b.to || "").replace(/\D/g, ""); if (d.length === 10) d = "1" + d;
  const msg = String(b.message || "").slice(0, 600);
  if (d.length < 11 || !msg) return out(400, { ok: false, message: "Phone number and message needed" });

  const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
  const { data: allowed, error: pErr } = await asUser.rpc("app_send_allowed", { p_purpose: purpose });
  if (pErr) return out(401, { ok: false, message: "Sign in again (" + pErr.message + ")" });
  if (allowed !== true) return out(403, { ok: false, message: "You don't have permission to send texts" });

  const sb = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: rows } = await sb.from("company_secrets").select("name,value").in("name", ["csUser", "csKey"]);
  const sec: any = {}; (rows || []).forEach((r: any) => { sec[r.name] = r.value; });
  const { data: cs } = await sb.from("company_settings").select("settings_json").limit(1).maybeSingle();
  const s = (cs && cs.settings_json) || {};
  if (!sec.csUser) sec.csUser = s.csUser; if (!sec.csKey) sec.csKey = s.csKey;   // old settings copy only until the move runs
  if (!sec.csUser || !sec.csKey) return out(400, { ok: false, message: "ClickSend login not set — Settings → SMS" });
  const from = String(s.csFrom || s.cabbr || "").slice(0, 11);
  const r = await fetch("https://rest.clicksend.com/v3/sms/send", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: "Basic " + btoa(sec.csUser + ":" + sec.csKey) },
    body: JSON.stringify({ messages: [{ source: "probid", body: msg, to: "+" + d, ...(from ? { from } : {}) }] }),
  });
  const j: any = await r.json().catch(() => ({}));
  const st = j && j.data && j.data.messages && j.data.messages[0] && j.data.messages[0].status;
  const ok = r.ok && j.response_code === "SUCCESS" && st === "SUCCESS";
  return out(200, { ok, status: st || j.response_code || r.status, message: ok ? "sent" : (j.response_msg || "ClickSend refused") });
});
