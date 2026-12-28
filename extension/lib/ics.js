/*
 * ICS（iCalendar）生成：本地完成，产物可导入苹果日历 / Google 日历 / 安卓日历。
 */
(function (global) {
  'use strict';

  function pad(n) { return (n < 10 ? '0' : '') + n; }

  function escapeText(s) {
    return String(s || '')
      .replace(/\\/g, '\\\\')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,')
      .replace(/\n/g, '\\n');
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

  /*
   * courses: parser 输出的课程数组
   * options: {
   *   semesterStart: 'YYYY-MM-DD'（第一周周一，填错会自动归到当周周一）
   *   periodTimes: { 1: ['08:00','08:45'], ... }
   *   reminderMinutes: 30（-1 表示不提醒）
   *   calendarName: '我的课表'
   * }
   * 返回 { ics, eventCount, warnings: [] }
   */
  function generateICS(courses, options) {
    var opts = options || {};
    var warnings = [];
    if (!opts.semesterStart) throw new Error('请先填写开学第一周的周一日期');
    var monday = mondayOf(opts.semesterStart);
    var periodTimes = opts.periodTimes || {};
    var reminder = typeof opts.reminderMinutes === 'number' ? opts.reminderMinutes : 30;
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
      c.weeks.forEach(function (week) {
        var d = new Date(monday);
        d.setDate(d.getDate() + (week - 1) * 7 + (c.weekday - 1));
        var dateStr = fmtDate(d);
        var uid = hash([c.name, c.weekday, c.startPeriod, c.endPeriod, week, c.location].join('|')) +
          '@kebiao-calendar';
        lines.push('BEGIN:VEVENT');
        lines.push('UID:' + uid);
        lines.push('DTSTAMP:' + dtstamp);
        lines.push('DTSTART;TZID=Asia/Shanghai:' + dateStr + 'T' + startT[0].replace(':', '') + '00');
        lines.push('DTEND;TZID=Asia/Shanghai:' + dateStr + 'T' + endT[1].replace(':', '') + '00');
        lines.push('SUMMARY:' + escapeText(c.name));
        if (c.location) lines.push('LOCATION:' + escapeText(c.location));
        var desc = [];
        if (c.teacher) desc.push('教师：' + c.teacher);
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
      });
    });

    lines.push('END:VCALENDAR');
    return {
      ics: lines.map(foldLine).join('\r\n') + '\r\n',
      eventCount: eventCount,
      warnings: warnings
    };
  }

  var api = { generateICS: generateICS, mondayOf: mondayOf };
  global.KebiaoICS = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
