const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const { PGlite } = require("@electric-sql/pglite");

const load = (file, stubs) => {
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/lib", file), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const m = { exports: {} };
  new Function("module", "exports", "require", js)(m, m.exports, (n) => stubs[n] ?? require(n));
  return m.exports;
};

async function setup() {
  const pg = new PGlite();
  await pg.exec(`
    CREATE TABLE users (id text primary key, name text, phone text, role text, is_online boolean, is_blocked boolean default false, courier_location_updated_at timestamptz);
    CREATE TABLE orders (id text primary key, status text, courier_id text default '');
    CREATE TABLE courier_online_sessions (id serial, courier_id text, started_at timestamptz default now(), ended_at timestamptz);
    CREATE TABLE system_settings (key text primary key, value text, updated_at timestamptz);
  `);
  const pool = {
    query: (sql, p = []) => (sql.includes(";") && !p.length
      ? pg.exec(sql).then((r) => r[r.length - 1])
      : pg.query(sql, p).then((r) => ({ ...r, rowCount: r.affectedRows ?? r.rows.length }))),
  };
  const pushes = [];
  const offline = [];
  const P = load("courierPresence.ts", {
    "@workspace/db": { pool },
    "./push": { sendPushToUsers: async (ids, title) => { pushes.push({ title, ids: [...ids].sort() }); } },
    "./courierActivity": { recordAvailability: async (id, on) => { offline.push([id, on]); } },
    "./logger": { logger: { info() {}, warn() {} } },
  });
  await P.ensureCourierPresenceSchema();
  return { pg, P, pushes, offline };
}

const online = async (pg) => (await pg.query(`SELECT id FROM users WHERE is_online ORDER BY id`)).rows.map((r) => r.id);

test("only free couriers quiet for 3 hours are asked, once", async () => {
  const { pg, P, pushes } = await setup();
  await pg.exec(`INSERT INTO users VALUES
    ('fresh','a','1','courier',true,false,now() - interval '5 min'),
    ('recent','e','5','courier',true,false,now() - interval '2 hour'),
    ('quiet','b','2','courier',true,false,now() - interval '4 hour'),
    ('busy','c','3','courier',true,false,now() - interval '4 hour'),
    ('off','d','4','courier',false,false,now() - interval '4 hour');
    INSERT INTO orders VALUES ('o1','picked_up','busy');`);
  assert.deepEqual((await P.runPresenceCheck()).asked, ["quiet"]);
  assert.deepEqual(pushes, [{ title: P.ASK_TITLE, ids: ["quiet"] }]);
  assert.deepEqual((await P.runPresenceCheck()).asked, [], "not asked again while the question is open");
});

test("opening the app answers; silence for 10 minutes switches the courier off", async () => {
  const { pg, P, pushes, offline } = await setup();
  P.resetPresenceMarks();
  await pg.exec(`INSERT INTO users VALUES
    ('answers','a','1','courier',true,false,now() - interval '4 hour'),
    ('silent','b','2','courier',true,false,now() - interval '4 hour');`);
  await P.runPresenceCheck();
  P.markCourierActive("answers");
  await new Promise((r) => setTimeout(r, 30));
  await pg.exec(`UPDATE courier_presence_checks SET asked_at = now() - interval '11 min'`);
  const run = await P.runPresenceCheck();
  assert.deepEqual(run.switchedOff, ["silent"]);
  assert.deepEqual(await online(pg), ["answers"]);
  assert.deepEqual(offline, [["silent", false]], "the online session is closed too");
  assert.equal(pushes.at(-1).title, P.OFF_TITLE);
});

test("switching the check off stops it", async () => {
  const { pg, P } = await setup();
  await pg.exec(`INSERT INTO users VALUES ('quiet','b','2','courier',true,false,now() - interval '4 hour')`);
  await P.setPresenceCheckEnabled(false);
  assert.equal(await P.getPresenceCheckEnabled(), false);
  assert.deepEqual(await P.runPresenceCheck(), { asked: [], switchedOff: [] });
});

test("the live board shows quiet couriers apart from the ones surely there", () => {
  const { splitCouriers } = load("opsLive.ts", { "@workspace/db": { pool: {} }, "./courierPresence": { FRESH_MINUTES: 10, LAST_HEARD_SQL: "" } });
  const c = (id, quietMinutes, activeOrders = 0) => ({ id, name: id, phone: "", activeOrders, todayDeliveries: 0, quietMinutes, asked: false, missedOffers: 0 });
  const out = splitCouriers([c("here", 3), c("pocket", 25), c("never", null), c("riding", 90, 1)]);
  assert.deepEqual(out.free.map((x) => x.id), ["here"]);
  assert.deepEqual(out.busy.map((x) => x.id), ["riding"], "a courier with an order is working whatever the clock");
  assert.deepEqual(out.quiet.map((x) => x.id), ["never", "pocket"], "never heard from first");
});
