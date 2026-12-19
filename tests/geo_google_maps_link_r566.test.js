const assert=require('assert'),fs=require('fs');const S=fs.readFileSync(__dirname+'/../js/sites.js','utf8');let n=0;const t=(m,f)=>{f();n++;};
t('button in the location box',()=>assert.ok(/geoOpenGoogleMaps\(\\''\+px\+'\\'\)">🌎 Find in Google Maps/.test(S)));
t('plain Google link, no key',()=>assert.ok(S.includes("'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q)")&&!/maps\/api\/js|key=/.test(S.slice(S.indexOf('function geoOpenGoogleMaps'),S.indexOf('var _geoLeafletP')))));
t('uses point first, else address',()=>assert.ok(/q = lat\+','\+lng;\s*else \{ var a=_geoAddrFromForm\(px\)/.test(S)));
t('Google copy format pastes into both boxes',()=>{ eval(S.slice(S.indexOf('function _geoParseCoords'),S.indexOf('function geoPasteCoords'))); const c=_geoParseCoords('35.183412, -79.402187'); assert.deepStrictEqual(c,{lat:35.183412,lng:-79.402187}); });
t('r567: steps pop up first; Google opens only from "Open Google Maps"', ()=>{ const g=S.slice(S.indexOf('function geoOpenGoogleMaps'),S.indexOf('try { window.geoOpenGoogleMaps')); assert.ok(/id="geo-gmaps-go">Open Google Maps/.test(g) && /not on the pin/.test(g) && /geo-gmaps-go'\)\.onclick=function\(\)\{[\s\S]*window\.open\(/.test(g) && g.indexOf('window.open(') > g.indexOf("geo-gmaps-go').onclick")); });
t('r567: after Save the box shows the saved status', ()=>{ const W=fs.readFileSync(__dirname+'/../js/workorders.js','utf8'); assert.ok(/getElementById\('wo-geo-geo-msg'\)[\s\S]{0,120}geoLocStatusText\(\{ lat:data\.siteLat/.test(W)); });
console.log(n+' passed');
// r568: auto-fill from what was copied
{ const g=S.slice(S.indexOf('var _geoClip = null;'),S.indexOf('try { window.geoOpenGoogleMaps'));
  assert.ok(/_geoClipWatch\(px, q\);/.test(S), 'watch starts only from Open Google Maps');
  assert.ok(/10\*60\*1000/.test(g) && /readText\(\)/.test(g) && /_geoParseCoords\(txt/.test(g) && /o\.lat === c\.lat && o\.lng === c\.lng\) return/.test(g) && /geoLocTouched\(w\.px\)/.test(g) && /_geoClipStop\(\);\n\}/.test(g), 'reads, checks, fills, stops');
  // simulate
  const env={ els:{}, now:1000, clip:'', listeners:{} };
  const doc={ visibilityState:'visible', getElementById:id=>env.els[id]||null, addEventListener:(k,f)=>{env.listeners['d'+k]=f;}, removeEventListener:(k)=>{delete env.listeners['d'+k];} };
  const win={ addEventListener:(k,f)=>{env.listeners['w'+k]=f;}, removeEventListener:(k)=>{delete env.listeners['w'+k];} };
  const nav={ clipboard:{ readText: async()=>env.clip } };
  const touched=[]; 
  const code=S.slice(S.indexOf('function _geoParseCoords'),S.indexOf('function geoPasteCoords'))+g;
  const f=new Function('document','window','navigator','geoLocTouched','showToast','Date', code+'; return {_geoClipWatch,_geoClipTry,get w(){return _geoClip;}};');
  const D={ now:()=>env.now };
  const api=f(doc,win,nav,(px)=>touched.push(px),()=>{},D);
  env.els['x-lat']={value:'35.1'}; env.els['x-lng']={value:'-79.1'}; env.els['x-geo-msg']={textContent:''};
  api._geoClipWatch('x','35.1,-79.1');
  (async()=>{
    env.clip='hello'; await api._geoClipTry(); assert.strictEqual(env.els['x-lat'].value,'35.1','non-coords ignored');
    env.clip='35.1, -79.1'; await api._geoClipTry(); assert.strictEqual(env.els['x-lat'].value,'35.1','old spot ignored');
    env.clip='35.183412, -79.402187'; await api._geoClipTry();
    assert.strictEqual(env.els['x-lat'].value,35.183412); assert.strictEqual(env.els['x-lng'].value,-79.402187); assert.deepStrictEqual(touched,['x']); assert.strictEqual(api.w,null,'stops after filling');
    api._geoClipWatch('x',''); env.now += 11*60*1000; env.clip='35.2, -79.2'; await api._geoClipTry(); assert.strictEqual(env.els['x-lat'].value,35.183412,'expires after 10 min');
    console.log('r568 auto-fill: 6 checks passed');
  })().catch(e=>{ console.error(e); process.exit(1); });
}
