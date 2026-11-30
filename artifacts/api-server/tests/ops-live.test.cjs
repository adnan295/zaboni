const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/lib/opsLive.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const m = { exports: {} };
new Function("module", "exports", "require", js)(m, m.exports, (n) => (n === "@workspace/db" ? { pool: {} } : n === "./courierPresence" ? { FRESH_MINUTES: 10, LAST_HEARD_SQL: "" } : require(n)));
const { needsCall, splitLive } = m.exports;

const order = (o) => ({
  id: "x", orderText: "", restaurantName: "", restaurantNote: null, restaurantPhone: null, address: "", orderType: "restaurant",
  placeName: null, total: null, createdAt: new Date().toISOString(), ageMinutes: 0, prepStartedAt: null, adminOrderedAt: null,
  customerName: null, customerPhone: null, status: "searching", courierId: null, courierName: null, courierPhone: null,
  statusSince: new Date().toISOString(), ...o,
});

test("a searching order needs a call once the customer was told it is being prepared", () => {
  assert.equal(needsCall(order({ prepStartedAt: new Date().toISOString(), ageMinutes: 1 }), 3), true);
});

test("or once it waited longer than the alert setting", () => {
  assert.equal(needsCall(order({ ageMinutes: 2 }), 3), false);
  assert.equal(needsCall(order({ ageMinutes: 3 }), 3), true);
});

test("no call once staff ordered it, or once a courier has it", () => {
  assert.equal(needsCall(order({ ageMinutes: 9, adminOrderedAt: new Date().toISOString() }), 3), false);
  assert.equal(needsCall(order({ ageMinutes: 9, status: "accepted" }), 3), false);
});

test("the board puts the longest-waiting call first and the rest in their lists", () => {
  const out = splitLive([
    order({ id: "new", ageMinutes: 1 }),
    order({ id: "late", ageMinutes: 8 }),
    order({ id: "later", ageMinutes: 12 }),
    order({ id: "ride", status: "picked_up", statusSince: "2026-11-30T10:00:00Z" }),
    order({ id: "ride2", status: "accepted", statusSince: "2026-11-30T09:00:00Z" }),
  ], 3);
  assert.deepEqual(out.needsCall.map((o) => o.id), ["later", "late"]);
  assert.deepEqual(out.searching.map((o) => o.id), ["new"]);
  assert.deepEqual(out.moving.map((o) => o.id), ["ride2", "ride"], "the one on the move longest first");
});
