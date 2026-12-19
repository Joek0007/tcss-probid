const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;};
const S=fs.readFileSync(__dirname+'/../js/sites.js','utf8'), W=fs.readFileSync(__dirname+'/../js/workorders.js','utf8');
function grab(name){ const i=S.indexOf('function '+name+'('); let d=0,j=S.indexOf('{',i); for(;j<S.length;j++){ if(S[j]==='{')d++; else if(S[j]==='}'){d--; if(!d)break;} } return S.slice(i,j+1); }
eval(grab('geoLocStatusText'));
t('pinned → green badge + how + map link', ()=>{ const h=geoLocStatusText({lat:35.1,lng:-79.4,geoSource:'manual',geoAt:'2026-12-19T23:30:00Z'}); assert.ok(/📍 Job site pinned/.test(h) && /#e8f5e9/.test(h) && /set by hand/.test(h) && /check on a map/.test(h)); });
t('not pinned → amber badge', ()=>{ const h=geoLocStatusText({}); assert.ok(/⚠ Not pinned yet/.test(h) && /#fff8e1/.test(h)); });
t('tech line no doubled pin', ()=>assert.ok(!/📍 '\+geoLocStatusText/.test(W)));
console.log(n+' passed');
{ const a=fs.readFileSync(__dirname+'/../js/sites.js','utf8');
  assert.ok(/'\+geoBoxStyle\(_pinned\)\+'/.test(a) && /function geoLocTouched\(px\)\{[^\n]*geoBoxPaint\(px\); \}/.test(a) && /m\.innerHTML = geoLocStatusText\(v\); geoBoxPaint\(px\);/.test(a) && /geoBoxPaint\('wo-geo'\)/.test(W), 'outline green/amber painted on open, fill, typing/paste and save');
  eval(grab('geoBoxStyle')); assert.ok(/#43a047/.test(geoBoxStyle(true)) && /#ffb300/.test(geoBoxStyle(false)));
  console.log('r570 outline: 2 checks passed'); }
