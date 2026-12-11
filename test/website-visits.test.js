import test from "node:test";
import assert from "node:assert/strict";
import { createWebsiteVisitTracker } from "../src/utils/websiteVisits.js";

function fixture({ blocked = false } = {}) {
  let time = Date.parse("2026-10-24T06:00:00Z");
  let sequence = 0;
  const storage = new Map();
  const calls = [];
  let fail = false;
  const browser = {
    crypto: { randomUUID: () => `550e8400-e29b-41d4-a716-${String(++sequence).padStart(12, "0")}` },
    sessionStorage: {
      getItem(key) { if (blocked) throw new Error("blocked"); return storage.get(key) ?? null; },
      setItem(key, value) { if (blocked) throw new Error("blocked"); storage.set(key, value); },
    },
    fetch: async (url, options) => { calls.push({ url, ...options }); if (fail) throw new Error("offline"); return { ok: true, json: async () => ({ success: true }) }; },
  };
  const tracker = () => createWebsiteVisitTracker({ apiBase: "https://fixture.invalid/", getWindow: () => browser, now: () => time });
  return { calls, browser, tracker, storage, tick: (ms) => { time += ms; }, setTime: (value) => { time = Date.parse(value); }, fail: (value) => { fail = value; } };
}

test("guest visit counts once across repeated renders and uses no Google tag or personal fields", async () => {
  const f = fixture();
  const track = f.tracker();
  await Promise.all([track(), track(), track()]);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].url, "https://fixture.invalid/api/website-visits/track");
  assert.equal(f.calls[0].credentials, "omit");
  assert.deepEqual(Object.keys(JSON.parse(f.calls[0].body)), ["visitId"]);
  assert.equal(f.calls[0].headers.Authorization, undefined);
  await track();
  assert.equal(f.calls.length, 1);
});
test("sign-in upgrades the same reference; refreshes do not create new requests, logout and account switches separate visits", async () => {
  const f = fixture();
  const track = f.tracker();
  const alice = { userId: "alice", accessToken: "token-a" };
  await track({ loading: true });
  assert.equal(f.calls.length, 0);
  await track();
  await track(alice);
  assert.equal(JSON.parse(f.calls[0].body).visitId, JSON.parse(f.calls[1].body).visitId);
  await track({ ...alice, accessToken: "refreshed-token" });
  assert.equal(f.calls.length, 2);
  await track({ userId: "bob", accessToken: "token-b" });
  assert.notEqual(JSON.parse(f.calls[1].body).visitId, JSON.parse(f.calls[2].body).visitId);
  await track();
  assert.notEqual(JSON.parse(f.calls[2].body).visitId, JSON.parse(f.calls[3].body).visitId);
  assert.equal(f.calls[1].headers.Authorization, "Bearer token-a");
});
test("reload reuses a tab reference for server deduplication; idle expiry and IST midnight create fresh sessions", async () => {
  const f = fixture();
  const track = f.tracker();
  await track();
  await f.tracker()();
  assert.equal(f.calls[0].body, f.calls[1].body);
  f.tick(30 * 60 * 1000);
  await track();
  assert.notEqual(f.calls[1].body, f.calls[2].body);
  f.setTime("2026-10-24T18:29:59Z");
  await track();
  f.tick(1000);
  await track();
  assert.notEqual(f.calls[3].body, f.calls[4].body);
});
test("activity keeps a session alive; hidden tabs, failed requests and blocked storage do not break shopping", async () => {
  const f = fixture({ blocked: true });
  const track = f.tracker();
  await track({ visible: false });
  assert.equal(f.calls.length, 0);
  f.fail(true);
  assert.equal(await track(), false);
  assert.equal(await track(), false);
  assert.equal(f.calls.length, 1);
  f.tick(30_000);
  f.fail(false);
  assert.equal(await track(), true);
  for (let i = 0; i < 5; i++) { f.tick(10 * 60 * 1000); await track(); }
  assert.equal(f.calls.length, 2);
  assert.equal(f.calls[0].body, f.calls[1].body);
  assert.equal(f.storage.size, 0);
});
test("corrupt session storage and unavailable browser APIs fail safely", async () => {
  const f = fixture();
  f.storage.set("cleanchops_website_visit_v1", "malformed");
  assert.equal(await f.tracker()(), true);
  assert.equal(await createWebsiteVisitTracker({ getWindow: () => undefined })(), false);
  assert.equal(await createWebsiteVisitTracker({ getWindow: () => { throw new Error("not a browser"); } })(), false);
});

test("a synchronously blocked fetch can recover rather than leaving the visit permanently pending", async () => {
  const f = fixture();
  const fetch = f.browser.fetch;
  f.browser.fetch = () => { throw new Error("blocked"); };
  const track = f.tracker();
  assert.equal(await track(), false);
  f.tick(30_000);
  f.browser.fetch = fetch;
  assert.equal(await track(), true);
});
