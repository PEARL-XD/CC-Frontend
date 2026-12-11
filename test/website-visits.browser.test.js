/* global process */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";

const env = process.env;
const playwright = await import(env.PLAYWRIGHT_MODULE ? pathToFileURL(env.PLAYWRIGHT_MODULE).href : "playwright").catch(() => null);
const options = { skip: !playwright && "Install Playwright or set PLAYWRIGHT_MODULE to run browser checks." };
const baseURL = env.POLICY_TEST_BASE_URL || "https://localhost:5177";
let browser;
before(async () => { if (playwright) browser = await playwright.chromium.launch({ headless: true, channel: env.PW_BROWSER_CHANNEL || "chrome" }); });
after(async () => { await browser?.close(); });

test("guest download-page visits and signed-in visits are sent once, even with declined Google consent", options, async () => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const visits = new Map();
  const calls = [];
  let signedIn = false;
  const userId = "aaaaaaaaaaaaaaaaaaaaaaaa";
  await context.route(/googletagmanager\.com|googleadservices\.com|googlesyndication\.com|accounts\.google\.com/, (route) => route.abort());
  await context.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const respond = (body, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "Access-Control-Allow-Origin": baseURL, "Access-Control-Allow-Credentials": "true" }, body: JSON.stringify(body) });
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": baseURL, "Access-Control-Allow-Headers": "authorization,content-type", "Access-Control-Allow-Methods": "POST,GET,OPTIONS", "Access-Control-Allow-Credentials": "true" } });
    if (path === "/api/refresh-token") return respond(signedIn ? { accessToken: "fixture-token" } : {}, signedIn ? 200 : 401);
    if (path === "/api/login") { signedIn = true; return respond({ accessToken: "fixture-token" }); }
    if (path === "/api/me") return respond({ user: { _id: userId, name: "Alice", phone: "1234567890", role: "user" } });
    if (path === "/api/cart") return respond({ cart: [] });
    if (path === "/api/items") return respond([]);
    if (path === "/api/storefront") return respond({ settings: { storeOpen: true } });
    if (path === "/api/website-visits/track") {
      const payload = request.postDataJSON();
      const owner = request.headers().authorization ? userId : null;
      calls.push({ payload, owner });
      visits.set(payload.visitId, owner || visits.get(payload.visitId) || null);
      return respond({ success: true, dateKey: "2026-10-24" });
    }
    return respond({});
  });
  const page = await context.newPage();
  try {
    const firstVisit = page.waitForResponse((response) => response.url().includes("/website-visits/track"));
    await page.goto(`${baseURL}/download`, { waitUntil: "domcontentloaded" });
    await firstVisit;
    assert.equal(calls.length, 1, "StrictMode must not send duplicate visit requests");
    assert.equal(calls[0].owner, null);
    await page.getByRole("button", { name: "Decline optional", exact: true }).click();
    await page.getByRole("link", { name: /Continue on web/ }).click();
    await page.goto(`${baseURL}/login`);
    await page.getByPlaceholder("9876543210").fill("9876543210");
    await page.getByPlaceholder("Enter your password").fill("fixture-password");
    const upgraded = page.waitForResponse((response) => response.url().includes("/website-visits/track") && response.request().headers().authorization);
    await page.getByRole("button", { name: /Login|Sign in/i }).click();
    await upgraded;
    assert.equal(visits.size, 1);
    assert.equal([...visits.values()][0], userId);
    assert.deepEqual(Object.keys(calls.at(-1).payload), ["visitId"]);
    await page.reload();
    await page.getByRole("button", { name: "Privacy choices", exact: true }).waitFor();
    assert.equal(visits.size, 1);
    assert.equal(await page.evaluate(() => window.cleanChopsConsent.read()), false);
  } finally { await context.close(); }
});
