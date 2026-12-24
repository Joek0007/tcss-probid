// r654 — loose ends: customer counts/balance and the Quick sale window.
// (1) Customers list counts load every page (PostgREST stops a plain rpc() at 1,000 rows; prod had 1,346 / 1,533).
// (2) The customer's own Invoices tab: Billed/Open leave out drafts and voids, and Open subtracts payments.
// (3) Counter sales are tagged on the customer's tab.
// (4) The Quick sale window is top-anchored and the $0 warning keeps its space (no fields moving under the pointer).
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const auth = R('js/auth.js'), crm = R('js/crm.js'), quotes = R('js/quotes.js'), html = R('index.html');

console.log('r654 customer counts + quick sale window');
ok(/_sbSelectAll\(function\(\)\{ return _sb\.rpc\('customer_invoice_rollup'\)\.order\('customer_id'\); \}\)/.test(auth), 'invoice counts are read page by page, ordered');
ok(/_sbSelectAll\(function\(\)\{ return _sb\.rpc\('customer_wo_rollup'\)\.order\('customer_id'\); \}\)/.test(auth), 'work order counts are read page by page, ordered');
ok(!/_sb\.rpc\('customer_(invoice|wo)_rollup'\)\.then/.test(auth), 'no single-page rollup call is left');

// Simulate paging: 2,242 rows must all arrive (the old single call kept only 1,000)
(async () => {
  const rows = Array.from({ length: 2242 }, (_, i) => ({ customer_id: 'c' + String(i).padStart(5, '0'), cnt: 1, open_cnt: 0 }));
  const sbSelectAll = new Function(auth.match(/async function _sbSelectAll[\s\S]*?\n\}/)[0] + '; return _sbSelectAll;')();
  const builder = () => ({ range: (a, b) => Promise.resolve({ data: rows.slice(a, Math.min(b, 999 + a) + 1).slice(0, 1000), error: null }) });
  const r = await sbSelectAll(builder);
  ok(r.data.length === 2242, 'paging returns all 2,242 rows (old call: 1,000)');

  // Run renderCPInvoices on the staging Test Customer 33 shape
  global.DB = { invoicePayments: [{ invoiceId: 'p1', amount: 50 }] };
  global._invBalance = function (inv) { const paid = (DB.invoicePayments || []).filter(p => p.invoiceId === inv.id).reduce((s, p) => s + (parseFloat(p.amount) || 0), 0); return (parseFloat(inv.total) || 0) - paid; };
  global.escHtml = s => String(s == null ? '' : s); global.fmtDate = s => s; global.fmt = n => String(n);
  const src = crm.match(/function renderCPInvoices\(\) \{[\s\S]*?\n\}/)[0];
  global._cpInvoices = [
    { id: 'a', num: 'INV-13070', status: 'sent', total: 2.03, date: '2026-12-24' },
    { id: 'b', num: 'INV-13073', status: 'draft', total: 12.84, date: '2026-12-24', type: 'counter', counterSale: true },
    { id: 'c', num: 'INV-13063', status: 'sent', total: 203.30, date: '2026-12-20' },
    { id: 'd', num: 'INV-13065', status: 'draft', total: 0, date: '2026-12-19' },
    { id: 'e', num: 'INV-1', status: 'paid', total: 1000, date: '2026-01-01' },
    { id: 'p1', num: 'INV-2', status: 'partial', total: 80, date: '2026-02-01' },
    { id: 'v', num: 'INV-3', status: 'void', total: 999, date: '2026-03-01' }
  ];
  let out = '';
  try { out = new Function(src + '; return renderCPInvoices();')(); } catch (e) { out = 'ERR ' + e.message; }
  ok(/Billed <strong>\$1,285\.33<\/strong>/.test(out), 'Billed = sent+paid+partial, drafts and voids left out ($1,285.33)');
  ok(/Open <strong[^>]*>\$235\.33<\/strong>/.test(out), 'Open = $2.03 + $203.30 + ($80 − $50 paid) = $235.33 (draft $12.84 not owed)');
  ok(/Drafts <strong[^>]*>\$12\.84<\/strong>/.test(out), 'drafts shown on their own ($12.84)');
  ok(/🧾 counter sale/.test(out), 'the counter sale is tagged on the customer\'s tab');
  ok(/draft:'#78909c'/.test(src) && /sent:'#c62828'/.test(src) && /open:'#c62828'/.test(src), 'draft, sent and open have their own badge colours');

  // Prod SQL file
  const sqlP = path.join(__dirname, '..', 'migrations/r654-customer-invoice-rollup.sql');
  if (fs.existsSync(sqlP)) {
    const sql = fs.readFileSync(sqlP, 'utf8');
    ok(/^-- RUN ON: PROD only/.test(sql), 'rollup SQL is marked PROD only');
    ok(/st not in \('paid','draft','void',''\) and total > 0 and total - paid > 0\.005/.test(sql), 'open = sent, over $0, still owing after payments');
    ok(/having count\(\*\) = 1/.test(sql), 'name match only when exactly one live customer has that name');
  }

  // Quick sale window
  ok(/#modal-quick-sale\{align-items:flex-start\}/.test(html), 'Quick sale window is pinned to the top (no re-centring)');
  ok(/id="qs-zero-warn" style="visibility:hidden;/.test(html), 'the $0 warning keeps its space while hidden');
  ok(/zw\.style\.visibility='visible'/.test(quotes) && /zw\.style\.visibility='hidden'/.test(quotes) && !/zw\.style\.display/.test(quotes), 'warning toggles with visibility, never display');

  console.log(`\n${pass} passed, ${fail} failed`);
  if (fail) process.exit(1);
})();
