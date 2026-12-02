const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/lib/menuOrder.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const m = { exports: {} };
new Function("module", "exports", "require", js)(m, m.exports, require);
const { drinksLast, isDrinkSection } = m.exports;

const sections = (items) => [...new Set(items.map((i) => i.categoryAr))];

test("drinks go after the food, the food keeps its order", () => {
  const menu = [
    { id: 1, categoryAr: "المشروبات" },
    { id: 2, categoryAr: "ساندويش" },
    { id: 3, categoryAr: "عصائر" },
    { id: 4, categoryAr: "مناقيش" },
    { id: 5, categoryAr: "ساندويش" },
    { id: 6, categoryAr: "المشروبات" },
  ];
  const out = drinksLast(menu);
  assert.deepEqual(sections(out), ["ساندويش", "مناقيش", "المشروبات", "عصائر"]);
  assert.deepEqual(out.map((i) => i.id), [2, 4, 5, 1, 3, 6]);
});

test("a drinks-only café stays as it is", () => {
  const menu = [{ id: 1, categoryAr: "القهوة الساخنة" }, { id: 2, categoryAr: "ميلك شيك" }];
  assert.deepEqual(drinksLast(menu).map((i) => i.id), [1, 2]);
});

test("food sections are not mistaken for drinks", () => {
  assert.equal(isDrinkSection("الشاورما"), false);
  assert.equal(isDrinkSection("سلطات الفواكه"), false);
  assert.equal(isDrinkSection(null), false);
  assert.equal(isDrinkSection("مشروبات باردة"), true);
});
