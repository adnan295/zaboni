const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/lib/legacyNudge.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function load({ enabled, claimed, sendOk = true, sentToday = 0 }) {
  const queries = [];
  const sent = [];
  const pool = {
    query: async (sql, args) => {
      queries.push(sql.trim().split(/\s+/).slice(0, 2).join(" "));
      if (/FROM system_settings/.test(sql)) return { rows: [{ value: JSON.stringify({ enabled }) }] };
      if (/INTERVAL '1 day'/.test(sql)) return { rows: [{ n: sentToday }] };
      if (/legacy_wa_sent_at = NOW\(\)/.test(sql)) return { rows: claimed ? [{ phone: "+963933123456", name: "سامر علي" }] : [] };
      return { rows: [] };
    },
  };
  const stubs = {
    "@workspace/db": { pool },
    "./appVersion": { OLD_APP: "old" },
    "./logger": { logger: { info() {}, warn() {} } },
    "./whatsapp": { whatsappManager: { sendMessage: async (phone, text) => { sent.push({ phone, text }); return sendOk; } } },
  };
  const m = { exports: {} };
  new Function("module", "exports", "require", js)(m, m.exports, (id) => stubs[id] ?? require(id));
  return { m: m.exports, queries, sent };
}

const order = { id: "o1", userId: "u1", restaurantName: "OTACOS" };

test("the message explains the «searching» screen and links to the stores", () => {
  const { m } = load({ enabled: true, claimed: true });
  const t = m.legacyNudgeText("OTACOS", "سامر علي");
  assert.match(t, /أهلين سامر/);
  assert.match(t, /\*OTACOS\*/);
  assert.match(t, /يتم البحث عن مندوب قريب منك/, "the exact title the old screen shows");
  assert.doesNotMatch(t, /المطعم عم يحضّر/, "never claims the restaurant started before anyone called it");
  assert.match(t, /https:\/\/zaboni\.site\n/);
  assert.doesNotMatch(t, /المندوب استلم/, "never claims a courier that does not exist");
});

test("off: nothing is claimed or sent", async () => {
  const { m, sent, queries } = load({ enabled: false, claimed: true });
  assert.equal(await m.nudgeLegacyCustomer(order), false);
  assert.equal(sent.length, 0);
  assert.ok(!queries.some((q) => q.startsWith("UPDATE")));
});

test("on: sends once to an old-app customer; nothing for others or within the week", async () => {
  const a = load({ enabled: true, claimed: true });
  assert.equal(await a.m.nudgeLegacyCustomer(order), true);
  assert.equal(a.sent.length, 1);
  assert.equal(a.sent[0].phone, "+963933123456");
  const b = load({ enabled: true, claimed: false });
  assert.equal(await b.m.nudgeLegacyCustomer(order), false);
  assert.equal(b.sent.length, 0);
});

test("WhatsApp down: the claim is released so the next order can try again", async () => {
  const { m, queries } = load({ enabled: true, claimed: true, sendOk: false });
  assert.equal(await m.nudgeLegacyCustomer(order), false);
  assert.equal(queries.filter((q) => q.startsWith("UPDATE")).length, 2);
});

test("never more than 30 a day in total", async () => {
  const { m, sent } = load({ enabled: true, claimed: true, sentToday: 30 });
  assert.equal(await m.nudgeLegacyCustomer(order), false);
  assert.equal(sent.length, 0);
});

test("when a courier takes the order first, the invite says so and never mentions the searching screen", () => {
  const { m } = load({ enabled: true, claimed: true });
  const t = m.legacyNudgeText("OTACOS", "مايا سويدان", "accepted");
  assert.match(t, /مرحبا مايا/);
  assert.match(t, /صار مع مندوبنا ورايح عالمطعم/);
  assert.match(t, /https:\/\/zaboni\.site\n/);
  assert.doesNotMatch(t, /يتم البحث عن مندوب/);
});
