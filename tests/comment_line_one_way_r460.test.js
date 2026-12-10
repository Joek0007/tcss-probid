// r460 (Joe 12/10): comment lines are made one way — + Comment, cursor in the box, type, Enter. No convert buttons.
const fs=require('fs'); const core=fs.readFileSync(__dirname+'/../js/core.js','utf8'); const wt=fs.readFileSync(__dirname+'/../js/worktracking.js','utf8');
let pass=0,fail=0; const ok=(n,c)=>{ if(c){pass++; console.log('  ✓ '+n);} else {fail++; console.log('  ✗ '+n);} };
console.log('── r460 comment lines: one way only ──');
ok('no convert function or buttons left', !/toggleCommentRow/.test(core) && !/toggleCommentRow/.test(wt) && !/commentDone/.test(wt) && !/data-action="commentDone"/.test(core));
ok('editor comment row: bold shaded bar, no qty / price inputs', /class="li-comment-row" style="background:#eef3f8"/.test(core) && /colspan="11"><input data-li="'\+item\._id\+'" data-field="desc"[^>]*font-weight:700/.test(core));
ok('comment row ends with only the × delete', /'<td style="white-space:nowrap">'\s*\+ '<button class="btn btn-danger btn-sm" data-action="delRow"/.test(core));
ok('box says what to do', /placeholder="Type the heading, then press Enter"/.test(core));
ok('+ Comment puts the cursor in the new box', /function addCommentRow\(\)[\s\S]{0,300}_focusCommentInput\(_c\._id\)/.test(core));
ok('Enter finishes the line with a visible sign', /e\.key !== 'Enter'/.test(core) && /_commentDone\(t\.getAttribute\('data-li'\)\)/.test(core) && /showToast\('Comment line set/.test(core));
ok('item numbers skip comment lines', /_liNum\+\+;/.test(core));
ok('+ Comment button wired', /case 'addComment'/.test(wt));
console.log('\n'+pass+' passed, '+fail+' failed'); if(fail) process.exit(1);
