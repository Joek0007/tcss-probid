// r313 — (1) No two ELEMENTS in index.html may share an id. The r293 Equipment Ledger modal reused
// `eq-to` / `eq-from`, which the proposal Review & Send modal already used; getElementById returned the
// ledger's hidden inputs, so proposal emails could never get a recipient ("Add at least one recipient")
// from r293 until r313. (2) The preview's "Email to Customer" emails the quote the preview is SHOWING.
const fs = require('fs');
const html = fs.readFileSync(__dirname + '/../index.html', 'utf8');
const qsrc = fs.readFileSync(__dirname + '/../js/quotes.js', 'utf8');
let pass=0, fail=0;
function ok(n,c){ if(c){pass++;console.log('  ✓ '+n);} else {fail++;console.log('  ✗ '+n);} }
console.log('── r313 unique DOM ids + preview email target ──');

// (1) per-ELEMENT id scan (an element that repeats its own id attribute counts once)
var counts = {};
(html.match(/<[a-zA-Z][^>]*\sid="[^"]+"[^>]*>/g) || []).forEach(function(tag){
  var ids = {}; (tag.match(/\sid="([^"]+)"/g)||[]).forEach(function(m){ ids[m.replace(/^\sid="|"$/g,'')] = 1; });
  Object.keys(ids).forEach(function(id){ counts[id] = (counts[id]||0) + 1; });
});
// Known pre-existing duplicate: Managed Services invoice-history panel is pasted twice; only the first is
// reachable. Flagged for cleanup — do NOT add to this list; fix the duplicate instead.
var KNOWN = {};   // r485: the duplicate Managed Services invoice-history panel was removed — no exceptions left
var dups = Object.keys(counts).filter(function(k){ return counts[k] > 1 && !KNOWN[k]; });
ok('no new duplicate element ids in index.html' + (dups.length ? ' (found: '+dups.join(', ')+')' : ''), dups.length === 0);
['eq-to','eq-from','eq-cc','eq-subject','eq-send-btn'].forEach(function(id){
  ok('proposal email modal id "'+id+'" is unique', counts[id] === 1);
});
ok('Equipment Ledger uses its own ids (eql-to / eql-from)', counts['eql-to']===1 && counts['eql-from']===1);

// (2) run the REAL emailQuote against shims
(function(){
  var i = qsrc.indexOf('function emailQuote() {'); var d=0, j=qsrc.indexOf('{', i);
  for (; j<qsrc.length; j++){ if (qsrc[j]==='{') d++; else if (qsrc[j]==='}' && --d===0) break; }
  var fired = null;
  var DB = { quotes:[ { id:'uuid-73', num:'Q-2073', cn:'Hawthorne' } ] };
  var hasPermission = function(){ return true; };
  var showToast = function(){};
  var getQData = function(){ return { id:null, num:'', cn:'' }; };   // blank editor form
  var fireEmailQuote = function(q){ fired = q; };
  var document = { getElementById: function(){ return { value:'' }; } };
  var _previewQuoteData, _printMode = 'client', _viewingQuoteId = null;
  var emailQuote; eval('emailQuote = ' + qsrc.slice(i, j+1).replace(/^function emailQuote/, 'function'));
  _previewQuoteData = DB.quotes[0]; fired = null; emailQuote();
  ok('preview opened from the list → emails the SAVED quote shown (Q-2073)', fired && fired.num === 'Q-2073' && fired.id === 'uuid-73');
  _previewQuoteData = { id:null, num:'PREVIEW', cn:'Typed' }; fired = null; emailQuote();
  ok('preview opened from the editor (no id) → keeps the editor-form path', fired && fired.id === null);
})();

console.log((fail===0?'✅':'❌')+' unique ids + email target: '+pass+' passed, '+fail+' failed');
process.exit(fail===0?0:1);
