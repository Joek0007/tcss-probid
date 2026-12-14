// r491: a quote line with material AND labor bills both on the invoice (Q-2041: camera $43.11 + 1.75 h was invoiced as labor only).
const fs=require('fs'), path=require('path');
let pass=0, fail=0; const ok=(n,c)=>{ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} };
console.log('── r491 invoice from quote keeps material ──');
const Q=fs.readFileSync(path.join(__dirname,'../js/quotes.js'),'utf8');
const src=Q.slice(Q.indexOf('function _invItemsFromQuote(quote, invJob, inv) {'), Q.indexOf('\n}\n', Q.indexOf('function _invItemsFromQuote('))+2);
const build=new Function('resolveLaborRate','qLineEffRate', src+'; return _invItemsFromQuote;')(o=>o.explicit||100, (li,r)=>li.laborRate||r);
const sum=ls=>Math.round(ls.reduce((s,l)=>s+l.qty*l.unitPrice,0)*100)/100;
// Q-2041 as stored
let L=build({laborRate:105, items:[{desc:'Part 103',cat:'Camera',qty:1,mc:43.11,lh:1.75}], materialSell:43.11, laborSell:183.75, sellBeforeTax:226.86, total:242.74},{name:'J'},{total:0});
ok('one camera line → a material line and a labor line', L.length===2 && L[0].cat==='Material' && L[0].unitPrice===43.11 && L[1].cat==='Labor' && L[1].qty===1.75 && L[1].unitPrice===105);
ok('invoice subtotal = the quote\'s sell before tax ($226.86)', sum(L)===226.86);
ok('the labor line is named after its item', L[1].desc==='Part 103 — Labor');
// marked-up material spread over lines with and without hours
L=build({laborRate:100, items:[{desc:'Cam',qty:2,mc:100,lh:1},{desc:'Cable',qty:1,mc:50,lh:0},{desc:'Drop',qty:3,mc:0,lh:0.5}], materialSell:375, laborSell:350, sellBeforeTax:725},{name:'J'},{total:0});
ok('material sells at the quote\'s markup on every line (cost 250 → sell 375)', L.filter(l=>l.cat!=='Labor').reduce((s,l)=>s+l.qty*l.unitPrice,0)===375);
ok('labor = every line\'s hours at the rate (2 + 1.5 h)', L.filter(l=>l.cat==='Labor').reduce((s,l)=>s+l.qty,0)===3.5 && sum(L)===725);
ok('quote order kept: Cam, Cam labor, Cable, Drop labor', L.map(l=>l.desc).join('|')==='Cam|Cam — Labor|Cable|Drop');
// no materialSell stored → sell before tax minus labor (never the total with tax)
L=build({laborRate:100, items:[{desc:'Box',qty:1,mc:40,lh:0}], laborSell:0, sellBeforeTax:60, total:64.2},{name:'J'},{total:0});
ok('fallback material price uses sell before tax, not the taxed total', L[0].unitPrice===60);
ok('comment lines stay comments ($0, flagged)', build({items:[{desc:'Phase 1',isComment:true},{desc:'X',qty:1,mc:10}],materialSell:10},{name:'J'},{total:0})[0].isComment===true);
ok('the new-invoice-from-job path uses the same builder (no second copy)', /items = _invItemsFromQuote\(quote, \{ name: job\.name \}, \{ total: quote\.total \}\)/.test(Q) && (Q.match(/var laborQItems = /g)||[]).length===0);
console.log((fail?'❌':'✅')+' invoice from quote: '+pass+' passed, '+fail+' failed'); process.exit(fail?1:0);
