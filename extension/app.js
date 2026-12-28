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

function render() {
  var body = document.getElementById('courseBody');
  body.innerHTML = courses.map(function (c, i) {
    return '<tr data-i="' + i + '">' +
      '<td><input data-f="name" value="' + esc(c.name) + '"></td>' +
      '<td><select data-f="weekday">' + weekdayOptions(c.weekday) + '</select></td>' +
      '<td style="white-space:nowrap"><input data-f="startPeriod" type="number" min="1" max="14" value="' + c.startPeriod + '" style="width:56px"> - ' +
      '<input data-f="endPeriod" type="number" min="1" max="14" value="' + c.endPeriod + '" style="width:56px"></td>' +
      '<td><input data-f="weeks" value="' + esc(KebiaoParser.weeksToText(c.weeks)) + '" placeholder="1-16周"></td>' +
      '<td><input data-f="location" value="' + esc(c.location) + '"></td>' +
      '<td><input data-f="teacher" value="' + esc(c.teacher) + '"></td>' +
      '<td><button class="del" data-del="' + i + '" title="删除">✕</button></td></tr>';
  }).join('');
  document.getElementById('courseCount').textContent =
    courses.length ? '（共 ' + courses.length + ' 条，可直接修改）' : '（还没有课程）';
  body.querySelectorAll('[data-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      collect();
      courses.splice(Number(btn.getAttribute('data-del')), 1);
      render();
    });
  });
}

function collect() {
  document.querySelectorAll('#courseBody tr').forEach(function (tr) {
    var i = Number(tr.getAttribute('data-i'));
    var c = courses[i];
    if (!c) return;
    tr.querySelectorAll('[data-f]').forEach(function (input) {
      var f = input.getAttribute('data-f');
      if (f === 'weekday' || f === 'startPeriod' || f === 'endPeriod') c[f] = Number(input.value);
      else if (f === 'weeks') c.weeks = KebiaoParser.parseWeeks(input.value);
      else c[f] = input.value.trim();
    });
  });
  return courses.filter(function (c) { return c.name; });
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
  document.getElementById('semesterStart').value = nextMonday();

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
      if (lines.length >= 4) document.getElementById('periodTimes').value = lines.join('\n');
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
    var out = KebiaoICS.generateICS(list, {
      semesterStart: document.getElementById('semesterStart').value,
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
      ' 个上课事件。把文件发到手机点开，加入日历即可。</div>';
    if (out.warnings.length) {
      html += '<div class="warnings">' + esc(out.warnings.join('\n')) + '</div>';
    }
    result.innerHTML = html;
  } catch (e) {
    result.innerHTML = '<div class="warnings">' + esc(e.message) + '</div>';
  }
});

init();
