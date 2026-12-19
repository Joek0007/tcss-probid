// r560: end-of-day reminder skips late/short shifts; "pick a job" bar after N min at base; Clocked In tile = techs + office line.
const fs=require('fs'), assert=require('assert');
const F=fs.readFileSync(__dirname+'/../js/field.js','utf8'), P=fs.readFileSync(__dirname+'/../js/payroll.js','utf8'), R=fs.readFileSync(__dirname+'/../js/reports.js','utf8');
let n=0; const t=(m,f)=>{f();n++;console.log('ok -',m);};
function grab(src,name){ const i=src.indexOf('function '+name+'('); let d=0,j=src.indexOf('{',i); for(;j<src.length;j++){ if(src[j]==='{')d++; else if(src[j]==='}'){d--; if(!d)break;} } return src.slice(i,j+1); }
global.payrollCfg=()=>({eodMinHours:6, basePickMins:30});
eval(grab(F,'_eodShouldRemind'));
const at=(h,m)=>new Date(2026,11,19,h,m);
global._clockState={dayStart:at(17,1)};
t('clocked in 5:01 PM, reminder 4:45 → no reminder', ()=>assert.strictEqual(_eodShouldRemind(at(17,2),16*60+45), false));
global._clockState={dayStart:at(7,30)};
t('clocked in 7:30 AM → reminded at 4:45', ()=>assert.strictEqual(_eodShouldRemind(at(16,45),16*60+45), true));
global._clockState={dayStart:at(14,0)};
t('clocked in 2:00 PM (under 6 h) → not yet at 4:45', ()=>assert.strictEqual(_eodShouldRemind(at(16,45),16*60+45), false));
t('…reminded once 6 h are up (8:00 PM)', ()=>assert.strictEqual(_eodShouldRemind(at(20,0),16*60+45), true));
global._clockState={dayStart:new Date(2026,11,18,15,0)};
t('clock from yesterday afternoon → reminded', ()=>assert.strictEqual(_eodShouldRemind(at(16,50),16*60+45), true));
t('the shown flag is set only when it really shows', ()=>assert.ok(/if\(!_eodReminderShown&&_eodShouldRemind\(now,_eh\*60\+_em\)\)\{_eodReminderShown=true;showEodReminder\(\);\}/.test(F)));
t('settings: both new boxes saved, with defaults', ()=>assert.ok(/eodMinHours: 6,/.test(P) && /basePickMins: 30,/.test(P) && /v\('mts-eodmin'/.test(P) && /v\('mts-basepick'/.test(P)));
// pick-a-job bar
global.document={ _els:{}, getElementById(id){return this._els[id]||null;}, createElement(){ const d={remove(){delete document._els[this.id];}}; return d; }, body:{appendChild(d){ document._els[d.id]=d; }} };
eval(grab(F,'_basePickCheck').replace('function _basePickCheck','var _basePickShownFor=null; global._basePickCheck=function'));
const realNow=Date.now; Date.now=()=>at(7,45).getTime();
global._clockState={status:'at_homebase', homebaseStart:at(7,30)};
_basePickCheck(); t('15 min at base → no bar', ()=>assert.ok(!document._els['base-pick-reminder']));
Date.now=()=>at(8,1).getTime(); _basePickCheck(); t('31 min at base → bar asks to pick', ()=>assert.ok(/pick a job, or tap Work at the Office/.test(document._els['base-pick-reminder'].innerHTML)));
document._els['base-pick-reminder'].remove(); Date.now=()=>at(8,30).getTime(); _basePickCheck(); t('closed bar does not come back for the same Start Day', ()=>assert.ok(!document._els['base-pick-reminder']));
global._clockState={status:'office', homebaseStart:at(7,30)}; document._els['base-pick-reminder']={remove(){delete document._els['base-pick-reminder'];}}; _basePickCheck();
t('picking a job/office removes the bar', ()=>assert.ok(!document._els['base-pick-reminder']));
Date.now=realNow;
// tile
global.getTodayISO=()=>'2026-12-19'; let on={}; global._dashClockStatus=(m)=>on[m.name]||'out';
eval(grab(R,'_dashClockedInParts')); eval(grab(R,'_dashClockedInCount'));
global.DB={workDays:[], team:[{name:'A',role:'helper_tech'},{name:'B',role:'lead_tech'},{name:'Joe',role:'owner'}]};
on={Joe:'in'};
t('owner on the clock: tile stays 0 / 2 (techs)', ()=>assert.strictEqual(_dashClockedInCount(),'0 / 2'));
t('…and the office line counts him', ()=>assert.strictEqual(_dashClockedInParts().onOther,1));
t('label + office line painted', ()=>assert.ok(/'Techs Clocked In'/.test(R) && /'\+ ' \+ p\.onOther \+ ' office on the clock'/.test(R)));
console.log(n+' passed');
