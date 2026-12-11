const sameLine = (item, line) => String(item._id) === String(line._id) &&
  Number(item.selectedSize) === Number(line.selectedSize) &&
  String(item.cutInstruction || "").trim() === String(line.cutInstruction || "").trim();

function readCart(data) {
  if (!Array.isArray(data?.cart) || data.cart.some((item) => !item || !item._id ||
    !Number.isFinite(Number(item.price)) || !Number.isInteger(Number(item.quantity)) ||
    Number(item.quantity) < 1 || !Number.isFinite(Number(item.selectedSize)))) {
    throw new Error("Invalid cart response");
  }
  return data.cart.map((item) => ({ ...item, price: Number(item.price), quantity: Number(item.quantity), selectedSize: Number(item.selectedSize) }));
}

export function createCartStore(request) {
  let session = null;
  let state = { cartItems: [], syncing: false, loading: false, error: null };
  const listeners = new Set();
  const publish = (current) => {
    if (session !== current) return;
    state = {
      cartItems: current.pending.reduce((items, operation) => operation.apply(items), current.confirmed),
      syncing: current.pending.length > 0,
      loading: Boolean(current.load),
      error: current.error,
    };
    listeners.forEach((listener) => listener());
  };
  const load = (current) => {
    if (current.load) return current.load;
    current.load = Promise.resolve().then(() => request("/cart", undefined, current.token))
      .then((data) => { current.confirmed = readCart(data); current.error = null; })
      .catch(() => { current.error = "Could not refresh your cart. Please try again."; })
      .finally(() => { current.load = null; publish(current); });
    publish(current);
    return current.load;
  };
  const drain = async (current) => {
    if (current.running) return;
    current.running = true;
    await current.load;
    while (session === current && current.pending.length) {
      const operation = current.pending[0];
      let success = false;
      try {
        const data = await request(operation.path, operation.payload, current.token);
        current.confirmed = readCart(data);
        current.error = null;
        success = true;
      } catch {
        current.error = "Your cart change could not be saved. Please check it and try again.";
      }
      if (session !== current) break;
      current.pending.shift();
      // Reapply later clicks to the confirmed response instead of losing them.
      publish(current);
      operation.resolve(success);
    }
    current.running = false;
  };
  const enqueue = (path, payload, apply) => {
    if (!session?.token) return Promise.resolve(false);
    const current = session;
    const result = new Promise((resolve) => current.pending.push({ path, payload, apply, resolve }));
    current.error = null;
    publish(current);
    void drain(current);
    return result;
  };
  const line = (_id, selectedSize, cutInstruction = "") => ({ _id, selectedSize: Number(selectedSize), cutInstruction: String(cutInstruction || "").trim() });
  return {
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    getSnapshot: () => state,
    setSession(userId, token) {
      const owner = userId && token ? String(userId) : null;
      if (session?.userId === owner) { session.token = token; return; }
      session?.pending.forEach((operation) => operation.resolve(false));
      session = { userId: owner, token: owner ? token : null, confirmed: [], pending: [], running: false, load: null, error: null };
      publish(session);
      if (owner) void load(session);
    },
    async reload() {
      if (!session?.token || session.pending.length) return;
      await load(session);
    },
    addItem(item) {
      const payload = { ...line(item._id ?? item.id, item.selectedSize, item.cutInstruction), quantity: Number(item.quantity ?? 1) };
      if (!Number.isInteger(payload.quantity) || payload.quantity < 1 || payload.quantity > 99) return Promise.resolve(false);
      return enqueue("/cart/add", payload, (items) => {
        if (items.some((entry) => sameLine(entry, payload))) {
          return items.map((entry) => sameLine(entry, payload) ? { ...entry, quantity: entry.quantity + payload.quantity } : entry);
        }
        return [...items, { ...item, ...payload }];
      });
    },
    removeItem(_id, selectedSize, cutInstruction) {
      const payload = line(_id, selectedSize, cutInstruction);
      return enqueue("/cart/remove", payload, (items) => items.filter((item) => !sameLine(item, payload)));
    },
    updateQuantity(_id, selectedSize, quantity, cutInstruction) {
      if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) return Promise.resolve(false);
      const payload = { ...line(_id, selectedSize, cutInstruction), quantity };
      return enqueue("/cart/update", payload, (items) => items.map((item) => sameLine(item, payload) ? { ...item, quantity } : item));
    },
    clearCart: () => enqueue("/cart/clear", {}, () => []),
  };
}
