const fs=require('fs'), assert=require('assert');
const W=fs.readFileSync(__dirname+'/../js/workorders.js','utf8');
const i=W.indexOf("renderAssignedTechs(null);   // r343"); assert.ok(i>0);
assert.ok(/woGeoRender\(null\)/.test(W.slice(i, i+500)), 'new WO redraws the location box');
console.log('r575: 1 passed');
