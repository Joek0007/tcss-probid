// r391 — Leads slice 4g part 2: a company website's contact form → one lead in ProBid.
// Public (no sign-in). The form KEY decides the company (lead_settings.inbound_key); everything else is decided by the
// database function lead_inbound_create(), which only the service role may call.
// Spam (Joe 2026-12-05): a hidden honeypot field + 5 posts per IP per hour (in the database). The visitor always gets the
// same "thanks" answer, so a bot learns nothing. The website's own form keeps working exactly as before.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "content-type",
};
const THANKS = () => new Response(JSON.stringify({ ok: true, message: "Thanks — we'll be in touch." }), {
  status: 200, headers: { ...CORS, "Content-Type": "application/json" },
});

// Website forms name their fields in many ways (Contact Form 7 "your-name", WPForms "name", plain "full_name" …).
// First matching field wins; first + last name are joined.
const PICK: Record<string, RegExp[]> = {
  name:    [/^(your[-_ ]?)?(full[-_ ]?)?name$/i, /^contact[-_ ]?name$/i],
  first:   [/^(your[-_ ]?)?first[-_ ]?name$/i, /^fname$/i],
  last:    [/^(your[-_ ]?)?last[-_ ]?name$/i, /^lname$/i],
  email:   [/^(your[-_ ]?)?e[-_ ]?mail([-_ ]?address)?$/i],
  phone:   [/^(your[-_ ]?)?(phone|tel|telephone|mobile)([-_ ]?(number|no))?$/i],
  company: [/^(your[-_ ]?)?(company|company[-_ ]?name|business|organization|organisation)$/i],
  site:    [/^(your[-_ ]?)?(address|street|city|location|site|job[-_ ]?site|project[-_ ]?address)$/i],
  service: [/^(your[-_ ]?)?(service|services|service[-_ ]?interest|interest|subject|project[-_ ]?type|inquiry[-_ ]?type|enquiry[-_ ]?type|inquiry|enquiry|topic|reason)$/i],   // r396: e.g. a contact form whose dropdown is named inquiry_type
  message: [/^(your[-_ ]?)?(message|comments?|details|description|project[-_ ]?details|notes?)$/i],
};
function pick(f: Record<string, unknown>, key: string): string {
  for (const re of PICK[key]) {
    for (const k of Object.keys(f)) if (re.test(k)) { const v = f[k]; if (v != null && String(v).trim()) return String(v).trim(); }
  }
  return "";
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return new Response("POST only", { status: 405, headers: CORS });
  const raw = await req.text();
  if (raw.length > 20000) return THANKS();
  let body: Record<string, unknown> = {};
  try {
    // JSON is read whatever the label: the website snippet sends text/plain so the browser needs no pre-check (CORS preflight)
    // and the send survives the page moving on (keepalive).
    if (raw.trim().startsWith("{")) body = JSON.parse(raw);
    else body = Object.fromEntries(new URLSearchParams(raw));
  } catch { return THANKS(); }
  const fields = (body.fields && typeof body.fields === "object") ? body.fields as Record<string, unknown> : body;
  const key = String(body.key || fields["probid_key"] || "");
  const honeypot = String(body.hp || fields["probid_hp"] || "");
  if (!key || honeypot) return THANKS();                                   // bots fill the hidden field

  const first = pick(fields, "first"), last = pick(fields, "last");
  const name = pick(fields, "name") || [first, last].filter(Boolean).join(" ");
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || null;
  // r396 (Joe 2026-12-05): a job application is not a sales lead — the site's own form still delivers it as before.
  // General wording, not one company's list (rule 58): careers / employment / job application / resume / hiring.
  if (/\b(career|careers|employment|job application|job seeker|resume|hiring|apply for a job)\b/i.test(pick(fields, "service"))) {
    console.log("[lead-inbound] skipped: job application"); return THANKS();
  }
  const args = {
    p_key: key, p_name: name, p_company: pick(fields, "company"), p_email: pick(fields, "email"), p_phone: pick(fields, "phone"),
    p_site: pick(fields, "site"), p_service: pick(fields, "service"), p_message: pick(fields, "message"),
    p_page: String(body.page || req.headers.get("referer") || ""), p_ip: ip,
  };
  try {
    const url = Deno.env.get("SUPABASE_URL") + "/rest/v1/rpc/lead_inbound_create";
    const sk = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const r = await fetch(url, { method: "POST", headers: { apikey: sk, Authorization: "Bearer " + sk, "Content-Type": "application/json" }, body: JSON.stringify(args) });
    const out = await r.json().catch(() => null);
    if (!out || out.ok !== true) console.log("[lead-inbound] not created:", out && out.why, "status", r.status);
  } catch (e) { console.log("[lead-inbound] error", String(e)); }
  return THANKS();
});
