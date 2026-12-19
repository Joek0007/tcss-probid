// r557/r559: PDF tables repeat their column titles at the top of each new page; spacers are re-worked from clean each round.
const fs=require('fs'), assert=require('assert');
const Q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8'), R=fs.readFileSync(__dirname+'/../js/recurring.js','utf8'), L=fs.readFileSync(__dirname+'/../js/leads.js','utf8');
let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
t('helper exists, takes the paging options', ()=>assert.ok(/function _pdfRepeatHeads\(root, pageH, opts\)/.test(Q)));
t('copy is marked so it is never pushed and is recognised', ()=>assert.ok(/cp\.setAttribute\('data-pb-spacer', '1'\); cp\.setAttribute\('data-pb-rephead', '1'\)/.test(Q)));
t('each round starts clean (all spacers + copies removed)', ()=>assert.ok(/querySelectorAll\('\[data-pb-spacer\]'\)\)\.forEach\(function\(n\)\{ if \(n\.parentNode\) n\.parentNode\.removeChild\(n\); \}\)/.test(Q)));
t('builder calls it once with the options', ()=>assert.ok(/if \(opts\.repeatHeads\) _pdfRepeatHeads\(el, pageDom, opts\);/.test(Q)));
t('a copy moves with the row after it', ()=>assert.ok(/el\.previousElementSibling\.hasAttribute\('data-pb-rephead'\)\) \? el\.previousElementSibling : null/.test(Q) && /el\.parentNode\.insertBefore\(sp, _cp \|\| el\)/.test(Q)));
t('invoice PDF opts in', ()=>assert.ok(/blocks:_PB_INV_BLOCKS, heads:'', skipInside:'', repeatHeads:true, invoiceFooter:true/.test(Q)));
t('proposal PDF opts in', ()=>assert.ok(/_pdfFromDiv\(div, \{ repeatHeads:true, footer:/.test(Q)));
t('managed-services invoice + lead sheet opt in', ()=>assert.ok(/repeatHeads:true/.test(R) && /repeatHeads:true/.test(L)));
// logic: fake DOM laid out by the real _pdfPaginate + _pdfRepeatHeads (rows 30 px, header 20 px, page 100 px)
(function(){
  global._PB_BLOCKS='tr'; global._PB_HEADS=''; global._PB_SECTION_MAX=0.4;
  eval(Q.slice(Q.indexOf('function _pdfPaginate('), Q.indexOf('// r520: true when a canvas has something drawn')).replace(/^function (\w+)/gm,'global.$1 = function'));
  function mk(nRows){
    const body={rows:[]}; const all=body.rows;
    const node=(kind,h)=>({kind,h,attrs:{},tagName:'TR',parentNode:body,parentElement:null,classList:{contains:()=>false},
      hasAttribute(k){return k in this.attrs;},setAttribute(k,v){this.attrs[k]=v;},matches:()=>false,contains:()=>false,
      get previousElementSibling(){const i=all.indexOf(this);return i>0?all[i-1]:null;},
      closest(){return table;}, getBoundingClientRect(){return {top:this.y,bottom:this.y+this.h};},
      set innerHTML(v){const m=/height:(\d+)px/.exec(v); this.h=m?+m[1]:0;}});
    body.insertBefore=(n,ref)=>{all.splice(all.indexOf(ref),0,n); layout();};
    body.removeChild=(n)=>{all.splice(all.indexOf(n),1); layout();};
    const head=node('head',20); head.y=0; head.cloneNode=()=>{const c=node('copy',20);return c;};
    for(let i=0;i<nRows;i++){const r=node('row',30); r.id=i; all.push(r);}
    function layout(){ let y=20; all.forEach(r=>{ r.parentNode=body; r.y=y; y+=r.h; }); }
    global.document={createElement:()=>node('spacer',0)};
    const table={tHead:{rows:[head]},tBodies:[body]};
    const root={getBoundingClientRect(){return{top:0};}, querySelectorAll(sel){ if(sel==='table') return [table]; if(sel==='[data-pb-spacer]') return all.filter(r=>r.hasAttribute('data-pb-spacer')); return all; }};
    layout(); return {root, all};
  }
  const {root, all}=mk(10);
  _pdfPaginate(root,100,{}); _pdfRepeatHeads(root,100,{});
  const real=all.filter(r=>!r.hasAttribute('data-pb-spacer'));
  const pages=[...new Set(real.map(r=>Math.floor(r.y/100)))];
  t('every row whole on one page', ()=>real.forEach(r=>assert.strictEqual(Math.floor(r.y/100), Math.floor((r.y+r.h-0.01)/100), 'row '+r.id)));
  t('each page after the first opens with the titles at its very top', ()=>pages.filter(p=>p>0).forEach(p=>{ const top=all.filter(r=>r.h>0 && r.kind!=='spacer' && Math.floor(r.y/100)===p).sort((a,b)=>a.y-b.y)[0]; assert.strictEqual(top.kind,'copy','page '+p); assert.ok(top.y-p*100<=1.5,'no blank strip on page '+p); }));
  t('one copy per page, no more', ()=>assert.strictEqual(all.filter(r=>r.kind==='copy').length, pages.length-1));
  t('no gap inside a page (rows follow each other)', ()=>{ const vis=all.filter(r=>r.h>0 && r.kind!=='spacer').sort((a,b)=>a.y-b.y); for(let i=1;i<vis.length;i++){ if(Math.floor(vis[i].y/100)===Math.floor(vis[i-1].y/100)) assert.strictEqual(vis[i].y, vis[i-1].y+vis[i-1].h); } });
})();
console.log(n+' passed');
