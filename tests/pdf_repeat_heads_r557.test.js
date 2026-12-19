// r557: PDF tables repeat their column titles at the top of each new page.
const fs=require('fs'), assert=require('assert');
const Q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8'), R=fs.readFileSync(__dirname+'/../js/recurring.js','utf8'), L=fs.readFileSync(__dirname+'/../js/leads.js','utf8');
let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
t('helper exists', ()=>assert.ok(/function _pdfRepeatHeads\(root, pageH\)/.test(Q)));
t('copy is marked so it is never pushed and is recognised', ()=>assert.ok(/cp\.setAttribute\('data-pb-spacer', '1'\); cp\.setAttribute\('data-pb-rephead', '1'\)/.test(Q)));
t('one copy per call, then re-page (bounded)', ()=>assert.ok(/for \(var _rh = 0; _rh < 60 && _pdfRepeatHeads\(el, pageDom\); _rh\+\+\) _pdfPaginate\(el, pageDom, opts\)/.test(Q)));
t('opt-in only', ()=>assert.ok(/if \(opts\.repeatHeads\)/.test(Q)));
t('invoice PDF opts in', ()=>assert.ok(/blocks:_PB_INV_BLOCKS, heads:'', skipInside:'', repeatHeads:true, invoiceFooter:true/.test(Q)));
t('proposal PDF opts in', ()=>assert.ok(/_pdfFromDiv\(div, \{ repeatHeads:true, footer:/.test(Q)));
t('managed-services invoice opts in', ()=>assert.ok(/repeatHeads:true/.test(R)));
t('lead sheet opts in', ()=>assert.ok(/repeatHeads:true/.test(L)));
// logic check with a tiny fake layout: rows 30 px, page 100 px, header 20 px at top 0
(function(){
  eval(Q.slice(Q.indexOf('function _pdfRepeatHeads('), Q.indexOf('// r450: ONE way to turn')));
  function mk(){ const rows=[]; const body={rows, insertBefore(n,ref){ rows.splice(rows.indexOf(ref),0,n); layout(); }};
    const head={attrs:{}, cloneNode(){ return {attrs:{}, h:20, setAttribute(k,v){this.attrs[k]=v;}, hasAttribute(k){return k in this.attrs;}, parentNode:body, getBoundingClientRect(){return {top:this.y,bottom:this.y+this.h};}}; }, getBoundingClientRect(){return {top:0,bottom:20};}};
    for(let i=0;i<8;i++) rows.push({attrs:{}, h:30, hasAttribute(k){return k in this.attrs;}, setAttribute(k,v){this.attrs[k]=v;}, parentNode:body, getBoundingClientRect(){return {top:this.y,bottom:this.y+this.h};}});
    function layout(){ let y=20; rows.forEach((r,i)=>{ const need = r.attrs['data-pb-rephead'] && rows[i+1] ? r.h+rows[i+1].h : r.h; if(Math.floor(y/100)!==Math.floor((y+need-0.01)/100)) y=Math.ceil(y/100)*100; r.y=y; y+=r.h; }); }   // like the real spacer: the copy sits with the row after it
    layout(); const tb={tHead:{rows:[head]}, tBodies:[body]}; const root={getBoundingClientRect(){return{top:0};}, querySelectorAll(){return [tb];}}; return {root, rows};
  }
  const {root, rows}=mk(); let k=0; while(_pdfRepeatHeads(root,100) && k<20) k++;
  const pages=new Set(rows.map(r=>Math.floor(r.y/100)));
  t('every page after the first starts with the titles', ()=>{ for(const p of pages){ if(p===0) continue; const first=rows.find(r=>Math.floor(r.y/100)===p); assert.ok(first.attrs['data-pb-rephead'], 'page '+p); } });
  t('one copy per page, no more', ()=>assert.strictEqual(rows.filter(r=>r.attrs['data-pb-rephead']).length, pages.size-1));
  t('stops (no endless copies)', ()=>assert.ok(k<20));
})();
console.log(n+' passed');
