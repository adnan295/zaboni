const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

const src = fs.readFileSync(path.join(__dirname, "../src/lib/apkDownloads.ts"), "utf8");
const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const m = { exports: {} };
const fakeRequire = (id) => (id === "@workspace/db" ? { pool: {} } : { logger: { warn() {} } });
new Function("module", "exports", "require", js)(m, m.exports, fakeRequire);
const { isFreshDownload } = m.exports;

test("a plain download or a range from byte 0 counts", () => {
  assert.equal(isFreshDownload(undefined), true);
  assert.equal(isFreshDownload("bytes=0-"), true);
  assert.equal(isFreshDownload("bytes=0-1023"), true);
});

test("a resumed download does not count again", () => {
  assert.equal(isFreshDownload("bytes=5242880-"), false);
});
