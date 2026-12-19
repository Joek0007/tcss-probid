// r564: a Save keeps a point picked on the map / typed / taken at the site (r554 threw it away when the address didn't change).
const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
const W=fs.readFileSync(__dirname+'/../js/workorders.js','utf8');
const a=W.indexOf("  (function(){\n    if (typeof geoLocRead!=='function') return;"); const b=W.indexOf('})();', a)+5;
const block=W.slice(a,b);
function run(gl, boxSrc, existing, dataIn){
  const data=Object.assign({siteAddr:'33 Main St',siteCity:'Asheboro',siteZip:'27233'}, dataIn||{});
  const document={getElementById:(id)=> id==='wo-geo-src'?{value:boxSrc}:null};
  const geoLocRead=()=>gl; const _existingWO=existing;
  eval(block); return data;
}
const ex={siteAddr:'33 Main St',siteCity:'Asheboro',siteZip:'27233',siteLat:null,siteLng:null,siteGeoSource:null};
t('map/typed point kept when the address did not change (the bug)', ()=>{ const d=run({lat:35.79,lng:-79.81,radiusFt:null,geofence:'required',geoSource:'manual',geoAt:'x'},'manual',ex); assert.strictEqual(d.siteLat,35.79); assert.strictEqual(d.siteGeoSource,'manual'); });
t('phone point kept', ()=>{ const d=run({lat:35.7,lng:-79.8,geoSource:'pin',geofence:'required'},'pin',ex); assert.strictEqual(d.siteLat,35.7); });
t('untouched empty box keeps a point found meanwhile', ()=>{ const d=run({lat:null,lng:null,geoSource:null,geofence:'required'},'',Object.assign({},ex,{siteLat:35.1,siteLng:-79.1,siteGeoSource:'address'})); assert.strictEqual(d.siteLat,35.1); });
t('address changed + point from the old address → dropped', ()=>{ const d=run({lat:35.1,lng:-79.1,geoSource:'address',geofence:'required'},'address',Object.assign({},ex,{siteLat:35.1,siteLng:-79.1,siteGeoSource:'address'}),{siteAddr:'99 New Rd'}); assert.strictEqual(d.siteLat,null); });
t('box not on screen → keeps what it had', ()=>{ const d=run({},'',Object.assign({},ex,{siteLat:35.2,siteLng:-79.2,siteGeoSource:'manual'})); assert.strictEqual(d.siteLat,35.2); });
t('r565: own save updates the open window stamp (no false "changed on another device")', ()=>assert.ok(/_woCurrentId === wo\.id && typeof _woRecStamp === 'function'\) window\._woOpenedStamp = _woRecStamp\(wo\)/.test(W)));
console.log(n+' passed');
