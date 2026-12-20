// r587: page-break spacer rows hide the table's side borders, so no thin strip shows above repeated column titles on pages 2+
const assert=require('assert'),fs=require('fs');
const Q=fs.readFileSync(__dirname+'/../js/quotes.js','utf8');
assert.ok(/colspan="99" style="height:'\+gap\+'px;padding:0;border:0;border-left:hidden;border-right:hidden;background:transparent"/.test(Q),'spacer td hides side borders');
console.log('r587: pdf spacer ok');
assert.ok(/var push = bot > pageEnd - \(pageEnd \* 0\.015 \+ 3\);/.test(Q), 'r589 rows end before the page line with room for drawing drift');
console.log('r589: drift room ok');
