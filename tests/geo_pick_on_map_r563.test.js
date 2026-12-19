// r563: the office sets a job's spot from inside ProBid — Pick on map, or paste coordinates / a Google Maps link.
const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
const S=fs.readFileSync(__dirname+'/../js/sites.js','utf8');
function grab(name){ const i=S.indexOf('function '+name+'('); let d=0,j=S.indexOf('{',i); for(;j<S.length;j++){ if(S[j]==='{')d++; else if(S[j]==='}'){d--; if(!d)break;} } return S.slice(i,j+1); }
eval(grab('_geoParseCoords'));
t('plain "lat, lng"', ()=>assert.deepStrictEqual(_geoParseCoords('35.7891, -78.7812'), {lat:35.7891,lng:-78.7812}));
t('Google Maps link with @lat,lng', ()=>assert.deepStrictEqual(_geoParseCoords('https://www.google.com/maps/place/X/@35.789123,-78.781234,17z'), {lat:35.789123,lng:-78.781234}));
t('?q=lat,lng link', ()=>assert.deepStrictEqual(_geoParseCoords('https://www.google.com/maps?q=35.5,-79.25'), {lat:35.5,lng:-79.25}));
t('ordinary number is not coordinates', ()=>assert.strictEqual(_geoParseCoords('35'), null));
t('out-of-range rejected', ()=>assert.strictEqual(_geoParseCoords('135.123, -78.123'), null));
t('Latitude box takes a paste', ()=>assert.ok(/onpaste="return geoPasteCoords\(event,/.test(S)));
t('r567: in-app map picker removed (blurry); not-found messages point to Google Maps', ()=>assert.ok(!/geoPickOnMap|Leaflet|USGSImagery/.test(S) && /use "🌎 Find in Google Maps"/.test(S) && !/use "🗺 Pick on map"/.test(S)));
console.log(n+' passed');
