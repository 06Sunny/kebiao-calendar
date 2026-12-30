# 自由课表

完全免费的课表导入工具。把教务课表导入手机原生日历，课表是你的，不该被锁在任何人的 App 里。**导入完，就可以关掉这个页面了。**

![自由课表预览](store/screenshot-1280x800.png)

## 为什么做这个

现有课程表软件把课表锁在自己 App 里，导入手机原生日历要么不给、要么收费，
还塞广告。这个工具反着来：

- **不注册账号、不碰密码**：学生自己登录教务系统、打开个人课表页，
  插件只读取课表表格，在本地解析
- **无广告、无会员墙**：导入日历核心功能永远免费
- **数据用开放格式带走**：生成标准 `.ics`，导入苹果 / Google / 安卓日历
- **用完即走**：一学期打开一次就够，不追求留存

## 当前状态（v0.3.0 候选版）

- [x] 电脑浏览器插件（Chrome / Edge，Manifest V3）：读取当前页课表表格
- [x] 本地解析：网格型课表（列=星期、行=节次）、列表型课表、
      新正方教务 `kbList` JSON（高级入口粘贴）
- [x] 单双周、分段周次（`1-8,10-16周`）、一格多课、相邻节次合并
- [x] 预览可编辑：课程、星期、节次、周次、地点、教师
- [x] 生成 `.ics`：含地点、教师、课前提醒、稳定 UID
- [x] 正方 V9 真实课表页结构验证（2026-12-28）：星期日在首列、节次格带具体时间、
      单元格字段顺序固定且带元数据、同格第二块可能无课程名，均已适配；
      插件在真实页面上的端到端点击测试待完成
- [x] Microsoft Edge 加载项商店上架（v0.1.0，2026-12-28 发布）
- [x] 法定节假日自动剔除 + 调休补课（内置国务院公布的 2026、2027 年安排；
      补课星期为推断，学校通知不同时请核对，可在设置里关闭）
- [x] 开学日期对齐：选第一周任意一天自动对齐周一，或填教学周反推；
      未对齐时暂停生成并明显警告，不猜日期
- [x] 强智、青果教务课表解析（借鉴 Dawn-Course 公开脚本的字段形态独立实现；
      **尚未在真实强智/青果页面实测，不保证**，欢迎各校同学拿脱敏结构反馈）
- [x] iPhone 扫码订阅：扩展端与 Cloudflare Worker + KV 后端（`server/`）已完成，
      扩展已配置服务地址。此版本的 Worker 重试及缓存改动需另行部署，不能假设线上已同步。
- [x] 作息核对、校区和季节配置（以名称区分）、本地导入导出、调休覆盖
- [x] 无表头助手、纯文本表格映射、金智和树维课程 JSON 实验入口（合成字段，未验证实际版本）

参见 [版本与验收说明](VERIFY.md)、[隐私政策](PRIVACY.md)和[第三方声明](extension/THIRD_PARTY_NOTICES.md)。

## 安装

**Edge 用户（推荐，一键安装）**：在 Microsoft Edge 里打开
[自由课表 - Microsoft Edge 加载项商店](https://microsoftedge.microsoft.com/addons/detail/nhbogjkcghbebamdeaoollaldghmnoob)，
点「获取」即可。也可以在 Edge 加载项商店里搜「自由课表」。

装好后：自己登录教务系统，打开个人课表页，点插件图标 →「读取当前页课表」，
检查解析结果，在设置里选第一周任意一天对齐开学日期（中途导入填当前教学周），
核对课表、节次作息并生成 `.ics`，把 `.ics` 发到手机点开，加入原生日历（iPhone、安卓、Google 日历、Outlook 都支持）。
法定节假日的课默认自动剔除、调休日自动补课，可在设置里关闭。

**Chrome 用户 / 开发者模式**：

1. 打开 Chrome / Edge 的扩展管理页（`chrome://extensions` 或 `edge://extensions`）
2. 打开「开发者模式」
3. 「加载已解压的扩展程序」，选择本仓库的 `extension/` 文件夹
4. 后续步骤同上

没有课表页时可点插件里的「先看示例演示」。

## 隐私

解析与生成全部在浏览器本地完成。不读取输入框和密码。默认不发送网络请求、
不上传课表。插件权限只有 `activeTab`（你点击时读当前页）、
`scripting`、`storage`（页面间传递解析结果、保存订阅管理密钥）。

唯一例外是可选的「iPhone 扫码订阅」：只有你主动点击并确认上传时，
生成的 `.ics` 才会存到订阅服务器（Cloudflare Worker + KV）换取一个不可猜的
订阅链接。上传内容包含课程名称、时间、地点、教学周、节次与提醒，省略教师字段。
链接可删除或更换，跨节点撤销可能延迟。默认最后教学周后约两周过期，最长 366 天。

## 先行项目与借鉴（先查 GitHub，再动手）

开发前调研了同类开源项目，本项目未复制其代码，借鉴的是公开说明中的经验：

- [Dawn-Course 破晓课程表](https://github.com/HF-CYGG/Dawn-Course)（GPL-3.0）：
  正方/强智/青果等教务 JS 解析脚本、本地优先原则。选 AGPL-3.0 后，
  后续可合法借用其 GPL 解析脚本并保留署名。
- [ShangKeSchedule 上课](https://github.com/qiqqqqq517/shangkeschedule)（Apache-2.0）：
  1700+ 高校索引、ICS 导出；其学校专属适配脚本为私有仓库，
  本项目打算把学校适配也完全开源、由各校同学提交。
- [xjtu-timetable-calendar](https://pypi.org/project/xjtu-timetable-calendar/)：
  学生自己完成统一认证、课表事实与校历/作息分离、稳定 UID 增量更新、
  订阅链接用不可猜 token 文件名托管到自己的 GitHub Pages。
- [Peoplesoft-Calendar-to-ICS](https://github.com/THEzsc/Peoplesoft-Calendar-to-ICS)：
  离线网页 + 油猴脚本双通道、导入前预览核对、节假日停课扣除。
- [zfn_api](https://github.com/openschoolcn/zfn_api)（MPL-2.0）：
  新正方教务 `kbList` 接口字段形态（kcmc/xm/cdmc/xqj/jcs/zcd）。

## 结构

```
extension/
  manifest.json      插件清单（MV3，default_locale zh_CN）
  popup.html/js      点击插件：读取当前页表格
  app.html/js        预览编辑 + 生成 .ics + 扫码订阅
  lib/parser.js      课表解析核心（正方/强智/青果/网格/列表/kbList，纯函数可测）
  lib/holidays.js    法定节假日与调休数据（2026、2027 国务院公布）
  lib/ics.js         ICS 生成 + 节假日剔除/补课 + 开学对齐（纯函数可测）
  lib/qrcode.js      二维码生成（qrcode-generator，MIT，见文件头声明）
server/
  worker.js          扫码订阅后端（Cloudflare Worker + KV，部署见 server/README.md）
tests/
  parser.test.js     node tests/parser.test.js
  holidays.test.js   node tests/holidays.test.js
  systems.test.js    node tests/systems.test.js（强智/青果合成数据，未实测）
  server/worker.test.js  node --test server/worker.test.js
```

第三方署名：二维码库 [qrcode-generator](https://github.com/kazuhikoarase/qrcode-generator)
（Kazuhiko Arase，MIT，与 AGPL-3.0 兼容，文件头保留原声明）；
强智/青果字段形态借鉴 Dawn-Course（GPL-3.0）公开脚本，未复制代码。

## 许可证

本项目采用 AGPL-3.0，详见 [LICENSE](LICENSE)。第三方库保留各自的授权与署名。
