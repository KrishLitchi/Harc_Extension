// node dev/test-ask.js
const assert = require("assert");
const kb = require("../kb.js").HAKB;
global.HAKB = kb;
const A = require("../ask.js");
let r = A.search("what ports does the delegate need", { kb, limit: 3 });
assert.ok(r.length && /delegate/i.test(r[0].title + r[0].answer), JSON.stringify(r[0]));
r = A.search("OPA policies", { kb, limit: 3 });
assert.ok(r.some((x) => /opa|polic/i.test(x.title)), "best practice found");
assert.deepStrictEqual(A.search("", { kb }), []);
const qs = A.questionsIn("Sam: so how do we roll back a bad deploy?\nMe: good question\nSam: thanks for joining", 5);
assert.ok(qs.length === 1 && /roll back/.test(qs[0]), JSON.stringify(qs));
console.log("ask ok");
