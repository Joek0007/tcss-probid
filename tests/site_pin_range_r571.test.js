// r571: the pin and on-site range live on the customer's saved site
const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
const S=fs.readFileSync(__dirname+'/../js/sites.js','utf8'), W=fs.readFileSync(__dirname+'/../js/workorders.js','utf8'), F=fs.readFileSync(__dirname+'/../js/field.js','utf8');
function grab(src,name,pre){ const i=src.indexOf((pre||'function ')+name+'('); let d=0,j=src.indexOf('{',i); for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'){d--; if(!d)break;} } return src.slice(i,j+1); }
global.DB={ customerSites:[], workOrders:[] }; global.siteById=id=>DB.customerSites.find(s=>s.id===id)||null;
eval(grab(S,'_geoAddrOf')+grab(S,'_geoStreetKey')+grab(S,'geoSameAddr')+grab(S,'siteForWO')+grab(S,'woPinnedSite'));
DB.customerSites=[{id:'s1',customerId:'C1',name:'Clubhouse',street:'1000 Fazio Drive',city:'Pinehurst',zip:'28374',lat:35.18,lng:-79.43,radiusFt:1500,active:true}];
t('WO at the site address finds the site (Dr = Drive)', ()=>assert.strictEqual(siteForWO({customerId:'C1',siteAddr:'1000 Fazio Dr',siteCity:'Pinehurst',siteZip:'28374'}).id,'s1'));
t('another customer does not', ()=>assert.strictEqual(siteForWO({customerId:'C2',siteAddr:'1000 Fazio Dr',siteZip:'28374'}),null));
t('pinned site seen only when linked and pinned', ()=>{ assert.strictEqual(woPinnedSite({siteId:'s1'}).id,'s1'); assert.strictEqual(woPinnedSite({}),null); DB.customerSites[0].lat=null; assert.strictEqual(woPinnedSite({siteId:'s1'}),null); DB.customerSites[0].lat=35.18; });
t('phone check: linked site wins over the WO point, with the site range', ()=>{ global.geoCfg=()=>({radiusFt:500}); global._geoNum=v=>(v==null||v==='')?null:Number(v);
  eval(grab(F,'jobSiteAnchor')); const a=jobSiteAnchor({siteId:'s1',siteLat:35.1,siteLng:-79.1,siteRadiusFt:500}); assert.deepStrictEqual([a.source,a.radiusFt,a.lat],['site',1500,35.18]);
  const b=jobSiteAnchor({siteLat:35.1,siteLng:-79.1}); assert.deepStrictEqual([b.source,b.radiusFt],['wo',500]); });
t('linked + pinned WO needs no lookup', ()=>assert.ok(/if \(kind==='wo' && typeof woPinnedSite==='function' && woPinnedSite\(o\)\) return false;/.test(S)));
t('WO save links the site at the same address when none was picked', ()=>assert.ok(/siteId:\s+gv\('wo-site-id'\) \|\| \(function\(\)\{[^\n]*siteForWO\(/.test(W)));
t('saving a site links open unlinked WOs at that address (site_id only, only where empty)', ()=>{ const g=grab(S,'siteLinkMatchingWOs','async function '); assert.ok(/update\(\{ site_id: site\.id \}\)/.test(g) && /\.is\('site_id', null\)/.test(g) && /\.open/.test(g) && /hasPermission\('wo\.edit'\)/.test(g)); assert.ok(/saved\._linkedWOs = await siteLinkMatchingWOs\(saved\)/.test(S)); });
t('WO box for a linked pinned site is the read-only site view with "change on the site"', ()=>{ assert.ok(/woPinnedSite\(wo\)[\s\S]{0,120}geoSiteLinkedHTML\(_ps, canEdit\)/.test(W)); const h=grab(S,'geoSiteLinkedHTML'); assert.ok(/Change pin or range on the site/.test(h) && /on-site range/.test(h)); });
t('Save as a site carries the box', ()=>assert.ok(/geoLocRead\('wo-geo'\)[\s\S]{0,160}openSiteEditor\(null, cid, Object\.assign\(/.test(S)));
t('label says On-site range + big-property hint', ()=>assert.ok(/On-site range \(ft\)/.test(S) && /Big property\? Raise the range/.test(S)));
const sqlP=__dirname+'/../../out/r571-site-pin-and-range-PROD.sql';
if (fs.existsSync(sqlP)) t('prod file: site first, then WO', ()=>{ const q=fs.readFileSync(sqlP,'utf8'); assert.ok(/^-- RUN ON: PROD only/.test(q) && q.indexOf("p_src := 'site'") < q.indexOf("p_src := 'wo'")); });
console.log(n+' passed');
{ const S2=fs.readFileSync(__dirname+'/../js/sites.js','utf8'); assert.ok(/if \(!pinned && says\) m\.innerHTML = geoLocStatusText\(\{\}\);/.test(S2), 'tag follows the boxes'); console.log('r571 tag follows boxes: ok'); }
