const assert=require('assert'),fs=require('fs');const S=fs.readFileSync(__dirname+'/../js/sites.js','utf8');let n=0;const t=(m,f)=>{f();n++;};
t('button in the location box',()=>assert.ok(/geoOpenGoogleMaps\(\\''\+px\+'\\'\)">🌎 Find in Google Maps/.test(S)));
t('plain Google link, no key',()=>assert.ok(S.includes("'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(q)")&&!/maps\/api\/js|key=/.test(S.slice(S.indexOf('function geoOpenGoogleMaps'),S.indexOf('var _geoLeafletP')))));
t('uses point first, else address',()=>assert.ok(/q = lat\+','\+lng;\s*else \{ var a=_geoAddrFromForm\(px\)/.test(S)));
t('Google copy format pastes into both boxes',()=>{ eval(S.slice(S.indexOf('function _geoParseCoords'),S.indexOf('function geoPasteCoords'))); const c=_geoParseCoords('35.183412, -79.402187'); assert.deepStrictEqual(c,{lat:35.183412,lng:-79.402187}); });
console.log(n+' passed');
