// r458: comment line — cursor lands in the box on add/convert; Enter finishes the line.
const fs=require('fs'); const s=fs.readFileSync(__dirname+'/../js/core.js','utf8');
let pass=0,fail=0; const ok=(c,m)=>{ if(c){pass++;} else {fail++; console.log('FAIL',m);} };
ok(/function _focusCommentInput\(id\)/.test(s),'focus helper exists');
ok(/inp\.focus\(\)/.test(s)&&/setSelectionRange\(n, n\)/.test(s),'focus + caret at end');
ok(/function addCommentRow\(\)[\s\S]{0,260}_focusCommentInput\(_c\._id\)/.test(s),'+ Comment focuses the new box');
ok(/it\.isComment && typeof _focusCommentInput === 'function'\) _focusCommentInput\(it\._id\)/.test(s),'convert focuses the box');
ok(/e\.key !== 'Enter'/.test(s)&&/tr\.li-comment-row/.test(s)&&/t\.blur\(\)/.test(s),'Enter blurs a comment box');
ok(/_liCommentEnterWired/.test(s),'Enter listener wired once');
ok(fs.readFileSync(__dirname+'/../sw.js','utf8').includes("SHELL_VERSION = 'r458'"),'sw bumped');
console.log(`comment_line_focus_enter_r458: ${pass} passed, ${fail} failed`); if(fail) process.exit(1);
