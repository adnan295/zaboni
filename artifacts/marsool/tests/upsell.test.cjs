const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../utils/upsell.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const m = { exports: {} };
new Function("module", "exports", js)(m, m.exports);
const { pickUpsell, upsellKind, upsellPrice } = m.exports;

const item = (id, nameAr, price, extra = {}) => ({ id, nameAr, price, categoryAr: "", ...extra });

// Kalzone's real menu, trimmed.
const kalzone = [
  item("pizza", "بيتزا ببروني وسط", 590, { categoryAr: "البيتزا" }),
  item("water", "مياه (حجم صغير)", 40, { categoryAr: "المشروبات" }),
  item("laban", "لبن عيران 250 مل", 50, { categoryAr: "المشروبات" }),
  item("cola", "كينزا كولا 250 مل", 60, { categoryAr: "المشروبات" }),
  item("plate", "صحن بطاطا", 220, { categoryAr: "السندويش والوجبات" }),
  item("friesSandwich", "سندويشة بطاطا صمون مع مايونيز وكاتشب", 190, { categoryAr: "السندويش والوجبات" }),
  item("package", "باكيج تشكن بوتيتوس", 690, { categoryAr: "السندويش والوجبات" }),
];

test("cola first, then fries, then the other drinks", () => {
  assert.deepEqual(pickUpsell(kalzone, new Set(["pizza"])).map((i) => i.id), ["cola", "plate", "water", "laban"]);
});

test("never suggests what is already in the cart", () => {
  assert.deepEqual(pickUpsell(kalzone, new Set(["pizza", "cola"])).map((i) => i.id), ["water", "plate", "laban"]);
});

test("a fries sandwich or a meal is not a side", () => {
  assert.equal(upsellKind(kalzone.find((i) => i.id === "friesSandwich")), null);
  assert.equal(upsellKind(item("m", "وجبة بروستد مع بطاطا", 900)), null);
  assert.equal(upsellKind(item("k", "كاسة بطاطا", 100)), "fries");
});

test("a drink is known by its section or its name", () => {
  assert.equal(upsellKind(item("a", "ميلك شيك فريز", 300, { categoryAr: "ميلك شيك" })), "drink");
  assert.equal(upsellKind(item("b", "بيبسي تنك", 60, { categoryAr: "إضافات" })), "drink");
});

test("unavailable or free items are left out, and a restaurant with nothing shows nothing", () => {
  const menu = [item("c", "كولا", 60, { categoryAr: "المشروبات", isAvailable: false }), item("w", "مياه", 0, { categoryAr: "المشروبات" })];
  assert.deepEqual(pickUpsell(menu, new Set()), []);
  assert.deepEqual(pickUpsell([item("p", "بيتزا", 500)], new Set()), []);
});

test("at most six, and the deal price is the price", () => {
  const many = Array.from({ length: 10 }, (_, i) => item(`d${i}`, `عصير ${i}`, 50 + i, { categoryAr: "عصائر" }));
  assert.equal(pickUpsell(many, new Set()).length, 6);
  assert.equal(upsellPrice(item("x", "عصير", 100, { isDeal: true, dealPrice: 80 })), 80);
});
