// r406 (Joe 2026-12-06 3:24 PM "follow best practice"): the Invoice Editor gets a plain 💾 Save as its main button (header +
// footer, Ctrl+S), separate from Print/Email — one shared save step, the editor stays open, and the next save updates the same
// invoice. Runs the real save functions with stand-ins for the page.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const qs = R('js/quotes.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r406 Invoice Editor plain Save ──');

const saveBtns = html.match(/<button data-save-main class="btn btn-primary[^"]*" onclick="saveInvoiceOnly\(\)">💾 Save<\/button>/g) || [];
ok('💾 Save is the main (blue) button in the header AND the footer, marked for Ctrl+S', saveBtns.length === 2);
// r649: both Print buttons read "Print & mark sent" (relabelled per invoice status on open) — still secondary (outline)
ok('Print buttons stay, as secondary (outline) buttons', (html.match(/<button class="btn btn-outline[^"]*inv-btn-print" onclick="saveAndPrintInvoice\(\)"[^>]*>🖨 Print (&amp;|&) mark sent<\/button>/g)||[]).length === 2);

// run the real functions
const src = qs.match(/function _invStatusAfter\(prevStatus, mode\) \{[\s\S]*?\nasync function _invSaveFromEditor\(mode\) \{[\s\S]*?\n\}\n\n\/\/ 💾 Save[\s\S]*?\nasync function saveAndPrintInvoice\(\) \{[\s\S]*?\n\}/);
ok('one shared save step + the two buttons\' functions found', !!src);
(async function(){
  const els = { 'inv-job-id': { value: '' }, 'inv-existing-id': { value: '' }, 'inv-num': { value: '' } };
  const log = [];
  let idSeq = 0;
  const env = {
    document: { getElementById: id => els[id] || null },
    DB: { invoices: [], jobs: [], workOrders: [] },
    _findJobOrWO: () => ({}),
    buildInvoiceData: () => ({ id: els['inv-existing-id'].value || ('inv-new-' + (++idSeq)), num: els['inv-num'].value || 'INV-0001', total: 10 }),
    _maxNum: () => 100, allocNumber: async () => 101,
    saveDB: () => log.push('saveDB'), closeModal: id => log.push('close:' + id), renderInvoicesPage: () => {}, renderJobs: () => {},
    buildInvoiceHTML: () => '<p>inv</p>', invOpenPdf: () => { log.push('print'); }, /* r541: Print opens the one invoice PDF */ window: { open: () => { log.push('print'); return null; } }, showToast: m => log.push('toast:' + m), setWOStatus: () => {}
  };
  const f = new Function(...Object.keys(env), src[0] + '; return { saveInvoiceOnly, saveAndPrintInvoice };');
  const M = f(...Object.values(env));

  await M.saveInvoiceOnly();
  ok('Save on a new invoice: saved with a real number, editor NOT closed, no print window', env.DB.invoices.length === 1 && env.DB.invoices[0].num === 'INV-101' && log.indexOf('print') < 0 && !log.some(x => /^close:/.test(x)) && log.indexOf('toast:Invoice INV-101 saved ✓') >= 0);
  ok('… and the editor now points at that invoice', els['inv-existing-id'].value === env.DB.invoices[0].id);
  log.length = 0;
  await M.saveInvoiceOnly();
  ok('Save again updates the SAME invoice (no duplicate, no new number)', env.DB.invoices.length === 1 && env.DB.invoices[0].num === 'INV-101');
  log.length = 0;
  await M.saveAndPrintInvoice();
  ok('Print still saves the same invoice, closes the editor and prints', env.DB.invoices.length === 1 && log.indexOf('close:modal-invoice') >= 0 && log.indexOf('print') >= 0);
  ok('saveInvoiceOnly / _invSaveFromEditor declared once (rule 69)', (qs.match(/function saveInvoiceOnly\(/g) || []).length === 1 && (qs.match(/function _invSaveFromEditor\(/g) || []).length === 1);
  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
