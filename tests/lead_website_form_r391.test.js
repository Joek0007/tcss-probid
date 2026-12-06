// r391 — Leads slice 4g part 2: website contact form → a lead. The database side (lead_inbound_create) was verified by a
// self-undoing test on staging: good post → lead in the first open stage, source Website, assigned to the set person,
// call-back today, message on the timeline, bell to that person; possible duplicate noted; wrong key / empty / switched
// off refused; the 6th post from one address in an hour refused. The live function was posted to as form fields, as JSON
// with first + last name, and with the hidden field filled (dropped).
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const leads = R('js/leads.js'), html = R('index.html'), nr = R('js/notifrules.js'), sw = R('sw.js');
const fnSrc = R('supabase/functions/lead-inbound/index.ts');
const sqlPath = __dirname + '/../migrations/r391-lead-website-inbound-PROD.sql';
const sql = fs.existsSync(sqlPath) ? fs.readFileSync(sqlPath, 'utf8') : '';
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r391 website form → leads ──');
var SUPABASE_URL = 'https://example-staging.supabase.co', _ldcCo = 'CO1';
function _ldcEsc(s){ return String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function _ldPeopleOptions(sel){ return '<option value="p1"' + (sel === 'p1' ? ' selected' : '') + '>Pat</option>'; }
['_ldcInboundUrl','_ldcWebSnippet','_ldcWebHTML']
  .forEach(n => eval(fn(leads, n).replace(/^(async )?function (\w+)/, (m, a, b) => b + ' = ' + (a || '') + 'function')));

// ── the settings section ──
var off = _ldcWebHTML({ inbound_enabled: false, inbound_key: null, inbound_assignee: null }, '');
ok('no key yet → "Make a key", no snippet shown', /🔑 Make a key/.test(off) && !/ldc-web-snip/.test(off) && /none yet/.test(off));
var on = _ldcWebHTML({ inbound_enabled: true, inbound_key: 'abc123', inbound_assignee: 'p1' }, '');
ok('with a key → key shown, "Make a new key" warns it stops the old one, snippet + copy button', /abc123<\/code>/.test(on) && /Make a new key/.test(on) && /stops the old one at once/.test(on) && /id="ldc-web-snip"/.test(on) && /ldcCopyWebSnippet\(\)/.test(on));
ok('the switch and the chosen person show what is saved', /id="ldc-web-on" checked/.test(on) && /value="p1" selected/.test(on));
ok('the person list is this company\'s people (same picker as the lead form)', /_ldPeopleOptions\(s\.inbound_assignee \|\| '', _ldcCo\)/.test(leads) && /await ldLoadPeopleCompanies\(\);   \/\/ r391/.test(leads));
ok('saving: switch + person go with the other Leads settings; on without a person or a key is refused with a plain message',
   /inbound_enabled: g\('ldc-web-on'\)\.checked, inbound_assignee: g\('ldc-web-who'\)\.value \|\| null/.test(leads) &&
   /if \(patch\.inbound_enabled && !patch\.inbound_assignee\)/.test(leads) && /if \(patch\.inbound_enabled && !s\.inbound_key\)/.test(leads));
var nk = fn(leads, 'ldcNewWebKey');
ok('new key: random from the browser\'s crypto, asks first only when replacing, read back, audited', /crypto\.getRandomValues/.test(nk) && /if \(s\.inbound_key && !\(await showConfirm\(/.test(nk) && !/[^.\w]confirm\(/.test(nk) && /\.select\('\*'\)/.test(nk) && /!r\.data \|\| !r\.data\.length/.test(nk) && /_ldcAudit\(/.test(nk));
var auditLine = nk.split('\n').find(l => /_ldcAudit\(/.test(l)) || '';
ok('the audit never records the key itself', auditLine && !/[(,?:]\s*key\s*[,)]/.test(auditLine) && !/r\.data\[0\]\.inbound_key/.test(auditLine) && /'old key' : null, 'new key'/.test(auditLine));
ok('stale "Reminders start in a later build" note removed (they shipped in r382)', !/Reminders start in a later build/.test(leads));

// ── the website snippet, run against a pretend page ──
var snip = _ldcWebSnippet('KEY-9');
ok('snippet points at this environment\'s function and carries the key', snip.indexOf('"https://example-staging.supabase.co/functions/v1/lead-inbound"') > 0 && snip.indexOf('"KEY-9"') > 0);
var js = snip.replace(/^[\s\S]*?<script>/, '').replace(/<\/script>\s*$/, '');
var sent = [], handler = null, cap = null, appended = [], now = 1e12;
var form = { querySelector: () => ({}), appendChild: el => appended.push(el), addEventListener: (ev, h, c) => { handler = h; cap = c; } };
var noEmail = { querySelector: () => null, appendChild: () => { throw new Error('should not touch'); }, addEventListener: () => { throw new Error('should not touch'); } };
var document = { querySelectorAll: () => [form, noEmail], createElement: () => ({ style: {}, setAttribute(){} }) };
var location = { href: 'https://site.example/contact' };
var Date_ = Date; var DateFake = { now: () => now };
function FormData(){ return { forEach(cb){ [['your-name','Rae'],['your-email','rae@x.test'],['password','secret'],['card_number','4111'],['probid_hp',''],['upload',{file:1}]].forEach(p => cb(p[1], p[0])); } }; }
function fetch(u, o){ sent.push([u, o]); return Promise.resolve(); }
(new Function('document','location','FormData','fetch','Date', js))(document, location, FormData, fetch, DateFake);
ok('only forms with an email box get the add-on; a hidden field named probid_hp is added off-screen', appended.length === 1 && appended[0].name === 'probid_hp' && appended[0].tabIndex === -1 && /left:-9999px/.test(appended[0].style.cssText));
ok('listens in the capture phase, so it runs even if the site\'s own script stops the event', cap === true && typeof handler === 'function');
handler();
var body = JSON.parse(sent[0][1].body);
ok('sends once, keepalive, as text/plain (no pre-check, survives the page moving on)', sent.length === 1 && sent[0][1].keepalive === true && sent[0][1].headers['Content-Type'] === 'text/plain' && sent[0][1].method === 'POST');
ok('sends key, page and the form\'s text fields — never passwords, card fields, files or the hidden field', body.key === 'KEY-9' && body.page === 'https://site.example/contact' &&
   body.fields['your-name'] === 'Rae' && body.fields['your-email'] === 'rae@x.test' && !('password' in body.fields) && !('card_number' in body.fields) && !('upload' in body.fields) && !('probid_hp' in body.fields));
handler(); now += 31000; handler();
ok('a double-click / resubmit within 30 seconds is not sent twice; after that it is', sent.length === 2);

// ── the public function ──
ok('function: honeypot filled or no key → just "thanks", nothing created', /if \(!key \|\| honeypot\) return THANKS\(\);/.test(fnSrc));
ok('function: reads JSON however labelled, or form fields; oversized bodies ignored', /raw\.trim\(\)\.startsWith\("\{"\)/.test(fnSrc) && /new URLSearchParams\(raw\)/.test(fnSrc) && /raw\.length > 20000/.test(fnSrc));
ok('function: calls only lead_inbound_create with the service key from the server environment (never in the page)', /\/rest\/v1\/rpc\/lead_inbound_create/.test(fnSrc) && /Deno\.env\.get\("SUPABASE_SERVICE_ROLE_KEY"\)/.test(fnSrc) && !/SERVICE_ROLE/.test(leads));
// run the field matcher on common form names
var PICK, pick;
eval(fnSrc.slice(fnSrc.indexOf('const PICK'), fnSrc.indexOf('Deno.serve')).replace(/const PICK: Record<string, RegExp\[\]> =/, 'PICK =').replace(/function pick\(f: Record<string, unknown>, key: string\): string/, 'pick = function(f, key)'));
var cf7 = { 'your-name': 'Rae', 'your-email': 'r@x.test', 'your-tel': '336', 'your-message': 'Hi', 'your-subject': 'Cameras' };
var wp  = { first_name: 'Jay', last_name: 'J', Email: 'j@x.test', Phone: '919', Company: 'JCo', Comments: 'Yo', Address: '5 Main' };
ok('field names: Contact Form 7 style (your-name / your-tel / your-message)', pick(cf7, 'name') === 'Rae' && pick(cf7, 'phone') === '336' && pick(cf7, 'message') === 'Hi' && pick(cf7, 'service') === 'Cameras');
ok('field names: first + last / Email / Phone / Company / Comments / Address', pick(wp, 'first') === 'Jay' && pick(wp, 'last') === 'J' && pick(wp, 'name') === '' && pick(wp, 'email') === 'j@x.test' && pick(wp, 'company') === 'JCo' && pick(wp, 'message') === 'Yo' && pick(wp, 'site') === '5 Main');

// ── the one notification engine ──
ok('default rule "New website lead → assigned person" (lead · created → the record\'s owner, bell + email)', /name:'New website lead → assigned person', module:'lead', event:'created', status:''/.test(nr) && /🌐 New website lead: \{number\}/.test(nr));
ok('seed version bumped to 9 or later so existing companies get the new rule once', /notifDefaultsSeededV\)>=(9|[1-9]\d)\)/.test(nr) && /notifDefaultsSeededV = (9|[1-9]\d);/.test(nr));

// ── housekeeping ──
var names = ['_ldcInboundUrl','_ldcWebHTML','_ldcWebSnippet','ldcNewWebKey','ldcCopyWebSnippet'];
var all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
ok('new global functions declared exactly once (rule 69)', names.every(n => (all.match(new RegExp('function ' + n + '\\(', 'g')) || []).length === 1));
var mine = leads.slice(leads.indexOf('// ── r391 (4g part 2)'), leads.indexOf('function ldcCopyWebSnippet'));
ok('no company, person or domain hardwired in the new code (rule 58)', !/['"](TCSS|DCC)['"]|tcss\.com|Kucinski/i.test(mine + fnSrc));
ok('build r391 or later: leads + notifrules tokens r391+, APP_BUILD / SHELL_VERSION a build number', /js\/leads\.js\?v=r(39[1-9]|[4-9]\d\d)/.test(html) && /js\/notifrules\.js\?v=r(39[1-9]|[4-9]\d\d)/.test(html) && /APP_BUILD = 'v9 · r\d+'/.test(html) && /SHELL_VERSION = 'r\d+'/.test(sw));
if (sql) {
  ok('SQL file says where to run it', /^-- RUN ON: PROD only — staging already applied by Claude/.test(sql));
  ok('only the server can call it: revoked from public, anon and signed-in users; granted to service_role', /revoke all on function public\.lead_inbound_create\([^)]*\) from public, anon, authenticated;/.test(sql) && /grant execute on function public\.lead_inbound_create\([^)]*\) to service_role;/.test(sql));
  ok('refuses: no key / unknown key / switched off / no person / empty / 5 an hour from one address', /'no key'/.test(sql) && /'unknown key'/.test(sql) && /'switched off'/.test(sql) && /'no inbound person set'/.test(sql) && /'empty'/.test(sql) && /interval '1 hour'\) >= 5/.test(sql));
  ok('the key decides the company; stage, source and person are that company\'s data', /where inbound_key = p_key/.test(sql) && /owner_co = st\.owner_co and is_active order by sort_order/.test(sql) && /kind = 'open' and is_active/.test(sql) && /st\.inbound_assignee/.test(sql) && !/'(TCSS|DCC)'/.test(sql));
  ok('next action today in the company\'s time zone (rule 75 — never UTC)', /\(now\(\) at time zone v_tz\)::date/.test(sql));
  ok('possible duplicates are noted on the timeline, never blocked; uses the r390 matchers', /⚠ Possible duplicate of: /.test(sql) && /lead_norm_name/.test(sql) && /lead_norm_phone/.test(sql));
  ok('the bell goes through the one engine (fn_notif_dispatch lead · created)', /perform public\.fn_notif_dispatch\('lead', 'created'/.test(sql));
  ok('key unique across companies; rate-limit lookups indexed', /create unique index if not exists ux_lead_settings_inbound_key/.test(sql) && /idx_leads_inbound_ip/.test(sql));
} else console.log('  (SQL file not shipped here — database checks skipped)');
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
