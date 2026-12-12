// r462 (Joe 12/12): DCC proposals send from their own address on the sending domain (Settings → DCC Brand), e.g. dcc.quotes@tcss.com.
const fs=require('fs'); const q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8'); const w=fs.readFileSync(__dirname+'/../js/worktracking.js','utf8'); const h=fs.readFileSync(__dirname+'/../index.html','utf8');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
console.log('── r462 DCC proposals send from their own address ──');
const grab=(src,name)=>{ const i=src.indexOf('function '+name+'('); let d=0,j=src.indexOf('{',i); for(let k=j;k<src.length;k++){ if(src[k]==='{')d++; else if(src[k]==='}'){d--; if(!d) return src.slice(i,k+1);} } };
const f=new Function(grab(q,'_dccQuoteFrom')+'; return _dccQuoteFrom;')();
const mc={ quoteAddr:'quotes@tcss.com', isCompanyAddress:a=>/@tcss\.com$/i.test(a) };
ok('set + on the domain → used', f({qfrom:'dcc.quotes@tcss.com'}, mc)==='dcc.quotes@tcss.com');
ok('blank → normal Proposals From', f({qfrom:''}, mc)==='quotes@tcss.com');
ok('another domain (Mailgun can\'t send it) → normal Proposals From', f({qfrom:'quotes@dccabling.com'}, mc)==='quotes@tcss.com');
ok('preview and send both use it for DCC quotes', /_qb0\._isDCC \? _dccQuoteFrom\(_qb0, mailCfg\(\)\)/.test(q) && /_qb\._isDCC \? _dccQuoteFrom\(_qb, _mcQ\)/.test(q));
ok('brand carries the setting', /qfrom: String\(d\.qfrom\|\|''\)\.trim\(\)/.test(q));
ok('Settings → DCC Brand field, loaded and saved', /id="s-dcc-qfrom"/.test(h) && /sv\('s-dcc-qfrom',_d\.qfrom\|\|''\)/.test(w) && /qfrom:gv\('s-dcc-qfrom'\)/.test(w));
ok('save refuses an address off the sending domain', /isCompanyAddress\(_qf\)\)\{ showToast\('DCC proposals send from must end in @'/.test(w));
ok('no address written in code', !/dcc\.quotes@/.test(q.replace(/\/\/.*$/gm,'')) && !/dcc\.quotes@/.test(w.replace(/\/\/.*$/gm,'').replace(/\/\*[\s\S]*?\*\//g,'')));
console.log('\n'+pass+' passed, '+fail+' failed'); if(fail) process.exit(1);
