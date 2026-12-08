// r436 — a separate Bill To on ONE work order (Joe 12/8, by voice): the WO shows the customer's Bill To as the default;
// "Bill this job to someone else" opens fields for this job only; every invoice made from the WO fills from it.
const { chromium } = require('playwright');
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const core = R('js/core.js'), q = R('js/quotes.js'), wo = R('js/workorders.js'), auth = R('js/auth.js'), html = R('index.html');
function cut(src, a0, b0){ const a = src.indexOf(a0), b = src.indexOf(b0, a); if (a < 0 || b < 0) throw new Error('marker not found: ' + a0); return src.slice(a, b); }
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }

(async () => {
  console.log('── r436 work-order Bill To ──');
  const rules = cut(core, 'function _custBillTo(c){', 'window._laborRoundingCfg');
  const DB = { customers: [
    { id:'c1', name:'Nestlé Purina - Eden', street:'863 E. Meadow Rd', city:'Eden', state:'NC', zip:'27288', invoicingEmail:'ap@purina.test' },
    { id:'c2', name:'ABCO / Plant', street:'1 Plant Rd', city:'Eden', state:'NC', zip:'27288', email:'abco@x.test',
      billTo:{ name:'ABCO South Electric', street:'100 Office Pkwy', city:'Greensboro', state:'NC', zip:'27401' } } ] };
  const F = new Function('DB', rules + '; return { _woBillTo, _woHasBillTo };')(DB);
  const a = F._woBillTo({ customerId:'c1', customerName:'Nestlé Purina - Eden' });
  ok('no WO Bill To → the customer address (unchanged behaviour)', a.addr === '863 E. Meadow Rd' && !a.fromWO && a.email === 'ap@purina.test', JSON.stringify(a));
  const b = F._woBillTo({ customerId:'c2' });
  ok('no WO Bill To, account has one → the account Bill To (r430 unchanged)', b.addr === '100 Office Pkwy' && b.fromBillTo && !b.fromWO);
  const c = F._woBillTo({ customerId:'c2', billTo:{ name:'Smith Builders (GC)', street:'55 Trade St', city:'Raleigh', state:'NC', zip:'27601', email:'ap@smith.test' } });
  ok('WO Bill To set → it wins over the account Bill To, with its own email', c.fromWO && c.fromBillTo && c.name === 'Smith Builders (GC)' && c.addr === '55 Trade St' && c.city === 'Raleigh' && c.email === 'ap@smith.test', JSON.stringify(c));
  const d = F._woBillTo({ customerId:'c1', billTo:{ name:'', street:'9 Mgmt Way', city:'Cary', state:'NC', zip:'27511', email:'' } });
  ok('blank name / email on the WO Bill To fall back to the customer name + invoicing email', d.name === 'Nestlé Purina - Eden' && d.email === 'ap@purina.test' && d.addr === '9 Mgmt Way');
  ok('a WO Bill To with no address counts as none (same rule as the customer, r430)', !F._woHasBillTo({ billTo:{ name:'X', street:'', city:'', zip:'' } }) && !F._woBillTo({ customerId:'c1', billTo:{ name:'X' } }).fromWO);

  // the form — real DOM, real functions
  const browser = await chromium.launch(); const page = await browser.newPage();
  const box = cut(html, '<!-- r436: Bill To for THIS job', '<!-- Divider before work fields -->');
  await page.setContent('<!doctype html><body><input id="wo-customer-id" value="c2">' + box + '</body>');
  await page.addScriptTag({ content: 'var DB=' + JSON.stringify(DB) + ';' + rules + cut(wo, '// r436 — Bill To for ONE work order.', 'function openNewWorkOrder() {') });
  const r = await page.evaluate(() => {
    const o = {}, $ = id => document.getElementById(id);
    _woBillLoad(null);
    o.newState = [$('wo-bill-own').checked, $('wo-bill-fields').style.display, _woBillRead()];
    o.defaultLine = $('wo-bill-default').textContent;
    $('wo-bill-own').checked = true; woBillToggle(); o.shown = $('wo-bill-fields').style.display === '' && $('wo-bill-name').value === '';
    o.noAddr = _woBillRead();
    $('wo-bill-name').value = 'Smith Builders (GC)'; $('wo-bill-street').value = '55 Trade St'; $('wo-bill-city').value = 'Raleigh';
    $('wo-bill-state').value = 'nc'; $('wo-bill-zip').value = '27601'; $('wo-bill-email').value = 'ap@smith.test';
    o.read = _woBillRead();
    _woBillLoad(null); _woBillLoad({ billTo: o.read }); o.reload = [$('wo-bill-own').checked, $('wo-bill-street').value, $('wo-bill-email').value];
    $('wo-bill-own').checked = false; woBillToggle(); o.untick = [_woBillRead(), $('wo-bill-fields').style.display];
    _woBillLoad({ billTo: o.read }); _woBillLoad(null); o.newAfter = [$('wo-bill-own').checked, $('wo-bill-street').value];
    $('wo-customer-id').value = 'c1'; _woBillRefresh(); o.line2 = $('wo-bill-default').textContent;
    return o;
  });
  ok('new WO: box unticked, fields hidden, saves as none (the customer\'s)', r.newState[0] === false && r.newState[1] === 'none' && r.newState[2] === null);
  ok('default line shows the account Bill To for that customer', /ABCO South Electric — 100 Office Pkwy Greensboro, NC 27401 \(account Bill To\)/.test(r.defaultLine), r.defaultLine);
  ok('tick → fields appear, empty (someone else)', r.shown);
  ok('ticked with no address → still none', r.noAddr === null);
  ok('saved WO Bill To = name, street, city, STATE, zip, email', JSON.stringify(r.read) === JSON.stringify({ name:'Smith Builders (GC)', street:'55 Trade St', city:'Raleigh', state:'NC', zip:'27601', email:'ap@smith.test' }), JSON.stringify(r.read));
  ok('re-opening the WO: box ticked, fields filled', r.reload[0] && r.reload[1] === '55 Trade St' && r.reload[2] === 'ap@smith.test');
  ok('untick → hidden and saved as none (back to the customer\'s)', r.untick[0] === null && r.untick[1] === 'none');
  ok('a new WO after an overridden one starts clean', r.newAfter[0] === false && r.newAfter[1] === '');
  ok('picking another customer updates the default line', /Nestlé Purina - Eden — 863 E\. Meadow Rd Eden, NC 27288 \(customer address\)/.test(r.line2), r.line2);
  await browser.close();

  // wiring
  ok('save reads it; non-editors + people without billing view keep the existing value',
     /billTo:\s+_woBillRead\(\),/.test(wo) && /data\.billTo\s+= _existingWO\.billTo \|\| null;/.test(wo) && /!hasPermission\('wo\.view_financial'\)\) data\.billTo = _existingWO\.billTo \|\| null;/.test(wo));
  ok('open loads it, New clears it, customer pick refreshes, change order copies the parent',
     /_woBillLoad\(wo\);\s+\/\/ r436/.test(wo) && /_woBillLoad\(null\);\s+\/\/ r436/.test(wo) && /_woBillRefresh\(\);\s+\/\/ r436: the default line follows/.test(wo) && /if \(parent\.billTo\) _woBillLoad\(\{ billTo: parent\.billTo \}\)/.test(wo));
  ok('box hidden without wo.view_financial; fields locked without wo.edit', /getElementById\('wo-bill-box'\); if\(bb\) bb\.style\.display=canFin/.test(wo) && /'wo-bill-name','wo-bill-street'/.test(wo) && /'wo-contact-name','wo-bill-own'/.test(wo));
  ok('sync: pulled from bill_to; pushed only when present (omit-on-absent)', /billTo:w\.bill_to\|\|null/.test(auth) && /\(\('billTo' in wo\) \? \{ bill_to:/.test(wo));
  ok('all 3 invoice fills use the WO Bill To (WO → invoice, new invoice window, saved invoice with no Bill To)',
     /var _bt=\(typeof _woBillTo==='function'\) \? _woBillTo\(wo\)/.test(wo) && /billEmail:\(_bt\.fromWO && _bt\.email\)/.test(wo) &&
     /\(wo && typeof _woHasBillTo==='function' && _woHasBillTo\(wo\)\) \? _woBillTo\(wo\)/.test(q) && /_woHasBillTo\(w\)\) _ib = _woBillTo\(w\);/.test(q) && /_ib&&_ib\.fromWO&&_ib\.email/.test(q));

  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
