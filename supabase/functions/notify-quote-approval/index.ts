// RETIRED 2026-12-14 (r497). Quote approval alerts go through the notification engine (fn_notif_dispatch) since r274;
// nothing calls this function any more. The old version held a fallback password in its code — it now does nothing.
// security: caller = none needed (answers 410 to everyone, reads nothing)
Deno.serve(() => new Response(JSON.stringify({ ok: false, retired: true }), { status: 410, headers: { "Content-Type": "application/json" } }));
