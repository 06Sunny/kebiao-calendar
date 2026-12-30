/*
 * ICS（iCalendar）生成：本地完成，产物可导入苹果日历 / Google 日历 / 安卓日历。
 *
 * 节假日剔除依赖 lib/holidays.js：浏览器里须在本文件之前加载 holidays.js
 * （global.KebiaoHolidays）；Node 里会自动 require 同目录的 holidays.js。
 * 数据未加载时不剔除、只给一条 warning，不静默假装已处理。
 */
(function (global) {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function escapeText(s) {
    return String(s || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\r\n?|\n/g, '\\n');
  }

  function foldLine(line) {
    // RFC 5545：单行不超过 75 字节，续行以空格开头
    var out = [];
    var cur = '';
    var bytes = 0;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      var b = ch.charCodeAt(0) > 127 ? 3 : 1;
      if (bytes + b > 73) { out.push(cur); cur = ' ' + ch; bytes = 1 + b; }
      else { cur += ch; bytes += b; }
    }
    out.push(cur);
    return out.join('\r\n');
  }

  function hash(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  function mondayOf(dateStr) {
    var d = new Date(dateStr + 'T00:00:00');
    var day = d.getDay(); // 0=周日
    var diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return d;
  }

  function fmtDate(d) {
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate());
  }

  function isoDate(d) {
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }

  // ---- 开学日期对齐（放本文件：属学期/周次逻辑，与节假日数据无关）----
  // 一律用 UTC 做日历运算，避免浏览器所在时区夏令时让日期漂移一天。

  function parseISODate(dateStr) {
    var m = String(dateStr == null ? '' : dateStr).trim()
      .match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new Error('日期格式应为 YYYY-MM-DD：' + dateStr);
    var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    if (d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 ||
        d.getUTCDate() !== +m[3]) {
      throw new Error('日期不存在：' + dateStr);
    }
    return d;
  }

  function fmtUTCDate(d) {
    return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
  }

  function mondayUTC(dateStr) {
    var d = parseISODate(dateStr);
    var day = d.getUTCDay(); // 0=周日
    d.setUTCDate(d.getUTCDate() + (day === 0 ? -6 : 1 - day));
    return d;
  }

  // 任意日期 → 所在周周一 'YYYY-MM-DD'（用户填开学日填到周三也能对齐）
  function alignSemesterStart(anyDateStr) {
    return fmtUTCDate(mondayUTC(anyDateStr));
  }

  // 已知 dateStr 是第 weekNumber 教学周内的某天 → 反推第一周周一
  function semesterStartFromWeek(dateStr, weekNumber) {
    var n = Number(weekNumber);
    if (!isFinite(n) || Math.floor(n) !== n || n < 1) {
      throw new Error('教学周次应为正整数：' + weekNumber);
    }
    var d = mondayUTC(dateStr);
    d.setUTCDate(d.getUTCDate() - (n - 1) * 7);
    return fmtUTCDate(d);
  }

  // dateStr 相对 semesterStart（第一周周一，填错自动对齐）是第几教学周；
  // 开学前返回 <=0 的整数，不抛错，方便调用方判断。
  function weekNumberOf(dateStr, semesterStart) {
    var diff = mondayUTC(dateStr) - mondayUTC(semesterStart);
    return Math.round(diff / (7 * 24 * 3600 * 1000)) + 1;
  }

  function loadHolidays() {
    if (global.KebiaoHolidays) return global.KebiaoHolidays;
    if (typeof require === 'function') {
      try { return require('./holidays.js'); } catch (e) { return null; }
    }
    return null;
  }

  var WEEKDAY_CN = ['一', '二', '三', '四', '五', '六', '日'];

  /*
   * courses: parser 输出的课程数组
   * options: {
   *   semesterStart: 'YYYY-MM-DD'（第一周周一，填错会自动归到当周周一）
   *   periodTimes: { 1: ['08:00','08:45'], ... }
   *   reminderMinutes: 30（-1 表示不提醒）
   *   calendarName: '我的课表'
   *   skipHolidays: true（默认）落在法定节假日放假区间的课程不生成事件，
   *                 并在调休补课日生成补课事件；false 则与旧版行为一致
   *   includeMakeup: true（默认，仅 skipHolidays 时有效）学校不补课时设 false
   *   makeupOverrides: { '2026-10-10': 1 } 按学校通知改补课星期（1=周一..7=周日），
   *                 值设 null/false 取消该日补课；也可新增数据里没有的补课日
   * }
   * 返回 { ics, eventCount, warnings: [], skippedHolidays, makeupEvents, holidayInfo }
   *   holidayInfo: { enabled, version, years, official, estimatedYears,
   *                  unsupportedYears, sources } 说明本次用了哪年数据、是否推定
   *
   * 补课周次口径：补课事件的教学周按补课日所在自然周计算（不是被补那天
   * 所在周），课程 weeks 包含该周才生成。提前补课（如 9 月 20 日补国庆
   * 期间的课）因此记在 9 月那一周；课程若只在被补周开、补课周未开，
   * 不会生成，属已知取舍，DESCRIPTION 会标注「调休补课」。
   */
  function generateICS(courses, options) {
    var opts = options || {};
    var warnings = [];
    if (!opts.semesterStart) throw new Error('请先填写开学第一周的周一日期');
    var monday = mondayOf(opts.semesterStart);
    var periodTimes = opts.periodTimes || {};
    var reminder = typeof opts.reminderMinutes === 'number' ? opts.reminderMinutes : 30;
    var skipHolidays = opts.skipHolidays !== false;
    var includeMakeup = opts.includeMakeup !== false;
    var holidays = skipHolidays ? loadHolidays() : null;
    var now = new Date();
    var dtstamp = now.getUTCFullYear() + pad(now.getUTCMonth() + 1) + pad(now.getUTCDate()) +
      'T' + pad(now.getUTCHours()) + pad(now.getUTCMinutes()) + pad(now.getUTCSeconds()) + 'Z';

    var lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//kebiao-calendar//CN',
      'CALSCALE:GREGORIAN',
      'X-WR-CALNAME:' + escapeText(opts.calendarName || '我的课表'),
      'X-WR-TIMEZONE:Asia/Shanghai',
      'BEGIN:VTIMEZONE',
      'TZID:Asia/Shanghai',
      'BEGIN:STANDARD',
      'DTSTART:19700101T000000',
      'TZOFFSETFROM:+0800',
      'TZOFFSETTO:+0800',
      'TZNAME:CST',
      'END:STANDARD',
      'END:VTIMEZONE'
    ];

    var eventCount = 0;
    var skippedHolidays = 0;
    var makeupEvents = 0;
    var skippedNames = {}; // 节日名 → 次数，汇总成一条 warning
    var seenUIDs = {};
    var usable = []; // 作息与周次都齐的课程，补课生成时复用
    var maxWeek = 0;

    function pushEvent(c, date, week, uidSeed, extraDesc) {
      var startT = periodTimes[c.startPeriod];
      var endT = periodTimes[c.endPeriod];
      var dateStr = fmtDate(date);
      var uid = hash(uidSeed) + '@kebiao-calendar';
      if (seenUIDs[uid]) return false;
      seenUIDs[uid] = true;
      lines.push('BEGIN:VEVENT');
      lines.push('UID:' + uid);
      lines.push('DTSTAMP:' + dtstamp);
      lines.push('DTSTART;TZID=Asia/Shanghai:' + dateStr + 'T' + startT[0].replace(':', '') + '00');
      lines.push('DTEND;TZID=Asia/Shanghai:' + dateStr + 'T' + endT[1].replace(':', '') + '00');
      lines.push('SUMMARY:' + escapeText(c.name));
      if (c.location) lines.push('LOCATION:' + escapeText(c.location));
      var desc = [];
      if (extraDesc) desc.push(extraDesc);
      if (!opts.omitTeacher && c.teacher) desc.push('教师：' + c.teacher);
      desc.push('第 ' + week + ' 周 · 第 ' + c.startPeriod +
        (c.endPeriod !== c.startPeriod ? '-' + c.endPeriod : '') + ' 节');
      lines.push('DESCRIPTION:' + escapeText(desc.join('\n')));
      if (reminder >= 0) {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push('DESCRIPTION:' + escapeText(c.name + ' 快上课了'));
        lines.push('TRIGGER:-PT' + reminder + 'M');
        lines.push('END:VALARM');
      }
      lines.push('END:VEVENT');
      eventCount++;
      return true;
    }

    (courses || []).forEach(function (c) {
      var startT = periodTimes[c.startPeriod];
      var endT = periodTimes[c.endPeriod];
      if (!startT || !endT) {
        warnings.push('「' + c.name + '」第 ' + c.startPeriod + '-' + c.endPeriod + ' 节没有对应的作息时间，已跳过');
        return;
      }
      if (!c.weeks || !c.weeks.length) {
        warnings.push('「' + c.name + '」没有识别到周次，已跳过（可在预览里补上，如 1-16周）');
        return;
      }
      usable.push(c);
      c.weeks.forEach(function (week) {
        if (week > maxWeek) maxWeek = week;
        var d = new Date(monday);
        d.setDate(d.getDate() + (week - 1) * 7 + (c.weekday - 1));
        if (holidays) {
          var hit = holidays.holidayOn(isoDate(d));
          if (hit) {
            skippedHolidays++;
            skippedNames[hit.name] = (skippedNames[hit.name] || 0) + 1;
            return;
          }
        }
        // 按学期区分 UID，同一学期同一节重导保持稳定。
        pushEvent(c, d, week,
          [isoDate(monday), c.name, c.weekday, c.startPeriod, c.endPeriod, week, c.location].join('|'), null);
      });
    });

    // 学期覆盖的日期范围（第一周周一 .. 最后一周周日），用于节假日数据口径
    var rangeStart = isoDate(monday);
    var rangeEndDate = new Date(monday);
    rangeEndDate.setDate(rangeEndDate.getDate() + Math.max(maxWeek, 1) * 7 - 1);
    var rangeEnd = isoDate(rangeEndDate);

    if (holidays && includeMakeup && maxWeek > 0) {
      // A last-week holiday may be made up on the following weekend.
      var extendedEnd = new Date(rangeEndDate);
      extendedEnd.setDate(extendedEnd.getDate()+14);
      var makeupList = holidays.makeupDaysBetween(rangeStart, isoDate(extendedEnd));
      var byDate = {};
      makeupList.forEach(function (m) { byDate[m.date] = m; });
      var overrides = opts.makeupOverrides || {};
      Object.keys(overrides).forEach(function (dateStr) {
        var v = overrides[dateStr];
        if (v === null || v === false) { delete byDate[dateStr]; return; }
        var source = typeof v === 'string' && /^\d{4}-/.test(v) ? v : null;
        var wd = source ? (parseISODate(source).getUTCDay() || 7) : Number(v);
        if (!(wd >= 1 && wd <= 7)) return;
        if (dateStr < rangeStart || dateStr > isoDate(extendedEnd)) return;
        byDate[dateStr] = {
          date: dateStr, weekday: wd,
          replaces: source || (byDate[dateStr] && byDate[dateStr].weekday === wd ? byDate[dateStr].replaces : null),
          name: byDate[dateStr] ? byDate[dateStr].name : '调休'
        };
      });

      Object.keys(byDate).sort().forEach(function (dateStr) {
        var m = byDate[dateStr];
        if (holidays.isHoliday(dateStr)) return; // 数据异常/覆盖冲突时以放假为准
        var week = weekNumberOf(m.replaces || dateStr, rangeStart);
        if (week < 1 || week > maxWeek) return;
        var actualWeekday = ((parseISODate(dateStr).getUTCDay() + 6) % 7) + 1;
        var d = new Date(dateStr + "T12:00:00");
        usable.forEach(function (c) {
          if (c.weekday !== m.weekday) return;
          if (c.weekday === actualWeekday && c.weeks.includes(weekNumberOf(dateStr, rangeStart))) return; // 当天本就有这门课，不重复生成
          if (c.weeks.indexOf(week) < 0) return;
          var ok = pushEvent(c, d, week,
            [isoDate(monday), c.name, c.weekday, c.startPeriod, c.endPeriod, week, c.location,
             'makeup', dateStr].join('|'),
            '调休补课（补周' + WEEKDAY_CN[m.weekday - 1] + '的课' +
              (m.replaces ? '，原定 ' + m.replaces : '') + '）');
          if (ok) makeupEvents++;
        });
      });
    }

    var holidayInfo = {
      enabled: !!holidays,
      version: holidays ? holidays.version : null,
      years: [],
      official: true,
      estimatedYears: [],
      unsupportedYears: [],
      sources: []
    };
    if (skipHolidays && !holidays) {
      warnings.push('节假日数据未加载（holidays.js），本次未剔除节假日课程');
    }
    if (holidays) {
      for (var y = +rangeStart.slice(0, 4); y <= +rangeEnd.slice(0, 4); y++) {
        holidayInfo.years.push(y);
        var entry = holidays.holidaysForYear(y);
        if (!entry) {
          holidayInfo.unsupportedYears.push(y);
          holidayInfo.official = false;
        } else {
          if (entry.estimated) {
            holidayInfo.estimatedYears.push(y);
            holidayInfo.official = false;
          }
          if (entry.source) holidayInfo.sources.push(entry.source);
        }
      }
      if (skippedHolidays > 0) {
        var parts = Object.keys(skippedNames).map(function (name) {
          return name + ' ' + skippedNames[name] + ' 次';
        });
        warnings.push('已剔除 ' + skippedHolidays + ' 次落在法定节假日放假期间的课程（' +
          parts.join('、') + '）');
      }
      if (makeupEvents > 0) {
        warnings.push('已生成 ' + makeupEvents + ' 次调休补课事件' +
          '（补课星期为默认推断，学校通知不同时请核对）');
      }
      if (holidayInfo.unsupportedYears.length) {
        warnings.push('节假日数据未覆盖 ' + holidayInfo.unsupportedYears.join('、') +
          ' 年（官方尚未公布或扩展未更新），该年课程未做节假日剔除');
      }
      if (holidayInfo.estimatedYears.length) {
        warnings.push(holidayInfo.estimatedYears.join('、') +
          ' 年节假日为推定数据，以国务院办公厅公布为准');
      }
    }

    lines.push('END:VCALENDAR');
    return {
      ics: lines.map(foldLine).join('\r\n') + '\r\n',
      eventCount: eventCount,
      warnings: warnings,
      skippedHolidays: skippedHolidays,
      makeupEvents: makeupEvents,
      holidayInfo: holidayInfo
    };
  }

  var api = {
    generateICS: generateICS,
    mondayOf: mondayOf,
    alignSemesterStart: alignSemesterStart,
    semesterStartFromWeek: semesterStartFromWeek,
    weekNumberOf: weekNumberOf
  };
  global.KebiaoICS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
