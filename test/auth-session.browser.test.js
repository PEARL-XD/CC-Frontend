/* global process */
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const env = process.env;
const playwright = await import(env.PLAYWRIGHT_MODULE ? pathToFileURL(env.PLAYWRIGHT_MODULE).href : 'playwright').catch(() => null);
const options = { skip: !playwright && 'Install Playwright or set PLAYWRIGHT_MODULE to run browser checks.' };
const baseURL = env.POLICY_TEST_BASE_URL || 'https://localhost:5177';
let browser;
before(async () => { if (playwright) browser = await playwright.chromium.launch({ headless: true, channel: env.PW_BROWSER_CHANNEL || 'chrome' }); });
after(async () => { await browser?.close(); });

async function fixture({ holdRefresh = false, holdAlice = false } = {}) {
  const context = await browser.newContext({ ignoreHTTPSErrors: true });
  const page = await context.newPage();
  const errors = [];
  const reads = [];
  const held = [];
  let profileReady;
  const profileRequested = new Promise((resolve) => { profileReady = resolve; });
  let refreshCount = 0;
  page.on('pageerror', (e) => errors.push(e.message));
  await page.clock.install();
  // A test-only view of the real provider, served exclusively by Playwright.
  await context.route('**/__session-test', (route) => route.fulfill({ contentType: 'text/html', body: `
    <div id="root"></div><script type="module">
      import RefreshRuntime from '/@react-refresh';
      RefreshRuntime.injectIntoGlobalHook(window);
      window.$RefreshReg$ = () => {};
      window.$RefreshSig$ = () => (type) => type;
      window.__vite_plugin_react_preamble_installed__ = true;
      const React = (await import('/node_modules/.vite/deps/react.js')).default;
      const { createRoot } = (await import('/node_modules/.vite/deps/react-dom_client.js')).default;
      const { AuthProvider, AuthContext } = await import('/src/contexts/AuthContext.jsx');
      function View() {
        const auth = React.useContext(AuthContext);
        return React.createElement('main', null,
          React.createElement('pre', {id:'state'}, JSON.stringify({token:auth.accessToken,user:auth.user,loading:auth.loading})),
          React.createElement('button', {onClick:()=>auth.setAccessToken('bob')}, 'Login Bob'),
          React.createElement('button', {onClick:auth.logout}, 'Logout'));
      }
      createRoot(document.getElementById('root')).render(React.createElement(React.StrictMode,null,React.createElement(AuthProvider,null,React.createElement(View))));
    </script>` }));
  await context.route('**/api/**', async (route) => {
    const request = route.request();
    const headers = { 'Access-Control-Allow-Origin': baseURL, 'Access-Control-Allow-Credentials': 'true', 'Access-Control-Allow-Headers': 'authorization,content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };
    const respond = (data, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(data) });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (request.url().endsWith('/refresh-token')) {
      refreshCount++;
      if (holdRefresh) { held.push(() => respond({ accessToken: 'alice' })); return; }
      return refreshCount === 1 ? respond({ accessToken: 'alice' }) : respond({}, 503);
    }
    if (request.url().endsWith('/me')) {
      const token = request.headers().authorization.split(' ')[1];
      reads.push(token);
      profileReady();
      const user = { _id: token, name: token };
      if (holdAlice && token === 'alice') { held.push(() => respond({ user })); return; }
      return respond({ user });
    }
    return respond({ success: true });
  });
  await page.goto(`${baseURL}/__session-test`);
  await page.locator('#state').waitFor();
  return { context, page, reads, held, errors, profileRequested, get refreshCount() { return refreshCount; } };
}
const state = (page) => page.locator('#state').textContent().then(JSON.parse);

test('session boot makes one profile request; temporary refresh outages do not log out the customer', options, async () => {
  const f = await fixture();
  try {
    await f.page.waitForFunction(() => JSON.parse(document.querySelector('#state').textContent).user?.name === 'alice');
    assert.deepEqual(f.reads, ['alice']);
    const failedRefresh = f.page.waitForResponse((r) => r.url().endsWith('/refresh-token') && r.status() === 503);
    await f.page.clock.fastForward(15 * 60 * 1000 + 1);
    await failedRefresh;
    assert.equal((await state(f.page)).token, 'alice');
    assert.equal((await state(f.page)).user.name, 'alice');
    const anotherRetry = f.page.waitForResponse((r) => r.url().endsWith('/refresh-token') && r.status() === 503);
    await f.page.clock.fastForward(15 * 60 * 1000);
    await anotherRetry;
    assert.equal(f.refreshCount, 3);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});

test('a slow prior-account profile cannot replace a new login or resurrect a logout', options, async () => {
  const f = await fixture({ holdAlice: true });
  try {
    await f.profileRequested;
    await f.page.getByRole('button', { name: 'Login Bob' }).click();
    await f.page.waitForFunction(() => JSON.parse(document.querySelector('#state').textContent).user?.name === 'bob');
    const staleProfile = f.page.waitForResponse((r) => r.url().endsWith('/me') && r.request().headers().authorization === 'Bearer alice');
    for (const release of f.held.splice(0)) await release();
    await staleProfile;
    assert.equal((await state(f.page)).user.name, 'bob');
    await f.page.getByRole('button', { name: 'Logout' }).click();
    await f.page.waitForFunction(() => JSON.parse(document.querySelector('#state').textContent).token === null);
    assert.equal((await state(f.page)).user, null);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});

test('an old startup refresh cannot overwrite an explicit login', options, async () => {
  const f = await fixture({ holdRefresh: true });
  try {
    await f.page.getByRole('button', { name: 'Login Bob' }).click();
    await f.page.waitForFunction(() => JSON.parse(document.querySelector('#state').textContent).user?.name === 'bob');
    const refreshed = f.page.waitForResponse((r) => r.url().endsWith('/refresh-token'));
    for (const release of f.held.splice(0)) await release();
    await refreshed;
    assert.equal((await state(f.page)).token, 'bob');
    assert.deepEqual(f.reads, ['bob']);
    assert.deepEqual(f.errors, []);
  } finally { await f.context.close(); }
});
