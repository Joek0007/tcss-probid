// GPS step 1 (MAP-gps-honest-clock-2026-12-17): turn a job-site address into a map point for clock-in checks.
// The browser can't call the free US Census geocoder directly (it sends no CORS header), so the app asks this function.
// No key is needed or stored. Body: { street, city, state, zip }. Signed-in, active users only.
// Primary: US Census Geocoder (public, no key; US addresses). Fallback: OpenStreetMap Nominatim, one request per
// user action, identified by a User-Agent (its usage policy forbids bulk/automatic use — this is only ever a person
// pressing "Locate from address"; r555: automatic lookups send auto:true and skip it).
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY     = Deno.env.get("SUPABASE_ANON_KEY")!;
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function out(status: number, o: unknown) {
  return new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}
function clean(v: unknown, max = 120) { return String(v ?? "").replace(/[\r\n\t]+/g, " ").trim().slice(0, max); }

async function census(line: string) {
  const u = "https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=" +
    encodeURIComponent(line);
  const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  const j: any = await r.json();
  const m = j?.result?.addressMatches?.[0];
  if (!m?.coordinates) return null;
  return { lat: Number(m.coordinates.y), lng: Number(m.coordinates.x), matched: String(m.matchedAddress || ""), provider: "US Census" };
}
async function nominatim(a: Record<string, string>) {
  const p = new URLSearchParams({ format: "jsonv2", limit: "1", street: a.street, city: a.city, state: a.state, postalcode: a.zip, countrycodes: "us" });
  const r = await fetch("https://nominatim.openstreetmap.org/search?" + p.toString(), {
    headers: { "User-Agent": "ProBid-job-site-locator/1.0 (supabase edge function)" }, signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) return null;
  const j: any = await r.json();
  const m = Array.isArray(j) ? j[0] : null;
  if (!m) return null;
  return { lat: Number(m.lat), lng: Number(m.lon), matched: String(m.display_name || ""), provider: "OpenStreetMap" };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return out(405, { ok: false, message: "POST only" });
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return out(401, { ok: false, message: "Sign in first" });
  const asUser = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } } });
  const { data: active, error: aErr } = await asUser.rpc("is_active_user");
  if (aErr || active !== true) return out(401, { ok: false, message: "Sign in again" });

  let b: any = {}; try { b = await req.json(); } catch (_) { return out(400, { ok: false, message: "Bad request" }); }
  const a = { street: clean(b.street), city: clean(b.city, 60), state: clean(b.state, 2).toUpperCase(), zip: clean(b.zip, 10) };
  if (!a.street || !(a.zip || (a.city && a.state))) return out(400, { ok: false, message: "Street and city + state (or zip) are needed" });
  const line = [a.street, a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");

  try {
    // r555: OpenStreetMap's usage policy forbids automatic/bulk lookups — a lookup the app makes on its own (after a save, or
    // "Locate all open jobs") sends auto:true and uses the US Census only; OpenStreetMap is only for a person's own button press.
    const auto = b.auto === true;
    const hit = (await census(line).catch(() => null)) || (auto ? null : await nominatim(a).catch(() => null));
    if (!hit || !isFinite(hit.lat) || !isFinite(hit.lng)) return out(200, { ok: false, message: "That address was not found — check it, or stand at the site and use your location" });
    return out(200, { ok: true, ...hit });
  } catch (e) {
    return out(200, { ok: false, message: "Address lookup is not answering — try again" });
  }
});
