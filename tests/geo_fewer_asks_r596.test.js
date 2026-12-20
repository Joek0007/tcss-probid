// r596: the phone's "okay to use your location?" question — fewer asks + a once-a-day "set it to Allow" guide
const assert=require('assert'),fs=require('fs'),vm=require('vm');
const G=fs.readFileSync(__dirname+'/../js/geoperm.js','utf8'), F=fs.readFileSync(__dirname+'/../js/field.js','utf8'),
      W=fs.readFileSync(__dirname+'/../js/worktracking.js','utf8'), H=fs.readFileSync(__dirname+'/../index.html','utf8');
let n=0; const ok=(c,m)=>{assert.ok(c,m); n++;};
// background checks are gated
ok(/function _runLocationCheck\(\) \{\s*if \(!navigator\.geolocation\) return;\s*if \(typeof geoMayAskQuietly==='function' && !geoMayAskQuietly\(\)\) return;/.test(F), 'driving/on-site check skipped when the phone would ask');
ok(/geoMayAskQuietly\(\)\) return;[^\n]*\n\s*navigator\.geolocation\.getCurrentPosition\(function\(pos\)\{\s*var lat=pos\.coords\.latitude, lng=pos\.coords\.longitude;\s*var dist = geoDistanceFt\(lat,lng,baseAnchor/.test(W), 'morning office check skipped when the phone would ask');
ok(/if \(typeof geoMayAskQuietly!=='function' \|\| geoMayAskQuietly\(\)\) _geoWarm\(\);/.test(F) && !/\n  getGPS\(function\(\)\{\}\);/.test(F), 'opening the Time Clock no longer asks on "Ask"');
// punches reuse a recent reading and trigger the guide
ok(/var GEO_REUSE_MS = 60000;/.test(F) && /_geoLastFix=\{lat:lat,lng:lng,acc:acc,t:Date\.now\(\)\}/.test(F), 'a punch reuses ProBid\'s own reading for 60 s');
ok(/geoPermAfterPunch\(true\)/.test(F) && /geoPermAfterPunch\(false\)/.test(F), 'guide checked after every punch request');
ok(/<script src="js\/geoperm\.js\?v=r[0-9]+"><\/script>\n<script src="js\/field\.js/.test(H), 'geoperm.js loads before field.js');
ok(/id="gps-badge"[^>]*onclick="if\(typeof geoPermOpenFromBadge/.test(H), 'GPS badge opens the guide');
// logic in a sandbox
function sandbox(state, stored){
  const store=Object.assign({},stored||{}); const shown=[];
  const c={ navigator:{ userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari', maxTouchPoints:5,
              permissions:{ query:()=>Promise.resolve({state:state}) } },
            localStorage:{ getItem:k=>store[k]===undefined?null:store[k], setItem:(k,v)=>{store[k]=String(v);} },
            location:{host:'joek0007.github.io'}, document:{ getElementById:()=>null, body:{ insertAdjacentHTML:(w,h)=>shown.push(h) } },
            Promise, Date };
  vm.createContext(c); vm.runInContext(G, c); return {c, shown, store};
}
(async()=>{
  let s=sandbox('prompt'); await new Promise(r=>setTimeout(r,5));
  ok(s.c.geoMayAskQuietly()===false, '"Ask" → no background checks');
  s.c.geoPermAfterPunch(true); await new Promise(r=>setTimeout(r,5));
  ok(s.shown.length===1 && /Stop the location question/.test(s.shown[0]) && /Apps → Safari/.test(s.shown[0]), 'on "Ask" the iPhone guide shows after a punch');
  s.c.geoPermAfterPunch(true); await new Promise(r=>setTimeout(r,5));
  ok(s.shown.length===1, 'only once a day');
  let g=sandbox('granted'); await new Promise(r=>setTimeout(r,5));
  ok(g.c.geoMayAskQuietly()===true, '"Allow" → background checks run as before');
  g.c.geoPermAfterPunch(true); await new Promise(r=>setTimeout(r,5));
  ok(g.shown.length===0, '"Allow" → no guide');
  let d=sandbox('denied'); d.c.geoPermAfterPunch(false); await new Promise(r=>setTimeout(r,5));
  ok(d.shown.length===1 && /Turn on location for ProBid/.test(d.shown[0]), 'blocked → "turn on location" guide');
  let off=sandbox('prompt',{pb_geo_help_off:'1'}); off.c.geoPermAfterPunch(true); await new Promise(r=>setTimeout(r,5));
  ok(off.shown.length===0, '"Don\'t show again" is kept');
  let u=sandbox('prompt'); u.c.navigator.permissions=undefined; u.c._geoPerm.state='unknown';
  ok(u.c.geoMayAskQuietly()===true, 'browser can\'t tell → behaves as before');
  ok(/function geoPermBadge\(\)/.test(G) && /Location blocked — tap for help/.test(G) && /else if \(typeof geoPermBadge==='function'\) geoPermBadge\(\);/.test(F), 'r597: badge says blocked / asks instead of a stuck GPS...');
  console.log('r596 geo fewer asks: '+n+' passed');
})().catch(e=>{console.error(e);process.exit(1);});
