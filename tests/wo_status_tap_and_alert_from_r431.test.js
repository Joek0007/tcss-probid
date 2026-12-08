// r431 — Dawn 12/7 "Probid Rev 429": (1) a tap on the WO list's status pill cycled the status with no question asked —
// a tech put two unfinished WOs into "Ready For Office-Review"; (2) alert emails came from "TCSS Invoicing" because the
// alert sender read the invoice sender (mgFrom). Now: the pill opens the WO; alerts have their own sender.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const wo = R('js/workorders.js'), wt = R('js/worktracking.js'), html = R('index.html'), fn = R('supabase/functions/notify-dispatch/index.ts');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
function cut(src, a0, b0){ const a = src.indexOf(a0), b = src.indexOf(b0, a); if (a < 0 || b < 0) throw new Error('marker not found: ' + a0); return src.slice(a, b); }

console.log('── r431 WO status pill + alert-email sender ──');
// 1. the pill
ok('no tap-to-cycle function left in the app', !/function\s+cycleWOStatus\s*\(/.test(wo));
ok('nothing calls a status cycle from the list', !/cycleWOStatus\s*\(/.test(wo.replace(/\/\/.*$/gm, '')));
const deleg = cut(wo, "var badge = e.target.closest('.wo-status-badge');", 'return; }');
ok('a tap on the status pill opens the work order', /openWorkOrder\(badge\.dataset\.woid\)/.test(deleg), deleg);
ok('the pill never writes a status', !/\.status\s*=/.test(deleg) && !/saveDB|_pushWOToCloud/.test(deleg));

// simulate the delegation with a fake list: tapping the pill opens, never changes status
(function(){
  const calls = []; const wos = [{ id:'w1', status:'Scheduled' }];
  const handlerSrc = cut(wo, "body.addEventListener('click', function(e) {", "    // Menu button");
  const fake = new Function('openWorkOrder', 'cycleWOStatus', 'DB', 'return function(e){' + handlerSrc.replace("body.addEventListener('click', function(e) {", '') + '}');
  const h = fake(id => calls.push('open:' + id), () => calls.push('CYCLE'), { workOrders: wos });
  const target = { closest: sel => sel === '.wo-status-badge' ? { dataset:{ woid:'w1' } } : null };
  h({ target, stopPropagation(){} });
  ok('simulated tap on the pill → opens WO w1, status unchanged', calls.join() === 'open:w1' && wos[0].status === 'Scheduled', calls.join());
})();

// 2. alert sender
const alertFrom = new Function(cut(fn, 'export function alertFrom(s: any, mgDomain: string) {', 'function brandName')
  .replace('export function alertFrom(s: any, mgDomain: string) {', 'function alertFrom(s, mgDomain) {') + '; return alertFrom;')();
const prod = { cabbr:'TCSS', cname:'Total Communications Systems & Solutions, Inc.', mgDomain:'tcss.com', mgFrom:'TCSS Invoicing <invoicing@tcss.com>' };
ok('prod settings today → "TCSS ProBid <notifications@tcss.com>" (not TCSS Invoicing)', alertFrom(prod, 'tcss.com') === 'TCSS ProBid <notifications@tcss.com>', alertFrom(prod, 'tcss.com'));
ok('Settings "Alert emails From" wins when filled', alertFrom(Object.assign({}, prod, { notifFrom:'Ops Alerts <alerts@tcss.com>' }), 'tcss.com') === 'Ops Alerts <alerts@tcss.com>');
ok('another company → its own short name, no TCSS literal', alertFrom({ cabbr:'ACME', mgFrom:'ACME Billing <b@acme.test>' }, 'acme.test') === 'ACME ProBid <notifications@acme.test>');
ok('the alert sender never reads mgFrom', !/s\.mgFrom/.test(fn));
ok('no "TCSS" literal in the alert footer', !/Sent by TCSS ProBid/.test(fn));
ok('Settings has the Alert emails From box', /id="s-mg-nfrom"/.test(html));
ok('Settings loads and saves notifFrom', /sv\('s-mg-nfrom', s\.notifFrom\|\|''\)/.test(wt) && /DB\.settings\.notifFrom = nfrom/.test(wt));
ok('a From off the sending domain is refused', /Alert emails From must be an address on the sending domain/.test(wt));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
