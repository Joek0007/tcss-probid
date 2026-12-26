// r673 — (1) alert emails can't spend the shared daily sending limit on a backlog; "limit reached" waits and retries
// (2) BCC box starts empty on STAGING only (Joe 12/26); prod still fills the sender's own copy.
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0; const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
function grab(src, name){ const i = src.indexOf('function ' + name); const a = src.lastIndexOf('\n', i) + 1; let d = 0, j = src.indexOf('{', i);
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}'){ d--; if (!d) break; } } return src.slice(a, j + 1); }

const SR = R('supabase/functions/notify-dispatch/sendrules.ts'), IX = R('supabase/functions/notify-dispatch/index.ts');
const c = {}; vm.createContext(c); vm.runInContext(SR.replace(/^export /gm, ''), c);
const now = Date.parse('2026-12-26T20:00:00Z');
// settings
ok(JSON.stringify(c.budgetSettings({})) === '{"maxAgeHours":24,"dailyCap":40}', 'defaults: alerts older than 24 h skipped, at most 40 alert emails a day');
ok(c.budgetSettings({ notifEmailDailyCap: 0 }).dailyCap === 0 && c.budgetSettings({ notifMaxAgeHours: 6 }).maxAgeHours === 6, 'both are Settings values (0 = no alert emails), nothing hardwired');
// stale
ok(c.isStale('2026-11-27T10:00:00Z', now, 24) === true, 'a month-old backlog alert is skipped, not sent late');
ok(c.isStale('2026-12-26T19:30:00Z', now, 24) === false, 'a fresh alert is sent');
// undeliverable
ok(c.undeliverable('staging-sink@example.invalid') && c.undeliverable('x@foo.test') && c.undeliverable('nobody') && c.undeliverable('a@example.com'), 'addresses that can never receive mail are skipped (staging sink, .test, no @)');
ok(!c.undeliverable('joek@tcss.com') && !c.undeliverable('dawnb@tcss.com'), 'real addresses are sent');
// refusals
const lim = c.onRefusal(400, '{"message":"Domain tcss.com is not allowed to send: daily request limit (100) exceeded, try again after Sat, 26 Dec 2026 00:14:01 UTC"}', 1, Date.parse('2026-12-25T23:00:00Z'));
ok(lim.state === 'held' && lim.stopRun === true && lim.releaseAt === '2026-12-26T00:15:01.000Z', 'the real 12/25 "daily limit exceeded" answer → alert waits until the time Mailgun gave (+1 min), run stops');
const l429 = c.onRefusal(429, 'Too many requests', 1, now);
ok(l429.state === 'held' && l429.stopRun && Date.parse(l429.releaseAt) - now === 31 * 60000, '429 with no time given → waits 30 min');
ok(c.onRefusal(503, 'down', 2, now).state === 'held' && c.onRefusal(503, 'down', 5, now).state === 'failed', 'temporary errors retry up to 5 tries, then fail');
ok(c.onRefusal(400, '{"message":"to parameter is not a valid address"}', 1, now).state === 'failed', 'a real refusal (bad address) still fails — no endless retries');
// wiring in the sender
ok(/from "\.\/sendrules\.ts"/.test(IX), 'the alert sender uses these rules');
ok(/state\.eq\.pending,and\(state\.eq\.held,release_at\.lte/.test(IX.split('EMAIL (always instant)')[1].split('SMS (quiet-hour')[0]), 'email picks up waiting (held) alerts whose time has come');
const em = IX.split('EMAIL (always instant)')[1].split('SMS (quiet-hour')[0];
ok(/gte\("sent_at", dayAgo\)/.test(em) && /budget <= 0\) \{ out\.email\.capped = true; break; \}/.test(em), 'counts alert emails sent in the last 24 h and stops at the cap (left waiting, not failed)');
ok(em.indexOf('if (stale)') < em.indexOf('budget--') && em.indexOf('if (dead)') < em.indexOf('budget--') && em.indexOf('budget--') < em.indexOf('fetch("https://api.mailgun.net'), 'skipped alerts cost nothing; budget used only right before a real send');
ok(/onRefusal\(res\.status, raw/.test(em) && /mark\(sb, row\.id, "held"/.test(em) && /if \(r\.stopRun\) \{ out\.email\.limit_reached = true; break; \}/.test(em), 'a refusal goes through onRefusal; limit → held + stop');
ok(/\.in\("state", \["pending", "held"\]\)/.test(em), 'claiming a row works for waiting rows too (no double send: claim is conditional)');

// BCC staging-only
const C = R('js/core.js'), Q = R('js/quotes.js'), H = R('index.html');
function bccCtx(env){ const x = { _currentUser: { email: 'owner@tcss.com' }, String, _probidEnvName: () => env }; vm.createContext(x);
  vm.runInContext(grab(C, 'bccIsStaging') + grab(C, 'bccMyEmail') + grab(C, 'bccHintText') + grab(C, 'bccRowHTML'), x); return x; }
const sx = bccCtx('staging'), px = bccCtx('prod');
ok(vm.runInContext('bccMyEmail()', sx) === '' && /value=""/.test(vm.runInContext("bccRowHTML('x')", sx)) && /left empty on staging/.test(vm.runInContext("bccRowHTML('x')", sx)), 'staging: BCC starts empty and says so');
ok(vm.runInContext('bccMyEmail()', px) === 'owner@tcss.com' && /value="owner@tcss\.com"/.test(vm.runInContext("bccRowHTML('x')", px)) && /your own copy is filled in/.test(vm.runInContext("bccRowHTML('x')", px)), 'prod: unchanged — the sender\'s own copy is filled in');
ok(/bccEl\.value = \(typeof bccMyEmail === 'function'\) \? bccMyEmail\(\)/.test(Q) && /id="eq-bcc-hint"/.test(H), 'proposal Review & Send follows the same rule (was its own copy of the fill)');

const NR = R('js/notifrules.js');
ok(/nrSetSched\(\\'notifEmailDailyCap\\',Number\(this\.value\)\)/.test(NR) && /nrSetSched\(\\'notifMaxAgeHours\\',Number\(this\.value\)\)/.test(NR) && /sVal\('notifEmailDailyCap', 40\)/.test(NR) && /sVal\('notifMaxAgeHours', 24\)/.test(NR), 'Notification Rules page sets both, same defaults as the server');
console.log('\n' + pass + ' passed, ' + fail + ' failed'); if (fail) process.exit(1);
