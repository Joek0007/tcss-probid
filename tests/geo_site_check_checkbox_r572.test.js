// r572: company setting in charge; a site only opts out with one checkbox (the 3-way choice shows only under Block)
const fs=require('fs'), assert=require('assert'); let n=0; const t=(m,f)=>{f();n++;};
const S=fs.readFileSync(__dirname+'/../js/sites.js','utf8');
function grab(name){ const i=S.indexOf('function '+name+'('); let d=0,j=S.indexOf('{',i); for(;j<S.length;j++){ if(S[j]==='{')d++; else if(S[j]==='}'){d--; if(!d)break;} } return S.slice(i,j+1); }
global.document={getElementById:()=>null};
eval(grab('geoBoxStyle')+grab('geoLocStatusText')+grab('geoLocBlockHTML'));
global.geoCfg=()=>({mode:'flag',radiusFt:500});
let h=geoLocBlockHTML('se',{geofence:'required'});
t('Flag: checkbox, no 3-way select', ()=>assert.ok(/id="se-gfoff"/.test(h) && /type="hidden" id="se-gf" value="required"/.test(h) && !/<select id="se-gf"/.test(h) && /Don't check GPS location at this site/.test(h)));
h=geoLocBlockHTML('se',{geofence:'off'});
t('an off site shows the box ticked', ()=>assert.ok(/id="se-gfoff" checked/.test(h) && /value="off"/.test(h)));
t('ticking sets off, unticking back to company setting', ()=>assert.ok(/h\.value=this\.checked\?\\?'off\\?':\\?'required\\?'/.test(S)));
global.geoCfg=()=>({mode:'block',radiusFt:500});
h=geoLocBlockHTML('se',{geofence:'optional'});
t('Block: the 3-way choice shows', ()=>assert.ok(/<select id="se-gf"/.test(h) && /value="optional" selected/.test(h) && !/se-gfoff/.test(h)));
console.log(n+' passed');
{ assert.ok(/function geoLocTouched\(px\)\{[^\n]*_geoMarkUnsaved\(px\); \}/.test(S) && (S.match(/geoSource:'address', geoAt:new Date\(\)\.toISOString\(\) \}\); _geoMarkUnsaved\(px\);/g)||[]).length===1 && /geoSource:'pin'[^\n]*_geoMarkUnsaved\(px\);/.test(S), 'spot filled without typing marks the WO unsaved');
  let d=false; global._woDirty=false; eval(grab('_geoMarkUnsaved')); _geoMarkUnsaved('se'); assert.strictEqual(_woDirty,false); _geoMarkUnsaved('wo-geo'); assert.strictEqual(_woDirty,true);
  console.log('r572 unsaved mark: ok'); }
