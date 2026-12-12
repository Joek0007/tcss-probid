// r463 (Joe 12/12): the pricing summary shows the labor rate used — "2.00 hrs × $105/hr".
const fs=require('fs'); const q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8'); const h=fs.readFileSync(__dirname+'/../index.html','utf8');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
console.log('── r463 labor rate on the pricing summary ──');
const grab=(src,name)=>{ const i=src.indexOf('function '+name+'('); let d=0,j=src.indexOf('{',i); for(let k=j;k<src.length;k++){ if(src[k]==='{')d++; else if(src[k]==='}'){d--; if(!d) return src.slice(i,k+1);} } };
const f=new Function(grab(q,'laborRateNote')+'; return laborRateNote;')();
ok('one rate: hrs × rate', f(210,2,105)==='2.00 hrs × $105/hr');
ok('cents shown when the rate has cents', f(195.5,2,97.75)==='2.00 hrs × $97.75/hr');
ok('mixed rates (OT / custom / flat) are labelled, not hidden', /mixed rates \(avg \$130\/hr\)/.test(f(260,2,105)) && /base \$105\/hr/.test(f(260,2,105)));
ok('no hours → nothing', f(0,0,105)==='');
ok('quote details summary shows it', /<span>Labor Sell' \+ \(laborRateNote\(q\.laborSell, q\.totalLaborHours, q\.laborRate\)/.test(q));
ok('live editor summary shows it', /id="ps-ls-rate"/.test(h) && /getElementById\('ps-ls-rate'\)[^;]*;[^\n]*laborRateNote\(laborSell, totalLaborHours, getLaborRate\(\)\)/.test(q));
ok('internal print analysis uses the same note', /Labor Sell \(' \+ escHtml\(laborRateNote\(q\.laborSell, q\.totalLaborHours, q\.laborRate\)/.test(q));
console.log('\n'+pass+' passed, '+fail+' failed'); if(fail) process.exit(1);
