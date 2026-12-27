// RETIRED (r679, 2026-12-26). This function handed out private files to any caller holding the app's public key
// (it read storage with the service key and never checked who was asking). The app never called it.
// Kept deployed only as a "gone" answer so nothing can use it; delete it from the dashboard when convenient.
// security: caller = none needed (answers 410 to everyone, reads nothing)
Deno.serve(() => new Response(JSON.stringify({ error: 'retired' }), { status: 410, headers: { 'Content-Type': 'application/json' } }));
