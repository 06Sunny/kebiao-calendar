# 自由课表 0.3.0 候选版验收说明

基于 6ed559d，未提交商店，未部署新 Worker。测试只用合成课程、虚构校区和内存 KV。不要提交教务账号、原页面、学生数据、真实订阅链接或密钥。

## 自动化

在仓库根目录使用 Node 24。

```sh
node --test tests/*.test.js server/worker.test.js
```

浏览器测试需要本机 Edge 与 playwright-core 1.66.1。开发环境可运行以下命令。测试在隔离的无头 Edge 中使用拦截的合成网页与模拟存储、订阅接口。它没有加载已签名商店扩展。

```sh
npm install --no-save --package-lock=false --ignore-scripts playwright-core@1.66.1
node tests/browser.cjs
```

浏览器测试模拟一次 HTTP 429，控制台预期出现该状态码。CI 在两个时区执行 Node 回归和静态检查。未在远端执行 GitHub Actions。

## 按模块验证

| 模块 | 自动化入口 | 手动验收 |
|---|---|---|
| A 防错 | node tests/browser.cjs | 未读到课程时预览为空。示例不能上传。清空周次、缺少节次或所有课都被剔除时无法导出。核对成功后比较预览与 VEVENT 数。 |
| B 调休 | node --test tests/holidays.test.js tests/regression.test.js | 以 2026-08-31 开学，周二第 6 周课补到 9 月 20 日，第 3 周课不额外补。设置覆盖填 2026-09-20 - 可取消。学校通知优先。 |
| C 解析 | node --test tests/systems.test.js tests/regression.test.js | 合成表留空周一，确认周二不左移。单格两门课、离散节次均分开。检查无表头提示。 |
| D 作息 | node tests/browser.cjs | 输入示例校区和季节名，保存、加载、导出、导入。时间逆序和重叠应被阻止。重新加载后需要确认。 |
| E 订阅 | node tests/browser.cjs | 模拟 429、重试、过期、关闭。另在隔离测试服务以合成课表核对真机扫码、复制、换链、更新、删除、断网与下载。不要在生产服务做测试。 |
| F 隐私 | node tests/browser.cjs | 观察网络，无主动确认时无课表上传。检查本地 ICS 有合成教师，订阅正文不含该字段。核对打包权限及隐私文案。 |
| G 后端 | node --test server/worker.test.js | 独立测试 KV 验证超限、断网、重试、过期和撤销传播。生产和预览不得共用绑定。 |
| H 视觉 | node tests/browser.cjs | 打开示例，确认黑底、主按钮柠檬绿、设置折叠、二维码单主操作。 |
| I 无障碍 | node tests/browser.cjs | 360×420 和 1280×800 窗口，Tab、Shift+Tab、Escape、200% 缩放及读屏。确认返回焦点和面板滚动。 |
| J 新格式 | node --test tests/regression.test.js | 设置中选择金智或树维，粘贴下方 JSON，确认周二第 1 至 2 节、两周。 |
| K 识别助手 | node --test tests/regression.test.js | 无表头选 0 行，星期列与节次列分开。可按制表符粘贴，设置周日首列及自定义分隔符。 |
| L 发布 | node --test tests/*.test.js server/worker.test.js | 核对 CI、AGPL、MIT 声明、公开隐私链接、版本和 ZIP 根目录。 |

## 实验性 JSON

金智字段示例

```json
[{"KCM":"示例甲","KSJC":1,"JSJC":2,"SKXQ":2,"ZCMC":"1-2周"}]
```

树维字段示例

```json
{"activities":[{"courseName":"示例甲","startUnit":1,"endUnit":2,"weekday":2,"weekIndexes":[1,2]}]}
```

作息文件示例

```json
{"name":"示例大学 / 北区 / 夏季","periods":{"1":["08:00","08:45"],"2":["08:50","09:35"]}}
```

## 发布前条件

- 金智和树维是实验性字段映射，未验证真实版本或专用自动读取。强智、青果也只测试合成结构。学校作息仅内置原项目广州大学参考值，校区和季节以名称区分，不猜用户学校。
- 已核对[2026 年通知](https://www.beijing.gov.cn/fwcj/calendar/shts/690abd58091e1a7398401381.html)和[2027 年通知](https://www.forestry.gov.cn/lyj/1/szxx/20261105/695102.html)，修正 2027 年国庆后调休为 10 月 9 日。补课映射是推断。仅在学期内及末周后两周处理补课，按原课日期匹配教学周。更早的跨学期补课不自动添加。
- 此版日历 UID 加入学期标识，旧版文件重复导入可能产生重复日程。升级时先检查原日历，优先导入到单独日历。
- Worker 修改需要单独发布。旧部署不支持重试标识复用和新的缓存策略。KV 最终一致，换链非原子操作。正式服务端验证和 iPhone 真机测试尚待完成。
- 先发布与候选版相符的源码、隐私政策，再核对 Edge 开发者中心的实际权限、数据使用声明和公开政策地址。单独获得授权后才可对外发布。
