// r388 — Dawn 2026-12-05 8:49 PM: (1) "Post a Need" let a free-typed name ("Joe") stand for the borrower while only the
// poster could manage it; (2) the phone bottom bar ignored favorites (helper tech: Work / Clock / Issue, no More).
const fs = require('fs');
const R = p => fs.readFileSync(__dirname + '/../' + p, 'utf8');
const tools = R('js/tools.js'), core = R('js/core.js'), auth = R('js/auth.js'), leads = R('js/leads.js'), html = R('index.html');
let pass = 0, fail = 0;
function ok(n, c){ if (c){ pass++; console.log('  ✓ ' + n); } else { fail++; console.log('  ✗ ' + n); } }
function fn(src, name){
  const i = src.search(new RegExp('(async )?function ' + name + '\\('));
  if (i < 0) throw new Error('missing ' + name);
  let d = 0; for (let k = src.indexOf('{', i); k < src.length; k++){ if (src[k] === '{') d++; else if (src[k] === '}'){ d--; if (!d) return src.slice(i, k + 1); } }
}
console.log('── r388 need for a teammate + bottom bar from favorites ──');

// ---- (1) need for a teammate ----
var _currentUser, DB = { team: [] }, saved = [], toasts = [], modalOpen = null;
var els = {};
var document = { getElementById: id => els[id] || null };
function escHtml(s){ return String(s); }
function showToast(m){ toasts.push(m); }
function openModal(id){ modalOpen = id; } function closeModal(){} function switchToolTab(){} function getTodayISO(){ return '2026-12-05'; }
function _tlSave(l){ saved.push(JSON.parse(JSON.stringify(l))); return Promise.resolve(true); }
var _needWhenKind = 'today'; function needSetWhen(k){ _needWhenKind = k; }   // r394: the When choice (own test covers it)
['_tlNorm','_tlMyName','_tlEmail','_tlIsForMe','_tlIsMine','_tlTeamByAny','openNeedPostModal','submitNeedPost']
  .forEach(n => eval(fn(tools, n).replace(/^(async )?function (\w+)/, (m, a, b) => b + ' = ' + (a || '') + 'function')));
DB.team = [{ id: 't1', name: 'Dawn Brown', email: 'dawnb@tcss.com' }, { id: 't2', name: 'Joe Kucinski', email: 'joek@tcss.com' }, { id: 't3', name: 'Gone Guy', email: 'g@x.com', active: false }];
_currentUser = { full_name: 'Dawn Brown', email: 'dawnb@tcss.com' };
els = { 'need-requester': { innerHTML: '', value: '' }, 'need-item': { value: '' }, 'need-when': { value: '' }, 'need-job': { value: '' } };
openNeedPostModal();
ok('the picker lists active teammates only, pre-set to me', /value="t1" selected>Dawn Brown \(me\)/.test(els['need-requester'].innerHTML) && /Joe Kucinski/.test(els['need-requester'].innerHTML) && !/Gone Guy/.test(els['need-requester'].innerHTML));
els['need-item'].value = 'Wire strippers'; els['need-requester'].value = 't2'; els['need-when'].value = 'Monday';
submitNeedPost();
var n = saved[0];
ok('posting for a teammate: poster = me, needed by = the teammate (name + email from the team list)', n.postedBy === 'Dawn Brown' && n.postedByEmail === 'dawnb@tcss.com' && n.neededBy === 'Joe Kucinski' && n.neededByEmail === 'joek@tcss.com' && n.neededById === 't2');
ok('both the poster and the teammate can manage the need', _tlIsMine(n) === true && (function(){ _currentUser = { full_name: 'Joe Kucinski', email: 'joek@tcss.com' }; var r = _tlIsMine(n); _currentUser = { full_name: 'Someone', email: 's@x.com' }; var o = _tlIsMine(n); _currentUser = { full_name: 'Dawn Brown', email: 'dawnb@tcss.com' }; return r && !o; })());
saved = []; toasts = []; els['need-requester'].value = 'Joe';
submitNeedPost();
ok('a name that is not a teammate is refused — nothing saved', saved.length === 0 && /Pick who needs it from the team list/.test(toasts[0] || ''));
ok('the card names who NEEDS it, with "posted by" when someone else posted it; old rows fall back to the poster', /escHtml\(l\.neededBy\|\|l\.postedBy\|\|''\)/.test(tools) && /\(posted by '\+escHtml\(l\.postedBy\)\+'\)/.test(tools));
ok('an offer on a need goes to whoever needs it', /_tlTeamByAny\(loan\.neededById\|\|loan\.neededByEmail\|\|loan\.neededBy\|\|''\) \|\| _tlTeamByAny\(loan\.postedById/.test(tools));
ok('the form is a real picker, not free text', /<select id="need-requester"><\/select>/.test(html) && !/need-team-list/.test(html));

// ---- (2) bottom bar from favorites ----
ok('one builder renders the bar: first 4 usable favorites + ☰ More for everyone', /var MOB_NAV_MAX = 4;/.test(core) && /function renderMobileNav\(\)/.test(core) && /if \(more\) more\.style\.display = '';/.test(core));
ok('same visibility rule as the Favorites menu (hidden side-menu item never surfaced) + the page-access check', /if \(!src \|\| src\.style\.display === 'none'\) continue;\s*\n\s*if \(typeof _canAccessPage === 'function' && !_canAccessPage\(page\)\) continue;/.test(core));
ok('no usable favorites → the role default bar (unchanged)', /el\.style\.display = \(!favs\.length && !isTech\) \? '' : 'none'/.test(core) && /el\.style\.display = \(!favs\.length && isTech\) \? '' : 'none'/.test(core));
ok('the bar is redrawn when favorites change, after permissions apply, and when the Leads switch changes', /setTimeout\(function\(\)\{ try \{ renderMobileNav\(\); \} catch\(e\)\{\} \}, 0\);   \/\/ r388/.test(core) && /if \(typeof renderMobileNav === 'function'\) setTimeout\(renderMobileNav, 0\);/.test(auth) && /if \(typeof renderMobileNav === 'function'\) renderMobileNav\(\);/.test(leads));
ok('favorite buttons use their own ids (mobf-) so they never clash with the default bar, and highlight the current page', /d\.id = 'mobf-' \+ f\.page;/.test(core) && /document\.getElementById\('mobf-'\+id\)/.test(core) && /document\.getElementById\('mobf-' \+ page\) \|\| document\.getElementById\('mob-' \+ page\)/.test(auth));

// behaviour of _mobFavPages with a fake sidebar
function mkItem(page, icon, label, hidden){ return { getAttribute: () => page, closest: () => null, style: { display: hidden ? 'none' : '' },
  querySelector: q => q === '.nav-icon' ? { textContent: icon } : null, childNodes: [{ nodeType: 1 }, { nodeType: 3, textContent: label }] }; }
var items = { tools: mkItem('tools', '🔧', 'Tools'), field: mkItem('field', '⏱', 'Time Clock'), invoices: mkItem('invoices', '🧾', 'Invoices'), recurring: mkItem('recurring', '🔁', 'Managed Services', true), worktracking: mkItem('worktracking', '✅', 'Work Tracking'), catalog: mkItem('catalog', '📦', 'Price Catalog') };
var sidebarEl = { querySelectorAll: q => { var m = q.match(/data-page="([^"]+)"/); return m && items[m[1]] ? [items[m[1]]] : []; } };
document = { getElementById: id => id === 'sidebar' ? sidebarEl : null };
var _uiPrefsLoaded = true, effFavs = [];
function _effPrefs(){ return { favorites: effFavs }; }
function _canAccessPage(p){ return p !== 'invoices'; }
eval(fn(core, '_mobFavPages').replace(/^function (\w+)/, '$1 = function'));
var MOB_NAV_MAX = 4;
effFavs = ['invoices', 'recurring', 'tools', 'field', 'worktracking', 'catalog'];
var got = _mobFavPages();
ok('pages the person can\'t open or that are hidden are skipped; the first 4 usable ones in their order', got.map(x => x.page).join() === 'tools,field,worktracking,catalog');
ok('icon + label come from the side-menu item', got[0].icon === '🔧' && got[0].label === 'Tools' && got[1].label === 'Time Clock');
ok('labels are shown in full (no first-word cut that made two buttons read "Work")', /d\.appendChild\(document\.createTextNode\(f\.label\)\);/.test(core) && /\.mob-nav-item\.mob-fav\{text-align:center;line-height:1\.15;white-space:normal/.test(html));
ok('the side menu uses the same check as opening a page (per-person grants and denies count)', /perms\[page\] = \(typeof hasPermission === 'function'\) \? hasPermission\(key\)/.test(auth));
effFavs = []; ok('no favorites → empty (the role default bar shows)', _mobFavPages().length === 0);

ok('r600: with a pinned Clock the favorites fill 3 spots and Time Clock is not repeated', (function(){ effFavs=['tools','field','worktracking','catalog','tools']; var g=_mobFavPages(3,'field'); return g.map(x=>x.page).join()==='tools,worktracking,catalog'; })());
ok('r600: Clock pinned first on the bar for clock users (not for no-access / "doesn\'t use the clock")', /var clockPin = _mobClockPinned\(\);/.test(core) && /if \(clockPin && favs\.length\) favs\.unshift\(clockPin\);/.test(core) && /payrollCfg\(\)\.noClock/.test(core));
var names = ['_mobFavPages', 'renderMobileNav', '_mobClockPinned'];
var all = fs.readdirSync(__dirname + '/../js').filter(f => f.endsWith('.js')).map(f => R('js/' + f)).join('\n') + html;
ok('new global functions declared exactly once (rule 69)', names.every(nm => (all.match(new RegExp('function ' + nm + '\\(', 'g')) || []).length === 1));
console.log('  ' + pass + ' passed, ' + fail + ' failed');
if (fail) process.exit(1);
