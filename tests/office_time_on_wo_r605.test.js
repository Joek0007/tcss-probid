// r605: "Work at the Office" with a work order picked = shop/prep time billed to that job (office minutes, the WO's time block)
const assert=require('assert'),fs=require('fs');
const F=fs.readFileSync(__dirname+'/../js/field.js','utf8'), W=fs.readFileSync(__dirname+'/../js/worktracking.js','utf8');
let n=0; const ok=(c,m)=>{assert.ok(c,m); n++;};
// real segment builder
const a=F.indexOf("var _OFFICE_DEST = 'office';"), b=F.indexOf('// r598: has the shift this device thinks', a);
const seg = new Function(F.slice(a,b)+'; return _buildDaySegments;')();
const T=m=>Date.UTC(2026,11,21,13,m);
let s=seg([{type:'day_start',time:T(0)},{type:'office_start',time:T(2),jobId:'wo-1001',jobName:'WO-1001 · Prep panels'},{type:'break_start',time:T(30)},{type:'break_end',time:T(40)},{type:'day_end',time:T(62)}]);
ok(s.length===2 && s[1].dest==='wo-1001' && s[1].woLabel==='WO-1001 · Prep panels', 'office time on a WO is that job\'s time block');
ok(s[1].officeMins===60 && s[1].onsiteMins===0 && s[1].paidMins===60 && s[1].breakMins===10, 'still office minutes (break inside counts as office)');
s=seg([{type:'day_start',time:T(0)},{type:'office_start',time:T(2),jobId:'office'},{type:'day_end',time:T(32)}]);
ok(s.length===1 && s[0].dest==='office' && s[0].officeMins===32, 'plain Work at the Office unchanged');
s=seg([{type:'day_start',time:T(0)},{type:'office_start',time:T(1),jobId:'wo-1'},{type:'travel_start',time:T(31),jobId:'wo-2',jobName:'WO-2'},{type:'clock_in',time:T(61),jobId:'wo-2'},{type:'day_end',time:T(91)}]);
ok(s.map(x=>x.dest).join()==='office,wo-1,wo-2' && s[1].officeMins===30 && s[2].travelMins===30 && s[2].onsiteMins===30, 'shop prep on one job, then drive to another');
// real replay
const a0=W.indexOf('function _reconstructClockState(events){'), b0=W.indexOf("if (typeof module !== 'undefined'", a0);
const rb=new Function(W.slice(a0,b0)+'; return _reconstructClockState;')();
const I=m=>new Date(T(m)).toISOString();
let st=rb([{event_type:'day_start',timestamp:I(0)},{event_type:'office_start',timestamp:I(2),job_id:'wo-1001',job_name:'WO-1001 · Prep'}]);
ok(st.status==='office' && st.jobId==='office' && st.officeJobId==='wo-1001' && st.officeJobName==='WO-1001 · Prep', 'reload keeps office status + the work order');
st=rb([{event_type:'day_start',timestamp:I(0)},{event_type:'office_start',timestamp:I(2),job_id:'wo-1001'},{event_type:'break_start',timestamp:I(10)},{event_type:'break_end',timestamp:I(20)}]);
ok(st.status==='office' && st.officeJobId==='wo-1001', 'break keeps it');
st=rb([{event_type:'day_start',timestamp:I(0)},{event_type:'office_start',timestamp:I(2),job_id:'wo-1001'},{event_type:'travel_start',timestamp:I(30),job_id:'wo-2'}]);
ok(st.officeJobId===null, 'leaving for a job clears it');
// wiring
ok(/window\._clockPickedJobId \|\| \(\(document\.getElementById\('clock-job-select'\)\|\|\{\}\)\.value\)/.test(F) && /logTimeEvent\('office_start',[^\n]*,_oj\);/.test(F), 'Work at the Office reads the picked job and stamps the punch with it');
ok(/'🏢 Working at the Office'\+\(_clockState\.officeJobId\?/.test(F) && /_clockArmUndo\('office', _oj \?/.test(F), 'screen + Undo bar name the work order');
ok(/officeJobId:c\.officeJobId\|\|null/.test(F) && /c\.officeJobId=s\.officeJobId\|\|null/.test(F), 'Undo puts it back');
ok(/logTimeEvent = async function\(\)\{[\s\S]{0,400}return _origLogTimeEvent\.apply\(this, arguments\);/.test(W), 'the offline wrapper passes every argument (the work order was dropped there — found live)');
console.log('r605 office time on a WO: '+n+' passed');
