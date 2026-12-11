/* global process */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { readFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

const env = process.env;
const playwright = await import(env.PLAYWRIGHT_MODULE ? pathToFileURL(env.PLAYWRIGHT_MODULE).href : "playwright").catch(() => null);
const options = { skip: !playwright && "Set PLAYWRIGHT_MODULE to run catalogue layout checks." };
const baseURL = env.POLICY_TEST_BASE_URL || "https://localhost:5177";
let browser;
before(async () => {
  if (playwright) browser = await playwright.chromium.launch({ headless: true, ...(env.PW_BROWSER_CHANNEL ? { channel: env.PW_BROWSER_CHANNEL } : {}) });
});
after(async () => { await browser?.close(); });

const items = [
  { _id: "chicken", name: "Chicken curry cut", desc: "Your everyday kitchen favourite.", price: 299, img: "/fixture.webp" },
  { _id: "long", name: "Specially prepared boneless chicken breast with a very long product name", desc: "Carefully prepared for your kitchen. A longer description should stay compact without pushing the price away from the product.", price: 400, img: "/fixture.webp", category: "Uncooked" },
  { _id: "missing", name: "Mutton curry cut", desc: "", price: 800, img: "/missing-image.webp", category: "Uncooked" },
  { _id: "sold", name: "Fish fillet", desc: "Boneless cuts.", price: 600, isOutOfStock: true, img: "/fixture.webp", category: "Uncooked" },
  { _id: "wings", name: "Chicken wings", desc: "Made for your favourite marinade.", price: 240, img: "/fixture.webp", category: "Uncooked" },
];

const cooked = [
  { _id: "curry", name: "Chicken Curry", pricingMode: "cooked", price: 499, cookedQuarterPrice: 149, cookedFullPrice: 499 },
  { _id: "rice", name: "White Cooked Rice", pricingMode: "rtc", price: 79, pricingOptions: [
    { size: 200, label: "half", price: 79 }, { size: 400, label: "full", price: 149 },
  ] },
];

const readyToCook = [
  { _id: "eggs", name: "Egg Tray", desc: "Tray of 30 eggs", pricingMode: "single", price: 259.25, oldprice: 289, img: "/fixture.webp" },
  { _id: "marinated", name: "Marinated Chicken", pricingMode: "rtc", price: 149, pricingOptions: [
    { size: 200, label: "200g", rangeLabel: "Good for 1-2", price: 129 },
    { size: 400, label: "400g", price: 229 },
  ] },
];

async function openCatalogue(width, { scale = 1, fontScale = 1, holdAdd = false, holdStorefront = false, failItems = false, malformedItems = false, emptyItems = false, path = "/category/uncooked" } = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width, height: 900 }, deviceScaleFactor: scale });
  const page = await context.newPage();
  const errors = [];
  let addCount = 0;
  let releaseAdd;
  let addedItem;
  let itemsRecovered = false;
  let releaseStorefront;
  const storefrontGate = new Promise((resolve) => { releaseStorefront = resolve; });
  const addGate = new Promise((resolve) => { releaseAdd = resolve; });
  page.on("pageerror", (error) => errors.push(error.message));
  await page.addInitScript(() => localStorage.setItem("cleanchops_ad_measurement_v1", JSON.stringify({ version: 1, allowed: false, updatedAt: Date.now() })));
  await page.route(/googletagmanager|googleadservices|doubleclick/, (route) => route.abort());
  const photo = await readFile(new URL("../src/assets/images/raw.webp", import.meta.url));
  await page.route("**/fixture.webp", (route) => route.fulfill({ contentType: "image/webp", body: photo }));
  await page.route("**/missing-image.webp", (route) => route.fulfill({ status: 404, body: "" }));
  await page.route("**/api/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    let data = {};
    if (path.endsWith("/refresh-token")) data = { accessToken: "test-token" };
    else if (path.endsWith("/me")) data = { user: { _id: "catalogue-user", name: "Test", role: "user" } };
    else if (path.endsWith("/items")) {
      if ((failItems || malformedItems) && !itemsRecovered) {
        return route.fulfill({ status: failItems ? 503 : 200, contentType: "application/json", body: JSON.stringify(failItems ? { error: "Unavailable" } : [{ title: "Uncooked", articles: {} }]) });
      }
      data = emptyItems ? [] : [
        { title: "Uncooked", articles: items },
        { title: "Cooked", articles: cooked },
        { title: "Ready to Cook", articles: readyToCook },
      ];
    }
    else if (path.endsWith("/storefront")) {
      if (holdStorefront) await storefrontGate;
      data = { settings: { storeOpen: true } };
    }
    else if (path.endsWith("/cart/add")) {
      addCount++;
      addedItem = route.request().postDataJSON();
      if (holdAdd) await addGate;
      const product = [...items, ...cooked, ...readyToCook].find((item) => item._id === addedItem._id);
      const option = product?.pricingOptions?.find(({ size }) => size === addedItem.selectedSize);
      data = { cart: [{ ...product, ...addedItem, price: option?.price ?? product?.price ?? 0 }] };
    } else if (path.endsWith("/cart")) data = { cart: [] };
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(data) });
  });
  await page.goto(`${baseURL}${path}`, { waitUntil: "domcontentloaded" });
  if (fontScale !== 1) await page.addStyleTag({ content: `html { font-size: ${16 * fontScale}px; }` });
  if (failItems || malformedItems) await page.getByText("Could not load the menu right now. Please try again.", { exact: true }).waitFor();
  else await page.getByRole("heading", { name: path === "/home" ? "Good food starts with good choices." : "Explore the menu" }).waitFor();
  return { page, context, errors, releaseAdd, releaseStorefront, recoverItems() { itemsRecovered = true; }, get addCount() { return addCount; }, get addedItem() { return addedItem; } };
}

for (const width of [320, 360, 390, 430, 768, 1440]) {
  test(`catalogue cards fit ${width}px with compact content and accessible controls`, options, async () => {
    const { page, context, errors } = await openCatalogue(width, { scale: width === 390 ? 3 : 1 });
    try {
      const dimensions = await page.locator(".cc-product-card").evaluateAll((cards) => cards.map((card) => {
        const rect = card.getBoundingClientRect();
        const copy = card.querySelector(".cc-product-copy").getBoundingClientRect();
        const bottom = card.querySelector(".cc-product-bottom").getBoundingClientRect();
        const button = card.querySelector("button").getBoundingClientRect();
        return { x: rect.x, right: rect.right, width: rect.width, height: rect.height, gap: bottom.top - copy.bottom, tap: button.height };
      }));
      for (const card of dimensions) {
        assert.ok(card.x >= 0 && card.right <= width, JSON.stringify(card));
        assert.ok(card.gap <= 12, `Unnecessary content gap: ${card.gap}`);
        assert.ok(card.tap >= 44);
      }
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "The entire page must fit the viewport");
      assert.equal(await page.locator(".cc-product-price strong").first().innerText(), "₹299");
      assert.equal((await page.locator(".cc-price-unit").first().innerText()).trim(), "/ kg");
      assert.equal(await page.getByRole("button", { name: "Fish fillet unavailable" }).isDisabled(), true);
      await page.getByRole("img", { name: "Mutton curry cut: image unavailable" }).waitFor();
      assert.deepEqual(errors, []);
      if (env.UI_PREVIEW_DIR) {
        await mkdir(env.UI_PREVIEW_DIR, { recursive: true });
        await page.screenshot({ path: join(env.UI_PREVIEW_DIR, `web-catalogue-${width}.png`), fullPage: true });
      }
    } finally { await context.close(); }
  });
}

test("large browser text reflows without overflowing card controls", options, async () => {
  const { page, context, errors } = await openCatalogue(390, { fontScale: 1.5 });
  try {
    assert.equal(await page.locator(".cc-product-card").evaluateAll((cards) => cards.every((card) => card.scrollWidth <= card.clientWidth + 1)), true);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

test("Add shows pending state, sends one request and preserves customization", options, async () => {
  const run = await openCatalogue(390, { holdAdd: true });
  try {
    const button = run.page.getByRole("button", { name: "Add Chicken curry cut (Party Pack) to cart", exact: true });
    const request = run.page.waitForRequest((request) => request.url().endsWith("/cart/add"));
    await button.click();
    await request;
    await run.page.waitForFunction(() => document.querySelector('.cc-add-button[aria-busy="true"]'));
    assert.equal(await button.isDisabled(), true);
    assert.equal(run.addCount, 1);
    assert.equal(run.addedItem.selectedSize, 1000);
    assert.equal(run.addedItem.price, undefined, "Server, not the browser, sets the actual charge");
    run.releaseAdd();
    await run.page.getByText("Item added to cart", { exact: true }).waitFor();
    assert.equal(await run.page.getByRole("link", { name: "Customize Chicken curry cut", exact: true }).getAttribute("href"), "/product/chicken");
    assert.deepEqual(run.errors, []);
  } finally { run.releaseAdd(); await run.context.close(); }
});

test("ready-to-cook cards show their whole-rupee prices without fictitious weights", options, async () => {
  const run = await openCatalogue(320, { path: "/category/ready-to-cook" });
  const { page, context, errors } = run;
  try {
    const card = page.getByRole("article", { name: "Egg Tray" });
    assert.equal(await card.locator("strong").innerText(), "\u20b9259");
    assert.equal(await card.locator("del").innerText(), "\u20b9289");
    assert.equal(await card.locator(".cc-product-pack, .cc-price-unit").count(), 0);
    assert.doesNotMatch(await card.innerText(), /200|Good for/i);
    const marinated = page.getByRole("article", { name: "Marinated Chicken" });
    assert.equal(await marinated.locator("strong").innerText(), "\u20b9129");
    assert.equal(await marinated.locator(".cc-product-pack, .cc-price-unit").count(), 0);
    assert.doesNotMatch(await marinated.innerText(), /200|Good for/i);
    await card.getByRole("button", { name: "Add Egg Tray to cart" }).click();
    await page.getByText("Item added to cart", { exact: true }).waitFor();
    assert.equal(run.addedItem.selectedSize, 0);
    assert.deepEqual(errors, []);
  } finally { await context.close(); }
});

for (const [name, size, price] of [["Chicken Curry", 1000, 499], ["White Cooked Rice", 400, 149]]) {
  test(`quick add selects the displayed full portion for ${name}`, options, async () => {
    const run = await openCatalogue(390, { path: "/category/cooked" });
    try {
      const card = run.page.getByRole("article", { name });
      assert.equal(await card.locator("strong").innerText(), `\u20b9${price}`);
      assert.equal((await card.locator(".cc-price-unit").innerText()).trim(), "Full portion");
      await card.getByRole("button", { name: `Add ${name} (Full portion) to cart` }).click();
      await run.page.getByText("Item added to cart", { exact: true }).waitFor();
      assert.equal(run.addedItem.selectedSize, size);
      assert.equal(run.addedItem.price, undefined);
    } finally { await run.context.close(); }
  });
}

test("category landing page fits a narrow phone", options, async () => {
  const { page, context, errors } = await openCatalogue(320, { path: "/home" });
  try {
    assert.equal(await page.locator(".cc-category-tile").evaluateAll((cards) => cards.every((card) => card.getBoundingClientRect().right <= 320)), true);
    assert.deepEqual(errors, []);
    if (env.UI_PREVIEW_DIR) await page.screenshot({ path: join(env.UI_PREVIEW_DIR, "web-home-320.png"), fullPage: true });
  } finally { await context.close(); }
});

for (const path of ["/home", "/category/uncooked"]) {
  test(`${path}: optional storefront data never blocks the menu`, options, async () => {
    const run = await openCatalogue(320, { path, holdStorefront: true });
    try {
      await run.page.locator(path === "/home" ? ".cc-category-tile" : ".cc-product-card").first().waitFor({ timeout: 3000 });
      assert.deepEqual(run.errors, []);
    } finally { run.releaseStorefront(); await run.context.close(); }
  });

  for (const failure of ["HTTP error", "malformed data"]) {
    test(`${path}: ${failure} shows recovery and retry restores the menu`, options, async () => {
      const run = await openCatalogue(320, { path, failItems: failure === "HTTP error", malformedItems: failure === "malformed data" });
      try {
        assert.equal(await run.page.locator(".cc-product-card, .cc-category-tile").count(), 0);
        run.recoverItems();
        await run.page.getByRole("button", { name: "Try again", exact: true }).click();
        await run.page.locator(path === "/home" ? ".cc-category-tile" : ".cc-product-card").first().waitFor();
        assert.equal(await run.page.getByText("Could not load the menu right now. Please try again.", { exact: true }).count(), 0);
        assert.deepEqual(run.errors, []);
      } finally { await run.context.close(); }
    });
  }
}

test("an empty menu is explained instead of leaving a blank category area", options, async () => {
  const run = await openCatalogue(320, { path: "/home", emptyItems: true });
  try {
    await run.page.getByText("The menu is being updated. Please check back soon.", { exact: true }).waitFor();
    assert.deepEqual(run.errors, []);
  } finally { await run.context.close(); }
});
