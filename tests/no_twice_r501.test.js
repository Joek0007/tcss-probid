// r501 — a payment is recorded once and never past the invoice total; one per diem trip per person per night.
const fs = require('fs');
const root = __dirname + '/../';
const cal = fs.readFileSync(root + 'js/calendar.js', 'utf8');
const pd = fs.readFileSync(root + 'js/perdiem.js', 'utf8');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function slice(src, name){ var i = src.indexOf('function ' + name + '('); if (i < 0) return ''; var j = src.indexOf('{', i), d = 0;
  for (; j < src.length; j++){ if (src[j] === '{') d++; else if (src[j] === '}' && --d === 0) break; } return src.slice(i, j + 1); }
console.log('── r501 nothing twice: payments, per diem ──');

var els = {}, toasts = [], inserts = [];
global.document = { getElementById: function(id){ return els[id] || (els[id] = { value:'' }); } };
global.showToast = function(m, t){ toasts.push(t + ':' + m); };
global.hasPermission = function(){ return true; };
global._writesBlocked = function(){ return false; };
global._currentUser = { id:'u1', full_name:'Lisa' };
global._sb = { from: function(){ return { insert: async function(r){ inserts.push(r); return { error:null }; } }; } };
global.saveDB = function(){}; global.closeModal = function(){}; global.renderInvoicesPage = function(){};
global.DB = { invoices:[{ id:'i1', total:651.54 }], invoicePayments:[{ id:'p1', invoiceId:'i1', amount:651.54, paymentDate:'2026-09-29', reference:'157294' }], workOrders:[] };
eval(slice(cal, 'savePaymentRecord').replace(/^function savePaymentRecord/, 'global.savePaymentRecord = async function'));
eval(slice(cal, '_recordInvoicePayment').replace(/^function _recordInvoicePayment/, 'global._recordInvoicePayment = async function'));   // r653: the shared payment step
function form(o){ els = {}; Object.keys(o).forEach(function(k){ els[k] = { value:o[k] }; }); }
(async function(){
  form({ 'rp-invoice-id':'i1', 'rp-amount':'651.54', 'rp-date':'2026-09-29', 'rp-ref':'157294' });
  await savePaymentRecord();
  ok('the same payment again (71255 case) → refused, nothing sent', inserts.length === 0 && /Already recorded/.test(toasts.slice(-1)[0]));
  form({ 'rp-invoice-id':'i1', 'rp-amount':'10', 'rp-date':'2026-12-16', 'rp-ref':'999' });
  await savePaymentRecord();
  ok('a payment past the invoice total → refused with the most that can be recorded', inserts.length === 0 && /most you can record now is \$0\.00/.test(toasts.slice(-1)[0]));
  DB.invoices.push({ id:'i2', total:500 }); 
  form({ 'rp-invoice-id':'i2', 'rp-amount':'200', 'rp-date':'2026-12-16', 'rp-ref':'1' });
  await savePaymentRecord();
  form({ 'rp-invoice-id':'i2', 'rp-amount':'200', 'rp-date':'2026-12-16', 'rp-ref':'2' });
  await savePaymentRecord();
  ok('two different checks for the same amount on the same day both go through', inserts.length === 2);
  ok('per diem: an overlapping trip is refused before saving', /_pdRows\.find\(function\(e\)\{ return e\.id!==id && \(e\.rate\|\|0\)>0/.test(pd) && /Already on a trip/.test(pd));
  ok('per diem: a negative-rate correction is allowed', /if \(row\.rate>0 && row\.start_date\)/.test(pd));
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  if (fail) process.exit(1);
})();
