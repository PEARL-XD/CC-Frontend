import test from "node:test";
import assert from "node:assert/strict";
import { cataloguePriceForItem, formatMenuPrice } from "../src/utils/cataloguePricing.js";
import { defaultSelectedSizeForItem, getPackPriceForItem } from "../src/utils/packPricing.js";

test("catalogue and quick add use the same one-kilo pack", () => {
  const item = { category: "Uncooked", price: 299, oldprice: 359 };
  assert.deepEqual(cataloguePriceForItem(item), {
    selectedSize: 1000, amount: 299, oldAmount: 359, unitLabel: "/ kg", caption: "Party Pack",
    quickAddPack: "Party Pack", readyToCook: false,
  });
  assert.equal(defaultSelectedSizeForItem(item), 250);
  assert.equal(getPackPriceForItem(item, 250), 84.75);
});

test("cooked items show their configured full portion, not an invented kilogram rate", () => {
  const curry = cataloguePriceForItem({ category: "Cooked", price: 499, cookedQuarterPrice: 149, cookedFullPrice: 499 });
  assert.equal(curry.amount, 499);
  assert.equal(curry.selectedSize, 1000);
  assert.equal(curry.unitLabel, "Full portion");
  assert.equal(curry.quickAddPack, "Full portion");

  const rice = cataloguePriceForItem({ category: "Cooked", pricingOptions: [
    { size: 200, label: "Half", price: 79 }, { size: 400, label: "Full", price: 149 },
  ] });
  assert.equal(rice.amount, 149);
  assert.equal(rice.selectedSize, 400);
  assert.equal(rice.unitLabel, "Full portion");
  assert.equal(rice.quickAddPack, "Full portion");

  const single = cataloguePriceForItem({ category: "Ready to Eat", pricingMode: "single", price: 8 });
  assert.equal(single.amount, 8);
  assert.equal(single.selectedSize, 0);
  assert.equal(single.unitLabel, null);
});

test("ready-to-cook cards hide size labels and round only the displayed prices", () => {
  const kebab = { category: "Ready to Cook", price: 179, oldprice: 219, pricingMode: "single" };
  const eggs = { category: "Ready to Cook", price: 259.25, oldprice: 289 };
  for (const item of [kebab, eggs]) {
    const display = cataloguePriceForItem(item);
    assert.equal(display.amount, item.price);
    assert.equal(display.oldAmount, item.oldprice);
    assert.equal(display.caption, null);
    assert.equal(display.unitLabel, null);
  }
  assert.equal(formatMenuPrice(eggs.price), "\u20b9259");
  assert.equal(getPackPriceForItem(eggs, defaultSelectedSizeForItem(eggs)), 259.25);
});
