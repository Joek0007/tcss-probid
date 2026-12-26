import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { MODULE_TABLES, pickCompany, alertFromFor, brandFor } from "./company.ts";
import { budgetSettings, isStale, undeliverable, onRefusal } from "./sendrules.ts";   // r673

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_KEY  = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
// r475: no password in this file. The caller (the database's once-a-minute job) sends the vault secret
// "notif_dispatch_secret"; it is checked by notif_dispatch_secret_ok() — callable only with the service key.

function esc(s: any) {
  return String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
function escAttr(s: any) {
  return esc(s).replace(/"/g, "&quot;");
}
function normPhone(p: any) {
  let d = String(p || "").replace(/\D/g, "");
  if (!d) return "";
  if (d.length === 10) d = "1" + d;
  return "+" + d;
}
function json(o: any) {
  return new Response(JSON.stringify(o), { status: 200, headers: { "Content-Type": "application/json" } });
}
async function mark(sb: any, id: string, state: string, extra: any) {
  await sb.from("notification_outbox").update({ state, ...extra }).eq("id", id);
}
// r316: deep link straight to the record — "<appUrl>#/open/<module>/<rec_id>". The app routes it through the
// same opener the in-app bell uses (wtOpenNotifTarget). appUrl is tenant config (Settings → Company → ProBid App
// Web Address); with none set, no link is added (the email is unchanged).
function deepLink(appUrl: string, module: any, recId: any) {
  const base = String(appUrl || "").trim();
  if (!base || !module) return "";
  const root = base.split("#")[0];
  return root + "#/open/" + encodeURIComponent(String(module)) + "/" + encodeURIComponent(String(recId || ""));
}
// r431: alert emails have their OWN sender. Before r431 this used Settings mgFrom — the invoice sender — so once
// r360 filled mgFrom with "<Co> Invoicing <invoicing@…>", every alert email showed "TCSS Invoicing".
// Order: Settings notifFrom ("Alert emails From") → "<company short name> ProBid <notifications@<domain>>".
// Never mgFrom. The brand comes from Settings (cabbr / cname), not a literal (non-negotiable #7).
// r473: when the alert's record belongs to a company, the name becomes that company's ("DCC ProBid") — see company.ts.
export function alertFrom(s: any, mgDomain: string) {
  const own = String(s.notifFrom || "").trim();
  if (own) return own;
  const brand = String(s.cabbr || s.cname || "").trim();
  return (brand ? brand + " " : "") + "ProBid <notifications@" + mgDomain + ">";
}
function brandName(s: any) {
  const b = String(s.cabbr || s.cname || "").trim();
  return (b ? b + " " : "") + "ProBid";
}

// r473: companies registry (code → row) + the company of one outbox row's record (cached per run; never throws)
async function loadRegistry(sb: any) {
  const reg: Record<string, any> = {};
  try {
    const { data } = await sb.from("companies").select("code,name,short_name,is_active");
    for (const c of (data || [])) if (c && c.code && c.is_active !== false) reg[c.code] = c;
  } catch (_) { /* no registry → every alert keeps the Settings sender */ }
  return reg;
}
async function rowCompany(sb: any, row: any, reg: Record<string, any>, cache: Map<string, string>) {
  const m = MODULE_TABLES[String(row.module || "")];
  const id = String(row.rec_id || "").trim();
  if (!m || !id || !Object.keys(reg).length) return "";
  const key = m.table + "|" + id;
  if (cache.has(key)) return cache.get(key)!;
  let co = "";
  try {
    const { data } = await sb.from(m.table).select(m.brand ? "owner_co,brand" : "owner_co").eq("id", id).maybeSingle();
    co = pickCompany(data, reg);
  } catch (_) { co = ""; }
  cache.set(key, co);
  return co;
}

Deno.serve(async (req) => {
  try {
    const sb = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: okSecret, error: secErr } = await sb.rpc("notif_dispatch_secret_ok", { p: req.headers.get("x-notif-secret") || "" });
    if (secErr || okSecret !== true) return new Response("forbidden", { status: 401 });

    const { data: cs } = await sb.from("company_settings").select("settings_json").eq("id", 1).single();
    const s = (cs && cs.settings_json) || {};
    // r497: sending keys live in company_secrets (no app access); the old settings copy is only a fallback.
    { const { data: secRows } = await sb.from("company_secrets").select("name,value");
      (secRows || []).forEach((r: any) => { if (r && r.value) (s as any)[r.name] = r.value; }); }
    if (s.notifMasterOn === false) return json({ ok: true, skipped: "master_off" });

    const sandbox   = s.notifSandbox !== false;
    const sandboxTo = String(s.notifSandboxTo || "joek@tcss.com").trim();
    const sandboxSms = normPhone(s.notifSandboxSms || "");
    const BATCH = Math.min(Number(s.notifBatch) || 25, 100);
    const nowIso = new Date().toISOString();
    const appUrl = String(s.appUrl || "").trim();
    const out: any = { ok: true, sandbox, email: { drained: 0, sent: 0, failed: 0 }, sms: { drained: 0, sent: 0, held_skipped: 0, failed: 0 } };

    // ===================== EMAIL (always instant) =====================
    if (s.notifEmailOn !== false) {
      const mgKey = s.mgKey;
      if (!mgKey) { out.email.error = "no_mailgun_key"; }
      else {
        const mgDomain = String(s.mgDomain || "tcss.com").trim();
        const mgFrom   = alertFrom(s, mgDomain);   // r431: never the invoice sender
        out.email.from = mgFrom;
        const reg = await loadRegistry(sb);          // r473
        const coCache = new Map<string, string>();
        // r673: alerts get only part of the day's sending; the rest is kept for invoices, proposals and POs.
        const bud = budgetSettings(s);
        const dayAgo = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
        const { count: sentDay } = await sb.from("notification_outbox").select("id", { count: "exact", head: true })
          .eq("channel", "email").eq("state", "sent").gte("sent_at", dayAgo);
        let budget = Math.max(0, bud.dailyCap - (sentDay || 0));
        out.email.sent_last_24h = sentDay || 0; out.email.daily_cap = bud.dailyCap;
        const { data: rows } = await sb.from("notification_outbox")
          .select("*").eq("channel", "email")
          .or(`state.eq.pending,and(state.eq.held,release_at.lte.${nowIso})`)   // r673: held = waiting to try again
          .order("created_at", { ascending: true }).limit(BATCH);
        for (const row of (rows || [])) {
          const nowMs = Date.now();
          const realTo = String(row.to_addr || "").trim();
          const to = sandbox ? sandboxTo : realTo;
          // r673: never send late, never send to an address that can't receive mail — these cost nothing
          const stale = isStale(row.created_at, nowMs, bud.maxAgeHours);
          const dead = !realTo ? "empty_to" : (undeliverable(to) ? ("undeliverable:" + to) : "");
          if (!stale && !dead && budget <= 0) { out.email.capped = true; break; }   // stays waiting for tomorrow's room
          const { data: claimed } = await sb.from("notification_outbox")
            .update({ state: "sending", attempts: (row.attempts || 0) + 1 })
            .eq("id", row.id).in("state", ["pending", "held"]).select("id");
          if (!claimed || !claimed.length) continue;
          out.email.drained++;
          if (stale) { await mark(sb, row.id, "skipped", { error: "stale_over_" + bud.maxAgeHours + "h" }); out.email.skipped = (out.email.skipped || 0) + 1; continue; }
          if (dead) { await mark(sb, row.id, "skipped", { error: dead }); out.email.skipped = (out.email.skipped || 0) + 1; continue; }
          budget--;
          const co = await rowCompany(sb, row, reg, coCache);          // r473
          const rowFrom = alertFromFor(mgFrom, co, reg);
          const rowBrand = brandFor(brandName(s), co, reg);
          const subject = sandbox ? ("[SANDBOX → " + realTo + "] " + (row.subject || "")) : (row.subject || "");
          const link = deepLink(appUrl, row.module, row.rec_id);
          const html =
            '<div style="font-family:Arial,sans-serif;max-width:560px;margin:0 auto;color:#0d1b2a">' +
              (sandbox ? '<div style="background:#fff3cd;border:1px solid #ffe08a;color:#8a6d3b;padding:8px 12px;border-radius:6px;font-size:12px;margin-bottom:12px">SANDBOX TEST — this would have been sent to <b>' + esc(realTo) + '</b>. No one else was emailed.</div>' : '') +
              '<div style="border-left:4px solid #1565c0;padding:6px 14px;font-size:15px;font-weight:700">' + esc(row.subject || "") + '</div>' +
              '<div style="margin:12px 2px;font-size:14px;white-space:pre-wrap">' + esc(row.body || "") + '</div>' +
              '<table style="width:100%;border-collapse:collapse;margin:14px 0;font-size:13px">' +
                (row.number   ? '<tr><td style="color:#90a4ae;padding:4px 10px;width:120px">Reference</td><td style="padding:4px 10px"><b>' + esc(row.number) + '</b></td></tr>' : '') +
                (row.customer ? '<tr><td style="color:#90a4ae;padding:4px 10px">Customer</td><td style="padding:4px 10px">' + esc(row.customer) + '</td></tr>' : '') +
                (row.status   ? '<tr><td style="color:#90a4ae;padding:4px 10px">Status</td><td style="padding:4px 10px">' + esc(row.status) + '</td></tr>' : '') +
              '</table>' +
              (link ? '<div style="margin:6px 0 18px"><a href="' + escAttr(link) + '" style="display:inline-block;background:#1565c0;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:10px 18px;border-radius:6px">Open in ProBid →</a></div>' : '') +
              '<div style="font-size:12px;color:#90a4ae;border-top:1px solid #eee;padding-top:10px">Sent by ' + esc(rowBrand) + ' notification rules' + (row.rule_name ? ' · rule: ' + esc(row.rule_name) : '') + '.</div>' +
            '</div>';
          const text = (row.subject || "") + "\n\n" + (row.body || "") + (link ? ("\n\nOpen in ProBid: " + link) : "");
          const form = new FormData();
          form.append("from", rowFrom); form.append("to", to); form.append("subject", subject);
          form.append("text", text); form.append("html", html);
          form.append("o:tag", "notif-rule");
          form.append("o:tracking-clicks", "no");   // r316: keep the deep link intact (no click-tracking redirect)
          form.append("v:probid_id", String(row.id));
          form.append("v:probid_type", "notif_outbox");
          try {
            const res = await fetch("https://api.mailgun.net/v3/" + mgDomain + "/messages", {
              method: "POST", headers: { Authorization: "Basic " + btoa("api:" + mgKey) }, body: form });
            const raw = await res.text();
            let d: any = {}; try { d = JSON.parse(raw); } catch (_) { d = { message: raw.slice(0, 300) }; }
            if (res.ok) { await mark(sb, row.id, "sent", { provider: "mailgun", provider_id: (d && d.id) || null, sent_at: new Date().toISOString(), release_at: null }); out.email.sent++; }
            else {
              // r673: "limit reached" waits and tries again (and stops this run); temporary errors retry; others fail
              const r = onRefusal(res.status, raw, (row.attempts || 0) + 1, Date.now());
              const err = "mg_" + res.status + ":" + raw.slice(0, 300);
              if (r.state === "held") { await mark(sb, row.id, "held", { provider: "mailgun", error: err, release_at: r.releaseAt }); out.email.waiting = (out.email.waiting || 0) + 1; }
              else { await mark(sb, row.id, "failed", { provider: "mailgun", error: err }); out.email.failed++; }
              if (r.stopRun) { out.email.limit_reached = true; break; }
            }
          } catch (e) {
            const r = onRefusal(0, String(e), (row.attempts || 0) + 1, Date.now());
            if (r.state === "held") { await mark(sb, row.id, "held", { error: String(e).slice(0, 300), release_at: r.releaseAt }); out.email.waiting = (out.email.waiting || 0) + 1; }
            else { await mark(sb, row.id, "failed", { error: String(e).slice(0, 300) }); out.email.failed++; }
          }
        }
      }
    }

    // ===================== SMS (quiet-hour held rows release automatically) =====================
    if (s.notifSmsOn !== false) {
      const csUser = s.csUser, csKey = s.csKey, csFrom = String(s.csFrom || "TCSS");
      if (!csUser || !csKey) { out.sms.error = "no_clicksend_creds"; }
      else {
        const { data: rows } = await sb.from("notification_outbox")
          .select("*").eq("channel", "sms")
          .or(`state.eq.pending,and(state.eq.held,release_at.lte.${nowIso})`)
          .order("created_at", { ascending: true }).limit(BATCH);
        const auth = "Basic " + btoa(csUser + ":" + csKey);
        for (const row of (rows || [])) {
          const { data: claimed } = await sb.from("notification_outbox")
            .update({ state: "sending", attempts: (row.attempts || 0) + 1 })
            .eq("id", row.id).in("state", ["pending", "held"]).select("id");
          if (!claimed || !claimed.length) continue;
          out.sms.drained++;
          const realTo = normPhone(row.to_addr);
          if (!realTo) { await mark(sb, row.id, "skipped", { error: "bad_phone" }); continue; }
          if (sandbox && !sandboxSms) { await mark(sb, row.id, "skipped", { error: "sandbox_no_sms_number" }); out.sms.held_skipped++; continue; }
          const to = sandbox ? sandboxSms : realTo;
          const body = (sandbox ? ("[SANDBOX → " + row.to_addr + "] ") : "") + String(row.body || "").slice(0, 900);
          try {
            const res = await fetch("https://rest.clicksend.com/v3/sms/send", {
              method: "POST", headers: { "Content-Type": "application/json", Authorization: auth },
              body: JSON.stringify({ messages: [{ source: "probid", body, to, from: csFrom, custom_string: String(row.id) }] }) });
            const d = await res.json().catch(() => ({}));
            const okSend = d && d.response_code === "SUCCESS";
            const mid = okSend && d.data && d.data.messages && d.data.messages[0] ? d.data.messages[0].message_id : null;
            if (okSend) { await mark(sb, row.id, "sent", { provider: "clicksend", provider_id: mid, sent_at: new Date().toISOString() }); out.sms.sent++; }
            else { await mark(sb, row.id, "failed", { provider: "clicksend", error: ("cs:" + JSON.stringify(d)).slice(0, 300) }); out.sms.failed++; }
          } catch (e) { await mark(sb, row.id, "failed", { error: String(e).slice(0, 300) }); out.sms.failed++; }
        }
      }
    }

    return json(out);
  } catch (e) {
    return json({ ok: false, error: String(e) });
  }
});
