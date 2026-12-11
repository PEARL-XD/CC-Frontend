const STORAGE_KEY = "cleanchops_website_visit_v1";
const SESSION_GAP_MS = 30 * 60 * 1000;
const RETRY_GAP_MS = 30_000;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
const dayFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
});

function istDay(time) {
  const parts = dayFormatter.formatToParts(new Date(time));
  const part = (type) => parts.find((value) => value.type === type)?.value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

export function createWebsiteVisitTracker({ apiBase = "", getWindow = () => window, now = Date.now } = {}) {
  let session;
  let lastPersistedAt = 0;
  const sent = new Set();
  const pending = new Map();
  const attempts = new Map();

  return async function track({ accessToken = null, userId = null, loading = false, visible = true } = {}) {
    if (loading || !visible) return false;
    try {
      const browser = getWindow();
      if (!browser?.fetch || !browser.crypto?.randomUUID) return false;
      const time = now();
      const dateKey = istDay(time);
      const owner = accessToken && userId ? String(userId) : null;
      if (session === undefined) {
        try { session = JSON.parse(browser.sessionStorage.getItem(STORAGE_KEY)); }
        catch { session = null; }
      }
      if (!session || !uuid.test(session.visitId) || !Number.isSafeInteger(session.lastActivityAt) ||
          time < session.lastActivityAt || time - session.lastActivityAt >= SESSION_GAP_MS ||
          session.dateKey !== dateKey || (session.userId && session.userId !== owner)) {
        session = { visitId: browser.crypto.randomUUID(), dateKey, lastActivityAt: time, userId: owner };
        lastPersistedAt = 0;
      }
      const identityChanged = session.userId !== owner;
      session = { ...session, lastActivityAt: time, userId: owner };
      const key = `${session.visitId}:${owner || "anonymous"}`;
      // Save only a tab-scoped visit reference, never tokens, URLs or customer names.
      if (identityChanged || !lastPersistedAt || time - lastPersistedAt >= 60_000) {
        try { browser.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session)); }
        catch { /* In-memory deduplication still works when storage is blocked. */ }
        lastPersistedAt = time;
      }
      if (sent.has(key)) return false;
      if (pending.has(key)) return pending.get(key);
      if (attempts.has(key) && time - attempts.get(key) < RETRY_GAP_MS) return false;
      attempts.set(key, time);
      if (attempts.size > 128) attempts.delete(attempts.keys().next().value);
      const visitId = session.visitId;
      const request = (async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 8000);
        try {
          const response = await browser.fetch(`${apiBase.replace(/\/$/, "")}/api/website-visits/track`, {
            method: "POST", signal: controller.signal, credentials: "omit",
            headers: { "Content-Type": "application/json", ...(owner ? { Authorization: `Bearer ${accessToken}` } : {}) },
            body: JSON.stringify({ visitId }),
          });
          if (!response.ok || (await response.json()).success !== true) return false;
          sent.add(key);
          if (sent.size > 128) sent.delete(sent.values().next().value);
          return true;
        } catch { return false; }
        finally { clearTimeout(timeout); }
      })();
      pending.set(key, request);
      try { return await request; }
      finally { pending.delete(key); }
    } catch { return false; }
  };
}
