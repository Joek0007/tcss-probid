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
t('Pick on map button in the box, office first', ()=>assert.ok(S.indexOf('geoPickOnMap(')>0 && S.indexOf('🗺 Pick on map')<S.indexOf('Standing at the site right now?')));
t('Latitude box takes a paste', ()=>assert.ok(/onpaste="return geoPasteCoords\(event,/.test(S)));
t('map search is one request per press (no typing-as-you-go)', ()=>assert.ok(/getElementById\('geo-map-find'\)\.onclick = find/.test(S) && !/geo-map-q'\)\.oninput/.test(S)));
t('stored as a hand-set point (allowed by the database check)', ()=>assert.ok(/geoLocTouched\(px\)/.test(grab('geoPickOnMap')) && /src'\); if \(src\) src\.value='manual'/.test(S)));
t('nothing saved until Save', ()=>assert.ok(/save to keep it/.test(grab('geoPickOnMap'))));
t('not-found messages point to the map, not "I\'m at the site"', ()=>assert.ok(!/tap "🛰 I\\'m at the site"/.test(S) && /use "🗺 Pick on map"/.test(S)));
t('r565: Map / Satellite switch (USGS imagery, enlarged past zoom 16)', ()=>assert.ok(/USGSImageryOnly\/MapServer\/tile\/\{z\}\/\{y\}\/\{x\}/.test(S) && /maxNativeZoom: 16/.test(S) && /L\.control\.layers\(\{ 'Map': _osm, 'Satellite': _sat \}/.test(S)));
console.log(n+' passed');
