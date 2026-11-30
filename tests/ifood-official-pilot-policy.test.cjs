const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const ts = require("typescript");
const file = path.resolve(__dirname, "../src/lib/ifood/pilot-policy.ts");
const m = new Module(file, module);
m._compile(ts.transpileModule(fs.readFileSync(file, "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, file);
const { pilotAllows, pilotScope } = m.exports;
const scope = { IFOOD_ORDERS_ONLY: "true", IFOOD_PILOT_RESTAURANT_ID: "villa-fixture", IFOOD_PILOT_MERCHANT_ID: "merchant-fixture" };
const allowed = (op, env = {}, restaurant = "villa-fixture", merchant = "merchant-fixture") => pilotAllows(op, restaurant, merchant, { ...scope, ...env });
test("official pilot defaults to all operations disabled", () => {
  for (const op of ["receive", "accept", "dispatch"]) assert.equal(allowed(op), false);
});
test("receive only mirrors Gestor; never accepts or dispatches", () => {
  const env = { IFOOD_PILOT_RECEIVE_ENABLED: "true" };
  assert.equal(allowed("receive", env), true);
  assert.equal(allowed("accept", env), false);
  assert.equal(allowed("dispatch", env), false);
});
test("dispatch can be granted without acceptance", () => {
  const env = { IFOOD_PILOT_RECEIVE_ENABLED: "true", IFOOD_PILOT_DISPATCH_ENABLED: "true" };
  assert.equal(allowed("dispatch", env), true);
  assert.equal(allowed("accept", env), false);
});
test("future acceptance does not imply dispatch", () => {
  const env = { IFOOD_PILOT_RECEIVE_ENABLED: "true", IFOOD_PILOT_ACCEPT_ENABLED: "true" };
  assert.equal(allowed("accept", env), true);
  assert.equal(allowed("dispatch", env), false);
});
test("mutations require receiving and cutover pause overrides everything", () => {
  const enabled = { IFOOD_PILOT_ACCEPT_ENABLED: "true", IFOOD_PILOT_DISPATCH_ENABLED: "true" };
  assert.equal(allowed("accept", enabled), false);
  assert.equal(allowed("dispatch", enabled), false);
  for (const op of ["receive","accept","dispatch"]) assert.equal(allowed(op,{ ...enabled, IFOOD_PILOT_RECEIVE_ENABLED:"true", IFOOD_CUTOVER_PAUSED:"true" }),false);
});
test("other restaurant, merchant and incomplete config fail closed", () => {
  const env = { IFOOD_PILOT_RECEIVE_ENABLED:"true" };
  assert.equal(allowed("receive",env,"other"),false);
  assert.equal(allowed("receive",env,"villa-fixture","other"),false);
  assert.equal(allowed("receive",{...env, IFOOD_PILOT_MERCHANT_ID:""}),false);
  assert.equal(pilotScope({}),null);
});
test("legacy test mode is unchanged unless globally paused", () => {
  assert.equal(pilotAllows("receive","fixture","merchant",{}),true);
  assert.equal(pilotAllows("accept","fixture","merchant",{IFOOD_CUTOVER_PAUSED:"true"}),false);
});
