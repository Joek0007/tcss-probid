// r459: comment row ends with ✓ Done; ↩ Item asks first; Enter shows it took.
const fs=require('fs'); const s=fs.readFileSync(__dirname+'/../js/core.js','utf8'); const w=fs.readFileSync(__dirname+'/../js/worktracking.js','utf8');
let pass=0,fail=0; const ok=(c,m)=>{ if(c){pass++;} else {fail++; console.log('FAIL',m);} };
ok(/data-action="commentDone"[^']*'\+item\._id\+'"[^>]*>✓ Done/.test(s),'comment row has ✓ Done');
ok(s.indexOf('data-action="commentDone"') < s.indexOf('title="Turn this comment back into a priced line item"'),'Done comes before ↩ Item');
ok(/Make it a normal line item\?/.test(s)&&/cancelLabel:'Keep as comment'/.test(s),'↩ Item asks first');
ok(/function _commentDone\(id\)/.test(s)&&/inp\.blur\(\)/.test(s)&&/showToast\('Comment line set/.test(s),'Done blurs + shows it took');
ok(/case 'commentDone': if\(typeof _commentDone==='function'\) _commentDone\(id\)/.test(w),'Done button wired');
// run toggleCommentRow: Cancel keeps the comment
const fnSrc=s.slice(s.indexOf('async function toggleCommentRow'), s.indexOf('window.toggleCommentRow'));
let lineItems=[{_id:1,isComment:true,qty:0,unit:''}]; let ans=false;
const ctx={lineItems, showConfirm:async()=>ans, renderLI(){}, calcTotals(){}, setQQDirty(){}, _focusCommentInput(){}};
const f=new Function(...Object.keys(ctx), fnSrc+'; return toggleCommentRow;')(...Object.values(ctx));
(async()=>{
  await f(1); ok(lineItems[0].isComment===true,'Cancel keeps comment');
  ans=true; await f(1); ok(!lineItems[0].isComment && lineItems[0].qty===1,'OK makes item');
  console.log(`comment_line_done_r459: ${pass} passed, ${fail} failed`); if(fail) process.exit(1);
})();
