import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

async function verifySig(signingKey: string, timestamp: string, token: string, signature: string): Promise<boolean> {
  try {
    const enc = new TextEncoder();
    const key = await crypto.subtle.importKey("raw", enc.encode(signingKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    const mac = await crypto.subtle.sign("HMAC", key, enc.encode(String(timestamp) + String(token)));
    const hex = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, "0")).join("");
    return hex === signature;
  } catch { return false; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok", { status: 200 });
  let body: any;
  try { body = await req.json(); } catch { return new Response("bad json", { status: 400 }); }

  const sig = body?.signature || {};
  const data = body?.["event-data"] || {};
  const signingKey = Deno.env.get("MAILGUN_WEBHOOK_SIGNING_KEY") || "";

  let verified = false;
  if (signingKey) {
    verified = await verifySig(signingKey, sig.timestamp, sig.token, sig.signature);
    if (!verified) return new Response("bad signature", { status: 406 });
  }

  const uv = data["user-variables"] || {};
  const probidId = uv.probid_id || null;
  if (!probidId) return new Response("ignored", { status: 200 });

  const row = {
    probid_type: uv.probid_type || null,
    probid_id: String(probidId),
    recipient: data.recipient || null,
    event: data.event || null,
    event_at: data.timestamp ? new Date(Number(data.timestamp) * 1000).toISOString() : new Date().toISOString(),
    message_id: (data.message && data.message.headers && data.message.headers["message-id"]) || null,
    verified,
    raw: data,
  };

  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { error } = await supa.from("email_events").insert(row);
  if (error) { console.error("[mailgun-events] insert", error); return new Response("db error", { status: 500 }); }

  // Notification-rule emails also update their outbox row's delivery status (latest event wins).
  if (row.probid_type === "notif_outbox") {
    let detail: string | null = null;
    const ev = String(row.event || "");
    if (ev === "failed" || ev === "rejected" || ev === "complained") {
      const sev = data.severity ? (String(data.severity) + ": ") : "";
      const ds = data["delivery-status"] || {};
      const reason = ds.message || ds.description || data.reason || (ev === "complained" ? "spam complaint" : "");
      detail = (sev + String(reason)).slice(0, 300) || ev;
    }
    try {
      await supa.from("notification_outbox")
        .update({ delivery_state: ev, delivery_at: row.event_at, delivery_detail: detail })
        .eq("id", row.probid_id);
    } catch (e) { console.error("[mailgun-events] outbox update", String(e)); }
  }

  return new Response("ok", { status: 200 });
});

