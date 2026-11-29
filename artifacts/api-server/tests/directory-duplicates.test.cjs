const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/lib/directoryDuplicates.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const m = { exports: {} };
new Function("module", "exports", "require", js)(m, m.exports, require);
const { findZaboniDuplicate, foldName } = m.exports;

const oregano = { name: "Oregano pizza", nameAr: "بيتزا اورغانو", phone: "0992503149", lat: 34.730103, lon: 36.70473 };
const rs = [oregano, { name: "Mechial", nameAr: "ميشيال", phone: "0933000000", lat: 34.74, lon: 36.72 }];

test("a Zaboni restaurant is caught by phone, by name, or by a close name at the same spot", () => {
  assert.equal(findZaboniDuplicate({ nameAr: "اوريغانو", phone: "+963 992 503 149", lat: 34.70, lon: 36.60 }, rs), oregano, "same phone, any format");
  assert.equal(findZaboniDuplicate({ nameAr: "بيتزا أورغانو", lat: 34.70, lon: 36.60 }, rs), oregano, "same name, hamza folded");
  assert.equal(findZaboniDuplicate({ nameAr: "مطعم بيتزا اورغانو", lat: 34.7302, lon: 36.7048 }, rs), oregano, "«مطعم» dropped");
  assert.equal(findZaboniDuplicate({ nameAr: "اورغانو", lat: 34.7302, lon: 36.7048 }, rs), oregano, "part of the name, 15 m away");
});

test("a different place is not a duplicate", () => {
  assert.equal(findZaboniDuplicate({ nameAr: "فلافل أبو علي", phone: "0944111222", lat: 34.7302, lon: 36.7048 }, rs), null, "next door, other name and phone");
  assert.equal(findZaboniDuplicate({ nameAr: "اورغانو", lat: 34.80, lon: 36.80 }, rs), null, "same word far away is another shop");
  assert.equal(foldName("مطعم  الإطالية"), foldName("الاطاليه"));
});
