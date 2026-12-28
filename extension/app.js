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

function courseTimeText(c) {
  var times = parsePeriodTimes();
  var a = times[c.startPeriod], b = times[c.endPeriod];
  if (a && b) return a[0] + '–' + b[1];
  return '第' + c.startPeriod + '-' + c.endPeriod + '节';
}

function editPanel(c, i) {
  return '<div class="edit-panel" data-panel="' + i + '">' +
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
    '<button class="del-course" data-del="' + i + '">删除这门课</button></div>';
}

function render() {
  var body = document.getElementById('courseBody');
  if (!courses.length) {
    body.innerHTML = '<p class="empty">还没有课程。回到课表页点插件读取，或在下面手动添加。</p>';
  } else {
    var html = '';
    for (var wd = 1; wd <= 7; wd++) {
      var idx = courses.map(function (c, i) { return i; })
        .filter(function (i) { return courses[i].weekday === wd; })
        .sort(function (a, b) { return courses[a].startPeriod - courses[b].startPeriod; });
      if (!idx.length) continue;
      html += '<div class="day-group"><div class="day-title">' + WEEKDAY_NAMES[wd - 1] + '</div>';
      idx.forEach(function (i) {
        var c = courses[i];
        var sub = [c.location, c.teacher, KebiaoParser.weeksToText(c.weeks)]
          .filter(Boolean).join(' · ');
        html += '<div class="course-row" data-i="' + i + '">' +
          '<button class="course-head" data-toggle="' + i + '">' +
          '<span class="course-time">' + esc(courseTimeText(c)) + '</span>' +
          '<span class="course-main"><span class="course-name">' + esc(c.name || '未命名课程') + '</span>' +
          (sub ? '<span class="course-sub">' + esc(sub) + '</span>' : '') + '</span>' +
          '<span class="chevron' + (expandedIndex === i ? ' open' : '') + '">›</span></button>' +
          (expandedIndex === i ? editPanel(c, i) : '') + '</div>';
      });
      html += '</div>';
    }
    body.innerHTML = html;
  }
  document.getElementById('courseCount').textContent =
    courses.length ? '共 ' + courses.length + ' 条，点开可修改' : '';
  body.querySelectorAll('[data-toggle]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      collect();
      var i = Number(btn.getAttribute('data-toggle'));
      expandedIndex = expandedIndex === i ? -1 : i;
      render();
    });
  });
  body.querySelectorAll('[data-del]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      collect();
      courses.splice(Number(btn.getAttribute('data-del')), 1);
      expandedIndex = -1;
      render();
    });
  });
  body.querySelectorAll('[data-f]').forEach(function (input) {
    input.addEventListener('change', function () { collect(); renderSummary(); });
  });
  renderSummary();
}

function collect() {
  document.querySelectorAll('#courseBody .edit-panel').forEach(function (panel) {
    var i = Number(panel.getAttribute('data-panel'));
    var c = courses[i];
    if (!c) return;
    panel.querySelectorAll('[data-f]').forEach(function (input) {
      var f = input.getAttribute('data-f');
      if (f === 'weekday' || f === 'startPeriod' || f === 'endPeriod') c[f] = Number(input.value);
      else if (f === 'weeks') c.weeks = KebiaoParser.parseWeeks(input.value);
      else c[f] = input.value.trim();
    });
  });
  return courses.filter(function (c) { return c.name; });
}

function renderSummary() {
  var el = document.getElementById('summary');
  var list = courses.filter(function (c) { return c.name; });
  if (!list.length) { el.textContent = '还没有课程'; return; }
  var events = list.reduce(function (n, c) { return n + (c.weeks || []).length; }, 0);
  var start = document.getElementById('semesterStart').value;
  var text = list.length + ' 条课程 · ' + events + ' 个上课事件';
  if (start) {
    var monday = KebiaoICS.mondayOf(start);
    var maxWeek = Math.max.apply(null, list.map(function (c) {
      return Math.max.apply(null, (c.weeks || [1]).concat([1]));
    }));
    var end = new Date(monday);
    end.setDate(end.getDate() + maxWeek * 7 - 1);
    text += ' · ' + fmtCN(monday) + ' 至 ' + fmtCN(end);
  } else {
    text += ' · 还没填开学日期';
  }
  el.textContent = text;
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
  expandedIndex = courses.length - 1;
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

document.getElementById('semesterStart').addEventListener('change', renderSummary);
document.getElementById('periodTimes').addEventListener('change', function () { collect(); render(); });

init();
