// r701 — Eric (Joe 12/29): reorder quote lines, find the Templates page, no tools / tiles for pages he can't open.
'use strict';
const fs = require('fs'), path = require('path'), vm = require('vm');
const R = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  \u2713 ' + m); } else { fail++; console.log('  \u2717 ' + m); } }
console.log('r701 quote line drag, Templates button, dashboard + tools follow permissions');
const core = R('js/core.js'), html = R('index.html'), auth = R('js/auth.js'), rep = R('js/reports.js');
function fn(src, name) { const i = src.indexOf('function ' + name + '('); if (i < 0) throw new Error('no ' + name); let d = 0, j = src.indexOf('{', src.indexOf(')', i)); for (let k = j; k < src.length; k++) { if (src[k] === '{') d++; else if (src[k] === '}' && --d === 0) return src.slice(i, k + 1); } }

// 1) a redraw waits while the handle is pressed (real code, from the r701 block to the end of _wireLISort)
const a = core.indexOf('var _liPress = false'), b = core.indexOf('function _wireLISort()');
const handlers = {}; const timers = []; const body = { innerHTML: 'old', querySelectorAll: () => [] };
let sortCfg = null;
const sb = { console, setTimeout: f => { timers.push(f); }, lineItems: [], Sortable: { create: (el, cfg) => { sortCfg = cfg; return { destroy() {} }; } }, calcTotals() {}, setQQDirty() {},
  document: { addEventListener: (t, f) => { (handlers[t] = handlers[t] || []).push(f); }, getElementById: id => id === 'li-body' ? body : null } };
sb.window = sb; vm.createContext(sb);
vm.runInContext(core.slice(a, b) + fn(core, '_wireLISort') + '\n' + fn(core, 'renderLI'), sb);
const fire = (t, inHandle) => handlers[t].forEach(f => f({ target: { closest: () => inHandle ? {} : null } }));
const flush = () => { while (timers.length) timers.shift()(); };
fire('pointerdown', true); vm.runInContext('renderLI()', sb);
ok(body.innerHTML === 'old', 'a cost box redraw does not replace the rows while a handle is pressed');
fire('pointerup', true); flush();
ok(body.innerHTML !== 'old', 'the waiting redraw runs when the press ends');
body.innerHTML = 'old'; fire('pointerdown', false); vm.runInContext('renderLI()', sb);
ok(body.innerHTML !== 'old', 'a press anywhere else redraws at once');
body.innerHTML = 'old'; fire('pointerdown', true); vm.runInContext('renderLI()', sb); fire('pointerdown', false);
ok(body.innerHTML !== 'old', 'a press that never got its release does not block redraws for good');
ok(!handlers.pointercancel, 'pointercancel (sent when a drag starts) is not treated as the end');
sb.lineItems = [{ _id: 1, desc: 'A' }, { _id: 2, desc: 'B' }, { _id: 3, desc: 'C' }];
body.querySelectorAll = () => [2, 3, 1].map(id => ({ getAttribute: () => String(id) }));
vm.runInContext('_wireLISort(); renderLI = function(){ window.__drawn = true; };', sb);
fire('pointerdown', true); sortCfg.onEnd();
ok(sb.lineItems.map(x => x.desc).join('') === 'BCA', 'dropping a line saves the new order');
ok(sb.__drawn && vm.runInContext('_liPress', sb) === false, 'and redraws, with the press cleared');
ok(/_grip\('<span class="li-num">' \+ _liNum/.test(core), 'the line number is part of the handle');
ok(/\.li-grip\{[^}]*min-width:44px/.test(html), 'the handle is at least 44 px wide');

// 2) dashboard: the person's show/hide choices never bring back a tile they may not see
const mk = (id, perm) => { const s = {}; return { id, a: { 'data-dash': id, 'data-needs-perm': perm }, getAttribute(k) { return this.a[k] || null; }, s, style: { setProperty: (k, v) => { s[k] = v; }, removeProperty: k => { delete s[k]; } } }; };
const tiles = [mk('stat-0', 'quote.view'), mk('stat-5', 'page.tools'), mk('stat-9', null), mk('stat-6', 'quote.view')];
const strip = { querySelectorAll: () => tiles };
const sb2 = { _uiPrefsLoaded: true, _dashGrid: {}, initDashChrome() {}, _effPrefs: () => ({ dashHidden: ['stat-6'] }), _applyStatOrder() {}, _wireStatSortable() {}, hasPermission: k => k === 'quote.view',
  document: { getElementById: id => id === 'dash-stat-strip' ? strip : { querySelectorAll: () => [] } } };
vm.createContext(sb2); vm.runInContext(fn(core, '_dashMayShow') + fn(core, 'applyDashPrefs') + ';applyDashPrefs();', sb2);
ok(tiles[1].s.display === 'none', 'Tools Out stays hidden without the Tools page');
ok(!tiles[0].s.display && !tiles[2].s.display, 'allowed tiles show');
ok(tiles[3].s.display === 'none', 'a tile the person hid stays hidden');
ok(/hidden\.indexOf\(id\) >= 0 \|\| !_dashMayShow\(card\)/.test(core), 'a card they cannot see leaves no empty box in the grid');
const fl = vm.runInNewContext('(' + fn(core, '_dashFillLeft') + ')');
ok(JSON.stringify(fl([{ x: 6, y: 58, w: 6 }, { x: 6, y: 90, w: 6 }]).map(p => [p.x, p.y])) === '[[0,0],[6,0]]', 'cards left hugging the right edge fill from the left');
ok(JSON.stringify(fl([{ x: 0, y: 3, w: 6 }, { x: 6, y: 9, w: 6 }]).map(p => [p.x, p.y])) === '[[0,3],[6,9]]', 'a layout that uses the left side is untouched');
ok((core.match(/if \(!_dashMayShow\(el\)\) return;/g) || []).length === 2, 'Customize Dashboard lists only what they may see');
ok(/_dashMayShow\(el\)/.test(rep), 'renderDash uses the same rule');

// 3) Templates from the quote editor
ok(/id="qq-btn-templates" style="display:none"[^>]*goPage\('templates'\)/.test(html), 'the quote editor has an All templates button, hidden until allowed');
ok(/qq-btn-templates'\); if \(tb\) tb\.style\.display = _canAccessPage\('templates'\)/.test(core), 'shown only to people who can open the page');
ok(/\.tlib-sort-select\{width:auto/.test(html), 'the sort list no longer squeezes the template search box');

const qs = R('js/quotes.js');
const first = (fav, picked) => vm.runInNewContext(fn(qs, '_tlibFirstCat') + ';_tlibFirstCat()', { _tlibCatPicked: !!picked, tlibActiveCat: 'Security', DB: { settings: { favTemplates: fav }, templates: [{ id: 'a' }, { id: 'b' }] } });
ok(first([]) === 'all' && first(['gone']) === 'all', 'the quote\'s Template Library opens on All when nothing is starred');
ok(first(['a']) === 'starred', 'and on Starred when something is');
ok(first(['a'], true) === 'Security' && /function tlibSetCat\(\w*\) \{\n  _tlibCatPicked = true;/.test(qs), 'a picked category is kept');

// 4) the device and the database use the same tool keys, with the PERM_DEFS default roles
const keys = ['page.tools', 'tool.checkout', 'tool.checkout_other', 'tool.edit', 'tool.transfer', 'tool.inspect', 'page.scanner'];
const dl = (auth.match(/if \(!\[('page\.tools'[^\]]*)\]/) || [])[1] || '';
ok(keys.every(k => dl.includes("'" + k + "'")), 'the device drops tool copies by the same keys');
const sqlf = path.join(__dirname, '..', 'migrations', 'r701-tools-read-by-permission.sql');
if (fs.existsSync(sqlf)) {
  const sql = fs.readFileSync(sqlf, 'utf8'), disp = R('js/dispatch.js');
  keys.forEach(k => {
    const d = disp.match(new RegExp("\\{key:'" + k.replace('.', '\\.') + "'[^\\n]*defaults:\\{([^}]*)\\}"))[1].replace(/\/\*[^]*?\*\//g, '');
    const want = d.split(',').map(x => x.split(':')).filter(x => x[1].trim() === '1').map(x => x[0].trim()).sort().join();
    const got = sql.match(new RegExp("'" + k.replace('.', '\\.') + "',\\s*array\\[([^\\]]*)\\]"))[1].replace(/'/g, '').split(',').map(x => x.trim()).sort().join();
    ok(want === got, k + ': database default roles = PERM_DEFS');
  });
} else console.log('  (SQL file not in this copy \u2014 database checks skipped)');
console.log((fail ? '\u274c' : '\u2705') + ' r701: ' + pass + ' passed, ' + fail + ' failed'); process.exit(fail ? 1 : 0);
