// r574: first pin makes the customer's saved site; Escape→Leave closes; checkbox look + wording
const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;};
const S=fs.readFileSync(__dirname+'/../js/sites.js','utf8'), W=fs.readFileSync(__dirname+'/../js/workorders.js','utf8'), U=fs.readFileSync(__dirname+'/../js/unsaved.js','utf8');
function grab(src,name,pre){ const i=src.indexOf((pre||'function ')+name+'('); let d=0,j=src.indexOf('{',i); for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'){d--; if(!d)break;} } return src.slice(i,j+1); }
global.DB={ customerSites:[], workOrders:[] }; let saved=null;
global.sitesSave=async s=>{ saved=s; return Object.assign({id:'new1',_linkedWOs:3},s); }; global.hasPermission=()=>true;
eval(grab(S,'_geoAddrOf')+grab(S,'_geoStreetKey')+grab(S,'geoSameAddr')+grab(S,'siteForWO')+grab(S,'woAutoSiteFromPin','async function '));
(async()=>{
  const wo={id:'w1',customerId:'C1',siteAddr:'1000 Fazio Dr',siteCity:'Pinehurst',siteState:'nc',siteZip:'28374',siteLat:35.182066,siteLng:-79.438505,siteGeoSource:'manual',siteRadiusFt:''};
  const r=await woAutoSiteFromPin(wo);
  t('first pin makes the site with the pin, upper-case state, name = street, city', ()=>{ assert.strictEqual(r.id,'new1'); assert.deepStrictEqual([saved.name,saved.state,saved.lat,saved.lng,saved.geoSource,saved.radiusFt],['1000 Fazio Dr, Pinehurst','NC',35.182066,-79.438505,'manual',null]); });
  saved=null; DB.customerSites=[{id:'s1',customerId:'C1',street:'1000 Fazio Drive',city:'Pinehurst',zip:'28374',active:true}];
  t('no second site when one exists at that address', async()=>{});
  assert.strictEqual(await woAutoSiteFromPin(wo), null); assert.strictEqual(saved, null);
  assert.strictEqual(await woAutoSiteFromPin(Object.assign({},wo,{siteLat:null})), null);
  assert.strictEqual(await woAutoSiteFromPin(Object.assign({},wo,{siteId:'x'})), null);
  t('no pin / already linked → nothing', ()=>{});
  t('runs after a WO save that has a pin and no site', ()=>assert.ok(/woAutoSiteFromPin\(Object\.assign\(\{\}, data, \{ id:id \}\)\)/.test(W) && /Saved as a job site for this customer/.test(W)));
  t('Escape → Leave closes the editor', ()=>assert.ok(/else if \(v === 'leave'\) \{[\s\S]{0,400}d\.click\(\)/.test(U)));
  t('checkbox sized inline, wording says GPS', ()=>assert.ok(/id="'\+px\+'-gfoff"[^\n]*width:16px;height:16px/.test(S) && /Don\\'t check GPS location at this site/.test(S)));
  console.log(n+' passed');
})().catch(e=>{ console.error(e); process.exit(1); });
