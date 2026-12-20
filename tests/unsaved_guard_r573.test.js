// r573: one shared "unsaved changes" guard for every pop-up editor
const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;};
const U=fs.readFileSync(__dirname+'/../js/unsaved.js','utf8'), C=fs.readFileSync(__dirname+'/../js/core.js','utf8'), H=fs.readFileSync(__dirname+'/../index.html','utf8');
t('loaded on every page', ()=>assert.ok(/<script src="js\/unsaved\.js\?v=r\d+"><\/script>/.test(H)));
t('work order + quote keep their own guards', ()=>assert.ok(/'modal-work-order':1/.test(U) && /app-confirm-modal/.test(U)));
t('snapshot at first touch (focus / mouse / key), dirty = differs', ()=>assert.ok(/addEventListener\('focusin', touch, true\)/.test(U) && /snapshot\(ov\) !== s\.snap/.test(U)));
t('asks on ✕ / Cancel / Close, a real background close, Escape and page moves', ()=>assert.ok(/isDismiss\(btn, ov\)/.test(U) && /ov\.hasAttribute\('onclick'\)/.test(U) && /e\.key !== 'Escape'/.test(U) && /_unsavedGuardNav\(function\(\)\{ goPage\(id\); \}\)/.test(C)));
t('the app\'s own closes after another button are never stopped (6 s pass)', ()=>assert.ok(/PASS_MS = 6000/.test(U) && /s\.passUntil = Date\.now\(\) \+ PASS_MS; return;/.test(U)));
t('r592: Stay / Save and Close + a small "Close without saving" link', ()=>assert.ok(/data-u="stay">Stay</.test(U) && /data-u="leave"[^>]*>Close without saving/.test(U) && /data-u="save">Save and Close/.test(U)));
t('a success message while open retakes the snapshot', ()=>assert.ok(/type === 'success'[\s\S]{0,300}s\.snap = snapshot\(ov\)/.test(U)));
// isDismiss on fake buttons
const fn = U.slice(U.indexOf('function isDismiss'), U.indexOf('function saveButton'));
eval(fn);
const b=(text,cls,oc)=>({ textContent:text, classList:{ contains:c=>(cls||'').split(' ').includes(c) }, getAttribute:()=>oc||'' });
t('✕ and Cancel are dismiss; Save and Convert are not', ()=>{ assert.ok(isDismiss(b('✕','btn-icon',"closeModal('modal-customer')"))); assert.ok(isDismiss(b('Cancel','btn btn-ghost'))); assert.ok(!isDismiss(b('💾 Save site','btn btn-primary'))); assert.ok(!isDismiss(b('Convert to Quote','btn'))); });
console.log(n+' passed');
