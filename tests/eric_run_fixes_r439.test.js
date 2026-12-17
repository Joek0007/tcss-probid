// r439 — fixes from the Test Eric run (12/8): near-duplicate customer from a lead, lead actions the person can't finish,
// dashboard tiles for pages the person can't open, and the "Assign to" list after a login is approved.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const leads = R('js/leads.js'), html = R('index.html'), q = R('js/quotes.js'), rep = R('js/reports.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r439 Test Eric run fixes ──');

// 1. the real _ldCustMatches with a small DB
const a = leads.indexOf('function _ldNorm('), b = leads.indexOf('// Ask: use an existing customer');
const src = leads.slice(a, b);
const DB = { customers: [
  { id:'1', name:"TEST A — Eric's DCC customer", ownerCo:'DCC' }, { id:'2', name:'TEST B', ownerCo:'DCC' },
  { id:'3', name:'TEST A', ownerCo:'TCSS' }, { id:'4', name:'Acme', ownerCo:'DCC' }, { id:'5', name:'AB', ownerCo:'DCC' } ], contacts: [] };
const F = new Function('DB', src + '; return _ldCustMatches;')(DB);
const ids = l => F(l).map(c => c.id).join(',');
ok('lead "TEST A" (DCC) finds the longer DCC name it is part of, not the TCSS one', ids({ company_name:'TEST A', owner_co:'DCC' }) === '1', ids({ company_name:'TEST A', owner_co:'DCC' }));
ok('lead "Acme Corp" finds customer "Acme" (shorter name inside)', ids({ company_name:'Acme Corp', owner_co:'DCC' }) === '4');
ok('exact match still comes first', ids({ company_name:'TEST B', owner_co:'DCC' }) === '2');
ok('very short names (< 3 letters) do not match everything', ids({ company_name:'AB Lighting', owner_co:'DCC' }) === '', ids({ company_name:'AB Lighting', owner_co:'DCC' }));
ok('no match → none (a new customer is made as before)', ids({ company_name:'Zeta Works', owner_co:'DCC' }) === '');

// 2. lead actions gated
ok('Create quote / Create work order / Make customer only for people who can finish them',
   /_ldCan\('quote\.create'\) \? '<button[^']*ldConvert\(\\''[\s\S]{0,40}'quote/.test(leads) && /_ldCan\('wo\.create'\) \? '<button[^']*ldConvert\(\\''[\s\S]{0,40}'wo/.test(leads) && /!l\.customer_id && _ldCan\('cust\.edit'\) \?/.test(leads));

// 3. dashboard tiles
const need = (re, key) => { const m = html.match(re); return m && m[0].indexOf('data-needs-perm="' + key + '"') >= 0; };
ok('Clocked In tile + Field Activity card need Clock Team', need(/<div class="dash-stat-tile purple"[^>]*>/, 'time.clockteam') && need(/<div class="card dash-card" id="dash-field-card"[^>]*>/, 'time.clockteam'));
ok('work-order tiles/card need the Work Orders page', (html.match(/data-needs-perm="page\.workorders"/g) || []).length === 3);
ok('tools tile/card need the Tools page; project % tile/card need Work Tracking', (html.match(/data-needs-perm="page\.tools"/g) || []).length === 2 && (html.match(/data-needs-perm="page\.worktracking"/g) || []).length === 2);
ok('flags tile needs Approve Lunch Flags; RFQ tile needs the RFQ page; follow-ups need View Quotes', need(/<div class="dash-stat-tile" data-needs-perm="time\.approveflag"[^>]*>/, 'time.approveflag') && /ds-rfq-tile" data-needs-perm="page\.rfq"/.test(html) && /dash-stat-tile red" data-needs-perm="quote\.view"/.test(html));
ok('the follow-up card that hides itself is NOT tagged (tagging would force it visible)', /<div class="card dash-card" id="dash-followup-card" style="display:none">/.test(html));
ok('renderDash still applies data-needs-perm', /querySelectorAll\('\[data-needs-perm\]'\)/.test(rep));

// 4. assign-to people refresh
ok('User Login Access load re-reads the Assign-to people', /coLoadPeople\(true\)/.test(q));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
