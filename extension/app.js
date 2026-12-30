'use strict';

// 默认节次时间：广州大学课表页实测（2026-12-28），其他学校请按自己课表页改
var DEFAULT_PERIODS = [
  '1 08:30 09:15', '2 09:20 10:05', '3 10:25 11:10', '4 11:15 12:00',
  '5 13:50 14:35', '6 14:40 15:25', '7 15:45 16:30', '8 16:35 17:20',
  '9 18:20 19:05', '10 19:10 19:55', '11 20:00 20:45'
].join('\n');

// 示例课表（演示解析效果，含单双周与一格多课）
var SAMPLE_TABLES = [{
  rows: [
    ['节次', '星期一', '星期二', '星期三', '星期四', '星期五'],
    ['第1-2节',
      '高等数学Ⅰ2\n张三\n文清507\n1-16周', '',
      '大学物理Ⅱ\n李四\n文新711\n1-16周', '',
      '通用英语2\n王五\n文清301\n1-16周'],
    ['第3-4节',
      'C语言程序设计\n赵六\n实验楼402\n1-12周', '电路Ⅱ\n钱七\n文新113\n1-16周', '',
      '线性代数\n孙八\n文清507\n1-8,10-16周', ''],
    ['第5-6节', '',
      '大学体育2（飞盘）\n周九\n东区田径场\n1-15周(单)\n\n人工智能基础\n吴十\n文新201\n2-14周(双)',
      '', '中国近现代史纲要\n郑十一\n文清102\n1-16周', '']
  ]
}];

var courses = [];
var expandedIndex = -1;
var WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function weekdayOptions(selected) {
  var names = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  return names.map(function (n, i) {
    return '<option value="' + (i + 1) + '"' + (selected === i + 1 ? ' selected' : '') + '>' + n + '</option>';
  }).join('');
}

var ROW_H = 62;

function maxPeriod() {
  var times = parsePeriodTimes();
  var keys = Object.keys(times).map(Number);
  var fromCourses = courses.reduce(function (m, c) { return Math.max(m, c.endPeriod || 0); }, 0);
  return Math.max(11, fromCourses, keys.length ? Math.max.apply(null, keys) : 0);
}

function render() {
  var wrap = document.getElementById('gridWrap');
  if (!courses.length) {
    wrap.innerHTML = '<p class="empty">还没有课程。回到课表页点插件读取，或点右上角 ··· 手动添加。</p>';
    renderSummary();
    return;
  }
  var days = [1, 2, 3, 4, 5];
  if (courses.some(function (c) { return c.weekday === 6; })) days.push(6);
  if (courses.some(function (c) { return c.weekday === 7; })) days.push(7);
  var periods = maxPeriod();
  var times = parsePeriodTimes();
  var html = '<div class="week-grid" style="grid-template-columns:44px repeat(' +
    days.length + ',1fr)">';
  html += '<div></div>' + days.map(function (d) {
    return '<div class="day-head">' + WEEKDAY_NAMES[d - 1] + '</div>';
  }).join('');
  // 节次标签列 + 每天一列（课程绝对定位）
  html += '<div>' + Array.from({ length: periods }, function (_, i) {
    var t = times[i + 1];
    return '<div class="period-label" style="height:' + ROW_H + 'px"><b>' + (i + 1) + '</b>' +
      (t ? t[0] : '') + '</div>';
  }).join('') + '</div>';
  days.forEach(function (d) {
    html += '<div class="day-col" style="height:' + periods * ROW_H + 'px">';
    var dayCourses = courses.map(function (c, i) { return { c: c, i: i }; })
      .filter(function (x) { return x.c.weekday === d; });
    // 同一时段多门课（不同周次）并排分宽
    dayCourses.forEach(function (x) {
      var overlap = dayCourses.filter(function (y) {
        return y.c.startPeriod <= x.c.endPeriod && x.c.startPeriod <= y.c.endPeriod;
      });
      var slot = overlap.indexOf(x);
      var width = 100 / overlap.length;
      var top = (x.c.startPeriod - 1) * ROW_H + 3;
      var height = (x.c.endPeriod - x.c.startPeriod + 1) * ROW_H - 6;
      var sub = [x.c.location, KebiaoParser.weeksToText(x.c.weeks)].filter(Boolean).join(' · ');
      html += '<button class="course-block" data-open="' + x.i + '" style="top:' + top +
        'px;height:' + height + 'px;left:calc(' + slot * width + '% + 3px);right:auto;width:calc(' +
        width + '% - 6px)">' +
        '<span class="cb-name">' + esc(x.c.name || '未命名课程') + '</span>' +
        (sub ? '<span class="cb-sub">' + esc(sub) + '</span>' : '') + '</button>';
    });
    html += '</div>';
  });
  html += '</div>';
  wrap.innerHTML = html;
  wrap.querySelectorAll('[data-open]').forEach(function (btn) {
    btn.addEventListener('click', function () { openSheet(Number(btn.getAttribute('data-open'))); });
  });
  renderSummary();
}

var sheetIndex = -1;

function openSheet(i) {
  sheetIndex = i;
  var c = courses[i];
  document.getElementById('sheetBody').innerHTML =
    '<h2>' + esc(c.name || '新课程') + '</h2>' +
    '<div class="edit-grid">' +
    '<div class="span2"><label>课程</label><input data-f="name" value="' + esc(c.name) + '"></div>' +
    '<div><label>星期</label><select data-f="weekday">' + weekdayOptions(c.weekday) + '</select></div>' +
    '<div><label>节次</label><div class="period-pair">' +
    '<input data-f="startPeriod" type="number" min="1" max="14" value="' + c.startPeriod + '"><span>–</span>' +
    '<input data-f="endPeriod" type="number" min="1" max="14" value="' + c.endPeriod + '"></div></div>' +
    '<div><label>周次</label><input data-f="weeks" value="' + esc(KebiaoParser.weeksToText(c.weeks)) + '" placeholder="1-16周"></div>' +
    '<div><label>地点</label><input data-f="location" value="' + esc(c.location) + '"></div>' +
    '<div><label>教师</label><input data-f="teacher" value="' + esc(c.teacher) + '"></div>' +
    '</div>' +
    '<div class="sheet-actions">' +
    '<button class="del-course" id="sheetDelete">删除</button>' +
    '<button class="btn-primary" id="sheetDone">完成</button></div>';
  document.getElementById('sheetBackdrop').hidden = false;
  document.getElementById('sheet').hidden = false;
  document.getElementById('sheetDone').addEventListener('click', closeSheet);
  document.getElementById('sheetDelete').addEventListener('click', function () {
    courses.splice(sheetIndex, 1);
    sheetIndex = -1;
    document.getElementById('sheetBackdrop').hidden = true;
    document.getElementById('sheet').hidden = true;
    render();
  });
}

function closeSheet() {
  collect();
  document.getElementById('sheetBackdrop').hidden = true;
  document.getElementById('sheet').hidden = true;
  sheetIndex = -1;
  render();
}

function collect() {
  if (sheetIndex >= 0 && courses[sheetIndex]) {
    var c = courses[sheetIndex];
    document.querySelectorAll('#sheetBody [data-f]').forEach(function (input) {
      var f = input.getAttribute('data-f');
      if (f === 'weekday' || f === 'startPeriod' || f === 'endPeriod') c[f] = Number(input.value);
      else if (f === 'weeks') c.weeks = KebiaoParser.parseWeeks(input.value);
      else c[f] = input.value.trim();
    });
  }
  return courses.filter(function (c) { return c.name; });
}

// 开学对齐：选任意一天 + 第几教学周，反推第一周周一；没选返回 null（不猜）
function alignedMonday() {
  var date = document.getElementById('semesterStart').value;
  if (!date) return null;
  var week = Number(document.getElementById('anchorWeek').value) || 1;
  try {
    return KebiaoICS.semesterStartFromWeek(date, week);
  } catch (e) { return null; }
}

function renderSummary() {
  var list = courses.filter(function (c) { return c.name; });
  var start = alignedMonday();
  var status = document.getElementById('statusLine');
  var summary = document.getElementById('summary');
  if (!list.length) {
    status.textContent = '还没有读到课程';
    status.className = 'status-line';
    summary.textContent = '还没有课程';
    return;
  }
  var events = list.reduce(function (n, c) { return n + (c.weeks || []).length; }, 0);
  document.getElementById('generate').disabled = !start;
  document.getElementById('subscribeBtn').disabled = !start;
  if (start) {
    var monday = KebiaoICS.mondayOf(start);
    var maxWeek = Math.max.apply(null, list.map(function (c) {
      return Math.max.apply(null, (c.weeks || [1]).concat([1]));
    }));
    var end = new Date(monday);
    end.setDate(end.getDate() + maxWeek * 7 - 1);
    status.textContent = list.length + ' 门课 · ' + fmtCN(monday) + '开学 · 点课程可修改';
    status.className = 'status-line';
    summary.textContent = events + ' 个上课事件 · ' + fmtCN(monday) + ' 至 ' + fmtCN(end);
  } else {
    status.textContent = '⚠ ' + list.length + ' 门课 · 还没对齐开学日期，点右上角 ··· 选第一周任意一天';
    status.className = 'status-line warn';
    summary.textContent = '未对齐开学日期，生成已暂停（不猜日期）';
  }
}

function fmtCN(d) {
  return (d.getMonth() + 1) + '月' + d.getDate() + '日';
}

function parsePeriodTimes() {
  var map = {};
  document.getElementById('periodTimes').value.split('\n').forEach(function (line) {
    var m = line.trim().match(/^(\d{1,2})\s+(\d{1,2}:\d{2})\s+(\d{1,2}:\d{2})$/);
    if (m) map[Number(m[1])] = [m[2], m[3]];
  });
  return map;
}

function nextMonday() {
  var d = new Date();
  var diff = (8 - d.getDay()) % 7 || 7;
  d.setDate(d.getDate() + diff);
  return d.toISOString().slice(0, 10);
}

async function init() {
  document.getElementById('periodTimes').value = DEFAULT_PERIODS;
  // 开学日期不设默认值：填错全学期错位，宁可让用户自己选

  var params = new URLSearchParams(location.search);
  if (params.get('demo')) {
    courses = KebiaoParser.parseTables(SAMPLE_TABLES);
  } else if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.session) {
    var data = await chrome.storage.session.get(['rawTables']);
    if (data.rawTables) {
      courses = KebiaoParser.parseTables(data.rawTables);
      // 作息直接用课表页节次列读到的（广州大学实测即此格式），读不到才用默认
      var times = KebiaoParser.extractPeriodTimes(data.rawTables);
      var lines = Object.keys(times).sort(function (a, b) { return a - b; })
        .map(function (p) { return p + ' ' + times[p][0] + ' ' + times[p][1]; });
      if (lines.length >= 4) {
        document.getElementById('periodTimes').value = lines.join('\n');
        document.getElementById('periodNote').textContent = '已按课表页自动读取';
      }
    }
    if (!courses.length) courses = KebiaoParser.parseTables(SAMPLE_TABLES);
  } else {
    courses = KebiaoParser.parseTables(SAMPLE_TABLES);
  }
  render();
}

document.getElementById('addCourse').addEventListener('click', function () {
  collect();
  courses.push({ name: '', teacher: '', location: '', weekday: 1, startPeriod: 1, endPeriod: 2, weeks: [] });
  render();
  openSheet(courses.length - 1);
});

document.getElementById('importJson').addEventListener('click', function () {
  var result = document.getElementById('result');
  try {
    var data = JSON.parse(document.getElementById('kbJson').value);
    var parsed = KebiaoParser.parseZhengfangKbList(data);
    if (!parsed.length) throw new Error('没解析出课程，检查 JSON 里是否有 kbList 数组');
    courses = parsed;
    render();
    result.innerHTML = '<div class="ok">已解析 ' + parsed.length + ' 条课程，检查无误后生成日历文件。</div>';
  } catch (e) {
    result.innerHTML = '<div class="warnings">解析失败：' + esc(e.message) + '</div>';
  }
});

document.getElementById('generate').addEventListener('click', function () {
  var result = document.getElementById('result');
  try {
    var list = collect();
    if (!list.length) throw new Error('还没有课程，先读取课表或添加一门课');
    var monday = alignedMonday();
    if (!monday) throw new Error('先点右上角 ··· 选第一周任意一天，对齐开学日期');
    var out = KebiaoICS.generateICS(list, {
      semesterStart: monday,
      skipHolidays: document.getElementById('skipHolidays').value === '1',
      periodTimes: parsePeriodTimes(),
      reminderMinutes: Number(document.getElementById('reminder').value),
      calendarName: document.getElementById('calendarName').value.trim() || '我的课表'
    });
    var blob = new Blob([out.ics], { type: 'text/calendar;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = '课表.ics';
    a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
    var html = '<div class="ok">已生成课表.ics，共 ' + out.eventCount +
      ' 个上课事件。把文件发到手机点开即可加入原生日历（iPhone、安卓都支持）；Google 日历 / Outlook 在网页版设置里导入。</div>';
    if (out.warnings.length) {
      html += '<div class="warnings">' + esc(out.warnings.join('\n')) + '</div>';
    }
    result.innerHTML = html;
    var genBtn = document.getElementById('generate');
    genBtn.textContent = '✓ 已生成';
    genBtn.classList.add('done');
    setTimeout(function () {
      genBtn.textContent = '生成 .ics 日历文件';
      genBtn.classList.remove('done');
    }, 2600);
  } catch (e) {
    result.innerHTML = '<div class="warnings">' + esc(e.message) + '</div>';
  }
});

document.getElementById('semesterStart').addEventListener('change', renderSummary);
document.getElementById('anchorWeek').addEventListener('change', renderSummary);
document.getElementById('skipHolidays').addEventListener('change', renderSummary);
document.getElementById('settingsBtn').addEventListener('click', function () {
  var el = document.getElementById('settings');
  el.hidden = !el.hidden;
});
document.getElementById('sheetBackdrop').addEventListener('click', closeSheet);
document.getElementById('periodTimes').addEventListener('change', function () { collect(); render(); });

// ---- iPhone 扫码订阅（主动上传才联网，默认本地下载不变）----
// 订阅服务部署后把 Worker 地址填这里，如 https://kebiao-cal.<账号>.workers.dev
var SUBSCRIBE_API = 'https://ziyou-kebiao-cal.s3120269389.workers.dev';

function buildICS() {
  var list = collect();
  if (!list.length) throw new Error('还没有课程，先读取课表或添加一门课');
  var monday = alignedMonday();
  if (!monday) throw new Error('先对齐开学日期');
  var out = KebiaoICS.generateICS(list, {
    semesterStart: monday,
    skipHolidays: document.getElementById('skipHolidays').value === '1',
    periodTimes: parsePeriodTimes(),
    reminderMinutes: Number(document.getElementById('reminder').value),
    calendarName: document.getElementById('calendarName').value.trim() || '我的课表'
  });
  // 学期末 + 两周过期：按最后一节课日期估算
  var maxWeek = Math.max.apply(null, list.map(function (c) {
    return Math.max.apply(null, (c.weeks || [1]).concat([1]));
  }));
  var end = new Date(KebiaoICS.mondayOf(monday));
  end.setDate(end.getDate() + maxWeek * 7 + 14);
  out.expiresAt = end.toISOString();
  return out;
}

function qrSvg(text) {
  var qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  var n = qr.getModuleCount();
  var cell = 6, quiet = 4, size = (n + quiet * 2) * cell;
  var rects = '';
  for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) {
    if (qr.isDark(r, c)) {
      rects += '<rect x="' + (c + quiet) * cell + '" y="' + (r + quiet) * cell +
        '" width="' + cell + '" height="' + cell + '"/>';
    }
  }
  return '<svg class="qr" viewBox="0 0 ' + size + ' ' + size + '" role="img" aria-label="订阅二维码">' +
    '<rect width="' + size + '" height="' + size + '" fill="#fff"/>' +
    '<g fill="#000">' + rects + '</g></svg>';
}

function subStore() {
  return (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) || null;
}

async function openSubscribe() {
  var body = document.getElementById('subBody');
  document.getElementById('subBackdrop').hidden = false;
  document.getElementById('subSheet').hidden = false;
  if (!SUBSCRIBE_API) {
    body.innerHTML = '<h2>iPhone 扫码订阅</h2>' +
      '<p class="sub-note">订阅服务还没部署，这个入口暂时用不了。先用「生成 .ics」发到手机导入，效果一样，只是调课后要重新导入。</p>' +
      '<div class="sheet-actions"><button class="btn-primary" id="subClose">知道了</button></div>';
    document.getElementById('subClose').addEventListener('click', closeSubscribe);
    return;
  }
  var saved = null;
  var store = subStore();
  if (store) saved = (await store.get(['subscription'])).subscription || null;
  if (saved && saved.webcalUrl) { renderSubscription(saved); return; }
  body.innerHTML = '<h2>iPhone 扫码订阅</h2>' +
    '<p class="sub-note">确认后，课表会上传到订阅服务器，生成一个只有你知道的链接。' +
    'iPhone 扫码即可订阅，调课后重新上传会自动同步。链接可随时删除或更换，学期末自动过期。' +
    '不想上传就关掉这里，用本地 .ics 一样免费。</p>' +
    '<div class="sheet-actions"><button class="del-course" id="subCancel">取消</button>' +
    '<button class="btn-primary" id="subUpload">上传并生成二维码</button></div>';
  document.getElementById('subCancel').addEventListener('click', closeSubscribe);
  document.getElementById('subUpload').addEventListener('click', uploadSubscription);
}

function renderSubscription(saved) {
  var body = document.getElementById('subBody');
  body.innerHTML = '<h2>用 iPhone 相机扫码</h2>' + qrSvg(saved.webcalUrl) +
    '<p class="sub-note">扫码后点「订阅」。链接别发给别人，拿到链接的人能看到你的课表。</p>' +
    '<p class="sub-link">' + esc(saved.subscribeUrl) + '</p>' +
    '<div class="sheet-actions"><button class="del-course" id="subDelete">删除链接</button>' +
    '<button class="btn-ghost" id="subRotate">换新链接</button>' +
    '<button class="btn-primary" id="subUpdate">更新课表</button></div>' +
    '<div id="subMsg"></div>';
  document.getElementById('subUpdate').addEventListener('click', function () { uploadSubscription(true); });
  document.getElementById('subRotate').addEventListener('click', rotateSubscription);
  document.getElementById('subDelete').addEventListener('click', deleteSubscription);
}

async function apiCall(path, method, payload, manageKey) {
  var headers = { 'Content-Type': 'application/json' };
  if (manageKey) headers['X-Manage-Key'] = manageKey;
  var res = await fetch(SUBSCRIBE_API + path, {
    method: method, headers: headers,
    body: payload ? JSON.stringify(payload) : undefined
  });
  if (!res.ok) {
    var msg = '请求失败（' + res.status + '）';
    try { msg = (await res.json()).message || msg; } catch (e) {}
    throw new Error(msg);
  }
  return res.status === 204 ? null : res.json();
}

async function uploadSubscription(isUpdate) {
  var body = document.getElementById('subBody');
  try {
    var out = buildICS();
    var store = subStore();
    var saved = store ? (await store.get(['subscription'])).subscription : null;
    var result;
    if (isUpdate && saved && saved.token) {
      result = await apiCall('/api/calendars/' + saved.token, 'PUT',
        { ics: out.ics, expiresAt: out.expiresAt }, saved.manageKey);
      result = saved;
    } else {
      result = await apiCall('/api/calendars', 'POST',
        { ics: out.ics, expiresAt: out.expiresAt });
      if (store) await store.set({ subscription: result });
    }
    renderSubscription(result);
    var msg = document.getElementById('subMsg');
    if (msg) msg.innerHTML = '<div class="ok">已' + (isUpdate ? '更新' : '生成') +
      '，共 ' + out.eventCount + ' 个事件' +
      (out.skippedHolidays ? '，节假日剔除 ' + out.skippedHolidays + ' 次' : '') + '。</div>';
  } catch (e) {
    body.insertAdjacentHTML('beforeend',
      '<div class="warnings">' + esc(e.message) + '</div>');
  }
}

async function rotateSubscription() {
  var store = subStore();
  var saved = store ? (await store.get(['subscription'])).subscription : null;
  if (!saved) return;
  try {
    var result = await apiCall('/api/calendars/' + saved.token + '/rotate', 'POST', null, saved.manageKey);
    result.manageKey = saved.manageKey;
    if (store) await store.set({ subscription: result });
    renderSubscription(result);
  } catch (e) {
    document.getElementById('subMsg').innerHTML =
      '<div class="warnings">' + esc(e.message) + '</div>';
  }
}

async function deleteSubscription() {
  var store = subStore();
  var saved = store ? (await store.get(['subscription'])).subscription : null;
  if (!saved) return;
  try {
    await apiCall('/api/calendars/' + saved.token, 'DELETE', null, saved.manageKey);
    if (store) await store.remove(['subscription']);
    closeSubscribe();
  } catch (e) {
    document.getElementById('subMsg').innerHTML =
      '<div class="warnings">' + esc(e.message) + '</div>';
  }
}

function closeSubscribe() {
  document.getElementById('subBackdrop').hidden = true;
  document.getElementById('subSheet').hidden = true;
}
document.getElementById('subscribeBtn').addEventListener('click', openSubscribe);
document.getElementById('subBackdrop').addEventListener('click', closeSubscribe);


init();
