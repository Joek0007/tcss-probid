// r658 — the invoice editor is the paper invoice (Look B, MAP-r658). Runs the REAL code from js/ on real-shaped input.
const fs = require('fs'), path = require('path');
const R = p => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) { pass++; console.log('  ✓ ' + m); } else { fail++; console.log('  ✗ ' + m); } };
const q = R('js/quotes.js'), html = R('index.html'), rec = R('js/recurring.js');
console.log('r658 invoice editor as the paper invoice');

function grab(src, name) {
  const i = src.indexOf('function ' + name + '('); if (i < 0) return '';
  let d = 0; const j = src.indexOf('{', i);
  for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}') { d--; if (!d) return src.slice(i, k + 1); } }
  return '';
}

// ---- 1. markup: the editor window holds a letter page, and every field the code reads is still there exactly once
const m = (html.match(/<div class="modal-overlay" id="modal-invoice"[\s\S]*?\n<!-- FIELD TIME CLOCK -->/) || [''])[0];
ok(!!m && /class="inv-paper"/.test(m), 'the invoice window holds the paper page');
const ids = ['inv-num','inv-date','inv-due','inv-brand-row','inv-brand','inv-brand-locked','inv-brand-note','inv-terms','inv-po','inv-tax',
  'inv-bill-name','inv-bill-email','inv-bill-addr','inv-bill-city','inv-bill-state','inv-bill-zip','inv-job-name','inv-job-addr','inv-job-num',
  'inv-req-by','inv-completed','inv-copy-quote-btn','inv-items-editor','inv-catalog-dl','inv-items-rows','inv-subtotal-display','inv-tax-row',
  'inv-tax-display','inv-payments-row','inv-payments-display','inv-payments-list','inv-total-display','inv-notes','inv-job-id',
  'inv-existing-id','inv-wo-id','inv-quote-id','inv-source-chain'];
const missing = ids.filter(id => (html.match(new RegExp('id="' + id + '"', 'g')) || []).length !== 1);
ok(missing.length === 0, 'all ' + ids.length + ' editor field ids are still in the page exactly once' + (missing.length ? ' — off: ' + missing.join(', ') : ''));
ok(/id="inv-date" type="date" onchange="invSyncDue\(\)"/.test(m) && /id="inv-terms" onchange="invSyncDue\(\)"/.test(m) && /id="inv-tax"[^>]*oninput="refreshInvTotals\(\)"/.test(m),
   'date, terms and tax keep their handlers');
ok(/onclick="addInvLineItem\(\)"/.test(m) && /onclick="invCopyQuoteLines\(\)"/.test(m) && /onchange="if\(typeof onInvBrandChange==='function'\)onInvBrandChange\(\)"/.test(m),
   'add line, copy from quote and Issue under keep their handlers');
ok(/id="inv-letterhead"/.test(m) && /id="inv-remit-line"/.test(m) && /id="inv-invtotal-row"/.test(m) && />Balance due</.test(m), 'page has the letterhead, remit line, Invoice total row and Balance due bar');
ok((m.match(/inv-btn-save/g) || []).length === 2 && (m.match(/inv-btn-print/g) || []).length === 2, 'title-bar and footer buttons unchanged (two of each)');

// ---- 2. sizes copy the printed invoice (invDocHTML .sheet: 816 wide, 44/48 margins; letter = 1056 tall)
ok(/\.sheet\{width:816px;[^}]*padding:44px 48px/.test(q), 'printed invoice sheet is 816 wide with 44/48 margins (the reference)');
ok(/#modal-invoice \.inv-paper\{width:816px;max-width:100%;min-height:1056px;[^}]*padding:44px 48px/.test(html), 'editor page is the same 816 x 1056 letter page with 44/48 margins');
ok(/#modal-invoice \.inv-metawrap\{width:250px/.test(html) && /td style="vertical-align:top;width:250px;padding:0;border:0"><div style="font-size:22px/.test(q), 'INVOICE block is 250 wide, as printed');
ok(/#modal-invoice \.inv-totals\{width:280px/.test(html) && /width:280px;padding:0;border:0"><table/.test(q), 'totals box is 280 wide, as printed');
ok(/#modal-invoice \.inv-paper input,[^{]*\{[^}]*font-size:12\.5px/.test(html) && /#modal-invoice \.inv-li-head\{[^}]*font-size:10\.5px/.test(html), 'fields 12.5px, header caps 10.5px — the printout\'s sizes');
ok(/#modal-invoice \.inv-pay-line>span:last-child\{white-space:nowrap\}/.test(html), 'r659: a payment amount never splits across two lines');
ok(/body\.dark-mode #modal-invoice \.inv-desk/.test(html) && /#modal-invoice \.inv-paper input,[^{]*\{[^}]*background:#f5f8fc!important/.test(html), 'dark mode keeps the page like paper');
ok(/@media \(max-width:640px\)\{#modal-invoice \.inv-top,#modal-invoice \.inv-boxes,#modal-invoice \.inv-bottom\{flex-direction:column/.test(html), 'phone: blocks stack, line table scrolls');

// ---- 3. real refreshInvTotals + letterhead on a fake page
function fakeDoc() {
  const els = {};
  const mk = id => (els[id] = els[id] || { id, value: '', textContent: '', innerHTML: '', style: {} });
  return { els, document: { getElementById: id => mk(id), querySelectorAll: () => [] } };
}
function runTotals(items, pays, taxRate, brand) {
  const f = fakeDoc();
  f.els['inv-tax'] = { value: String(taxRate), style: {} };
  f.els['inv-existing-id'] = { value: 'inv-1', style: {} };
  f.els['inv-num'] = { value: 'INV-13030', style: {} };
  const brands = { TCSS: { cname: 'TCSS Co', caddr: '1 Main St', cphone: '555-1000' }, DCC: { cname: 'DCC Co', caddr: '9 Shore Rd', cphone: '555-2000', _isDCC: true } };
  const code = ['refreshInvTotals', '_invPaintLetterhead', '_invCoRemit', '_invRemitText', 'invPayHow'].map(n => grab(q, n)).join('\n');
  const fn = new Function('document', 'DB', '_invItems', 'fmt', 'escHtml', '_invDateUS', '_brandFor', '_currentInvBrand', 'mailCfg', 'window',
    code + '\nrefreshInvTotals(); return true;');
  const fmt = n => '$' + (Math.round(n * 100) / 100).toFixed(2);
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  fn(f.document, { invoicePayments: pays, settings: { billingEmail: 'billing@x.com' } }, items, fmt, esc, d => d ? d.slice(5, 7) + '/' + d.slice(8, 10) + '/' + d.slice(0, 4) : '',
     o => brands[o.brand] || brands.TCSS, () => brand, () => ({ billing: 'b@x.com' }), {});
  return f.els;
}
const items = [{ desc: '1" EMT CONDUIT - FT', qty: 10, unitPrice: 3.48 }, { desc: "18/4 RISER", qty: 100, unitPrice: 0.41 }];
const paid = runTotals(items, [{ invoiceId: 'inv-1', amount: 81.11, paymentDate: '2026-12-24', paymentMethod: 'cash' }], 7, 'TCSS');
ok(paid['inv-subtotal-display'].textContent === '$75.80' && paid['inv-tax-display'].textContent === '$5.31', 'Joe\'s INV-13030: subtotal $75.80, tax $5.31');
ok(paid['inv-invtotal-row'].style.display === 'flex' && paid['inv-invtotal-display'].textContent === '$81.11', 'paid invoice shows "Invoice total $81.11" before the payment, like the printout');
ok(/Payment received 12\/24 · Cash/.test(paid['inv-payments-list'].innerHTML) && paid['inv-payments-row'].style.display === 'none', 'one "Payment received 12/24 · Cash" line; the old sum row stays hidden');
ok(paid['inv-total-display'].textContent === '$0.00', 'Balance due $0.00');
ok(/TCSS Co/.test(paid['inv-letterhead'].innerHTML) && /1 Main St/.test(paid['inv-letterhead'].innerHTML) && /billing@x\.com/.test(paid['inv-letterhead'].innerHTML), 'letterhead: issuing company name, address and remit email');
ok(/^Remit to: TCSS Co · 1 Main St · Please include INV-13030 with your payment\.$/.test(paid['inv-remit-line'].textContent), 'remit line says who to pay and the invoice number');
const unpaid = runTotals(items, [], 0, 'DCC');
ok(unpaid['inv-invtotal-row'].style.display === 'none' && unpaid['inv-tax-row'].style.display === 'none' && unpaid['inv-total-display'].textContent === '$75.80', 'unpaid, no tax: no Invoice total or tax rows, Balance due $75.80');
ok(/DCC Co/.test(unpaid['inv-letterhead'].innerHTML) && !/TCSS Co/.test(unpaid['inv-letterhead'].innerHTML), 'Issue under DCC → the DCC letterhead');
const nomethod = runTotals(items, [{ invoiceId: 'inv-1', amount: 10, paymentDate: '' }], 0, 'TCSS');
ok(/<span>Payment received<\/span>/.test(nomethod['inv-payments-list'].innerHTML), 'a payment with no date or method reads just "Payment received"');

// ---- 4. rows keep their handlers; brand change and every open repaint the letterhead
const rr = grab(q, 'renderInvItemsEditor');
ok(/class="inv-li-grid inv-li-row'\+\(i%2\?' inv-li-alt':''\)/.test(rr) && /class="inv-line-total"/.test(rr), 'line rows use the paper grid, stripes and keep .inv-line-total');
ok(/updateInvItem\('\+i\+',\\'desc\\'/.test(rr) && /invPickFromCatalog/.test(rr) && /updateInvItem\('\+i\+',\\'qty\\'/.test(rr) && /updateInvItem\('\+i\+',\\'unitPrice\\'/.test(rr) && /removeInvItem\('\+i\+'\)/.test(rr) && /class="inv-price-in"/.test(rr),
   'rows keep every handler (desc, catalog, qty, rate, remove)');
ok(/renderInvItemsEditor\(\);[\s\S]{0,80}refreshInvTotals\(\)/.test(grab(q, 'onInvBrandChange')), 'Issue under change repaints totals (and so the letterhead)');
ok((q.match(/_invApplyEditorPerms\(\);   \/\/ r418: view-only without "Edit Invoices"\n  if \(typeof _invPaintLetterhead==='function'\) _invPaintLetterhead\(\);/g) || []).length === 2, 'both open paths paint the letterhead once the brand is set');

// ---- 5. contract view rows (r658, from MAP-r657 item 5) and the server company rule file
ok(/<tr class="rc-view-li">/.test(rec) && /tr\.rc-view-li/.test(html), 'contract VIEW line rows are striped like the edit rows');
const sqlP = path.join(__dirname, '..', 'migrations', 'r658-counter-sale-company-change.sql');
if (fs.existsSync(sqlP)) { const sql = fs.readFileSync(sqlP, 'utf8'); ok(/fn_inv_company_lock/.test(sql) && /invoice\.edit/.test(sql) && /NEW\.owner_co := OLD\.owner_co/.test(sql), 'r658 SQL: counter-sale company change follows invoice.edit, else reverts brand AND owner'); }

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
