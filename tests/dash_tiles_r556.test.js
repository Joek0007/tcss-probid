// r556: dashboard tiles — Clocked In counts the same people on both sides; Urgent badge reads priority.
const fs=require('fs'), assert=require('assert');
const src=fs.readFileSync(__dirname+'/../js/reports.js','utf8');
function grab(name){ const i=src.indexOf('function '+name+'('); let d=0,j=src.indexOf('{',i); for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'){d--; if(!d)break;} } return src.slice(i,j+1); }
let pass=0; const t=(n,f)=>{ f(); pass++; console.log('ok -',n); };
global.getTodayISO=()=> '2026-12-19';
let status={};
global._dashClockStatus=(m)=>status[m.name]||'out';
eval(grab('_dashClockedInParts')); eval(grab('_dashClockedInCount'));
global.DB={workDays:[], team:[{name:'A',role:'helper_tech'},{name:'B',role:'lead_tech'},{name:'O',role:'back_office'},{name:'M',role:'manager'},{name:'X',role:'helper_tech',active:false}]};
t('nobody on → 0 / techs', ()=>assert.strictEqual(_dashClockedInCount(),'0 / 2'));
t('one tech on', ()=>{ status={A:'in'}; assert.strictEqual(_dashClockedInCount(),'1 / 2'); });
t('office person on: tile stays techs, office counted apart (r560)', ()=>{ status={A:'in',O:'in'}; assert.strictEqual(_dashClockedInCount(),'1 / 2'); assert.strictEqual(_dashClockedInParts().onOther,1); });
t('never more on than total', ()=>{ status={A:'in',B:'lunch',O:'in',M:'onsite'}; const [a,b]=_dashClockedInCount().split(' / ').map(Number); assert.ok(a<=b); assert.strictEqual(a,2); assert.strictEqual(_dashClockedInParts().onOther,2); });
t('inactive member ignored', ()=>{ status={X:'in'}; assert.strictEqual(_dashClockedInCount(),'0 / 2'); });
t('urgent badge reads priority among open WOs', ()=>{ assert.ok(/openWOs\.filter\(function\(w\)\{ return String\(w\.priority\|\|''\)\.toLowerCase\(\)==='urgent'/.test(src)); });
t('old status=="urgent" test gone', ()=>assert.ok(!/w\.status==='urgent'/.test(src)));
t('urgent counted after openWOs is defined', ()=>assert.ok(src.indexOf('var openWOs')<src.indexOf("toLowerCase()==='urgent'")));
console.log(pass+' passed');
