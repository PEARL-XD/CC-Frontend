import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers";
import { createCartStore } from "../src/utils/cartStore.js";

const item = { _id: "chicken", selectedSize: 500, quantity: 1, price: 120, name: "Chicken" };
const tick = () => new Promise((resolve) => setImmediate(resolve));
function fixture(initial = [item]) {
  let cart = structuredClone(initial);
  const calls = [];
  const pending = [];
  const store = createCartStore(async (path, payload, token) => {
    calls.push({ path, payload, token });
    if (path === "/cart") return { cart: structuredClone(cart) };
    return new Promise((resolve, reject) => pending.push({ path, payload, resolve, reject }));
  });
  store.setSession("alice", "token");
  return { store, calls, pending, resolve(cartItems) { cart = structuredClone(cartItems); pending.shift().resolve({ cart }); } };
}

test("rapid cart edits remain optimistic and are saved in order instead of dropped", async () => {
  const f = fixture();
  await f.store.reload();
  const a = f.store.updateQuantity("chicken", 500, 2);
  const b = f.store.updateQuantity("chicken", 500, 3);
  await tick();
  assert.equal(f.pending.length, 1);
  assert.equal(f.store.getSnapshot().cartItems[0].quantity, 3);
  f.resolve([{ ...item, quantity: 2 }]);
  await a;
  assert.equal(f.store.getSnapshot().cartItems[0].quantity, 3);
  assert.equal(f.store.getSnapshot().syncing, true);
  f.resolve([{ ...item, quantity: 3 }]);
  assert.equal(await b, true);
  assert.equal(f.store.getSnapshot().syncing, false);
  assert.deepEqual(f.calls.filter((c) => c.payload).map((c) => c.payload.quantity), [2, 3]);
});

test("failed edits roll back only their own change, preserving later pending edits", async () => {
  const f = fixture();
  await f.store.reload();
  const a = f.store.updateQuantity("chicken", 500, 2);
  const b = f.store.updateQuantity("chicken", 500, 4);
  await tick();
  f.pending.shift().reject(new Error("offline"));
  assert.equal(await a, false);
  assert.equal(f.store.getSnapshot().cartItems[0].quantity, 4);
  f.resolve([{ ...item, quantity: 4 }]);
  await b;
  const c = f.store.clearCart();
  await tick();
  f.pending.shift().reject(new Error("offline"));
  assert.equal(await c, false);
  assert.equal(f.store.getSnapshot().cartItems[0].quantity, 4);
  assert.ok(f.store.getSnapshot().error);
});

test("cutting instructions distinguish lines; malformed quantities never go to the server", async () => {
  const f = fixture([{ ...item, cutInstruction: "Small" }, { ...item, cutInstruction: "Large" }]);
  await f.store.reload();
  const update = f.store.updateQuantity("chicken", 500, 2, "Large");
  await tick();
  assert.deepEqual(f.store.getSnapshot().cartItems.map((i) => i.quantity), [1, 2]);
  assert.equal(f.pending[0].payload.cutInstruction, "Large");
  f.resolve([{ ...item, cutInstruction: "Small" }, { ...item, cutInstruction: "Large", quantity: 2 }]);
  await update;
  const remove = f.store.removeItem("chicken", 500, "Small");
  await tick();
  assert.deepEqual(f.store.getSnapshot().cartItems.map((i) => i.cutInstruction), ["Large"]);
  f.resolve([{ ...item, cutInstruction: "Large", quantity: 2 }]);
  await remove;
  for (const bad of [NaN, 0, 1.5, 100]) assert.equal(await f.store.updateQuantity("chicken", 500, bad), false);
  assert.equal(f.pending.length, 0);
});

test("logout cancels queued writes and ignores late old-account responses; token refresh does not refetch", async () => {
  const f = fixture();
  await f.store.reload();
  f.store.setSession("alice", "new-token");
  assert.equal(f.calls.length, 1);
  const first = f.store.updateQuantity("chicken", 500, 2);
  const second = f.store.clearCart();
  await tick();
  assert.equal(f.pending[0].payload.quantity, 2);
  assert.equal(f.calls.at(-1).token, "new-token");
  f.store.setSession(null, null);
  assert.equal(await first, false);
  assert.equal(await second, false);
  f.resolve([{ ...item, quantity: 2 }]);
  await tick();
  assert.deepEqual(f.store.getSnapshot().cartItems, []);
  assert.equal(f.calls.length, 2);
});

test("initial cart load cannot erase an item added while it is still loading", async () => {
  let finishRead;
  const calls = [];
  const store = createCartStore((path, payload) => {
    calls.push(path);
    if (path === "/cart") return new Promise((resolve) => { finishRead = resolve; });
    return Promise.resolve({ cart: [{ ...item, ...payload }] });
  });
  store.setSession("alice", "token");
  await tick();
  const added = store.addItem(item);
  assert.equal(store.getSnapshot().cartItems.length, 1);
  finishRead({ cart: [] });
  assert.equal(await added, true);
  assert.equal(store.getSnapshot().cartItems.length, 1);
  assert.deepEqual(calls, ["/cart", "/cart/add"]);
});
