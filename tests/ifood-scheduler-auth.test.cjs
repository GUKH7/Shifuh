const { test } = require("node:test");
const assert = require("node:assert/strict");
const { authorizeIfoodScheduler } = require("../src/lib/ifood/scheduler-auth.ts");

const official = {
  official: true,
  officialSecret: "fixture-official-cron",
  legacySecret: "fixture-legacy-cron",
  production: true,
};

test("official cron requires its exclusive bearer", () => {
  assert.equal(authorizeIfoodScheduler("Bearer fixture-official-cron", official), true);
  assert.equal(authorizeIfoodScheduler("Bearer fixture-legacy-cron", official), false);
  assert.equal(authorizeIfoodScheduler(null, official), false);
  assert.equal(authorizeIfoodScheduler("Bearer fixture-official-croN", official), false);
});

test("official cron fails closed when its secret is missing or shared", () => {
  for (const officialSecret of [undefined, " ", official.legacySecret]) {
    assert.equal(authorizeIfoodScheduler("Bearer fixture-legacy-cron", { ...official, officialSecret, production: false }), false);
  }
});

test("legacy route authorization remains compatible", () => {
  const legacy = { ...official, official: false };
  assert.equal(authorizeIfoodScheduler("Bearer fixture-legacy-cron", legacy), true);
  assert.equal(authorizeIfoodScheduler("Bearer fixture-official-cron", legacy), false);
  assert.equal(authorizeIfoodScheduler(null, { ...legacy, legacySecret: undefined }), false);
  assert.equal(authorizeIfoodScheduler(null, { ...legacy, legacySecret: undefined, production: false }), true);
});
