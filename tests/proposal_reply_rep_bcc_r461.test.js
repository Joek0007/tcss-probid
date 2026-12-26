// r461 (Joe 12/12): proposal replies go to the quote's sales rep; BCC line starts with the sender, can be cleared, takes more.
const fs=require('fs'); const q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8'); const c=fs.readFileSync(__dirname+'/../js/core.js','utf8'); const h=fs.readFileSync(__dirname+'/../index.html','utf8');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
console.log('── r461 proposal Reply-To = sales rep, BCC line ──');
const grab=(src,name)=>{ const i=src.indexOf('function '+name+'('); let d=0,j=src.indexOf('{',i); for(let k=j;k<src.length;k++){ if(src[k]==='{')d++; else if(src[k]==='}'){d--; if(!d) return src.slice(i,k+1);} } };
const rt=new Function('_quoteRepContact','_validEmail', grab(q,'_proposalReplyTo')+'; return _proposalReplyTo;');
const V=e=>/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
ok('rep with an email → replies go to the rep', rt(()=>({email:'joski@tcss.com'}),V)({}, 'quotes@tcss.com', {_isDCC:true, cemail:'jordan@dccabling.com'})==='joski@tcss.com');
ok('DCC quote, rep with no email → DCC company email (old rule)', rt(()=>({email:''}),V)({}, 'quotes@tcss.com', {_isDCC:true, cemail:'jordan@dccabling.com'})==='jordan@dccabling.com');
ok('TCSS quote, rep with no email → the sending address', rt(()=>({email:''}),V)({}, 'joek@tcss.com', {_isDCC:false})==='joek@tcss.com');
ok('a broken rep email is not used', rt(()=>({email:'not-an-email'}),V)({}, 'joek@tcss.com', {_isDCC:false})==='joek@tcss.com');
ok('preview and send both use it', (q.match(/_proposalReplyTo\(q, fromAddr, _qb0?\)/g)||[]).length===2 && /fd\.append\('h:Reply-To', _replyTo\)/.test(q));
ok('BCC box with lookup + × clear in Review & Send', /id="eq-bcc" type="text" data-email-lookup/.test(h) && /id="eq-bcc-clear"[^>]*onclick="var b=document\.getElementById\('eq-bcc'\); if\(b\)\{ b\.value='';/.test(h));
ok('BCC starts with the sender\'s own email (r673: through bccMyEmail — empty on staging only)', /bccEl\.value = \(typeof bccMyEmail === 'function'\) \? bccMyEmail\(\) : \(_meSender\(\)\.email \|\| ''\)/.test(q));
ok('BCC addresses checked, typo-checked and sent', /toList\.concat\(ccList, bccList\)\.filter/.test(q) && /confirmRecipients\(toList, ccList, bccList\)/.test(q) && /fd\.append\('bcc', bccList\.join\(','\)\)/.test(q));
// confirmRecipients carries bcc through
const cr=new Function('recipientSuggestion','showChoice', 'async '+grab(c,'confirmRecipients')+'; return confirmRecipients;');
(async()=>{
  const fixer=a=>a==='me@tcss.clom'?'me@tcss.com':a;
  const r1=await cr(fixer, async()=>'fix')(['a@x.com'],[],['me@tcss.clom','b@y.com']);
  ok('typo check fixes a BCC address', r1 && r1.bcc[0]==='me@tcss.com' && r1.bcc[1]==='b@y.com');
  const r2=await cr(a=>a, async()=>'fix')(['a@x.com'],['c@x.com']);
  ok('old two-list calls still work', r2.to[0]==='a@x.com' && r2.cc[0]==='c@x.com' && Array.isArray(r2.bcc) && !r2.bcc.length);
  console.log('\n'+pass+' passed, '+fail+' failed'); if(fail) process.exit(1);
})();
