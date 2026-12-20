// r603: 5-minute Undo for "Drive to this job" and "Work at the Office"; Undo punches never flagged for location review
const assert=require('assert'),fs=require('fs'),vm=require('vm');
const F=fs.readFileSync(__dirname+'/../js/field.js','utf8'), W=fs.readFileSync(__dirname+'/../js/worktracking.js','utf8');
let n=0; const ok=(c,m)=>{assert.ok(c,m); n++;};
ok(/_clockSnapForUndo\(\);[^\n]*\n\s*_beginTravel\(jobId, jobName, true\);/.test(F) && /if \(undoable\) _clockArmUndo\('travel'/.test(F), 'Drive to this job: snapshot + Undo (only from that button)');
ok(/async function doWorkAtOffice\(\)\{[\s\S]{0,400}_clockSnapForUndo\(\);[\s\S]{0,2200}_clockArmUndo\('office','Working at the office'\)/.test(F), 'Work at the Office: snapshot + Undo');
ok(/\(u\.kind==='travel' \|\| u\.kind==='office'\) \? \(s\.status==='office' \? 'office_start' : 'day_start'\)/.test(F), 'Undo closes with the punch of where they came from');
ok(/office_start:\['travel_start'\], day_start:\['travel_start','office_start'\]/.test(W), 'day replay drops the undone pair');
ok(/\/\^UNDO: \|\^Started by mistake\/\.test/.test(F), 'Undo / started-by-mistake punches never land on the location review list');
// replay check with the real function (same loader as chocolate_onsite_r441)
const a0 = W.indexOf('function _reconstructClockState(events){'), b0 = W.indexOf("if (typeof module !== 'undefined'", a0);
const m = { _reconstructClockState: new Function(W.slice(a0, b0) + '; return _reconstructClockState;')() };
const T=(min)=>new Date(Date.UTC(2026,11,21,13,min)).toISOString();
let st=m._reconstructClockState([{event_type:'day_start',timestamp:T(0)},{event_type:'travel_start',timestamp:T(5),job_id:'wo1',job_name:'WO 1'},{event_type:'day_start',timestamp:T(6),note:'UNDO: Driving to WO 1 by mistake'}]);
ok(st.status==='at_homebase' && !st.travelOutStart && st.todayEvents.length===1, 'undo of Drive (from base) → back at base, travel gone');
st=m._reconstructClockState([{event_type:'day_start',timestamp:T(0)},{event_type:'office_start',timestamp:T(2)},{event_type:'travel_start',timestamp:T(30),job_id:'wo1'},{event_type:'office_start',timestamp:T(31),note:'UNDO: Driving to WO 1 by mistake'}]);
ok(st.status==='office' && st.todayEvents.filter(e=>e.type==='travel_start').length===0, 'undo of Drive (from the office) → back at the office');
st=m._reconstructClockState([{event_type:'day_start',timestamp:T(0)},{event_type:'office_start',timestamp:T(1)},{event_type:'day_start',timestamp:T(2),note:'UNDO: Working at the office by mistake'}]);
ok(st.status==='at_homebase', 'undo of Work at the Office → back at base');
console.log('r603 clock undo travel/office: '+n+' passed');
