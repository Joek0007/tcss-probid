// r561: on an out-of-date build every editor's Save stops and says nothing was saved (it said "saved ✓" and the change was lost).
const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
const A=fs.readFileSync(__dirname+'/../js/auth.js','utf8');
const want={'workorders.js':['saveWorkOrder','saveFieldLogEntry'],'quotes.js':['saveQQ','saveInvoiceOnly','saveAndPrintInvoice','saveCustomer'],'crm.js':['saveContact'],'purchaseorders.js':['savePO','saveVendor'],'recurring.js':['saveRC'],'contracts.js':['saveContract'],'settingsave.js':['saveAllSettings'],'field.js':['saveManualTimeEntry']};
for (const f in want){ const s=fs.readFileSync(__dirname+'/../js/'+f,'utf8'); for (const nm of want[f]) t(nm+' stops first on an old build', ()=>assert.ok(new RegExp('function '+nm+'\\([^)]*\\)\\s*\\{if \\(typeof _staleSaveStop===\'function\' && _staleSaveStop\\(\\)\\) return;').test(s), nm)); }
// behaviour
let toasts=[]; global.showToast=(m,ty)=>toasts.push([m,ty]); global.window={_appWritesBlocked:false};
eval(A.slice(A.indexOf('function _staleSaveStop('), A.indexOf('function _writesBlocked(){')) + A.slice(A.indexOf('function _writesBlocked(){'), A.indexOf('function _writesBlocked(){')+200).split('\n').slice(0,4).join('\n'));
t('current build: no stop, no message', ()=>{ assert.strictEqual(_staleSaveStop(), false); assert.strictEqual(toasts.length,0); });
window._appWritesBlocked=true;
t('old build: stops with "Nothing was saved"', ()=>{ assert.strictEqual(_staleSaveStop(), true); assert.ok(/Nothing was saved/.test(toasts[0][0]) && toasts[0][1]==='error'); });
const W=fs.readFileSync(__dirname+'/../js/workorders.js','utf8');
t('r562: status dropdown stops and puts the box back', ()=>assert.ok(/if \(typeof _staleSaveStop==='function' && _staleSaveStop\(\)\) \{ var _sb0=document\.getElementById\('wo-status'\); if\(_sb0\) _sb0\.value=wo\.status; return; \}/.test(W)));
t('r562: any held-back change warns (throttled, not for bells/audit)', ()=>assert.ok(/table !== 'wt_notifications' && table !== 'probid_audit' && \(!window\.__staleWarnAt \|\| Date\.now\(\) - window\.__staleWarnAt > 15000\)/.test(A) && /It was not saved\./.test(A)));
console.log(n+' passed');
