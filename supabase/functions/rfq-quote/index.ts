import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const json = (obj: unknown, status = 200) =>
    new Response(JSON.stringify(obj), { status, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    let body: any = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    else {
      const u = new URL(req.url);
      body = { action: u.searchParams.get("action") || "get", rfq: u.searchParams.get("r"), token: u.searchParams.get("t") };
    }
    const rfqId = body.rfq, token = body.token;
    if (!rfqId || !token) return json({ error: "Missing link parameters." }, 400);
    const { data: rfq, error } = await sb.from("rfqs").select("*").eq("id", rfqId).maybeSingle();
    if (error || !rfq) return json({ error: "This quote request was not found or has expired." }, 404);
    const vendors: any[] = Array.isArray(rfq.vendors) ? rfq.vendors : [];
    const vendor = vendors.find((v) => v && v.token && v.token === token);
    if (!vendor) return json({ error: "This link is not valid for this request." }, 403);
    if (rfq.status === "Closed" || rfq.status === "Converted") return json({ closed: true, error: "This request is closed." }, 200);

    if (body.action === "submit") {
      const lines: any[] = Array.isArray(body.lines) ? body.lines : [];
      const prices: any = (rfq.prices && typeof rfq.prices === "object") ? rfq.prices : {};
      const items: any[] = Array.isArray(rfq.items) ? rfq.items : [];
      const itemIds = new Set(items.map((it) => String(it.id)));
      for (const ln of lines) {
        const iid = String(ln.itemId || "");
        if (!itemIds.has(iid)) continue;
        if (!prices[iid]) prices[iid] = {};
        prices[iid][vendor.vendorId] = {
          unit: (ln.unit !== "" && ln.unit != null && !isNaN(Number(ln.unit))) ? Number(ln.unit) : null,
          lead: (ln.lead || "").toString().slice(0, 80),
          note: (ln.note || "").toString().slice(0, 300),
        };
      }
      const vIdx = vendors.findIndex((v) => v.token === token);
      vendors[vIdx] = { ...vendor, status: "quoted", respondedAt: new Date().toISOString(),
        freight: (body.freight !== "" && body.freight != null && !isNaN(Number(body.freight))) ? Number(body.freight) : (vendor.freight ?? null),
        leadTime: (body.leadTime || vendor.leadTime || "").toString().slice(0, 80),
        minNote: (body.minNote || vendor.minNote || "").toString().slice(0, 300) };
      const anyUnquoted = vendors.some((v) => !v.respondedAt);
      const s = rfq.status;
      const newStatus = (s === "Draft" || s === "Sent" || s === "Quoting" || s === "Quoted") ? (anyUnquoted ? "Quoting" : "Quoted") : s;
      await sb.from("rfqs").update({ prices, vendors, status: newStatus, updated_at: new Date().toISOString() }).eq("id", rfqId);
      return json({ ok: true });
    }

    const items: any[] = Array.isArray(rfq.items) ? rfq.items : [];
    const prices: any = rfq.prices || {};
    const myPrices: any = {};
    for (const it of items) { const p = prices[it.id]?.[vendor.vendorId]; if (p) myPrices[it.id] = p; }
    return json({
      rfqNumber: rfq.rfq_number, needBy: rfq.need_by, title: rfq.title,
      vendorName: vendor.name, status: rfq.status, alreadyQuoted: !!vendor.respondedAt,
      items: items.map((it) => ({ id: it.id, desc: it.desc, partNum: it.partNum, qty: it.qty, uom: it.uom })),
      myPrices, freight: vendor.freight ?? null, leadTime: vendor.leadTime || "", minNote: vendor.minNote || "",
    });
  } catch (_e) {
    return json({ error: "Something went wrong. Please try again." }, 500);
  }
});

