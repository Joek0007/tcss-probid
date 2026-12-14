// r492: fixes from the rest of story test 1 (12/13) + Joe: helper techs hand off tools by default.
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r492 story-1 fixes (part 2) ──');
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const D=R('js/dispatch.js'), T=R('js/tools.js'), C=R('js/core.js'), P=R('js/payroll.js'), Q=R('js/quotes.js'), K=R('js/checkouts_db.js'), H=R('index.html');
ok('helper techs may hand off tools by default', /key:'tool\.transfer'[^\n]*helper_tech:1/.test(D));
// company day of a timestamp
const coDayOf=new Function('DB', C.match(/function coDayOf[\s\S]*?\n}\n/)[0]+'; return coDayOf;');
const ny=coDayOf({settings:{payroll:{timeZone:'America/New_York'}}});
ok('9:27 PM Sunday Eastern is Sunday, not Monday (UTC)', ny('2026-12-14T02:27:15.974Z')==='2026-12-13');
ok('a plain day passes through', ny('2026-12-13')==='2026-12-13' && ny('')==='');
ok('payroll "Processed on" uses the company day', /_pyFmtDate\(\(typeof coDayOf==='function'\) \? coDayOf\(r\.processed\.processedAt\)/.test(P));
ok('payroll points to the ⚠ Exceptions tab (Flags was renamed)', !/Flags tab/.test(P) && !/Flags tab/.test(H));
// tool return
ok('Verify Now only with Inspect Returned Tools', /var _canVerify = \(typeof hasPermission!=='function'\) \|\| hasPermission\('tool\.inspect'\);/.test(T) && /\(_canVerify \?\s*'<div id="ret-opt-now"/.test(T));
ok('a tech without it starts on Verify Later, and a forced "now" becomes later', /id="ret-opt" value="'\+\(_canVerify\?'now':'later'\)\+'"/.test(T) && /if \(opt === 'now' && typeof hasPermission==='function' && !hasPermission\('tool\.inspect'\)\) opt = 'later';/.test(T));
ok('return time is the moment, not midnight', (T.match(/returnSubmittedAt\s*= new Date\(\)\.toISOString\(\)/g)||[]).length===2);
const dOnly=new Function('coDayOf', K.match(/function _dateOnly[\s\S]*?\n  }/)[0]+'; return _dateOnly;')(ny);
ok('older midnight dates keep their day; a real moment shows the company day', dOnly('2026-12-13T00:00:00+00:00')==='2026-12-13' && dOnly('2026-12-14T02:27:15Z')==='2026-12-13');
// hand-off bell
ok('hand-off bell finds the receiver\'s login by name when the staff list has none', /_sb\.rpc\('list_assignable_people'\)/.test(T) && /if \(member && member\.userId\) \{ _send\(member\.userId\); return; \}/.test(T));
// invoice categories
const src=Q.slice(Q.indexOf('function _invItemsFromQuote(quote, invJob, inv) {'), Q.indexOf('\n}\n', Q.indexOf('function _invItemsFromQuote('))+2);
const build=new Function('resolveLaborRate','qLineEffRate', src+'; return _invItemsFromQuote;')(o=>o.explicit||100,(li,r)=>r);
const L=build({laborRate:100, items:[{desc:'Cam',cat:'Camera',qty:1,mc:10},{desc:'Rack',cat:'Equipment',qty:1,mc:20}], materialSell:30},{name:'J'},{total:0});
ok('a quote category bills as Material; a real invoice category is kept', L[0].cat==='Material' && L[1].cat==='Equipment');
ok('editor shows an unknown older category as itself, not Labor', /if \(li\.cat && _cats\.indexOf\(li\.cat\)<0\) _cats=\[li\.cat\]\.concat\(_cats\);/.test(Q));
console.log((fail?'❌':'✅')+' story-1 fixes part 2: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
