// r320 — rich-text editors: point-size menu + size-at-cursor label, follow-along toolbar, shortcuts, Word-style
// format painter on the quote scope. Runs the REAL functions sliced out of index.html against shims.
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(name){ var i=html.indexOf('function '+name+'('); if(i<0) return null; var d=0,j=html.indexOf('{',i);
  for(;j<html.length;j++){ if(html[j]==='{')d++; else if(html[j]==='}'&&--d===0)break; } return html.slice(i,j+1); }
console.log('── r320 rich-text: follow-along toolbar, shortcuts, Word-style brush, point sizes ──');

// ---- point sizes ----
eval('var RTF_PT_SIZES = '+(html.match(/var RTF_PT_SIZES = (\[[^;]+\]);/)||[])[1]+';');
eval(slice('rtfSizeOptionsHTML')+';'+slice('_rtfPxToPt'));
var opts = rtfSizeOptionsHTML();
ok('menu offers 8–24 pt', /8 pt/.test(opts) && /24 pt/.test(opts) && (opts.match(/<option/g)||[]).length===10);
ok('10 pt = 13px (old "Normal" — existing text keeps its look)', /value="13px">10 pt/.test(opts));
ok('12 pt = 16px (old "Large")', /value="16px">12 pt/.test(opts));
ok('every menu size round-trips to its own label', RTF_PT_SIZES.every(function(p){ return _rtfPxToPt(p[1]+'px')===p[0]; }));
ok('legacy 20px shows as 15 pt, 26px as 19.5 pt', _rtfPxToPt('20px')===15 && _rtfPxToPt('26px')===19.5);
ok('no "Normal/Large/X-Large/Huge" size labels left', !/<option value="20px">X-Large|<option value="26px">Huge|value="16px">Large</.test(html));
ok('quote scope size box uses the point list + label', /data-role="size"[^>]*qqNotesSize\(this\.value\)[^>]*rtfSizeLabel\('qq-notes'\)/.test(html) && /<option value="13px">10 pt<\/option>/.test(html));
ok('shared editor toolbar uses rtfSizeOptionsHTML + label', /data-role="size"[^']*woRtfSize\(/.test(html) && /rtfSizeOptionsHTML\(\)\+'<\/select>/.test(html));
ok('both toolbars refresh the size label as the cursor moves', /rtfSizeLabel\('qq-notes'\);\n\}/.test(html) && /rtfSizeLabel\(id\); \}/.test(html));

// ---- shortcuts ----
eval(slice('rtfShortcutAction'));
function K(o){ return Object.assign({ctrlKey:false,metaKey:false,shiftKey:false,altKey:false,code:''},o); }
ok('Ctrl+Shift+8 → bullets', rtfShortcutAction(K({ctrlKey:true,shiftKey:true,code:'Digit8'}))==='ul');
ok('Ctrl+Shift+7 → numbered', rtfShortcutAction(K({ctrlKey:true,shiftKey:true,code:'Digit7'}))==='ol');
ok('Ctrl+Alt+1 → header', rtfShortcutAction(K({ctrlKey:true,altKey:true,code:'Digit1'}))==='h');
ok('Ctrl+Alt+0 → normal', rtfShortcutAction(K({ctrlKey:true,altKey:true,code:'Digit0'}))==='p');
ok('⌘ works on Mac', rtfShortcutAction(K({metaKey:true,shiftKey:true,code:'Digit8'}))==='ul');
ok('plain Ctrl+8 / Shift+8 typing untouched', rtfShortcutAction(K({ctrlKey:true,code:'Digit8'}))===null && rtfShortcutAction(K({shiftKey:true,code:'Digit8'}))===null);
var calls=[]; function qqNotesFmt(c){calls.push('q:'+c);} function qqNotesHeader(){calls.push('q:h');} function qqNotesNormal(){calls.push('q:p');}
function woRtfFmt(id,c){calls.push(id+':'+c);} function woRtfHeader(id){calls.push(id+':h');} function woRtfNormal(id){calls.push(id+':p');} function _woRtfSaveRange(){}
eval(slice('rtfRunShortcut'));
rtfRunShortcut('qq-notes','ul'); rtfRunShortcut('qq-notes','h'); rtfRunShortcut('wo-description','ol'); rtfRunShortcut('wo-work-performed','p');
ok('shortcuts drive the same actions as the buttons (scope + WO editors)', calls.join()==='q:insertUnorderedList,q:h,wo-description:insertOrderedList,wo-work-performed:p');
ok('tooltips show the shortcuts', /Bullet list \(Ctrl\+Shift\+8\)/.test(html) && /Section header \(Ctrl\+Alt\+1\)/.test(html) && /normal text \(Ctrl\+Alt\+0\)/.test(html));

// ---- follow-along toolbar ----
var fu = slice('rtfFloatUpdate');
ok('pins only when the box top is above the visible top and the box is still on screen', /r\.top < vt && r\.bottom > vt \+ h \+ 24/.test(fu));
ok('pins under the app top bar / scrolling modal top', /_rtfScrollerTop\(f\.wrap\)/.test(fu) && /_rtfTopbarBottom\(/.test(fu));
ok('spacer keeps the text from jumping', /f\.spacer = document\.createElement\('div'\)/.test(fu));
ok('goes home when the toolbar is hidden (focus left)', /f\.tb\.style\.display === 'none'\) \{ _rtfUnfloat\(\)/.test(fu));
ok('listens on every scroller + resize + focus', /addEventListener\('scroll', function\(\)\{ if \(_rtfFloat\) rtfFloatUpdate\(\); \}, true\)/.test(html) && /addEventListener\('focusin'/.test(html));

// ---- Word-style brush (behavior run with shims) ----
var state={sel:'collapsed'}, toasts=[], dirty=0, painted=0, captured=0;
var edEl={ classList:{ s:{}, toggle:function(c,on){ this.s[c]=!!on; } }, contains:function(){ return true; }, focus:function(){}, querySelectorAll:function(){ return []; } };
var btnEl={ classList:{ s:{}, toggle:function(c,on){ this.s[c]=!!on; } } };
var document={ getElementById:function(id){ return id==='qq-notes'?edEl:(id==='qq-brush-btn'?btnEl:null); },
  queryCommandState:function(){ return false; }, execCommand:function(){ painted++; } };
var window={ getSelection:function(){ return { rangeCount:1, isCollapsed: state.sel==='collapsed', getRangeAt:function(){ return { commonAncestorContainer:{} }; } }; } };
function showToast(m){ toasts.push(m); } function setQQDirty(){ dirty++; } function _qqNotesRestoreRange(){} function _qqNotesSaveRange(){}
function _qqCaptureFmt(){ captured++; return { bold:true, italic:false, underline:false, fontSize:'', color:'', hilite:'' }; }
var _qqBrush=null;
eval(['_qqBrushSet','_qqBrushOff','_qqBrushSelInEditor','_qqBrushArm','qqNotesBrush','qqNotesBrushLock','_qqBrushPaint','_qqBrushAuto'].map(slice).join(';\n')+';var _qqBrushLock=false;');
qqNotesBrush();
ok('one click arms the brush (button lit, copy cursor)', !!_qqBrush && btnEl.classList.s['rtf-active'] && edEl.classList.s['rtf-painting']);
state.sel='range'; _qqBrushAuto();
ok('highlighting text paints it immediately (no second click)', painted>0 && dirty===1);
ok('…and the brush turns itself off after one paint', _qqBrush===null && !btnEl.classList.s['rtf-active']);
state.sel='collapsed'; qqNotesBrushLock();
ok('double-click locks it on', !!_qqBrush && _qqBrushLock===true);
state.sel='range'; _qqBrushAuto(); _qqBrushAuto();
ok('locked brush paints several spots and stays on', dirty===3 && !!_qqBrush);
state.sel='collapsed'; qqNotesBrush();
ok('clicking the brush again (nothing highlighted) turns it off', _qqBrush===null && _qqBrushLock===false);
qqNotesBrush(); state.sel='range'; var d0=dirty; qqNotesBrush();
ok('old way still works: highlight, then click the armed brush', dirty===d0+1 && _qqBrush===null);
ok('Esc turns the brush off', /if \(_qqBrush && e\.key === 'Escape'\) _qqBrushOff\(\)/.test(html));
ok('brush button has the double-click lock', /onclick="qqNotesBrush\(\)" ondblclick="qqNotesBrushLock\(\)"/.test(html));

console.log((fail===0?'✅':'❌')+' r320 rich-text: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
