// r636 — the company "No Margin" default applies only to people with quote.bypass; a quote already at cost shows the switch
// (greyed for people who can't change it); the database refuses turning it on without the permission.
const fs=require('fs'); const R=p=>fs.readFileSync(p,'utf8'); let pass=0,fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
const RP=R('js/reports.js'), C=R('js/core.js');
ok('new quote: company default only with quote.bypass', /nmCb\.checked = !!\(DB\.settings && DB\.settings\.defaultNoMargin\) && \(\(typeof hasPermission !== 'function'\) \|\| hasPermission\('quote\.bypass'\)\)/.test(RP));
ok('switch shown when the quote is at cost, even without permission', /row\.style\.display = \(allowed \|\| on\) \? 'flex' : 'none';/.test(C));
ok('switch greyed without permission', /cb\.disabled = !allowed;/.test(C));
// run the visibility rule in a tiny sandbox
const vm=require('vm'); const src=C.slice(C.indexOf('function applyNoMarginRowVisibility'), C.indexOf('// Current pricing mode for the active quote.'));
function run(perm, checked){ const el={row:{style:{}},cb:{checked,disabled:false,title:''}}; const ctx={document:{getElementById:id=>id==='qq-nomargin-row'?el.row:(id==='qq-nomargin'?el.cb:null)},hasPermission:k=>perm}; vm.createContext(ctx); vm.runInContext(src+';applyNoMarginRowVisibility();',ctx); return el; }
let e=run(false,false); ok('estimator, new quote: switch hidden', e.row.style.display==='none');
e=run(false,true);  ok('estimator, quote at cost: switch shown but greyed', e.row.style.display==='flex' && e.cb.disabled===true);
e=run(true,false);  ok('manager: switch shown and usable', e.row.style.display==='flex' && e.cb.disabled===false);
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
