import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// ClickSend SMS delivery-receipt (DLR) webhook. ClickSend callbacks are UNSIGNED, so we gate with a
// shared secret in the URL (?k=). We correlate the receipt to our outbox row by custom_string (the
// row id we set when sending) and fall back to provider_id = ClickSend message_id. Accepts GET query,
// JSON body, or form body since ClickSend's method isn't documented. Never 500s on odd input.
const SECRET = Deno.env.get("NOTIF_DISPATCH_SECRET") || "tcss_notif_dispatch_9f2k7x";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(o: any, s = 200) { return new Response(JSON.stringify(o), { status: s, headers: { "Content-Type": "application/json" } }); }

Deno.serve(async (req) => {
  try {
    const url = new URL(req.url);
    if ((url.searchParams.get("k") || "") !== SECRET) return new Response("forbidden", { status: 401 });

    // gather params from query + body (whichever ClickSend uses)
    const p: any = {};
    for (const [k, v] of url.searchParams) p[k] = v;
    if (req.method === "POST") {
      const ct = (req.headers.get("content-type") || "").toLowerCase();
      try {
        if (ct.includes("application/json")) Object.assign(p, await req.json());
        else { const f = await req.formData(); for (const [k, v] of f) p[k] = String(v); }
      } catch (_e) { /* ignore unparseable body; query params may still carry it */ }
    }

    const custom     = String(p.custom_string || "").trim();
    const messageId  = String(p.message_id || "").trim();
    const statusCode = String(p.status_code || "").trim();
    const statusText = String(p.status_text || p.status || "").trim();
    const errCode    = String(p.error_code || "").trim();
    const errText    = String(p.error_text || "").trim();
    const at = p.timestamp && /^\d+$/.test(String(p.timestamp))
      ? new Date(Number(p.timestamp) * 1000).toISOString()
      : new Date().toISOString();

    // map ClickSend status -> our delivery_state. Check FAILURE first: 'Undeliverable' contains the
    // substring 'deliver', so the delivered test must be both failure-excluded and anchored on
    // 'delivered'/'received on handset' (not a loose 'deliver').
    let dstate: string, detail: string | null = null;
    const hasErr  = !!errText && !/^(0|no ?error|success)?$/i.test(errCode);
    const failish = /fail|undeliver|expired|reject|invalid|cancel|blocked|unknown|error/i.test(statusText) || hasErr;
    const delivered = !failish && (statusCode === "201" || /delivered|received on handset/i.test(statusText));
    if (failish) { dstate = "failed"; detail = (statusText || errText || ("code " + statusCode)).slice(0, 300); }
    else if (delivered) { dstate = "delivered"; }
    else { dstate = (statusText ? statusText.toLowerCase() : "sent").slice(0, 40); }

    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const patch = { delivery_state: dstate, delivery_at: at, delivery_detail: detail };

    let matched = 0;
    if (custom && UUID_RE.test(custom)) {
      const r = await sb.from("notification_outbox").update(patch).eq("id", custom).eq("channel", "sms").select("id");
      matched = (r.data && r.data.length) || 0;
    }
    if (!matched && messageId) {
      const r = await sb.from("notification_outbox").update(patch).eq("provider_id", messageId).eq("channel", "sms").select("id");
      matched = (r.data && r.data.length) || 0;
    }
    return json({ ok: true, matched, delivery_state: dstate });
  } catch (e) {
    console.error("[clicksend-dlr]", String(e));
    return json({ ok: false, error: String(e) });
  }
});

