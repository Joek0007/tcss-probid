// Phase 1 proposal e-signature — static-invariant guard on portal.html (node/CI-safe; the full
// functional proof runs in the browser against a stubbed Supabase, see scratch portal_test.js and
// the staging browser job). These assertions lock the invariants that make the signed approval
// correct and resilient:
//   • the quote is flipped to Won FIRST (business record survives even if the signature write fails)
//   • the signature record is gated by approval_token and carries the PNG + consent + total-at-time
//   • the approve button is gated on name + consent + a signature
//   • an expired proposal can never be approved
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../portal.html', 'utf8');

let pass=0, fail=0;
function ok(n, cond){ if (cond){ pass++; console.log('  ✓ '+n); } else { fail++; console.log('  ✗ '+n); } }

console.log('── Phase 1 portal e-signature invariants ──');

// Capture UI present
ok('draw/type signature tabs present', /id="tab-draw"/.test(src) && /id="tab-type"/.test(src));
ok('signature canvas present', /id="sig-pad"/.test(src));
ok('consent checkbox present', /id="consent"/.test(src));
ok('initSignature wired into loadPortal', /show\('state-proposal'\);\s*\n\s*initSignature\(\);/.test(src));

// Gate logic requires name + consent + a signature; expired blocks
ok('approve gate checks consent', /_updateApproveGate[\s\S]{0,400}consent\s*&&\s*_sigReady\(\)/.test(src));
ok('approve gate honors expiry', /_updateApproveGate[\s\S]{0,200}window\._portalExpired/.test(src));
ok('approveQuote bails on expired', /function approveQuote[\s\S]{0,200}window\._portalExpired\)\s*return/.test(src));

// r338 — the portal reads and writes ONLY through token-checked database functions (portal_get_quote /
// portal_approve / portal_request_changes). The quote flip + signature record now happen inside portal_approve
// (quote first, signature record best-effort in its own block — see claude/MAP-portal-token-rpcs-close-anon-quotes-r338).
ok('r338: no direct quotes / quote_approvals table access from the public page', !/from\('quotes'\)/.test(src) && !/from\('quote_approvals'\)/.test(src));
ok('r338: loads the proposal via portal_get_quote(token)', /rpc\('portal_get_quote',\s*\{\s*p_token:\s*token\s*\}\)/.test(src));
ok('r338: approval sends token, name, method, device, signature PNG and consent text', /rpc\('portal_approve',\s*\{\s*p_token:\s*_portalToken,\s*p_name:\s*name,\s*p_method:\s*method,\s*p_device:\s*device,\s*p_png:\s*png,\s*p_consent_text:\s*CONSENT_TEXT/.test(src));
ok('r338: approval error and a not-ok reply both surface (no false "approved")', /if \(upd\.error\) throw upd\.error;\s*if \(!upd\.data \|\| !upd\.data\.ok\) throw/.test(src));
ok('r338: change request goes through portal_request_changes and checks the reply', /rpc\('portal_request_changes',\s*\{\s*p_token:\s*_portalToken,\s*p_msg:\s*msg/.test(src) && /if \(!res\.data \|\| !res\.data\.ok\) throw/.test(src));
ok('r338: portal follows ?env=staging, defaults to production', /get\('env'\) === 'staging'\) \? 'staging' : 'prod'/.test(src) && /jzvoksidbelxibzbizvi/.test(src) && /dkqucgditvcthjgreeqd/.test(src));

// device label is a pure helper we can exercise
const m = src.match(/function _deviceLabel\(\)\{[\s\S]*?return br \+ ' on ' \+ os;\s*\}/);
ok('_deviceLabel is sliceable', !!m);
if (m){
  let navigator = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605 Version/17.0 Mobile Safari/604' };
  let _deviceLabel; eval(m[0].replace('function _deviceLabel', '_deviceLabel = function'));
  ok('_deviceLabel maps iPhone Safari', _deviceLabel() === 'Safari on iPhone');
}

// r90 — the portal must ALWAYS be anonymous. If its supabase client shares the app's auth session
// (default storageKey), an approval clicked while logged into ProBid runs as that office user, the
// approval-guard reverts it, and nothing records. Isolate it: non-persisted, anon-only, own storageKey.
ok('portal supabase client does NOT persist/share a session', /createClient\([\s\S]{0,260}persistSession:\s*false/.test(src));
ok('portal supabase client uses its own isolated storageKey', /storageKey:\s*'sb-tcss-portal-anon'/.test(src));

console.log((fail===0?'✅':'❌')+' portal e-signature invariants: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
