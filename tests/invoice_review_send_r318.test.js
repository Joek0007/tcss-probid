// r318 — no blind invoice email. "Email Invoice" must open a Review & Send screen (From/To/CC/Subject/preview);
// the send uses the exact HTML that was previewed. Runs the REAL emailInvoiceDirect / _invEmailDefaultTo /
// sendInvoiceConfirmed (quotes.js) against shims.
const fs = require('fs');
const src = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(name){ var i=src.indexOf('function '+name+'('); if(i<0) return null; var d=0,j=src.indexOf('{',i);
  for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'&&--d===0)break; }
  var a=src.lastIndexOf('async ', i); return src.slice((a>=0&&a===i-6)?a:i, j+1); }
console.log('── r318 invoice Review & Send (no blind email) ──');

var els={}; function el(id){ return els[id]||(els[id]={id:id,value:'',textContent:'',style:{},srcdoc:'',disabled:false,focus:function(){}}); }
['modal-email-invoice','ei-from','ei-to','ei-cc','ei-subject','ei-attach-name','ei-preview','ei-send-btn','inv-existing-id'].forEach(el);
var document={ getElementById:function(id){ return els[id]||null; } };
var toasts=[]; function showToast(m){ toasts.push(m); }
var fetchCalls=[]; var fetch=function(u){ fetchCalls.push(u); return Promise.resolve({ok:true,json:function(){return Promise.resolve({});}}); };
var setTimeout=function(f){ try{f();}catch(e){} };
var DB={ settings:{ mgKey:'k', mgFrom:'TCSS Invoicing <invoicing@tcss.com>' },
  customers:[{id:'c1',name:'Ridge Funeral Home',invoicingEmail:'',email:''},{id:'c2',name:'Acme',invoicingEmail:'ap@acme.com',email:'info@acme.com'}],
  invoices:[{id:'inv-9',num:'INV-9',customerId:'c2'}] };
// r360: sending identity comes from core.js mailCfg() — load the real helpers into this scope (they read DB)
var _core=fs.readFileSync(__dirname + '/../js/core.js','utf8');
function _cs(n){ var i=_core.indexOf('function '+n+'('),d=0,j=_core.indexOf('{',i); for(;j<_core.length;j++){ if(_core[j]==='{')d++; else if(_core[j]==='}'&&--d===0)break; } return _core.slice(i,j+1); }
eval(['_mailAddrOf','_mailDomOf','mailCfg'].map(_cs).join(';\n'));
var built=0;
function _invEmailBuild(){ built++; return { invoiceHTML:'<div id="INV-HTML">invoice body</div>', co:{cname:'Total Communications Systems & Solutions, Inc.',_isDCC:false},
  invNum:'INV-13010', billName:BILLNAME, billEmail:BILLEMAIL, remitEmail:'invoicing@tcss.com', grandTotal:222.99, pdfName:'TCSS-INV-13010.pdf' }; }
var BILLNAME='Ridge Funeral Home', BILLEMAIL='';
var _invZeroOk=function(){ return Promise.resolve(true); };   // r652: the $0-line check (its own test: invoice_zero_line_r652) says go ahead
eval([slice('_parseEmails'), slice('_validEmail'), slice('_invEmailDefaultTo'), slice('emailInvoiceDirect'), slice('closeEmailInvoiceModal')].join(';\n'));

(async function(){
  var full=slice('emailInvoiceDirect');
  ok('emailInvoiceDirect never calls prompt() (no blind/bare address prompt)', full.indexOf('prompt(')<0);
  ok('emailInvoiceDirect never posts to Mailgun itself', full.indexOf('api.mailgun.net')<0 && full.indexOf('fetch(')<0);
  await emailInvoiceDirect();   // r652: async (the $0-line check runs first)
  ok('opens the Review & Send modal', els['modal-email-invoice'].style.display==='flex');
  ok('nothing was sent on open', fetchCalls.length===0);
  ok('preview shows the built invoice HTML', /INV-HTML/.test(els['ei-preview'].srcdoc));
  ok('subject pre-filled "Invoice <num> from <brand>"', els['ei-subject'].value==='Invoice INV-13010 from Total Communications Systems & Solutions, Inc.');
  ok('From shows the real sending identity', els['ei-from'].textContent==='TCSS Invoicing <invoicing@tcss.com>');
  ok('attachment name shown', els['ei-attach-name'].textContent==='TCSS-INV-13010.pdf');
  ok('no email on file → To left blank for the user (no prompt)', els['ei-to'].value==='');
  ok('billing email wins when present', _invEmailDefaultTo('Ridge Funeral Home','office@ridge.com')==='office@ridge.com');
  ok('falls back to customer invoicing email by name', _invEmailDefaultTo('Acme','')==='ap@acme.com');
  els['inv-existing-id'].value='inv-9';
  ok('falls back via the saved invoice customerId', _invEmailDefaultTo('Renamed Co','')==='ap@acme.com');
  els['inv-existing-id'].value='';
  closeEmailInvoiceModal();
  ok('Cancel closes without sending', els['modal-email-invoice'].style.display==='none' && fetchCalls.length===0);

  var send=slice('sendInvoiceConfirmed');
  ok('send validates recipients (Add at least one recipient / Invalid email)', /Add at least one recipient/.test(send) && /_validEmail/.test(send));
  ok('send uses the PREVIEWED html (parts.invoiceHTML), not a rebuild', /var invoiceHTML = parts\.invoiceHTML/.test(send) && send.indexOf('_invEmailBuild(')<0);
  ok('send supports CC', /fd\.append\('cc'/.test(send));
  ok('send uses the reviewed subject', /fd\.append\('subject', subject\)/.test(send));
  ok('send uses the reviewed To list', /var toEmail = toList\.join/.test(send));

  ['modal-email-invoice','ei-from','ei-to','ei-cc','ei-subject','ei-attach-name','ei-preview','ei-send-btn'].forEach(function(id){
    ok('index.html has #'+id+' exactly once', (html.match(new RegExp('id="'+id+'"','g'))||[]).length===1);
  });
  ok('both Email Invoice buttons still route through emailInvoiceDirect()', (html.match(/onclick="emailInvoiceDirect\(\)"/g)||[]).length===2);
  console.log((fail===0?'✅':'❌')+' r318 invoice review&send: '+pass+' passed, '+fail+' failed');
  process.exit(fail===0?0:1);
})();
