// r321 — the shared rich-text toolbar (WO boxes, invoice/PO/contract notes, T&C, proposal Edit Section, Settings
// assumptions/exclusions, …) gets the same Highlight, divider Line and Word-style Brush as the quote scope.
// Runs the REAL functions sliced out of index.html against shims.
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
function slice(name){ var i=html.indexOf('function '+name+'('); if(i<0) return null; var d=0,j=html.indexOf('{',i);
  for(;j<html.length;j++){ if(html[j]==='{')d++; else if(html[j]==='}'&&--d===0)break; } return html.slice(i,j+1); }
console.log('── r321 shared toolbar: Highlight, Line, Word-style Brush on every rich editor ──');

// toolbar markup
function rtfSizeOptionsHTML(){ return ''; }
eval(slice('woRtfToolbarHTML'));
var tb = woRtfToolbarHTML('wo-description');
ok('shared toolbar has Highlight', /woRtfHilite\('wo-description',this\.value\)/.test(tb) && /Remove highlight/.test(tb));
ok('shared toolbar has the Brush (click + double-click lock)', /id="wo-description-brush"[^>]*onclick="woRtfBrush\('wo-description'\)" ondblclick="woRtfBrushLock\('wo-description'\)"/.test(tb));
ok('shared toolbar has the divider Line', /woRtfDivider\('wo-description'\)/.test(tb));
ok('brush button id is per-editor (unique)', /id="qq-tc-brush"/.test(woRtfToolbarHTML('qq-tc')) && !/id="wo-description-brush"/.test(woRtfToolbarHTML('qq-tc')));

// behavior
var calls=[], dirty=[], toasts=[];
function mkEd(id){ return { id:id, classList:{ s:{}, toggle:function(c,on){ this.s[c]=!!on; } }, contains:function(){ return true; }, focus:function(){}, querySelectorAll:function(){ return []; } }; }
var eds={ 'wo-description':mkEd('wo-description'), 'qq-tc':mkEd('qq-tc') };
var btns={ 'wo-description-brush':{classList:{s:{},toggle:function(c,on){this.s[c]=!!on;}}}, 'qq-tc-brush':{classList:{s:{},toggle:function(c,on){this.s[c]=!!on;}}} };
var state={ sel:'collapsed', bold:false };
var document={ getElementById:function(id){ return eds[id]||btns[id]||null; },
  queryCommandState:function(c){ return c==='bold'?state.bold:false; }, execCommand:function(c,a,v){ calls.push(c+(v!=null&&v!==false&&v!==true?':'+v:'')); } };
var window={ getSelection:function(){ return { rangeCount:1, isCollapsed: state.sel==='collapsed', getRangeAt:function(){ return { startContainer:{nodeType:1}, commonAncestorContainer:{} }; } }; },
  getComputedStyle:function(){ return { fontWeight:'700', fontStyle:'normal', textDecorationLine:'', color:'', backgroundColor:'' }; } };
function showToast(m){ toasts.push(m); }
function _woRtfEd(id){ return eds[id]; } function _woRtfRestore(){} function _woRtfSaveRange(){} function _woRtfDirty(id){ dirty.push(id); }
eval(['woRtfHilite','woRtfDivider','_rtfExplicitFontSize','_rtfCaptureFmt','_rtfBrushSet','_rtfBrushOff','_rtfSelIn','_rtfBrushArm','woRtfBrush','woRtfBrushLock','_rtfBrushPaint','_rtfBrushAuto'].map(slice).join(';\n')+';var _rtfBrush=null;');
// _rtfCaptureFmt needs node with parentElement for text; our startContainer is an element node:
state.sel='range'; calls=[]; woRtfHilite('wo-description','#fff59d');
ok('Highlight applies the color to the selection and marks the form changed', calls.indexOf('hiliteColor:#fff59d')>=0 && dirty.pop()==='wo-description');
state.sel='collapsed'; toasts=[]; woRtfHilite('wo-description','#fff59d');
ok('Highlight with nothing selected just explains', /Highlight the text first/.test(toasts[0]||''));
calls=[]; woRtfDivider('qq-tc');
ok('Line inserts a divider and marks the form changed', calls.some(function(c){ return c.indexOf('insertHTML')===0; }) && dirty.pop()==='qq-tc');

state.sel='collapsed'; woRtfBrush('wo-description');
ok('one click arms the brush on that editor', _rtfBrush && _rtfBrush.id==='wo-description' && btns['wo-description-brush'].classList.s['rtf-active'] && eds['wo-description'].classList.s['rtf-painting']);
state.sel='range'; state.bold=false; calls=[]; _rtfBrushAuto();
ok('highlighting text paints it (bold copied as a tag command)', calls.indexOf('bold')>=0 && dirty.pop()==='wo-description');
ok('…and the brush turns off after one paint', _rtfBrush===null && !btns['wo-description-brush'].classList.s['rtf-active']);
state.sel='collapsed'; woRtfBrushLock('qq-tc');
ok('double-click locks it on (any editor)', _rtfBrush && _rtfBrush.id==='qq-tc' && _rtfBrush.lock===true);
state.sel='range'; _rtfBrushAuto(); _rtfBrushAuto();
ok('locked brush paints several spots and stays on', dirty.filter(function(d){return d==='qq-tc';}).length===2 && !!_rtfBrush);
state.sel='collapsed'; woRtfBrush('wo-description');
ok('arming another editor switches the brush there (old one off)', _rtfBrush.id==='wo-description' && !btns['qq-tc-brush'].classList.s['rtf-active']);
woRtfBrush('wo-description');
ok('clicking the brush again with nothing highlighted turns it off', _rtfBrush===null);
woRtfBrush('wo-description'); state.sel='range'; var n0=dirty.length; woRtfBrush('wo-description');
ok('old way works: highlight, then click the armed brush', dirty.length===n0+1 && _rtfBrush===null);
ok('Esc turns the shared brush off', /if \(_rtfBrush && e\.key==='Escape'\) _rtfBrushOff\(\)/.test(html));
ok('painting cursor shows on every editor', /\.rtf-editable\.rtf-painting\{cursor:copy\}/.test(html));

console.log((fail===0?'✅':'❌')+' r321 shared tools: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
