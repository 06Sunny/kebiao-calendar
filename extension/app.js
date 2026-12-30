'use strict';

// 默认节次时间：广州大学课表页实测（2026-12-28），其他学校请按自己课表页改
var DEFAULT_PERIODS = [
  '1 08:30 09:15',
  '2 09:20 10:05',
  '3 10:25 11:10',
  '4 11:15 12:00',
  '5 13:50 14:35',
  '6 14:40 15:25',
  '7 15:45 16:30',
  '8 16:35 17:20',
  '9 18:20 19:05',
  '10 19:10 19:55',
  '11 20:00 20:45',
].join('\n');

// 示例课表（演示解析效果，含单双周与一格多课）
var SAMPLE_TABLES = [
  {
    rows: [
      ['节次', '星期一', '星期二', '星期三', '星期四', '星期五'],
      [
        '第1-2节',
        '高等数学Ⅰ2\n张三\n文清507\n1-16周',
        '',
        '大学物理Ⅱ\n李四\n文新711\n1-16周',
        '',
        '通用英语2\n王五\n文清301\n1-16周',
      ],
      [
        '第3-4节',
        'C语言程序设计\n赵六\n实验楼402\n1-12周',
        '电路Ⅱ\n钱七\n文新113\n1-16周',
        '',
        '线性代数\n孙八\n文清507\n1-8,10-16周',
        '',
      ],
      [
        '第5-6节',
        '',
        '大学体育2（飞盘）\n周九\n东区田径场\n1-15周(单)\n\n人工智能基础\n吴十\n文新201\n2-14周(双)',
        '',
        '中国近现代史纲要\n郑十一\n文清102\n1-16周',
        '',
      ],
    ],
  },
];

var courses = [];
var WEEKDAY_NAMES = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function weekdayOptions(selected) {
  var names = ['周一', '周二', '周三', '周四', '周五', '周六', '周日'];
  return names
    .map(function (n, i) {
      return (
        '<option value="' +
        (i + 1) +
        '"' +
        (selected === i + 1 ? ' selected' : '') +
        '>' +
        n +
        '</option>'
      );
    })
    .join('');
}

var ROW_H = 64;

function maxPeriod() {
  var times = parsePeriodTimes();
  var keys = Object.keys(times).map(Number);
  var fromCourses = courses.reduce(function (m, c) {
    return Math.max(m, c.endPeriod || 0);
  }, 0);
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
  if (
    courses.some(function (c) {
      return c.weekday === 6;
    })
  )
    days.push(6);
  if (
    courses.some(function (c) {
      return c.weekday === 7;
    })
  )
    days.push(7);
  var periods = maxPeriod();
  var times = parsePeriodTimes();
  var html =
    '<div class="week-grid" style="grid-template-columns:44px repeat(' + days.length + ',1fr)">';
  html +=
    '<div></div>' +
    days
      .map(function (d) {
        return '<div class="day-head">' + WEEKDAY_NAMES[d - 1] + '</div>';
      })
      .join('');
  // 节次标签列 + 每天一列（课程绝对定位）
  html +=
    '<div>' +
    Array.from({ length: periods }, function (_, i) {
      var t = times[i + 1];
      return (
        '<div class="period-label" style="height:' +
        ROW_H +
        'px"><b>' +
        (i + 1) +
        '</b>' +
        (t ? t[0] : '') +
        '</div>'
      );
    }).join('') +
    '</div>';
  days.forEach(function (d) {
    html += '<div class="day-col" style="height:' + periods * ROW_H + 'px">';
    var dayCourses = courses
      .map(function (c, i) {
        return { c: c, i: i };
      })
      .filter(function (x) {
        return x.c.weekday === d;
      });
    // 同一时段多门课（不同周次）并排分宽
    dayCourses.forEach(function (x) {
      var overlap = dayCourses.filter(function (y) {
        return y.c.startPeriod <= x.c.endPeriod && x.c.startPeriod <= y.c.endPeriod;
      });
      var slot = overlap.indexOf(x);
      var width = 100 / overlap.length;
      var top = (x.c.startPeriod - 1) * ROW_H + 4;
      var height = (x.c.endPeriod - x.c.startPeriod + 1) * ROW_H - 8;
      var sub = [x.c.location, KebiaoParser.weeksToText(x.c.weeks)].filter(Boolean).join(' · ');
      html +=
        '<button class="course-block" data-open="' +
        x.i +
        '" style="top:' +
        top +
        'px;height:' +
        height +
        'px;left:calc(' +
        slot * width +
        '% + 4px);right:auto;width:calc(' +
        width +
        '% - 8px)">' +
        '<span class="cb-name">' +
        esc(x.c.name || '未命名课程') +
        '</span>' +
        (sub ? '<span class="cb-sub">' + esc(sub) + '</span>' : '') +
        '</button>';
    });
    html += '</div>';
  });
  html += '</div>';
  wrap.innerHTML = html;
  wrap.querySelectorAll('[data-open]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      openSheet(Number(btn.getAttribute('data-open')));
    });
  });
  renderSummary();
}

var sheetIndex = -1;

function openSheet(i) {
  sheetIndex = i;
  var c = courses[i];
  document.getElementById('sheetBody').innerHTML =
    '<h2>' +
    esc(c.name || '新课程') +
    '</h2>' +
    '<div class="edit-grid">' +
    '<div class="span2"><label>课程</label><input data-f="name" value="' +
    esc(c.name) +
    '"></div>' +
    '<div><label>星期</label><select data-f="weekday">' +
    weekdayOptions(c.weekday) +
    '</select></div>' +
    '<div><label>节次</label><div class="period-pair">' +
    '<input data-f="startPeriod" type="number" min="1" max="20" value="' +
    c.startPeriod +
    '"><span>–</span>' +
    '<input data-f="endPeriod" type="number" min="1" max="20" value="' +
    c.endPeriod +
    '"></div></div>' +
    '<div><label>周次</label><input data-f="weeks" value="' +
    esc(KebiaoParser.weeksToText(c.weeks)) +
    '" placeholder="1-16周"></div>' +
    '<div><label>地点</label><input data-f="location" value="' +
    esc(c.location) +
    '"></div>' +
    '<div><label>教师</label><input data-f="teacher" value="' +
    esc(c.teacher) +
    '"></div>' +
    '</div>' +
    '<div class="sheet-actions">' +
    '<button class="del-course" id="sheetDelete">删除</button>' +
    '<button class="btn-primary" id="sheetDone">完成</button></div>';
  $('sheetBody')
    .querySelectorAll('[data-f]')
    .forEach((input) => {
      input.setAttribute(
        'aria-label',
        { startPeriod: '开始节次', endPeriod: '结束节次' }[input.dataset.f] ||
          input.parentElement.querySelector('label').textContent,
      );
    });
  modal('sheet', true);
  document.getElementById('sheet').hidden = false;
  document.getElementById('sheetDone').addEventListener('click', closeSheet);
  document.getElementById('sheetDelete').addEventListener('click', function () {
    courses.splice(sheetIndex, 1);
    sheetIndex = -1;
    modal('sheet', false);
    document.getElementById('sheet').hidden = true;
    render();
  });
}

function closeSheet() {
  const inputs = [...$('sheetBody').querySelectorAll('[data-f]')];
  const bad = inputs.find(
    (x) =>
      !x.checkValidity() ||
      (['name', 'startPeriod', 'endPeriod'].includes(x.dataset.f) && !x.value.trim()),
  );
  if (bad || +inputs[2].value > +inputs[3].value) {
    (bad || inputs[2]).focus();
    alert('请核对课程名与起止节次');
    return;
  }
  collect();
  modal('sheet', false);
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
      else if (f === 'weeks')
        c.weeks = KebiaoParser.parseWeeks(
          /^[\d,，、~至～\s-]+$/.test(input.value) ? input.value + '周' : input.value,
        );
      else c[f] = input.value.trim();
    });
  }
  return courses.filter(function (c) {
    return c.name;
  });
}

// 开学对齐：选任意一天 + 第几教学周，反推第一周周一；没选返回 null（不猜）
function alignedMonday() {
  var date = document.getElementById('semesterStart').value;
  if (!date) return null;
  var week = Number(document.getElementById('anchorWeek').value);
  if (week < 1 || week > 30 || !Number.isInteger(week)) return null;
  try {
    return KebiaoICS.semesterStartFromWeek(date, week);
  } catch (e) {
    return null;
  }
}

var SUBSCRIBE_API = 'https://ziyou-kebiao-cal.s3120269389.workers.dev';

function qrSvg(text) {
  var qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  var n = qr.getModuleCount();
  var cell = 6,
    quiet = 4,
    size = (n + quiet * 2) * cell;
  var rects = '';
  for (var r = 0; r < n; r++)
    for (var c = 0; c < n; c++) {
      if (qr.isDark(r, c)) {
        rects +=
          '<rect x="' +
          (c + quiet) * cell +
          '" y="' +
          (r + quiet) * cell +
          '" width="' +
          cell +
          '" height="' +
          cell +
          '"/>';
      }
    }
  return (
    '<svg class="qr" viewBox="0 0 ' +
    size +
    ' ' +
    size +
    '" role="img" aria-label="订阅二维码">' +
    '<rect width="' +
    size +
    '" height="' +
    size +
    '" fill="#fff"/>' +
    '<g fill="#000">' +
    rects +
    '</g></svg>'
  );
}

const $ = (id) => document.getElementById(id);
const demo = new URLSearchParams(location.search).get('demo') === '1';
const local = globalThis.chrome?.storage?.local;
let tables = [],
  profiles = {},
  previous,
  active,
  reviewNeeded = false;
function modal(id, open) {
  const el = $(id);
  el.hidden = $(id === 'sheet' ? 'sheetBackdrop' : 'subBackdrop').hidden = !open;
  document.querySelector('main').inert = document.querySelector('.sticky-bar').inert = open;
  if (open) {
    previous = document.activeElement;
    active = el;
    el.focus();
  } else {
    active = null;
    requestAnimationFrame(() => {
      const target = previous?.dataset.open;
      (target
        ? document.querySelector('[data-open="' + target + '"]') || $('settingsBtn')
        : previous
      )?.focus();
    });
  }
}
document.addEventListener('keydown', (e) => {
  if (!active) return;
  if (e.key === 'Escape') {
    if (active.id === 'sheet') {
      if (!courses[sheetIndex]?.name) courses.splice(sheetIndex, 1);
      sheetIndex = -1;
      modal('sheet', false);
      render();
    } else modal('subSheet', false);
  }
  if (e.key !== 'Tab') return;
  const nodes = [...active.querySelectorAll('button,input,select,summary,a[href],textarea')].filter(
    (n) => !n.disabled && n.getClientRects().length,
  );
  const i = nodes.indexOf(document.activeElement);
  if (i < 0 || (!e.shiftKey && i === nodes.length - 1) || (e.shiftKey && i === 0)) {
    e.preventDefault();
    nodes[e.shiftKey ? nodes.length - 1 : 0]?.focus();
  }
});
function parsePeriodTimes(strict = false) {
  const map = {};
  for (const line of $('periodTimes').value.trim().split('\n')) {
    const m = line
      .trim()
      .match(/^([1-9]|1\d|20)\s+([01]?\d|2[0-3]):([0-5]\d)\s+([01]?\d|2[0-3]):([0-5]\d)$/);
    if (!m || map[m[1]]) {
      if (strict) throw Error('作息格式错误或节次重复');
      continue;
    }
    map[m[1]] = [m[2].padStart(2, '0') + ':' + m[3], m[4].padStart(2, '0') + ':' + m[5]];
  }
  let end = '';
  for (const [a, b] of Object.values(map)) {
    if (strict && (a >= b || end > a)) throw Error('作息重叠或结束时间早于开始时间');
    end = b;
  }
  return map;
}
function buildICS(cloud = false) {
  if (!courses.length) throw Error('未识别到课程，请重新读取或使用设置中的本地识别助手');
  if (reviewNeeded && !$('checked').checked) throw Error('请先对照原表核对识别结果');
  const start = alignedMonday();
  if (!start) throw Error('在设置中选择日期和教学周');
  if (!$('verified').checked) throw Error('请在设置中核对节次作息');
  const times = parsePeriodTimes(true),
    overrides = {};
  const bad = courses.filter(
    (c) =>
      !c.name ||
      !Number.isInteger(c.weekday) ||
      c.weekday < 1 ||
      c.weekday > 7 ||
      !times[c.startPeriod] ||
      !times[c.endPeriod] ||
      c.startPeriod > c.endPeriod ||
      !c.weeks?.length ||
      c.weeks.some((w) => !Number.isInteger(w) || w < 1 || w > 30),
  );
  if (bad.length)
    throw Error(
      bad.length +
        ' 门待核对 · ' +
        bad.map((c) => c.name || '未命名').join('、') +
        '（星期、节次作息或周次不完整）',
    );
  for (const line of $('changes')
    .value.split('\n')
    .filter((x) => x.trim())) {
    const [date, from, extra] = line.trim().split(/\s+/);
    if (!from || extra || date === from) throw Error('请核对调休日与原课日期');
    KebiaoICS.alignSemesterStart(date);
    const targetWeek = KebiaoICS.weekNumberOf(date, start);
    if (targetWeek < 1 || targetWeek > Math.max(...courses.flatMap((c) => c.weeks)) + 2)
      throw Error('补课日须在学期内或末周后两周内');
    if (from !== '-') {
      const original = KebiaoICS.weekNumberOf(from, start);
      if (original < 1 || original > Math.max(...courses.flatMap((c) => c.weeks)))
        throw Error('原课日期超出教学周范围');
      if (KebiaoHolidays.isHoliday(date)) throw Error('补课日落在放假期间，请核对');
    }
    overrides[date] = from === '-' ? null : from;
  }
  const out = KebiaoICS.generateICS(courses, {
    semesterStart: start,
    periodTimes: times,
    makeupOverrides: overrides,
    skipHolidays: $('skipHolidays').value === '1',
    reminderMinutes: Number($('reminder').value),
    calendarName: cloud ? '我的课表' : $('calendarName').value.trim() || '我的课表',
    omitTeacher: cloud,
  });
  if (!out.eventCount) throw Error('没有有效事件，请核对节假日和周次');
  const end = new Date(start + 'T00:00:00+08:00');
  end.setUTCDate(end.getUTCDate() + 7 * Math.max(...courses.flatMap((c) => c.weeks)) + 14);
  out.expiresAt = end.toISOString();
  return out;
}
function renderSummary() {
  $('review').hidden = !reviewNeeded || !courses.length;
  $('checked').disabled = !courses.length;
  $('subscribeBtn').disabled = demo;
  $('generate').disabled = true;
  $('periodNote').textContent = $('verified').checked ? '已核对' : '待核对';
  const prefix =
    (demo ? '示例演示 · 不可上传 · ' : '') + (courses.length ? courses.length + ' 条课程 · ' : '');
  try {
    const out = buildICS();
    $('statusLine').textContent = prefix + '已就绪 · 第一周从 ' + alignedMonday() + ' 开始';
    $('summary').textContent =
      out.eventCount + ' 个事件 · 剔除 ' + out.skippedHolidays + ' · 补课 ' + out.makeupEvents;
    $('result').textContent = out.warnings.join('\n');
    $('generate').disabled = false;
  } catch (e) {
    $('statusLine').textContent = prefix + e.message;
    $('summary').textContent = e.message;
    $('result').textContent = '';
  }
}
function settings(open) {
  $('settings').hidden = !open;
  $('settingsBtn').setAttribute('aria-expanded', String(open));
}
function download(content, name, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function action(id, fn) {
  $(id).onclick = async () => {
    try {
      await fn();
    } catch (e) {
      $('result').textContent = e.message;
    }
  };
}
action('generate', () => {
  const out = buildICS();
  download(out.ics, '课表.ics', 'text/calendar;charset=utf-8');
  $('result').textContent = '已生成 ' + out.eventCount + ' 个事件 · 发到手机后打开文件导入';
});
action('settingsBtn', () => settings($('settings').hidden));
action('addCourse', () => {
  courses.push({ name: '', weekday: 1, startPeriod: 1, endPeriod: 2, weeks: [] });
  openSheet(courses.length - 1);
});
$('sheetBackdrop').onclick = closeSheet;
$('settings').oninput = (e) => {
  if (e.target.id === 'periodTimes') $('verified').checked = false;
  renderSummary();
};
$('periodTimes').onchange = render;
$('checked').onchange = renderSummary;
function loadCourses(list) {
  if (!list.length) throw Error('未识别到课程，原有预览未替换');
  if (
    list.some(
      (c) =>
        !c.name ||
        !Number.isInteger(c.weekday) ||
        c.weekday < 1 ||
        c.weekday > 7 ||
        !Number.isInteger(c.startPeriod) ||
        !Number.isInteger(c.endPeriod) ||
        c.startPeriod < 1 ||
        c.endPeriod > 20 ||
        c.startPeriod > c.endPeriod,
    )
  )
    throw Error('存在无效的课程、星期或节次，请核对原表');
  if (courses.length && !confirm('替换当前预览及手动修改？')) return;
  courses = list;
  reviewNeeded = true;
  $('checked').checked = false;
  render();
}
action('importJson', () => {
  const json = JSON.parse($('kbJson').value),
    system = $('system').value;
  loadCourses(
    system === 'zf' ? KebiaoParser.parseZhengfangKbList(json) : KebiaoParser.adapt(json, system),
  );
});
action('remap', () => {
  const table = $('paste').value.trimEnd()
    ? {
        rows: $('paste')
          .value.trimEnd()
          .split(/\r?\n/)
          .map((r) => r.split('\t')),
      }
    : tables[+$('tableNo').value - 1];
  loadCourses(
    KebiaoParser.mapGrid(
      table,
      +$('head').value,
      +$('first').value,
      +$('period').value,
      $('sunday').value === '1',
      $('sep').value,
    ),
  );
});
function setTimes(text) {
  $('periodTimes').value = text;
  $('verified').checked = false;
  render();
}
function refreshProfiles() {
  $('profiles').replaceChildren(...Object.keys(profiles).map((x) => new Option(x, x)));
}
action('loadProfile', () => {
  const value = profiles[$('profile').value.trim()];
  if (typeof value !== 'string') throw Error('请先选择本机作息');
  setTimes(value);
});
function currentProfile() {
  const name = $('profile').value.trim();
  if (!name || name.length > 80 || ['__proto__', 'constructor', 'prototype'].includes(name))
    throw Error('请填写学校、校区或季节名称');
  return { name, periods: parsePeriodTimes(true) };
}
function formatTimes(map) {
  return Object.entries(map)
    .map(([key, p]) => key + ' ' + p.join(' '))
    .join('\n');
}
action('saveProfile', async () => {
  const { name, periods } = currentProfile();
  if (!local) throw Error('本机存储不可用');
  if (Object.hasOwn(profiles, name) && !confirm('覆盖同名作息？')) return;
  profiles = { ...profiles, [name]: formatTimes(periods) };
  await local.set({ profiles });
  refreshProfiles();
  $('result').textContent = '作息已保存在本机';
});
action('exportProfile', () =>
  download(JSON.stringify(currentProfile(), null, 2), '作息.json', 'application/json'),
);
$('loadFile').onchange = async (e) => {
  try {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 32768) throw Error('作息文件过大');
    const v = JSON.parse(await file.text());
    if (
      typeof v.name !== 'string' ||
      !v.periods ||
      Object.values(v.periods).some(
        (x) =>
          !Array.isArray(x) ||
          x.length !== 2 ||
          x.some((t) => typeof t !== 'string' || !/^\d\d?:\d\d$/.test(t)),
      )
    )
      throw Error('作息文件格式错误');
    if (!Object.keys(v.periods).every((n) => /^([1-9]|1\d|20)$/.test(n)))
      throw Error('节次须为 1 至 20');
    const old = $('periodTimes').value;
    try {
      $('periodTimes').value = formatTimes(v.periods);
      parsePeriodTimes(true);
    } catch (error) {
      $('periodTimes').value = old;
      throw error;
    }
    $('profile').value = v.name;
    setTimes(formatTimes(v.periods));
  } catch (err) {
    $('result').textContent = err.message;
  }
};
async function init() {
  profiles = { '广州大学 / 参考作息': DEFAULT_PERIODS, ...(await local?.get('profiles'))?.profiles };
  refreshProfiles();
  if (demo) {
    courses = KebiaoParser.parseTables(SAMPLE_TABLES);
    setTimes(DEFAULT_PERIODS);
    $('verified').checked = true;
  } else {
    const key = location.hash.slice(1),
      session = globalThis.chrome?.storage?.session;
    if (session) await session.remove(['rawTables', 'extractedAt']);
    if (session && /^read-[a-f0-9-]+$/.test(key)) {
      const payload = (await session.get(key))[key];
      await session.remove(key);
      if (payload && Date.now() - payload.at < 120000) tables = payload.tables;
    }
    const times = KebiaoParser.extractPeriodTimes(tables);
    if (Object.keys(times).length) setTimes(formatTimes(times));
    const report = KebiaoParser.inspect(tables);
    $('diagnostics').textContent = [
      { qingguo: '青果格式推断', qiangzhi: '强智格式推断' }[report.system],
      ...report.warnings,
    ]
      .filter(Boolean)
      .join(' · ');
    if (report.courses.length) loadCourses(report.courses);
  }
  render();
}
init().catch((e) => {
  render();
  $('result').textContent = e.message;
});

let busy = false;
const body = $('subBody');
function subView(content) {
  body.innerHTML =
    content +
    '<p role="status" id="subMsg"></p><button class="btn-ghost" id="fallback">改用本地 .ics</button>';
  $('fallback').onclick = () => {
    modal('subSheet', false);
    renderSummary();
    if ($('generate').disabled) {
      settings(true);
      $('statusLine').scrollIntoView();
    } else $('generate').click();
  };
}
async function showSubscription() {
  if (demo || busy) return;
  if (!local) throw Error('无法保存管理密钥，请使用本地文件');
  const saved = (await local.get('subscription')).subscription;
  if ($('subSheet').hidden) modal('subSheet', true);
  if (!saved || Date.parse(saved.expiresAt) <= Date.now()) {
    subView(
      '<h2>' +
        (saved ? '订阅已过期' : 'iPhone 扫码订阅') +
        '</h2><p>确认后上传课程名、时间、地点、周次与提醒至 Cloudflare Worker + KV，不含教师字段。持链接者均可查看。最后教学周后约两周过期，最长 366 天。可在本机删除或换链接，清除扩展数据将丢失管理权限。</p><button id="upload" class="btn-primary">确认上传并生成二维码</button>',
    );
    $('upload').onclick = () => operate('create', null);
    if ($('generate').disabled) {
      $('upload').disabled = true;
      $('subMsg').textContent = $('statusLine').textContent;
    }
  } else {
    subView(
      '<h2>用 iPhone 相机扫码</h2>' +
        qrSvg(saved.webcalUrl) +
        '<p>轻点「订阅」。持链接者均可查看，请勿分享。</p><button class="btn-primary" id="copy">复制订阅链接</button><p class="sub-link">' +
        esc(saved.subscribeUrl) +
        '</p><p>有效期至 ' +
        new Date(saved.expiresAt).toLocaleDateString() +
        '</p><details><summary>管理订阅</summary><div class="sheet-actions"><button id="update">更新课表</button><button id="rotate">换新链接</button><button class="del-course" id="remove">删除订阅</button></div></details>',
    );
    $('update').disabled = $('generate').disabled;
    $('copy').onclick = async () => {
      try {
        await navigator.clipboard.writeText(saved.subscribeUrl);
        $('subMsg').textContent = '已复制';
      } catch {
        $('subMsg').textContent = '请手动复制上方链接';
      }
    };
    for (const op of ['update', 'rotate', 'remove']) $(op).onclick = () => operate(op, saved);
  }
  $('closeSub').focus();
}
async function apiCall(path, method, payload, key) {
  const headers = { 'Content-Type': 'application/json' };
  if (key) headers['X-Manage-Key'] = key;
  const res = await fetch(SUBSCRIBE_API + path, {
    method,
    headers,
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(12000),
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw Object.assign(
      Error(
        {
          429: '请求频繁，请稍后再试',
          413: '课表过大，请使用本地文件',
          404: '链接不存在或已过期，可重新创建',
          403: '权限不足，请核对订阅或联系维护者',
        }[res.status] ||
          data.message ||
          '服务暂不可用',
      ),
      { status: res.status, code: data.error },
    );
  }
  return res.status === 204 ? null : res.json();
}
async function operate(op, saved) {
  if (demo || busy) return;
  const prompt = {
    update: '确认上传当前课表覆盖订阅？包含课程名、时间、地点、周次与提醒，不含教师字段。',
    rotate: '更换后需重新扫码，旧链接失效可能有延迟。继续？',
    remove: '删除云端订阅？生效可能延迟，手机已有数据需自行移除。',
  };
  if (prompt[op] && !confirm(prompt[op])) return;
  busy = true;
  const msg = $('subMsg');
  msg.textContent = '正在处理…';
  body.querySelectorAll('button').forEach((b) => (b.disabled = true));
  try {
    await navigator.locks.request('subscription', async () => {
      const state = await local.get(['subscription', 'pending']);
      if (
        saved?.token !== state.subscription?.token &&
        (saved || Date.parse(state.subscription?.expiresAt) > Date.now())
      )
        throw Error('订阅已变更，请重新打开');
      const path = '/api/calendars' + (saved ? '/' + saved.token : '');
      let result;
      if (op === 'create' || op === 'update') {
        const out = buildICS(true);
        if (Date.parse(out.expiresAt) <= Date.now()) throw Error('该学期已过期，请使用本地文件');
        const payload = { ics: out.ics, expiresAt: out.expiresAt };
        if (!saved) {
          const pending =
            state.pending && Date.now() - state.pending.at < 3600000
              ? state.pending
              : { key: crypto.randomUUID() + crypto.randomUUID(), at: Date.now() };
          await local.set({ pending });
          payload.requestKey = pending.key;
        }
        result = await apiCall(path, saved ? 'PUT' : 'POST', payload, saved?.manageKey);
      } else if (op === 'rotate')
        result = await apiCall(path + '/rotate', 'POST', null, saved.manageKey);
      else {
        await apiCall(path, 'DELETE', null, saved.manageKey);
        await local.remove(['subscription', 'pending']);
        return;
      }
      await local.set({ subscription: { ...saved, ...result } });
      await local.remove('pending');
    });
    busy = false;
    if (!$('subSheet').hidden) {
      await showSubscription();
      $('subMsg').textContent =
        op === 'remove'
          ? '已请求删除，生效可能延迟'
          : op === 'rotate'
            ? '链接已更换，请重新扫码'
            : '已保存，手机刷新可能有延迟';
    }
  } catch (e) {
    msg.textContent =
      e.name === 'TimeoutError' || e instanceof TypeError
        ? '网络异常，未确认是否成功。可稍后重试或改用本地文件。'
        : e.message;
    if (saved && (e.status === 404 || e.code === 'invalid_manage_key')) {
      const forget = document.createElement('button');
      forget.textContent = '忘记本机记录并重新创建';
      forget.onclick = async () => {
        if (confirm('仅清除本地记录，云端内容可能保留至过期。继续？')) {
          if ((await local.get('subscription')).subscription?.token === saved.token)
            await local.remove('subscription');
          await showSubscription();
        }
      };
      msg.append(forget);
    }
  } finally {
    busy = false;
    body
      .querySelectorAll('button')
      .forEach((b) => (b.disabled = ['update', 'upload'].includes(b.id) && $('generate').disabled));
  }
}
action('subscribeBtn', showSubscription);
$('closeSub').onclick = $('subBackdrop').onclick = () => modal('subSheet', false);
