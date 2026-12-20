// r604: Start Day with no location follows the same rule as every other punch (Flag → goes through flagged; Block → Settings)
const assert=require('assert'),fs=require('fs');
const F=fs.readFileSync(__dirname+'/../js/field.js','utf8');
let n=0; const ok=(c,m)=>{assert.ok(c,m); n++;};
ok(!/GPS required to start your day/.test(F), 'no more outright refusal');
ok(/if \(!lat \|\| !lng\) \{[\s\S]{0,700}_gate = _geoGate\('start', null, null, null, null,[\s\S]{0,200}if \(!_gate\.go\) return;\s*_gate = await _geoGateClaimed\(_gate\);/.test(F), 'no location → the shared gate (Block + refuse → Ask the office, approval used once)');
ok(/if \(cfg\.mode==='block'\)\{\s*if \(!lat \|\| !lng\)\{ if \(cfg\.noLocation==='refuse'\)/.test(F), 'the gate only stops a no-location punch in Block mode with "refuse"');
ok(/your day started, and the office will see it had no location/.test(F), 'the person is told it went in without a location');
console.log('r604 start day no location: '+n+' passed');
