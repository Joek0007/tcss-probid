// r474 (2026-12-12): on a phone the quote preview shows the PAGE shrunk to fit (no squeezed column, no sideways
// scroll), tap toggles actual size; desktop unchanged; the ‹ › record arrows never float over the preview.
const fs=require('fs'), path=require('path'), vm=require('vm');
let pass=0,fail=0; const ok=(n,x)=>{ if(x){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
const R=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
console.log('── r474 ──');
const Q=R('js/quotes.js'), H=R('index.html');
function grab(src, head){ const i=src.indexOf(head); if(i<0) return ''; let d=0,j=src.indexOf('{',i); for(let k=j;k<src.length;k++){ if(src[k]==='{')d++; else if(src[k]==='}'){ d--; if(!d) return src.slice(i,k+1);} } return ''; }
const fFit=grab(Q,'function _previewFit(');
ok('fit function present', !!fFit);
function run(avail){
  const pw={style:{}}, hint={style:{},textContent:''};
  const pc={clientWidth:avail, style:{}, title:'', onclick:null, querySelector:()=>pw, parentNode:{insertBefore:(h)=>{created=h;}}};
  let created=null;
  const doc={getElementById:id=> id==='preview-content'?pc : id==='preview-fit-hint'?(created||null):null, createElement:()=>hint};
  const ctx={document:doc, _PREVIEW_PAGE_W:816, _previewActual:false, String, Math}; vm.createContext(ctx); vm.runInContext(fFit, ctx); ctx._previewFit();
  return {ctx,pw,pc,hint:()=>created};
}
let r=run(320); ok('phone: page laid out at page width', r.pw.style.width==='816px');
ok('phone: shrunk to fit (zoom = 320/816)', Math.abs(parseFloat(r.pw.style.zoom)-0.392)<0.002);
ok('phone: no sideways scroll when fitted', r.pc.style.overflowX==='hidden');
ok('phone: hint shown', r.hint() && /tap the page to zoom in/.test(r.hint().textContent));
r.pc.onclick({target:{closest:()=>null}}); ok('tap → actual size, scrolls sideways', r.pw.style.zoom==='' && r.pc.style.overflowX==='auto');
r.pc.onclick({target:{closest:()=>null}}); ok('tap again → fitted', parseFloat(r.pw.style.zoom)>0);
r=run(1041); ok('desktop: unchanged (no width / zoom)', r.pw.style.width==='' && r.pw.style.zoom==='' && !r.hint());
r=run(0); ok('window not open yet: nothing changed', r.pw.style.width===undefined && r.pw.style.zoom===undefined);
ok('fit re-runs after the window opens', /_previewFit\(\); setTimeout\(_previewFit, 60\);/.test(Q));
ok('arrows hidden over the preview', /body:has\(#modal-preview\.open\) #doc-nav-arrows\{display:none!important\}/.test(H));
ok('versions bumped', /SHELL_VERSION = 'r[4-9][0-9][0-9]'/.test(R('sw.js')) && /APP_BUILD = 'v9 · r[4-9][0-9][0-9]'/.test(H) && /js\/quotes\.js\?v=r[4-9][0-9][0-9]/.test(H));
console.log('\n'+pass+' passed, '+fail+' failed'); if (fail) process.exit(1);
