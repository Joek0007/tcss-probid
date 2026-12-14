// r490: fixes found running whole-story test 1 on staging (12/13).
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r490 story-1 fixes ──');
const A=fs.readFileSync(path.join(__dirname,'../js/auth.js'),'utf8'), W=fs.readFileSync(path.join(__dirname,'../js/workorders.js'),'utf8'),
      D=fs.readFileSync(path.join(__dirname,'../js/dispatch.js'),'utf8');
// 1. tech phones get the staff list, names only
const _t0=A.indexOf('// r490: a field device'); const tn=A.slice(_t0, A.indexOf('if (_fullPull) { // r409', _t0));
ok('field device pulls team', tn.length>0 && /from\('team'\)\.select\('id,full_name,role,title'\)/.test(tn));
ok('names only: no rate, hire date or phone asked for', !/rate|hire_date|phone'/.test((tn.match(/select\('[^']*'\)/g)||[]).join(' ')));
ok('only my own email is filled in', /select\('id,email'\)\.ilike\('email', _myEm\)/.test(tn) && /email:''/.test(tn));
ok('field device never pushes the team (settings.team gate stays)', /_tmCanPush = \(typeof hasPermission !== 'function'\) \|\| hasPermission\('settings.team'\)/.test(A));
// 2. Back Office converts by default
const qc=D.match(/key:'quote\.convert'[^\n]*/)[0];
ok('Back Office default = allowed', /back_office:1/.test(qc) && /helper_tech:0/.test(qc));
// 3. saving keeps the quote link
const sv=W.slice(W.indexOf('changeOrderReason: isNew'), W.indexOf('// Clear the CO context'));
['quoteId','quoteNumber','quoteRev','quoteRevId','jobId','invoiceId'].forEach(k=>ok('save keeps '+k, new RegExp(k+':\\s+isNew \\? [^:]+ : \\(_existingWO\\.'+k).test(sv)));
// run the push mapping: a copy without the keys sends nothing for them
const pm=W.slice(W.indexOf("...(('jobId' in wo)"), W.indexOf("...(('invoiceId' in wo)")+120);
const mk=new Function('wo','return {'+pm.replace(/\/\/[^\n]*/g,'').split('\n').filter(l=>/\.\.\.\(\('(jobId|quoteId|invoiceId)' in wo\)/.test(l)).join('\n')+'};');
ok('copy without quoteId does not send quote_id', !('quote_id' in mk({})));
ok('copy with quoteId sends it', mk({quoteId:'q1'}).quote_id==='q1');
ok('explicit null still clears', mk({quoteId:null}).quote_id===null && ('invoice_id' in mk({invoiceId:null})));
console.log((fail?'❌':'✅')+' story-1 fixes: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
