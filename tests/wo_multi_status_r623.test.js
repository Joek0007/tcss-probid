// r623 — Dawn 12/21 "Need to be able to sort by multiple … not just one"; Joe: she means several statuses at once.
const fs = require('fs');
const W = fs.readFileSync(__dirname + '/../js/workorders.js', 'utf8'), C = fs.readFileSync(__dirname + '/../js/core.js', 'utf8'), H = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass = 0, fail = 0; const ok = (n, c) => { if (c) { pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } };
console.log('── r623 several status tabs at once ──');
const fns = W.slice(W.indexOf('function _woStatusSet('), W.indexOf('function woQuickFilterStatus('));
const els = { 'wo-filter-statuses': { value:'', dispatchEvent(){} }, 'wo-filter-status': { value:'' } };
let renders = 0;
const api = new Function('document', 'renderWorkOrders', '_favSyncTrigger', 'Event',
  'var _woUnscheduledFilter=false, _woPage=3;' + fns + '; return { click: woChipClick, set: _woStatusSet, uns: function(){ return _woUnscheduledFilter; }, page: function(){ return _woPage; } };')
  ({ getElementById: id => els[id] }, () => renders++, () => {}, function(){});
api.click('NEW'); api.click('Scheduled');
ok('two tabs on → both kept', JSON.stringify(api.set()) === '["NEW","Scheduled"]');
api.click('NEW');
ok('clicking an on tab turns it off', JSON.stringify(api.set()) === '["Scheduled"]');
api.click('__unscheduled__');
ok('Unscheduled combines with the statuses', api.uns() === true && api.set().length === 1);
api.click('');
ok('All clears every tab and Unscheduled', api.set().length === 0 && api.uns() === false);
ok('a click goes back to page 1', api.page() === 1);
els['wo-filter-statuses'].value = ''; els['wo-filter-status'].value = 'Void';
ok('an older single-status favorite still works', JSON.stringify(api.set()) === '["Void"]');
ok('list keeps work orders whose status is any picked tab', /if \(fStatuses\.length\) list = list\.filter\(function\(w\)\{ return fStatuses\.indexOf\(w\.status\) >= 0; \}\);/.test(W));
ok('tabs show on for each picked status', /var active = _chipSet\.indexOf\(s\.id\) >= 0;/.test(W));
ok('Favorites save the picked tabs', /'wo-filter-brand','wo-filter-statuses'\]/.test(C) && /id="wo-filter-statuses"/.test(H));
ok('Reset clears the picked tabs', /var sts = document\.getElementById\('wo-filter-statuses'\); if \(sts\) sts\.value = '';/.test(W));
console.log(`\n${pass} passed, ${fail} failed`); if (fail) process.exit(1);
