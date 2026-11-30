const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/lib/ownerInsights.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const m = { exports: {} };
new Function("module", "exports", "require", js)(m, m.exports, (n) => (n === "@workspace/db" ? { pool: {} } : require(n)));
const { buildCallouts, restaurantFlag, courierFlag, parseOwnerPeriod } = m.exports;

const losses = { noCourier: 0, tooSlow: 0, changedMind: 0, wrongOrder: 0, foundElsewhere: 0, admin: 0, other: 0 };
const period = (f = {}) => ({
  funnel: { placed: 100, accepted: 95, pickedUp: 95, delivered: 92, cancelled: 8, losses, courierDrops: 0, adminTouched: 10, ...f },
  money: { courierSubscriptions: 0, customerSubscriptions: 0, discounts: 0, deliveryFees: 0, revenuePerDelivered: null },
  supportTickets: 0, oldAppOrders: 0, directoryOrders: 0,
});
const customers = { newCustomers: 0, returningCustomers: 0, cohortSize: 0, repeat30Percent: null, repeatAfterGoodPercent: null, repeatAfterLatePercent: null, repeatAfterCancelPercent: null, goodFirst: 0, lateFirst: 0, cancelledFirst: 0 };
const base = { days: 7, current: period(), previous: period(), thisWeek: null, hours: [], restaurants: [], couriers: [], customers, overallPickupMinutes: 10 };

test("period falls back to 7 days", () => {
  assert.equal(parseOwnerPeriod("28"), 28);
  assert.equal(parseOwnerPeriod("90"), 90);
  assert.equal(parseOwnerPeriod("14"), 7);
  assert.equal(parseOwnerPeriod(undefined), 7);
});

test("restaurant flags need 10 orders and compare with the overall pickup", () => {
  const r = { orders: 20, deliveredPercent: 95, pickupMinutes: 16, stars: 4.6, ratings: 10 };
  assert.equal(restaurantFlag(r, 10), "slow", "1.6× the usual wait");
  assert.equal(restaurantFlag({ ...r, orders: 9 }, 10), "normal", "too few orders to judge");
  assert.equal(restaurantFlag({ ...r, pickupMinutes: 11, stars: 3.2 }, 10), "low_rating");
  assert.equal(restaurantFlag({ ...r, pickupMinutes: 11, stars: 3.2, ratings: 4 }, 10), "normal", "4 ratings are not enough");
  assert.equal(restaurantFlag({ ...r, pickupMinutes: 7 }, 10), "strong");
  assert.equal(restaurantFlag({ ...r, pickupMinutes: 7, deliveredPercent: 85 }, 10), "normal", "fast but loses orders");
});

test("courier flags: low acceptance or more than 2 drops a week", () => {
  assert.equal(courierFlag({ offers: 40, acceptPercent: 20, drops: 0 }, 7), "weak");
  assert.equal(courierFlag({ offers: 40, acceptPercent: 70, drops: 3 }, 7), "weak", "3 drops in one week");
  assert.equal(courierFlag({ offers: 40, acceptPercent: 70, drops: 3 }, 28), "normal", "3 drops in four weeks");
  assert.equal(courierFlag({ offers: 5, acceptPercent: 10, drops: 0 }, 7), "normal", "5 offers are too few");
  assert.equal(courierFlag({ offers: 40, acceptPercent: 70, drops: 0 }, 7), "strong");
});

test("a low delivered rate and an hour without couriers are weak points", () => {
  const out = buildCallouts({
    ...base,
    current: period({ delivered: 70, cancelled: 30 }),
    hours: [{ hour: 14, orders: 20, ordersPerDay: 3, waitMinutes: 5, noCourierCancels: 6, activeCouriers: 2 }],
  });
  const keys = out.weak.map((c) => c.key);
  assert.ok(keys.includes("delivered_rate"));
  assert.ok(keys.includes("hour_supply"));
  assert.match(out.weak.find((c) => c.key === "hour_supply").title, /2 الضهر/);
});

test("an hour with few orders does not raise an alarm", () => {
  const out = buildCallouts({ ...base, hours: [{ hour: 3, orders: 2, ordersPerDay: 0.3, waitMinutes: 9, noCourierCancels: 2, activeCouriers: 0 }] });
  assert.equal(out.weak.length, 0);
});

test("growth and a good delivered rate are strong points; at most 3 of each", () => {
  const out = buildCallouts({
    ...base,
    current: period({ placed: 140, delivered: 130, cancelled: 5, adminTouched: 60 }),
    previous: period({ placed: 100 }),
    thisWeek: { weeksAgo: 0, orders: 40, waitMinutes: 4, pickupMinutes: 10, rideMinutes: 10, totalMinutes: 30, onTimePercent: 60 },
    customers: { ...customers, cohortSize: 30, repeat30Percent: 15 },
    restaurants: [{ name: "بروستد", orders: 30, deliveredPercent: 80, pickupMinutes: 20, stars: 4, ratings: 10, repeatPercent: 20, flag: "slow" }],
  });
  assert.ok(out.strong.some((c) => c.key === "growth"));
  assert.ok(out.strong.some((c) => c.key === "delivered_rate"));
  assert.equal(out.weak.length, 3, "six weak signals, only the three most serious shown");
  for (let i = 1; i < out.weak.length; i++) assert.ok(out.weak[i - 1].score >= out.weak[i].score);
});

test("the delivery fee never counts as our money in the callouts", () => {
  const out = buildCallouts(base);
  for (const c of [...out.weak, ...out.strong]) assert.doesNotMatch(c.title + c.detail, /أجرة/);
});
