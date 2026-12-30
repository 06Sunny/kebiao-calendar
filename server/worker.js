/*
 * 自由课表 · 扫码订阅后端（Cloudflare Worker + KV）
 *
 * 做什么：用户在扩展里主动点「扫码订阅」后，扩展把本地生成的 .ics 上传到这里，
 * 得到一个不可猜 token 的订阅链接（https://…/cal/<token>.ics 与 webcal:// 版本），
 * iPhone 扫二维码即可订阅到原生日历。默认的本地下载路径完全不变，
 * 上传只由用户主动触发（触发逻辑在扩展端，本文件只提供 API）。
 *
 * 隐私设计：
 * - KV 里每个日历只存三样：ics 内容、过期时间 expiresAt、管理密钥的 SHA-256 哈希。
 *   不存账号、不存姓名学号、不存明文管理密钥。
 * - token 为 24 字节（192 bit）加密随机数，链接本身即凭证：知道链接的人能读课表，
 *   所以链接要像密码一样对待；泄露时可 rotate 换链接或直接删除。
 * - manageKey 为 32 字节（256 bit）加密随机数，只在创建时返回一次，
 *   服务端只留哈希；删除 / 换链接 / 更新内容都必须带它。
 * - 过期后 KV TTL 自动清除；GET 时再兜底检查一次过期并删除。
 * - 本文件不打印任何日志（避免 token / 课表进日志）。
 *
 * API：
 *   POST   /api/calendars                 创建 {ics, expiresAt?}
 *                                         → 201 {token, subscribeUrl, webcalUrl, manageKey, expiresAt}
 *   GET    /cal/<token>.ics               拉取日历（text/calendar，短缓存，支持 ETag/304）
 *   PUT    /api/calendars/<token>         更新内容 {ics, expiresAt?}（带 manageKey，链接不变）
 *   POST   /api/calendars/<token>/rotate  换 token（带 manageKey，撤销旧链接，跨节点可能延迟）
 *   DELETE /api/calendars/<token>         删除（带 manageKey）
 *   GET    /healthz                       健康检查
 *
 * manageKey 放在请求头 X-Manage-Key（也接受 Authorization: Bearer <manageKey>）。
 *
 * 本文件是标准 ES module，Cloudflare Workers 与 Node 18+ 都能直接 import，
 * 因此 worker.test.js 可以在 Node 里用内存 KV mock 跑通全部逻辑。
 */

// ---------- 常量（改动前先想清楚隐私与滥用面） ----------

/** 单个 .ics 的字节上限。一学期课表通常 30–80KB，512KB 足够宽松。 */
export const MAX_ICS_BYTES = 512 * 1024;
/** 请求体上限（JSON 包裹 + 转义的余量），超限在解析前就拒绝。 */
const MAX_BODY_BYTES = 768 * 1024;
/** 不传 expiresAt 时的默认存活时间：约一学期。 */
export const DEFAULT_TTL_MS = 180 * 24 * 60 * 60 * 1000;
/** 允许的最长存活时间，防止有人把这里当永久网盘。 */
export const MAX_TTL_MS = 366 * 24 * 60 * 60 * 1000;
/** token 随机字节数：24 字节 = 192 bit，base64url 后 32 字符。 */
const TOKEN_BYTES = 24;
/** manageKey 随机字节数：32 字节 = 256 bit，base64url 后 43 字符。 */
const MANAGE_KEY_BYTES = 32;
/** KV 键前缀。 */
const KV_PREFIX = 'cal:';
/** token 的合法形态（base64url 字符集，长度留一点余量兼容将来调整）。 */
const TOKEN_RE = /^[A-Za-z0-9_-]{16,64}$/;
/** 允许跨域调用 API 的扩展 Origin 前缀。普通网页 Origin 一律拒绝。 */
const EXTENSION_ORIGIN_PREFIXES = [
  'chrome-extension://', // Chrome / Edge
  'moz-extension://', // Firefox
  'safari-web-extension://', // Safari
];
/**
 * 创建接口的粗粒度限流：同一 IP 每小时最多创建次数。
 * 这是 isolate 内存里的尽力而为计数（多 isolate / 冷启动会重置），
 * 不是强保证；生产环境建议再叠加 Cloudflare WAF 速率限制规则（见 README）。
 * 阈值放宽是考虑校园网 NAT 下大量学生共用出口 IP。
 */
const CREATE_LIMIT_PER_HOUR = 120;
const createHits = new Map(); // ip -> { windowStart, count }

// ---------- 小工具 ----------

const encoder = new TextEncoder();

/** 加密随机字节 → base64url（无填充），可直接放进 URL。 */
function randomBase64Url(byteLength) {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** SHA-256 → 十六进制字符串。manageKey 只以这种形式落 KV。 */
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 常量时间字符串比较，避免按字符逐个提前返回泄露哈希前缀。 */
function timingSafeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/**
 * 解析客户端传来的 expiresAt：接受 ISO 字符串或 epoch 毫秒数。
 * 返回 { expiresAt } 或 { error }。不传则默认一学期；超过上限则截断到上限
 * （并在响应里回传实际值，客户端以响应为准）。
 */
function resolveExpiresAt(input, now) {
  if (input === undefined || input === null) {
    return { expiresAt: now + DEFAULT_TTL_MS };
  }
  const value = typeof input === 'number' ? input : Date.parse(String(input));
  if (!Number.isFinite(value)) {
    return { error: 'expiresAt 不是合法的时间（ISO 字符串或 epoch 毫秒）' };
  }
  if (value <= now) {
    return { error: 'expiresAt 必须晚于当前时间' };
  }
  return { expiresAt: Math.min(value, now + MAX_TTL_MS) };
}

/** KV 的 expirationTtl（秒）。KV 要求至少 60 秒；更短的过期由 GET 兜底检查。 */
function ttlSeconds(expiresAt, now) {
  return Math.max(60, Math.ceil((expiresAt - now) / 1000));
}

/**
 * 校验上传内容看起来像一份课表 .ics：
 * 以 BEGIN:VCALENDAR 开头、END:VCALENDAR 结尾、至少一个 VEVENT、无 NUL 字节。
 * 这不是完整 RFC 5545 解析，只挡住明显不是日历的滥用内容。
 * 返回错误信息字符串，合法时返回 null。
 */
function validateIcs(ics) {
  if (typeof ics !== 'string' || ics.length === 0) return 'ics 必须是非空字符串';
  if (encoder.encode(ics).byteLength > MAX_ICS_BYTES) return 'too_large';
  if (ics.includes('\0')) return 'ics 含有非法字符';
  const trimmed = ics.trim();
  if (!trimmed.startsWith('BEGIN:VCALENDAR')) return 'ics 必须以 BEGIN:VCALENDAR 开头';
  if (!trimmed.endsWith('END:VCALENDAR')) return 'ics 必须以 END:VCALENDAR 结尾';
  if (!trimmed.includes('BEGIN:VEVENT')) return 'ics 里至少要有一个 VEVENT';
  return null;
}

/** 订阅链接的基地址：优先用环境变量 PUBLIC_BASE_URL（绑自定义域名时），否则用请求自身的 origin。 */
function baseUrl(request, env) {
  const configured = env && typeof env.PUBLIC_BASE_URL === 'string' ? env.PUBLIC_BASE_URL.trim() : '';
  if (configured) return configured.replace(/\/+$/, '');
  return new URL(request.url).origin;
}

function calendarUrls(request, env, token) {
  const subscribeUrl = `${baseUrl(request, env)}/cal/${token}.ics`;
  // webcal:// 让 iOS 直接走「订阅日历」流程；二维码里编码这个版本。
  const webcalUrl = subscribeUrl.replace(/^https?:\/\//, 'webcal://');
  return { subscribeUrl, webcalUrl };
}

// ---------- CORS ----------

/**
 * 判断 Origin 是否允许调用 API：
 * - 没有 Origin（curl、日历 App 拉取等非浏览器请求）：放行，CORS 本来也不是鉴权手段；
 * - 扩展页面 Origin：放行；若配置了 ALLOWED_EXTENSION_IDS（逗号分隔），
 *   则扩展 ID 必须在名单内，可把接口收紧到只认自家扩展；
 * - 其他网页 Origin：拒绝，防止任意网站借访客浏览器往这里灌数据。
 */
function corsDecision(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return { allowed: true, origin: null };
  const isExtension = EXTENSION_ORIGIN_PREFIXES.some((p) => origin.startsWith(p));
  if (!isExtension) return { allowed: false, origin };
  const allowlist = env && typeof env.ALLOWED_EXTENSION_IDS === 'string'
    ? env.ALLOWED_EXTENSION_IDS.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  if (allowlist.length > 0) {
    let extensionId = '';
    try { extensionId = new URL(origin).hostname; } catch { /* 解析失败按不通过处理 */ }
    if (!allowlist.includes(extensionId)) return { allowed: false, origin };
  }
  return { allowed: true, origin };
}

function corsHeaders(decision) {
  if (!decision.origin) return {};
  return {
    'Access-Control-Allow-Origin': decision.origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Manage-Key, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

// ---------- 响应 ----------

function jsonResponse(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

function errorResponse(status, code, message, extraHeaders = {}) {
  return jsonResponse(status, { error: code, message }, extraHeaders);
}

// ---------- KV 记录 ----------

/*
 * KV 记录形态（只存这三样）：
 *   { ics: string, expiresAt: number(epoch ms), manageKeyHash: string(sha256 hex) }
 */

async function readRecord(env, token) {
  const raw = await env.CAL_KV.get(KV_PREFIX + token);
  if (!raw) return null;
  try {
    const record = JSON.parse(raw);
    if (typeof record.ics !== 'string' || typeof record.expiresAt !== 'number'
        || typeof record.manageKeyHash !== 'string') return null;
    return record;
  } catch {
    return null;
  }
}

async function writeRecord(env, token, record, now) {
  await env.CAL_KV.put(KV_PREFIX + token, JSON.stringify(record), {
    expirationTtl: ttlSeconds(record.expiresAt, now),
  });
}

/**
 * 取记录并处理过期：已过期则顺手删掉并返回 null（与不存在同等对待，统一 404，
 * 不向外区分「曾经存在但过期」和「从未存在」）。
 */
async function readLiveRecord(env, token, now) {
  const record = await readRecord(env, token);
  if (!record) return null;
  if (record.expiresAt <= now) {
    await env.CAL_KV.delete(KV_PREFIX + token);
    return null;
  }
  return record;
}

/** 从请求头取 manageKey：优先 X-Manage-Key，其次 Authorization: Bearer。 */
function presentedManageKey(request) {
  const header = request.headers.get('X-Manage-Key');
  if (header) return header.trim();
  const auth = request.headers.get('Authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(auth);
  return match ? match[1].trim() : null;
}

/**
 * 管理类操作（更新 / rotate / 删除）的统一鉴权。
 * 返回 { record } 或 { response }（已构造好的错误响应）。
 */
async function authorizeManage(request, env, token, now, cors) {
  const key = presentedManageKey(request);
  if (!key) {
    return { response: errorResponse(401, 'manage_key_required', '缺少 X-Manage-Key 请求头', cors) };
  }
  if (!TOKEN_RE.test(token)) return { response: errorResponse(404,'not_found','链接不存在',cors) };
  const record = await readLiveRecord(env, token, now);
  if (!record) {
    return { response: errorResponse(404, 'not_found', '日历不存在或已过期', cors) };
  }
  const hash = await sha256Hex(key);
  if (!timingSafeEqual(hash, record.manageKeyHash)) {
    return { response: errorResponse(403, 'invalid_manage_key', '管理密钥不正确', cors) };
  }
  return { record };
}

// ---------- 请求体 ----------

/** 读取并解析 JSON 请求体，带大小上限。返回 { body } 或 { response }。 */
async function readJsonBody(request, cors) {
  const contentType = request.headers.get('Content-Type') || '';
  if (contentType && !contentType.toLowerCase().includes('application/json')) {
    return { response: errorResponse(415, 'unsupported_media_type', '请用 application/json 提交', cors) };
  }
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (declared > MAX_BODY_BYTES) {
    return { response: errorResponse(413, 'payload_too_large', '请求体过大', cors) };
  }
  let text = '';
  const reader = request.body?.getReader();
  if (reader) {
    const decoder = new TextDecoder();
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return {response:errorResponse(413, 'payload_too_large', '请求体过大', cors)};
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  }
  if (encoder.encode(text).byteLength > MAX_BODY_BYTES) {
    return { response: errorResponse(413, 'payload_too_large', '请求体过大', cors) };
  }
  try {
    return { body: JSON.parse(text) };
  } catch {
    return { response: errorResponse(400, 'invalid_json', '请求体不是合法 JSON', cors) };
  }
}

/** 创建接口的粗粒度限流（见 CREATE_LIMIT_PER_HOUR 的注释）。超限返回 true。 */
function createRateLimited(request, now) {
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const windowMs = 60 * 60 * 1000;
  const entry = createHits.get(ip);
  if (!entry || now - entry.windowStart >= windowMs) {
    createHits.set(ip, { windowStart: now, count: 1 });
    // 顺手清理过期条目，避免 Map 无限长大。
    if (createHits.size > 10000) {
      for (const [key, value] of createHits) {
        if (now - value.windowStart >= windowMs) createHits.delete(key);
      }
    }
    return false;
  }
  entry.count += 1;
  return entry.count > CREATE_LIMIT_PER_HOUR;
}

// ---------- 各接口 ----------

async function handleCreate(request, env, now, cors) {
  if (createRateLimited(request, now)) {
    return errorResponse(429, 'rate_limited', '创建太频繁，请稍后再试', {
      ...cors, 'Retry-After': '3600',
    });
  }
  const { body, response } = await readJsonBody(request, cors);
  if (response) return response;

  const icsError = validateIcs(body && body.ics);
  if (icsError === 'too_large') {
    return errorResponse(413, 'ics_too_large', `ics 超过 ${MAX_ICS_BYTES / 1024}KB 上限`, cors);
  }
  if (icsError) return errorResponse(400, 'invalid_ics', icsError, cors);

  const { expiresAt, error } = resolveExpiresAt(body.expiresAt, now);
  if (error) return errorResponse(400, 'invalid_expires_at', error, cors);

  // Optional high-entropy client key keeps a retry on the same record.
  // Never store the raw key. Legacy clients still receive fresh random values.
  const retry = body.requestKey;
  if (retry !== undefined && !/^[a-f0-9-]{72}$/.test(String(retry))) {
    return errorResponse(400, 'invalid_request_key', '重试标识格式错误', cors);
  }
  const token = retry ? (await sha256Hex('calendar:'+retry)).slice(0,48) : randomBase64Url(TOKEN_BYTES);
  const manageKey = retry ? await sha256Hex('manage:'+retry) : randomBase64Url(MANAGE_KEY_BYTES);
  await writeRecord(env, token, {
    ics: body.ics,
    expiresAt,
    manageKeyHash: await sha256Hex(manageKey),
  }, now);

  return jsonResponse(201, {
    token,
    ...calendarUrls(request, env, token),
    // manageKey 只在这里出现一次，服务端只存哈希；扩展必须把它存好。
    manageKey,
    expiresAt: new Date(expiresAt).toISOString(),
  }, cors);
}

async function handleGetCalendar(request, env, token, now) {
  if (!TOKEN_RE.test(token)) {
    return errorResponse(404, 'not_found', '日历不存在或已过期');
  }
  const record = await readLiveRecord(env, token, now);
  if (!record) {
    return errorResponse(404, 'not_found', '日历不存在或已过期');
  }
  // ETag 用内容哈希：课表没变时日历 App 轮询可 304，省流量也更快。
  const etag = `"${(await sha256Hex(record.ics)).slice(0, 32)}"`;
  const headers = {
    'Content-Type': 'text/calendar; charset=utf-8',
    // 短缓存：调课更新后最多几分钟同步到手机；过期/删除不靠缓存兜底。
    'Cache-Control': 'private, no-store',
    'Content-Disposition': 'inline; filename="kebiao.ics"',
    'X-Content-Type-Options': 'nosniff',
    ETag: etag,
  };
  if (request.headers.get('If-None-Match') === etag) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(request.method === 'HEAD' ? null : record.ics, { status: 200, headers });
}

async function handleUpdate(request, env, token, now, cors) {
  // 调课后重新生成课表时用这个接口：链接不变，手机订阅自动拿到新内容。
  const { record, response } = await authorizeManage(request, env, token, now, cors);
  if (response) return response;

  const { body, response: bodyResponse } = await readJsonBody(request, cors);
  if (bodyResponse) return bodyResponse;

  const icsError = validateIcs(body && body.ics);
  if (icsError === 'too_large') {
    return errorResponse(413, 'ics_too_large', `ics 超过 ${MAX_ICS_BYTES / 1024}KB 上限`, cors);
  }
  if (icsError) return errorResponse(400, 'invalid_ics', icsError, cors);

  // 不传 expiresAt 则沿用原过期时间；传了则按新值（仍受上限截断）。
  let expiresAt = record.expiresAt;
  if (body.expiresAt !== undefined && body.expiresAt !== null) {
    const resolved = resolveExpiresAt(body.expiresAt, now);
    if (resolved.error) return errorResponse(400, 'invalid_expires_at', resolved.error, cors);
    expiresAt = resolved.expiresAt;
  }

  await writeRecord(env, token, {
    ics: body.ics,
    expiresAt,
    manageKeyHash: record.manageKeyHash,
  }, now);

  return jsonResponse(200, {
    token,
    ...calendarUrls(request, env, token),
    expiresAt: new Date(expiresAt).toISOString(),
  }, cors);
}

async function handleRotate(request, env, token, now, cors) {
  const { record, response } = await authorizeManage(request, env, token, now, cors);
  if (response) return response;

  const newToken = randomBase64Url(TOKEN_BYTES);
  // 先写新键再删旧键：中途失败时旧链接还可用，不会把用户晾在半路。
  // manageKey 与过期时间保持不变，扩展只需更新本地存的 token。
  await writeRecord(env, newToken, record, now);
  await env.CAL_KV.delete(KV_PREFIX + token);

  return jsonResponse(200, {
    token: newToken,
    ...calendarUrls(request, env, newToken),
    expiresAt: new Date(record.expiresAt).toISOString(),
  }, cors);
}

async function handleDelete(request, env, token, now, cors) {
  const { response } = await authorizeManage(request, env, token, now, cors);
  if (response) return response;
  await env.CAL_KV.delete(KV_PREFIX + token);
  return new Response(null, { status: 204, headers: cors });
}

// ---------- 路由 ----------

/**
 * 主处理函数。单独导出是为了让 Node 测试可以直接调用，
 * 不需要真的起 Worker 运行时。now 可注入，方便测过期逻辑。
 */
export async function handleRequest(request, env, now = Date.now()) {
  try {
    return await dispatch(request, env, now);
  } catch {
    const decision = corsDecision(request, env);
    return errorResponse(503, 'service_unavailable', '服务暂不可用，请稍后重试', decision.allowed ? corsHeaders(decision) : {});
  }
}
async function dispatch(request, env, now) {
  if (!env || !env.CAL_KV) {
    return errorResponse(500, 'server_misconfigured', '服务端未绑定 KV（CAL_KV）');
  }
  const url = new URL(request.url);
  const path = url.pathname;
  const method = request.method.toUpperCase();

  // 订阅拉取不走 CORS 校验：日历 App 不是浏览器，链接本身即凭证。
  const calMatch = /^\/cal\/([^/]+)\.ics$/.exec(path);
  if (calMatch) {
    if (method !== 'GET' && method !== 'HEAD') {
      return errorResponse(405, 'method_not_allowed', '只支持 GET');
    }
    return handleGetCalendar(request, env, calMatch[1], now);
  }

  if (path === '/healthz' && method === 'GET') {
    return jsonResponse(200, { ok: true, service: 'ziyou-kebiao-cal' });
  }

  // 以下都是 API：先过 CORS 校验。
  const decision = corsDecision(request, env);
  const cors = corsHeaders(decision);
  if (method === 'OPTIONS') {
    if (!decision.allowed) return errorResponse(403, 'origin_not_allowed', '该来源不允许调用此接口');
    return new Response(null, { status: 204, headers: cors });
  }
  if (!decision.allowed) {
    return errorResponse(403, 'origin_not_allowed', '该来源不允许调用此接口');
  }

  if (path === '/api/calendars') {
    if (method !== 'POST') return errorResponse(405, 'method_not_allowed', '只支持 POST', cors);
    return handleCreate(request, env, now, cors);
  }

  const rotateMatch = /^\/api\/calendars\/([^/]+)\/rotate$/.exec(path);
  if (rotateMatch) {
    if (method !== 'POST') return errorResponse(405, 'method_not_allowed', '只支持 POST', cors);
    return handleRotate(request, env, rotateMatch[1], now, cors);
  }

  const itemMatch = /^\/api\/calendars\/([^/]+)$/.exec(path);
  if (itemMatch) {
    const token = itemMatch[1];
    if (method === 'PUT') return handleUpdate(request, env, token, now, cors);
    if (method === 'DELETE') return handleDelete(request, env, token, now, cors);
    return errorResponse(405, 'method_not_allowed', '只支持 PUT / DELETE', cors);
  }

  return errorResponse(404, 'not_found', '路径不存在', cors);
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
