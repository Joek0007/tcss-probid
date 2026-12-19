// r569: a new work order for the same customer at the same street takes the spot already set there
const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
const S=fs.readFileSync(__dirname+'/../js/sites.js','utf8');
function grab(name){ const i=S.indexOf('function '+name+'('); let d=0,j=S.indexOf('{',i); for(;j<S.length;j++){ if(S[j]==='{')d++; else if(S[j]==='}'){d--; if(!d)break;} } return S.slice(i,j+1); }
global.DB={ workOrders:[], customerSites:[] };
eval(grab('_geoAddrOf')+grab('_geoStreetKey')+grab('geoKnownSpot'));
const wo=(id,cid,addr,city,zip,lat,lng,src,at,num)=>({id,customerId:cid,siteAddr:addr,siteCity:city,siteState:'NC',siteZip:zip,siteLat:lat,siteLng:lng,siteGeoSource:src,siteGeoAt:at,woNumber:num});
DB.workOrders=[ wo('a','C1','1000 Fazio Dr','Pinehurst','28374',35.182066,-79.438505,'manual','2026-12-19T23:30:00Z','WO-904510'),
                wo('b','C1','1000 Fazio Dr','Pinehurst','28374',null,null,null,null,'WO-904511'),
                wo('c','C2','1000 Fazio Dr','Pinehurst','28374',35.1,-79.1,'address','2026-12-20T00:00:00Z','WO-1') ];
t('same customer + same street + zip → copied, keeps "set by hand"', ()=>{ const k=geoKnownSpot(DB.workOrders[1],'wo'); assert.deepStrictEqual([k.lat,k.lng,k.src,k.from],[35.182066,-79.438505,'manual','WO-904510']); });
t('"Drive" vs "Dr." and case match', ()=>{ const k=geoKnownSpot(wo('n','C1','1000 FAZIO DRIVE.','Pinehurst','28374'),'wo'); assert.strictEqual(k.from,'WO-904510'); });
t('another customer at the same address is NOT used', ()=>assert.strictEqual(geoKnownSpot(wo('x','C3','1000 Fazio Dr','Pinehurst','28374'),'wo'),null));
t('different street → nothing', ()=>assert.strictEqual(geoKnownSpot(wo('y','C1','1010 Fazio Dr','Pinehurst','28374'),'wo'),null));
t('different zip → nothing', ()=>assert.strictEqual(geoKnownSpot(wo('z','C1','1000 Fazio Dr','Pinehurst','28387'),'wo'),null));
t('no zip → same city is enough', ()=>assert.strictEqual(geoKnownSpot(wo('q','C1','1000 Fazio Dr','Pinehurst',''),'wo').from,'WO-904510'));
t('a saved site counts too, newest wins', ()=>{ DB.customerSites=[{id:'s1',customerId:'C1',name:'Clubhouse',street:'1000 Fazio Drive',city:'Pinehurst',zip:'28374',lat:35.2,lng:-79.4,geoSource:'manual',geoAt:'2026-12-21T00:00:00Z'}]; assert.strictEqual(geoKnownSpot(DB.workOrders[1],'wo').from,'saved site Clubhouse'); DB.customerSites=[]; });
t('the lookup checks the known spot before the address lookup, keeps its source', ()=>{ const g=grab('geoAutoLocate'); assert.ok(g.indexOf('geoKnownSpot(o, kind)') < g.indexOf('geocodeAddress(') && /site_geo_source:src/.test(g) && /geo_source:src/.test(g) && /\.is\('site_lat', null\)/.test(g)); });
t('the person saving hears where it came from', ()=>assert.ok(/location copied from '\+res\.from/.test(S)));
console.log(n+' passed');
