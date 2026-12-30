/*
 * worker.js 的 Node 测试：内存 KV mock + 直接调用 handleRequest，
 * 不需要 Cloudflare 账号，也不需要装任何依赖。
 *
 * 运行：node --test server/worker.test.js
 *   或：node server/worker.test.js
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker, { handleRequest, MAX_ICS_BYTES } from './worker.js';

const BASE = 'https://cal.example.com';
const NOW = Date.parse('2027-03-01T00:00:00Z');

const SAMPLE_ICS = [
  'BEGIN:VCALENDAR',
  'VERSION:2.0',
  'PRODID:-//kebiao-calendar//CN',
  'BEGIN:VEVENT',
  'UID:test-1@kebiao-calendar',
  'DTSTAMP:20270301T000000Z',
  'DTSTART;TZID=Asia/Shanghai:20270301T080000',
  'DTEND;TZID=Asia/Shanghai:20270301T094000',
  'SUMMARY:高等数学',
  'END:VEVENT',
  'END:VCALENDAR',
  '',
].join('\r\n');

/** 内存版 KV：记录 put 的 options，方便断言 TTL；过期由 worker 逻辑兜底。 */
function makeEnv(extra = {}) {
  const store = new Map();
  const puts = [];
  return {
    store,
    puts,
    CAL_KV: {
      async get(key) { return store.has(key) ? store.get(key) : null; },
      async put(key, value, options) { store.set(key, value); puts.push({ key, options }); },
      async delete(key) { store.delete(key); },
    },
    ...extra,
  };
}

function req(path, { method = 'GET', body, headers = {} } = {}) {
  return new Request(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function createCalendar(env, body = { ics: SAMPLE_ICS }, headers = {}) {
  const res = await handleRequest(
    req('/api/calendars', { method: 'POST', body, headers }), env, NOW);
  return { res, data: await res.clone().json().catch(() => null) };
}

test('创建 → 拉取：返回 token/双链接/manageKey，内容与响应头正确', async () => {
  const env = makeEnv();
  const { res, data } = await createCalendar(env);
  assert.equal(res.status, 201);
  // token 24 字节 base64url = 32 字符；manageKey 32 字节 = 43 字符
  assert.match(data.token, /^[A-Za-z0-9_-]{32}$/);
  assert.match(data.manageKey, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(data.subscribeUrl, `${BASE}/cal/${data.token}.ics`);
  assert.equal(data.webcalUrl, `webcal://cal.example.com/cal/${data.token}.ics`);
  // 默认过期约 180 天后
  const ttlMs = Date.parse(data.expiresAt) - NOW;
  assert.ok(Math.abs(ttlMs - 180 * 24 * 3600 * 1000) < 1000);

  const got = await handleRequest(req(`/cal/${data.token}.ics`), env, NOW);
  assert.equal(got.status, 200);
  assert.match(got.headers.get('Content-Type'), /^text\/calendar/);
  assert.match(got.headers.get('Cache-Control'), /private, no-store/);
  assert.equal(await got.text(), SAMPLE_ICS);

  // ETag / 304
  const etag = got.headers.get('ETag');
  assert.ok(etag);
  const cached = await handleRequest(
    req(`/cal/${data.token}.ics`, { headers: { 'If-None-Match': etag } }), env, NOW);
  assert.equal(cached.status, 304);
});

test('KV 里只存 ics + 过期时间 + manageKey 哈希，不存明文密钥', async () => {
  const env = makeEnv();
  const { data } = await createCalendar(env);
  const raw = env.store.get('cal:' + data.token);
  assert.ok(raw);
  assert.ok(!raw.includes(data.manageKey), 'KV 里不应出现明文 manageKey');
  const record = JSON.parse(raw);
  assert.deepEqual(Object.keys(record).sort(), ['expiresAt', 'ics', 'manageKeyHash']);
  assert.match(record.manageKeyHash, /^[0-9a-f]{64}$/);
  // put 时带了与过期时间一致的 TTL
  const put = env.puts.find((p) => p.key === 'cal:' + data.token);
  assert.equal(put.options.expirationTtl, Math.ceil((record.expiresAt - NOW) / 1000));
});

test('删除：无密钥 401、错密钥 403、正确密钥 204 且之后 404', async () => {
  const env = makeEnv();
  const { data } = await createCalendar(env);
  const path = `/api/calendars/${data.token}`;

  const noKey = await handleRequest(req(path, { method: 'DELETE' }), env, NOW);
  assert.equal(noKey.status, 401);

  const wrongKey = await handleRequest(
    req(path, { method: 'DELETE', headers: { 'X-Manage-Key': 'wrong-key' } }), env, NOW);
  assert.equal(wrongKey.status, 403);

  const ok = await handleRequest(
    req(path, { method: 'DELETE', headers: { 'X-Manage-Key': data.manageKey } }), env, NOW);
  assert.equal(ok.status, 204);

  const got = await handleRequest(req(`/cal/${data.token}.ics`), env, NOW);
  assert.equal(got.status, 404);
});

test('rotate：新 token 可用、旧 token 404、manageKey 不变', async () => {
  const env = makeEnv();
  const { data } = await createCalendar(env);

  const wrong = await handleRequest(req(`/api/calendars/${data.token}/rotate`, {
    method: 'POST', headers: { 'X-Manage-Key': 'nope' },
  }), env, NOW);
  assert.equal(wrong.status, 403);

  const res = await handleRequest(req(`/api/calendars/${data.token}/rotate`, {
    method: 'POST', headers: { 'X-Manage-Key': data.manageKey },
  }), env, NOW);
  assert.equal(res.status, 200);
  const rotated = await res.json();
  assert.notEqual(rotated.token, data.token);
  assert.equal(rotated.expiresAt, data.expiresAt);

  const oldGot = await handleRequest(req(`/cal/${data.token}.ics`), env, NOW);
  assert.equal(oldGot.status, 404);
  const newGot = await handleRequest(req(`/cal/${rotated.token}.ics`), env, NOW);
  assert.equal(newGot.status, 200);
  assert.equal(await newGot.text(), SAMPLE_ICS);

  // 原 manageKey 仍能管理新 token
  const del = await handleRequest(req(`/api/calendars/${rotated.token}`, {
    method: 'DELETE', headers: { 'X-Manage-Key': data.manageKey },
  }), env, NOW);
  assert.equal(del.status, 204);
});

test('PUT 更新内容：链接不变，拉取到新内容；错密钥拒绝', async () => {
  const env = makeEnv();
  const { data } = await createCalendar(env);
  const updated = SAMPLE_ICS.replace('高等数学', '大学物理');

  const wrong = await handleRequest(req(`/api/calendars/${data.token}`, {
    method: 'PUT', body: { ics: updated }, headers: { 'X-Manage-Key': 'nope' },
  }), env, NOW);
  assert.equal(wrong.status, 403);

  const res = await handleRequest(req(`/api/calendars/${data.token}`, {
    method: 'PUT', body: { ics: updated }, headers: { 'X-Manage-Key': data.manageKey },
  }), env, NOW);
  assert.equal(res.status, 200);

  const got = await handleRequest(req(`/cal/${data.token}.ics`), env, NOW);
  assert.ok((await got.text()).includes('大学物理'));
});

test('过期：expiresAt 已过的记录拉取 404 并被清除；创建时传过去时间被拒', async () => {
  const env = makeEnv();
  const { data } = await createCalendar(env, {
    ics: SAMPLE_ICS,
    expiresAt: new Date(NOW + 60 * 1000).toISOString(),
  });
  // 过期前可拉取
  const before = await handleRequest(req(`/cal/${data.token}.ics`), env, NOW + 30 * 1000);
  assert.equal(before.status, 200);
  // 过期后 404，且 KV 记录被顺手删除（不只靠 TTL）
  const after = await handleRequest(req(`/cal/${data.token}.ics`), env, NOW + 61 * 1000);
  assert.equal(after.status, 404);
  assert.equal(env.store.has('cal:' + data.token), false);

  const past = await createCalendar(env, {
    ics: SAMPLE_ICS,
    expiresAt: new Date(NOW - 1000).toISOString(),
  });
  assert.equal(past.res.status, 400);
});

test('expiresAt 超过一年上限时截断，并在响应里回传实际值', async () => {
  const env = makeEnv();
  const { res, data } = await createCalendar(env, {
    ics: SAMPLE_ICS,
    expiresAt: new Date(NOW + 10 * 365 * 24 * 3600 * 1000).toISOString(),
  });
  assert.equal(res.status, 201);
  const ttlMs = Date.parse(data.expiresAt) - NOW;
  assert.ok(Math.abs(ttlMs - 366 * 24 * 3600 * 1000) < 1000);
});

test('超限与非法内容：ics 超 512KB → 413；不是 VCALENDAR → 400', async () => {
  const env = makeEnv();
  const huge = SAMPLE_ICS.replace('SUMMARY:高等数学',
    'SUMMARY:' + '课'.repeat(MAX_ICS_BYTES)); // 中文 3 字节/字，必然超限
  const tooBig = await createCalendar(env, { ics: huge });
  assert.equal(tooBig.res.status, 413);

  const notCal = await createCalendar(env, { ics: 'hello world' });
  assert.equal(notCal.res.status, 400);

  const noEvent = await createCalendar(env, {
    ics: 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR',
  });
  assert.equal(noEvent.res.status, 400);

  const badJson = await handleRequest(new Request(BASE + '/api/calendars', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{oops',
  }), env, NOW);
  assert.equal(badJson.status, 400);
});

test('CORS：扩展 Origin 放行并回显，普通网页 Origin 拒绝', async () => {
  const env = makeEnv();
  const ext = await createCalendar(env, { ics: SAMPLE_ICS },
    { Origin: 'chrome-extension://abcdefghijklmnopqrstuvwxyz012345' });
  assert.equal(ext.res.status, 201);
  assert.equal(ext.res.headers.get('Access-Control-Allow-Origin'),
    'chrome-extension://abcdefghijklmnopqrstuvwxyz012345');

  const web = await createCalendar(env, { ics: SAMPLE_ICS },
    { Origin: 'https://evil.example.com' });
  assert.equal(web.res.status, 403);

  const preflight = await handleRequest(req('/api/calendars', {
    method: 'OPTIONS',
    headers: {
      Origin: 'moz-extension://some-uuid',
      'Access-Control-Request-Method': 'POST',
    },
  }), env, NOW);
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /X-Manage-Key/);
});

test('ALLOWED_EXTENSION_IDS 配置后只认名单内扩展', async () => {
  const env = makeEnv({ ALLOWED_EXTENSION_IDS: 'good-extension-id, another-id' });
  const bad = await createCalendar(env, { ics: SAMPLE_ICS },
    { Origin: 'chrome-extension://some-other-extension' });
  assert.equal(bad.res.status, 403);
  const good = await createCalendar(env, { ics: SAMPLE_ICS },
    { Origin: 'chrome-extension://good-extension-id' });
  assert.equal(good.res.status, 201);
});

test('PUBLIC_BASE_URL 决定返回的订阅链接域名', async () => {
  const env = makeEnv({ PUBLIC_BASE_URL: 'https://cal.ziyou.example/' });
  const { data } = await createCalendar(env);
  assert.equal(data.subscribeUrl, `https://cal.ziyou.example/cal/${data.token}.ics`);
  assert.equal(data.webcalUrl, `webcal://cal.ziyou.example/cal/${data.token}.ics`);
});

test('不存在的 token / 路径 404，方法不对 405，healthz 正常', async () => {
  const env = makeEnv();
  const missing = await handleRequest(
    req('/cal/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA.ics'), env, NOW);
  assert.equal(missing.status, 404);

  const wrongMethod = await handleRequest(req('/api/calendars', { method: 'GET' }), env, NOW);
  assert.equal(wrongMethod.status, 405);

  const health = await handleRequest(req('/healthz'), env, NOW);
  assert.equal(health.status, 200);
});

test('默认导出符合 Workers 的 fetch handler 形态', async () => {
  const env = makeEnv();
  const res = await worker.fetch(req('/healthz'), env);
  assert.equal(res.status, 200);
});

test('同一请求重试复用链接，独立请求隔离',async()=>{
 const env=makeEnv();
 const payload={ics:SAMPLE_ICS,requestKey:crypto.randomUUID()+crypto.randomUUID()};
 const a=await createCalendar(env,payload), b=await createCalendar(env,payload);
 assert.equal(a.res.status,201);assert.equal(b.data.token,a.data.token);
 assert.equal(b.data.manageKey,a.data.manageKey);assert.equal(env.store.size,1);
 assert.ok(![...env.store.values()][0].includes(payload.requestKey));
 assert.notEqual((await createCalendar(env)).data.token,a.data.token)
});
test('KV 故障不暴露内部错误',async()=>{
 const env=makeEnv();env.CAL_KV.put=()=>{throw Error('internal')};
 const {res,data}=await createCalendar(env);
 assert.equal(res.status,503);assert.equal(data.error,'service_unavailable')
});
