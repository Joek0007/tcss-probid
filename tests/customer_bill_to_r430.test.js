// r430 — customer Bill To (Dawn 12/7 "Probid Rev 426 – Accounts Bill To"; Joe: the account has a Bill To, invoicing fills it
// in automatically, and it can still be changed on the invoice). Also the "Newest account # first" customer sort.
const { chromium } = require('playwright');
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const core = R('js/core.js'), q = R('js/quotes.js'), wo = R('js/workorders.js'), auth = R('js/auth.js'), crm = R('js/crm.js'), html = R('index.html');
function cut(src, a0, b0){ const a = src.indexOf(a0), b = src.indexOf(b0, a); if (a < 0 || b < 0) throw new Error('marker not found: ' + a0); return src.slice(a, b); }
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }

(async () => {
  console.log('── r430 customer Bill To + newest account sort ──');
  // _custBillTo — the one place every invoice path reads
  const BT = new Function(cut(core, 'function _custBillTo(c){', 'window._laborRoundingCfg') + '; return _custBillTo;')();
  const site = { name:'ABCO South Electric / Nestlé Purina - Eden', street:'863 E. Meadow Rd', city:'Eden', state:'NC', zip:'27288', invoicingEmail:'ap@abco.test' };
  const a = BT(site);
  ok('no Bill To → the customer address, exactly as before', a.addr === '863 E. Meadow Rd' && a.city === 'Eden' && !a.fromBillTo);
  const b = BT(Object.assign({}, site, { billTo:{ name:'ABCO South Electric', street:'100 Office Pkwy', city:'Greensboro', state:'NC', zip:'27401' } }));
  ok('Bill To set → invoices get the Bill To (name, street, city, state, zip), marked as the account Bill To',
     b.fromBillTo && b.name === 'ABCO South Electric' && b.addr === '100 Office Pkwy' && b.city === 'Greensboro' && b.zip === '27401' && b.email === 'ap@abco.test', JSON.stringify(b));
  ok('a Bill To with no address counts as "same as the customer address"', !BT(Object.assign({}, site, { billTo:{ name:'X', street:'', city:'', zip:'' } })).fromBillTo);

  // the form: Same-as box, load, read — real DOM
  const browser = await chromium.launch(); const page = await browser.newPage();
  const block = cut(html, '<input id="m-cname"', '</div></div>\n') ;
  const bill = cut(html, '<div id="m-cbill-wrap"', '<div style="background:#e3f2fd');
  await page.setContent('<!doctype html><body><input id="m-cname" value="ABCO South Electric / Nestlé Purina - Eden">' + bill + '</body>');
  await page.addScriptTag({ content: cut(q, '// r430 — customer Bill To (where the bill goes', 'function _custAddress(c) {') });
  const r = await page.evaluate(() => {
    const out = {};
    _custBillLoad(null); out.newHidden = document.getElementById('m-cbill-fields').style.display === 'none' && document.getElementById('m-cbill-same').checked; out.newRead = _custBillRead();
    const cb = document.getElementById('m-cbill-same'); cb.checked = false; custBillSameToggle();
    out.shown = document.getElementById('m-cbill-fields').style.display === ''; out.prefillName = document.getElementById('m-cbill-name').value;
    document.getElementById('m-cbill-name').value = 'ABCO South Electric';
    document.getElementById('m-cbill-street').value = '100 Office Pkwy'; document.getElementById('m-cbill-city').value = 'Greensboro';
    document.getElementById('m-cbill-state').value = 'nc'; document.getElementById('m-cbill-zip').value = '27401';
    out.read = _custBillRead();
    _custBillLoad({ billTo: out.read }); out.reloaded = [!document.getElementById('m-cbill-same').checked, document.getElementById('m-cbill-street').value];
    cb.checked = true; custBillSameToggle(); out.backToSame = _custBillRead();
    return out;
  });
  ok('new customer: "Same as the customer address" ticked, fields hidden, nothing saved', r.newHidden && r.newRead === null);
  ok('untick → Bill To fields appear, name pre-filled from the customer name', r.shown && r.prefillName.startsWith('ABCO South Electric'));
  ok('saved Bill To = name, street, city, STATE (upper-case), zip', JSON.stringify(r.read) === JSON.stringify({ name:'ABCO South Electric', street:'100 Office Pkwy', city:'Greensboro', state:'NC', zip:'27401' }), JSON.stringify(r.read));
  ok('editing a customer with a Bill To opens with the box unticked and the address filled', r.reloaded[0] && r.reloaded[1] === '100 Office Pkwy');
  ok('ticking "Same as" again clears the Bill To (saved as none)', r.backToSame === null);
  await browser.close();

  ok('customer save sends billTo; edit + new load it', /billTo:\s+_custBillRead\(\)/.test(q) && /_custBillLoad\(c\);\s+\/\/ r430/.test(q) && /_custBillLoad\(null\);\s+\/\/ r430/.test(q));
  ok('sync: pulled from bill_to; pushed only when present (an old copy can\'t wipe it) — both push paths',
     /billTo:c\.bill_to\|\|null/.test(auth) && (auth.match(/\(\('billTo' in c\) \? \{ bill_to: c\.billTo \|\| null \} : \{\}\)/g) || []).length === 2);
  ok('invoice editor: an invoice\'s own Bill To still wins; else the account Bill To, ahead of a job\'s site address',
     /sv\('inv-bill-addr',  inv\.billAddr\|\|\(_ibAcct\?_ib\.addr:''\)\|\|invJob\.address/.test(q) && /sv\('inv-bill-name',  inv\.billName\|\|\(_ibAcct\?_ib\.name:''\)/.test(q));
  ok('new invoice from a job + work-order invoice use the account Bill To', /\(\(cust && typeof _custBillTo==='function'\) \? _custBillTo\(cust\) : null\)/.test(q) /* r436: the WO's own Bill To first */ && /billName:\(_bt\.fromBillTo&&_bt\.name\)\|\|wo\.customerName/.test(wo));
  ok('customer profile shows the Bill To when set', /🧾 <b>Bill To:<\/b>/.test(crm));

  // sort: newest (highest) account # first, blanks last
  const cmp = new Function('a','b', cut(q, "if (sort==='acct-desc')", '\n').replace("if (sort==='acct-desc')", '').replace(/\/\/ r430.*$/, ''));
  const list = [{accountNumber:'45246'},{accountNumber:''},{accountNumber:'9'},{accountNumber:'45300'},{accountNumber:'1200'}].sort(cmp).map(x => x.accountNumber);
  ok('"Newest account # first": highest number on top, numeric (45300, 45246, 1200, 9), no-number last', JSON.stringify(list) === JSON.stringify(['45300','45246','1200','9','']), JSON.stringify(list));
  ok('sort option is in the Customers list', /<option value="acct-desc">Newest account # first<\/option>/.test(html));

  console.log('  ' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})().catch(e => { console.log('  ✗ harness error: ' + e.message); process.exit(1); });
