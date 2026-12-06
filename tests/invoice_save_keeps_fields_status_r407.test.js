// r407 (found in the r406 live check on staging INV-13054): saving or printing from the Invoice Editor dropped every field the
// form doesn't hold (customerId, woNum, labor/parts breakdown, paid amount/date, sent/emailed stamps, contract link …) and
// always set status 'sent' — so a plain Save turned a draft into 'sent', and printing a paid or void invoice flipped it to
// 'sent'. Runs the real save functions: fields kept, Save never changes status, Print moves only a draft to 'sent'.
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const qs = R('js/quotes.js');
let pass = 0, fail = 0;
function ok(n, c, x){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n + (x ? ' — ' + x : '')); } }
console.log('── r407 invoice save keeps its fields and status ──');

const src = qs.match(/function _invStatusAfter\(prevStatus, mode\) \{[\s\S]*?\nasync function saveAndPrintInvoice\(\) \{[\s\S]*?\n\}/);
ok('status rule + shared save step + both buttons found', !!src);
(async function(){
  const els = { 'inv-job-id': { value: '' }, 'inv-existing-id': { value: '' }, 'inv-num': { value: '' } };
  const env = {
    document: { getElementById: id => els[id] || null },
    DB: { invoices: [], jobs: [], workOrders: [] },
    _findJobOrWO: () => ({}),
    // the real builder only knows the form fields, and always says 'sent'
    buildInvoiceData: () => ({ id: els['inv-existing-id'].value || 'inv-new', num: els['inv-num'].value || 'INV-0001', po: 'PO-9', notes: 'edited', status: 'sent', createdAt: '2026-12-06', total: 50 }),
    _maxNum: () => 100, allocNumber: async () => 101,
    saveDB: () => {}, closeModal: () => {}, renderInvoicesPage: () => {}, renderJobs: () => {},
    buildInvoiceHTML: () => '', window: { open: () => null }, showToast: () => {}, setWOStatus: () => {}
  };
  const M = new Function(...Object.keys(env), src[0] + '; return { saveInvoiceOnly, saveAndPrintInvoice, _invStatusAfter };')(...Object.values(env));
  const seed = (status, extra) => { env.DB.invoices = [Object.assign({ id: 'inv-1', num: 'INV-50', status, customerId: 'c-1', woNum: 'WO-7', laborBilledHrs: 1.93, rcId: 'rc-legacy-9', createdAt: '2026-11-01', ownerCo: 'TCSS' }, extra || {})]; els['inv-existing-id'].value = 'inv-1'; els['inv-num'].value = 'INV-50'; return env.DB.invoices; };

  seed('draft'); await M.saveInvoiceOnly(); let i = env.DB.invoices[0];
  ok('Save keeps every field the form does not hold (customer, WO, labor, contract link, company)', i.customerId === 'c-1' && i.woNum === 'WO-7' && i.laborBilledHrs === 1.93 && i.rcId === 'rc-legacy-9' && i.ownerCo === 'TCSS');
  ok('… the form\'s own fields still win', i.po === 'PO-9' && i.notes === 'edited' && i.total === 50);
  ok('… and the original created date is kept', i.createdAt === '2026-11-01');
  ok('Save on a draft keeps it a DRAFT (was: became "sent")', i.status === 'draft');
  seed('draft'); await M.saveAndPrintInvoice();
  ok('Print on a draft makes it "sent" (as before)', env.DB.invoices[0].status === 'sent');
  seed('paid', { paidAmount: 196.18, paidDate: '2026-12-01' }); await M.saveAndPrintInvoice(); i = env.DB.invoices[0];
  ok('Print on a PAID invoice keeps it paid, with its paid amount and date (was: flipped to "sent", paid info dropped)', i.status === 'paid' && i.paidAmount === 196.18 && i.paidDate === '2026-12-01');
  seed('void'); await M.saveInvoiceOnly();
  ok('Save on a VOID invoice keeps it void', env.DB.invoices[0].status === 'void');
  seed('sent', { sentAt: '2026-12-02', emailedAt: '2026-12-02' }); await M.saveInvoiceOnly(); i = env.DB.invoices[0];
  ok('Save on a sent invoice keeps "sent" and its sent/emailed stamps', i.status === 'sent' && i.sentAt === '2026-12-02' && i.emailedAt === '2026-12-02');
  env.DB.invoices = []; els['inv-existing-id'].value = ''; els['inv-num'].value = ''; await M.saveInvoiceOnly();
  ok('a NEW invoice saved with 💾 Save starts as a draft', env.DB.invoices.length === 1 && env.DB.invoices[0].status === 'draft' && env.DB.invoices[0].num === 'INV-101');
  env.DB.invoices = []; els['inv-existing-id'].value = ''; els['inv-num'].value = ''; await M.saveAndPrintInvoice();
  ok('a NEW invoice made with 🖨 Print is "sent" (as before)', env.DB.invoices[0].status === 'sent');
  ok('the two buttons pass their action to the one save step', /var invData = await _invSaveFromEditor\('save'\);/.test(qs) && /var invData = await _invSaveFromEditor\('print'\);/.test(qs));
  console.log(pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
