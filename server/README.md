# 自由课表 · 扫码订阅后端（Cloudflare Worker + KV）

扩展的默认路径不变：课表在本地解析、本地生成 `.ics`、本地下载。
只有当用户在扩展里**主动点「扫码订阅」**时，扩展才把生成的 `.ics` 上传到这个
Worker，换一个不可猜 token 的订阅链接；用户用 iPhone 扫二维码（`webcal://`）
订阅到原生日历。之后调课重新生成时，扩展用管理密钥更新同一链接的内容，
手机端自动同步，不用重新扫码。

本目录是独立模块，只包含后端；扩展端的上传按钮、二维码生成不在这里。

```
server/
  worker.js        Worker 本体（ES module，零依赖，注释中文）
  worker.test.js   Node 内置 test + 内存 KV mock，离线可跑
  wrangler.toml    部署配置（KV binding 名 CAL_KV，占位符需部署者填写）
  README.md        本文件
```

## API

| 方法与路径 | 说明 | 鉴权 |
|---|---|---|
| `POST /api/calendars` | 创建。请求体 `{ics, expiresAt?}`，返回 `201 {token, subscribeUrl, webcalUrl, manageKey, expiresAt}` | 无（靠限流与内容校验防滥用） |
| `GET /cal/<token>.ics` | 拉取日历。`text/calendar; charset=utf-8`，`Cache-Control: private, no-store`，带 ETag 支持 `If-None-Match` → 304 | 链接本身即凭证 |
| `PUT /api/calendars/<token>` | 更新内容 `{ics, expiresAt?}`，链接不变（调课后用） | `X-Manage-Key` 头 |
| `POST /api/calendars/<token>/rotate` | 换新 token，请求撤销旧链接，跨节点可能延迟；manageKey 与过期时间不变 | `X-Manage-Key` 头 |
| `DELETE /api/calendars/<token>` | 删除，返回 204 | `X-Manage-Key` 头 |
| `GET /healthz` | 健康检查，返回 `{ok: true}` | 无 |

约定：

- `expiresAt` 可传 ISO 字符串或 epoch 毫秒；不传默认 **180 天**（约一学期）；
  超过 **366 天**会被截断到 366 天，响应里回传实际生效的过期时间，客户端以响应为准。
  建议扩展传「学期结束 + 两周」。
- `manageKey` 只在创建响应里出现一次，服务端只存它的 SHA-256 哈希。
  扩展必须把 `token` 和 `manageKey` 一起存进 `chrome.storage.local`；
  丢了 manageKey 就无法更新/删除/换链接，只能等过期（或重新创建一条新链接）。
  也接受 `Authorization: Bearer <manageKey>`。
- 错误统一返回 `{error, message}`：`400` 参数/内容不合法，`401` 缺管理密钥，
  `403` 管理密钥错误或来源不允许，`404` 不存在或已过期（不区分两者），
  `405` 方法不对，`413` 超限，`415` Content-Type 不对，`429` 创建太频繁。
- CORS：只允许扩展页面来源（`chrome-extension://`、`moz-extension://`、
  `safari-web-extension://`）跨域调用 API 并回显该 Origin；普通网页 Origin 一律 403。
  无 Origin 的请求（curl、日历 App）放行——CORS 不是鉴权手段，真正的凭证是
  token 与 manageKey。想再收紧，在 `wrangler.toml` 里填 `ALLOWED_EXTENSION_IDS`
  （逗号分隔的扩展 ID 名单），之后只认名单内的扩展。

示例（把域名换成部署后的实际域名）：

```bash
# 创建
curl -s -X POST https://cal.example.com/api/calendars \
  -H 'Content-Type: application/json' \
  -d '{"ics":"BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:1\r\nDTSTART:20270301T080000Z\r\nDTEND:20270301T094000Z\r\nSUMMARY:高等数学\r\nEND:VEVENT\r\nEND:VCALENDAR"}'

# 拉取（iPhone 订阅走 webcal://cal.example.com/cal/<token>.ics）
curl -i https://cal.example.com/cal/<token>.ics

# 删除
curl -X DELETE https://cal.example.com/api/calendars/<token> \
  -H 'X-Manage-Key: <创建时返回的 manageKey>'
```

## 隐私：存什么、存多久、怎么删

- **存什么**：KV 里每个日历只存三样——`.ics` 内容、过期时间、管理密钥的
  SHA-256 哈希。不另建身份字段，ICS 自身可能含个人信息，不存明文管理密钥，代码里不打任何日志。
  但请注意 `.ics` 本身包含课程名、地点、教师，也就是说上传等于把课表内容
  托管到部署者的 Cloudflare 账号下；扩展端必须在用户主动点击时才上传，
  并把这一点说清楚。默认本地下载路径不经过这里。
- **链接即凭证**：token 是 24 字节（192 bit）加密随机数，不可枚举、不可猜；
  但任何拿到链接的人都能读这份课表，要像密码一样对待。怀疑泄露时：
  `rotate` 换新链接（旧链接的撤销可能延迟，手机需重新扫码），或直接删除。
- **存多久**：到 `expiresAt` 为止（默认 180 天，最长 366 天）。
  KV 的 TTL 会自动清除；即使 TTL 还没生效，过期后拉取也会 404 并顺手删除记录。
- **怎么删**：扩展里带 manageKey 调 `DELETE` 即删（KV 全球传播通常在 60 秒内，
  见下方「已知限制」）。没有 manageKey 时只能等过期——这是无账号设计的代价。
- **部署者注意**：Worker 的请求日志 / Logpush 里可能出现带 token 的 URL 路径。
  不要开启会把完整 URL 落盘或外发的日志功能，更不要把日志分享出去；
  `wrangler tail` 实时看日志时同理，输出里可能有 token。

## 防滥用

- `.ics` 上限 **512KB**（一学期课表通常 30–80KB），超限 413；请求体上限 768KB，
  解析前先拒。
- 内容必须以 `BEGIN:VCALENDAR` 开头、`END:VCALENDAR` 结尾且至少含一个
  `VEVENT`，挡住把这里当任意文件托管。
- 创建接口有同 IP 每小时 120 次的粗粒度限流（isolate 内存计数，尽力而为；
  阈值放宽是考虑校园网 NAT 共用出口 IP）。生产环境建议在 Cloudflare 控制台
  再加一条 WAF 速率限制规则（针对 `POST /api/calendars`），那才是强保证。
- 过期上限 366 天，防止永久占用存储。

## 部署

前置：一个 Cloudflare 账号（免费版即可起步，额度见下），本地装好 Node 18+。

```bash
cd server
npm install -g wrangler   # 或用 npx wrangler，下同
wrangler login            # 浏览器里授权自己的 Cloudflare 账号

# 1. 创建 KV 命名空间（生产 + 本地预览各一个）
wrangler kv namespace create CAL_KV
wrangler kv namespace create CAL_KV --preview
#    把输出的 id / preview_id 填进 wrangler.toml 的 [[kv_namespaces]]
#    （旧版 wrangler 命令是 `wrangler kv:namespace create`）

# 2. 本地先跑一遍测试和本地服务
node --test worker.test.js
wrangler dev              # 本地地址，curl 试一遍上面的示例

# 3. 部署
wrangler deploy
#    部署后地址形如 https://ziyou-kebiao-cal.<你的子域>.workers.dev
curl https://ziyou-kebiao-cal.<你的子域>.workers.dev/healthz
```

可选：绑定自定义域名（推荐，订阅链接更短、二维码更稀疏、也更好记）：

1. 域名先托管到同一个 Cloudflare 账号；
2. 在 `wrangler.toml` 里取消 `[[routes]]` 的注释，改成自己的子域名
   （如 `cal.example.com`），再 `wrangler deploy`，DNS 记录会自动创建；
3. 可选填 `[vars]` 里的 `PUBLIC_BASE_URL = "https://cal.example.com"`，
   让 API 返回的链接固定用这个域名（不填时自动用请求自身的域名，一般够用）；
4. 绑好自定义域名后可把 `workers_dev = false`，只保留自己的域名入口。

关于免费额度（以 Cloudflare 当前公布为准，部署前请再核对）：
Workers 免费版约 10 万请求/天，KV 免费版约 10 万读/天、**1000 写/天**、1GB 存储。
读（手机轮询订阅）很宽裕；写是瓶颈——每次创建/更新/rotate/删除都是一次写，
1000 写/天大约够每天几百个新用户扫码订阅。真到不够用时，Workers Paid
（约 5 美元/月）把 KV 写额度抬高两个数量级；或者把存储换成 R2/D1，
API 层不用动。

## 扩展端整合要点（给协调者）

- 上传必须用户主动触发；界面上说清「课表会上传到服务器托管，链接即凭证，
  按实际到期日清除，可随时删除/换链接」。默认下载路径保持不变。
- 创建成功后把 `{token, manageKey, subscribeUrl, webcalUrl, expiresAt}`
  存 `chrome.storage.local`；再次打开时若已有记录，优先展示已有二维码，
  调课后用 `PUT` 更新同一链接，不要每次都新建（省 KV 写额度，也不用重扫码）。
- 二维码编码 `webcalUrl`（不是 https 版），iPhone 相机扫码会直接提示订阅日历。
  生成方案见交付报告：推荐 vendoring 单文件 MIT 库 qrcode-generator，
  本地生成、不联网、不引入构建步骤。
- 扩展页面 `fetch` 本 API 依赖上面的 CORS 回显；若将来把
  `ALLOWED_EXTENSION_IDS` 收紧，记得把商店版与开发版的扩展 ID 都填上。
  也可以在 `manifest.json` 里加 `host_permissions` 指向部署域名，
  但那会让安装时多一条权限提示，能靠 CORS 就别加。
- 部署域名确定后，把 API 基地址写进扩展配置；换域名时旧链接全部失效，
  所以域名一旦对外发布就不要轻易换。

## 已知限制

- **KV 最终一致**：创建/删除/rotate 后，全球各节点同步通常在 60 秒内。
  极端情况下刚扫码的手机可能先拉到 404（日历 App 会自动重试），
  刚删除的链接可能多活几十秒。课表场景可接受；要强一致需换 Durable Objects。
- **无账号**：丢了 manageKey 无法自助删除/更新，只能等过期。
  这是为「不注册、不留个人信息」付的代价，界面上要提醒用户链接别外传。
- **iOS 订阅刷新节奏由系统决定**（通常几小时一次，可在日历设置里改），
  响应禁止公共缓存。KV 最终一致性和手机刷新间隔会延迟同步。
- 本服务只托管「用户主动上传的这一份 .ics」，不回源教务系统，
  调课后仍需用户重新打开扩展点一次更新（`PUT`）。

## 许可证

本目录代码与仓库整体一致，AGPL-3.0。谁部署修改版对外提供服务，
须按 AGPL 公开其修改后的源码——和扩展端同一个立场：不许拿它去锁用户。

## 0.3.0 部署差异

扩展创建时发送可选的 requestKey（两个随机 UUID 串联，按管理密钥保护，不记录）。
同一标识在新 Worker 的一小时客户端重试窗口内复用同一条记录，重试会覆盖内容。
旧客户端省略时保持原有行为。不要在日志中记录请求体、完整路径或授权头。
本机 Mock 测试不需要任何云端凭据。远程预览必须单独创建 KV 并设置 preview_id。
正式更新先验证 Worker，再提交扩展。删除、换链及更新均受 KV 最终一致性约束，换链也不是事务。
