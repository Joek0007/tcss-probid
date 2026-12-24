// r652 — a $0 line on an invoice is flagged while editing and asked about before the invoice goes out.
const fs=require('fs'), vm=require('vm'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const Q=fs.readFileSync('js/quotes.js','utf8');
const cut=(s,a,b)=>s.slice(s.indexOf(a), s.indexOf(b, s.indexOf(a)));
const src = cut(Q,'function _invLineAmount','function renderInvItemsEditor');
function mk(items, answer){ const asked=[]; const warn={style:{},innerHTML:''}; const inputs=[0,1,2,3].map(i=>({style:{}, getAttribute:()=>String(i)}));
  const c={ _invItems:items, escHtml:(s)=>String(s), document:{ getElementById:(id)=>id==='inv-zero-warn'?warn:null, querySelectorAll:()=>inputs },
    showConfirm:async(m,o)=>{ asked.push([m,o]); return answer; } };
  vm.createContext(c); vm.runInContext(src,c); c.asked=asked; c.warn=warn; c.inputs=inputs; return c; }
let c=mk([{desc:'Labor',qty:2,unitPrice:95},{desc:'Cat6 cable',qty:1,unitPrice:0},{desc:'Note',isComment:true},{desc:'',qty:1,unitPrice:0}]);
let z=c._invZeroLines(c._invItems);
ok('finds the $0 lines (priced 0, and a blank new row), never a comment', z.length===2 && z[0].i===1 && z[1].i===3);
ok('amount follows the editor and invoice total (qty blank or 0 = 1)', c._invLineAmount({unitPrice:20})===20 && c._invLineAmount({qty:0,unitPrice:50})===50 && c._invLineAmount({qty:3,unitPrice:0})===0);
ok('old lines priced in mc still count as priced', c._invZeroLines([{desc:'x',qty:1,mc:12}]).length===0);
c._invZeroWarnPaint();
ok('note under the lines names them', c.warn.style.display==='' && /2 lines bill \$0\.00: “Cat6 cable”, line 4 \(no description\)/.test(c.warn.innerHTML));
ok('the $0 price boxes are outlined red, others not', c.inputs[1].style.borderColor==='#e53935' && c.inputs[3].style.borderColor==='#e53935' && c.inputs[0].style.borderColor==='#e0e7ef');
c=mk([{desc:'Labor',qty:1,unitPrice:95}]); c._invZeroWarnPaint();
ok('no $0 line → no note', c.warn.style.display==='none');
(async()=>{
  c=mk([{desc:'Labor',qty:1,unitPrice:95}], false);
  ok('all priced → goes ahead without asking', (await c._invZeroOk('Email'))===true && c.asked.length===0);
  c=mk([{desc:'Cat6 cable',qty:1,unitPrice:0}], false);
  ok('a $0 line → asks; "Go back and fix" stops it', (await c._invZeroOk('Print & mark sent'))===false && c.asked[0][1].okLabel==='Print & mark sent anyway' && c.asked[0][1].cancelLabel==='Go back and fix' && /• Cat6 cable/.test(c.asked[0][0]));
  c=mk([{desc:'Cat6 cable',qty:1,unitPrice:0}], true);
  ok('"…anyway" lets it go', (await c._invZeroOk('Email'))===true);
  ok('Print & mark sent asks before saving', /if \(typeof _invZeroOk==='function' && !\(await _invZeroOk\('Print & mark sent'\)\)\) return;[\s\S]{0,120}_invSaveFromEditor\('print'\)/.test(Q));
  ok('Email asks before building the email', /async function emailInvoiceDirect\(\) \{\n[^\n]*\n  if \(typeof _invZeroOk==='function' && !\(await _invZeroOk\('Email'\)\)\) return;/.test(Q));
  ok('Save draft never asks (drafts can be unfinished)', !/saveInvoiceOnly\(\) \{[\s\S]{0,400}_invZeroOk/.test(Q));
  ok('flag refreshes while typing a price and after every redraw', /refreshInvTotals\(\);\n  _invZeroWarnPaint\(\);   \/\/ r652/.test(Q) && /id="inv-zero-warn"/.test(Q) && /class="inv-price-in" data-i="'\+i\+'"/.test(Q));
  console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
})();
