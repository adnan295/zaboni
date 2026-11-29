const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, "../src/lib/whatsappAck.ts"), "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const m = { exports: {} };
new Function("module", "exports", "require", js)(m, m.exports, require);

test("a top-level <status> is acked like Baileys acks its other stanzas, with no error code", () => {
  assert.deepEqual(
    m.exports.statusAck({ tag: "status", attrs: { id: "ABC", from: "123@s.whatsapp.net", participant: "9@lid", type: "x" } }),
    { tag: "ack", attrs: { id: "ABC", to: "123@s.whatsapp.net", class: "status", participant: "9@lid", type: "x" } },
  );
  assert.equal(m.exports.statusAck({ tag: "status", attrs: { from: "1@s.whatsapp.net" } }), null, "no id: nothing to ack");
  assert.equal(m.exports.statusAck({ tag: "message", attrs: { id: "1", from: "2" } }), null);
});
