const { chromium } = require('playwright-core');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    p.setDefaultTimeout(4000);
    const errors = [],
      calls = [];
    p.on('pageerror', (err) => {
      console.error(err.message);
      errors.push(String(err));
    });
    p.on('console', (msg) => {
      if (msg.type() === 'error') console.error(msg.text());
    });
    await p.route('**/*', async (route) => {
      const u = new URL(route.request().url());
      if (u.hostname === 'example.test') {
        if (u.pathname === '/mock')
          return route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: '<button id="manual"></button><button id="demo"></button><button id="read"></button><table><tr><td>无关</td></tr><tr><td>合成信息</td></tr></table><table><tr><th>节次</th><th>周一</th><th>周二</th><th>周三</th></tr><tr><td>1</td><td>示例甲<br>1-8周[1-2节]<input value="忽略"></td><td></td><td></td></tr></table>',
          });
        return route.fulfill({ path: path.resolve('extension', '.' + u.pathname) });
      }
      if (u.pathname === '/api/calendars') {
        calls.push(route.request().postDataJSON());
        if (calls.length === 1)
          return route.fulfill({
            status: 429,
            headers: { 'Access-Control-Allow-Origin': '*' },
            json: { error: 'rate_limited' },
          });
        return route.fulfill({
          headers: { 'Access-Control-Allow-Origin': '*' },
          json: {
            webcalUrl: 'webcal://example.test/cal/demo.ics',
            subscribeUrl: 'https://example.test/cal/demo.ics',
            manageKey: 'mock',
            token: 'mock',
            expiresAt: '2099-01-01',
          },
        });
      }
      return route.abort();
    });
    await p.addInitScript(() => {
      const db = {};
      window.chrome.storage = {
        local: {
          get: async () => db,
          set: async (x) => Object.assign(db, x),
          remove: async (k) => delete db[k],
        },
      };
    });
    await p.goto('https://example.test/mock');
    await p.addScriptTag({ path: 'extension/popup.js' });
    const data = await p.evaluate(() => extractTables());
    assert.equal(data.tables.length, 1);
    assert.match(data.tables[0].rows[1][1], /示例甲\n1-8周/);
    assert.doesNotMatch(JSON.stringify(data), /忽略|无关/);
    await p.goto('https://example.test/app.html');
    const el = (id) => p.locator('#' + id);
    assert.equal(await p.locator('.course-block').count(), 0);
    assert.ok(await el('generate').isDisabled());
    await el('settingsBtn').click();
    await el('semesterStart').fill('2030-03-04');
    await el('helper').locator('summary').click();
    await el('paste').fill('节次\t周一\t周二\t周三\n1\t示例甲 1-8周[1-2节]\t\t');
    await el('remap').click();
    await p.locator('.course-block').first().waitFor();
    await el('checked').check();
    assert.ok(await el('generate').isDisabled());
    await p.locator('#periodNote').click();
    await el('periodTimes').fill('1 8:00 08:45\n2 08:50 09:35');
    await el('verified').check();
    await el('profile').fill('合成校区 / 夏季');
    await el('saveProfile').click();
    await p.getByText('作息已保存在本机').waitFor();
    await el('periodTimes').fill('1 08:50 08:00');
    await el('verified').check();
    assert.ok(await el('generate').isDisabled());
    await el('loadProfile').click();
    await el('verified').check();
    await el('settingsBtn').click();
    assert.equal(await el('generate').isDisabled(), false);
    await p.locator('.course-block').first().click();
    await p.locator('[data-f=teacher]').fill('合成教师');
    await el('sheetDone').click();
    const dl = p.waitForEvent('download');
    await el('generate').click();
    const ics = fs.readFileSync(await (await dl).path(), 'utf8');
    assert.match(ics, /合成教师/);
    assert.equal(ics.match(/BEGIN:VEVENT/g).length, 8);
    await el('subscribeBtn').click();
    assert.equal(calls.length, 0);
    await el('upload').click();
    await p.getByText('请求频繁，请稍后再试').waitFor();
    await el('upload').click();
    await el('copy').waitFor();
    assert.equal(calls.length, 2);
    assert.equal(calls[0].requestKey, calls[1].requestKey);
    assert.doesNotMatch(calls[0].ics, /合成教师/);
    await p.setViewportSize({ width: 360, height: 420 });
    await p.keyboard.press('Escape');
    assert.ok(await el('subSheet').isHidden());
    await p.evaluate(async () => {
      const db = await chrome.storage.local.get('subscription');
      db.subscription.expiresAt = '2000-01-01';
    });
    await el('subscribeBtn').click();
    await p.getByText('订阅已过期').waitFor();
    assert.equal(calls.length, 2);
    await el('closeSub').click();
    await p.goto('https://example.test/app.html?demo=1');
    await p.locator('.course-block').first().click();
    await p.keyboard.press('Escape');
    assert.ok(await el('sheet').isHidden());
    assert.ok(await el('subscribeBtn').isDisabled());
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.setViewportSize({ width: 1280, height: 800 });
    await el('settingsBtn').click();
    await el('semesterStart').fill('2027-03-01');
    await el('settingsBtn').click();
    await p.waitForTimeout(450);
    if (process.env.CAPTURE) await p.screenshot({ path: process.env.CAPTURE });
    assert.deepEqual(errors, []);
    console.log('Edge 合成场景通过');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
