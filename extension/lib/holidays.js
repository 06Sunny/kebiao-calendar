/*
 * 中国法定节假日放假 / 调休数据（本地内置，不联网请求）。
 *
 * 数据来源（均为国务院办公厅正式公布，非推定）：
 *   2026 年：国办发明电〔2025〕7 号，2025-11-04 公布
 *   2027 年：国办发明电〔2026〕10 号，2026-11-05 公布（中国政府网国务院公报）
 *
 * 更新机制（发版更新，不做运行时联网拉取，避免隐私与可用性问题）：
 *   国务院办公厅通常在每年 11 月公布下一年的放假调休安排。公布后在本文件
 *   DATA.years 里新增该年条目（official: true、写明文号与公布日期、sourceUrl
 *   填政府网站原文链接），同步 bump DATA.version / DATA.updatedAt，补测试后
 *   随扩展新版本发布。尚未公布的年份不要预填：generateICS 对未覆盖年份会
 *   给出一条 warning 并照常生成课程，不会静默假装已剔除。若将来确需内置
 *   推定数据，必须标 estimated: true，UI 须向用户明示「推定，以官方公布为准」。
 *
 * 关于「补哪个星期几的课」：国务院通知只公布调休上班日，不指定补课对应
 * 的星期；各学校另有通知。本文件 makeupDays[].weekday 是默认推断，推断
 * 规则为：先把落在周末的法定假日产生的补假抵扣假期内最早的借用工作日，
 * 剩余借用工作日按先后依次由调休上班日补（replaces 为被补的那一天）。
 * 学校通知与此不同时，用 generateICS 的 options.makeupOverrides 覆盖，
 * 不要改这里的官方放假区间。
 */
(function (global) {
  'use strict';

  var DATA = {
    version: '1.0.0',
    updatedAt: '2026-12-30',
    years: {
      2026: {
        year: 2026,
        official: true,
        estimated: false,
        source: '国务院办公厅关于2026年部分节假日安排的通知（国办发明电〔2025〕7号，2025-11-04公布）',
        sourceUrl: 'https://www.beijing.gov.cn/fwcj/calendar/shts/690abd58091e1a7398401381.html',
        holidays: [
          { name: '元旦', start: '2026-01-01', end: '2026-01-03',
            makeupDays: [{ date: '2026-01-04', weekday: 5, replaces: '2026-01-02' }] },
          { name: '春节', start: '2026-02-15', end: '2026-02-23',
            makeupDays: [
              { date: '2026-02-14', weekday: 5, replaces: '2026-02-20' },
              { date: '2026-02-28', weekday: 1, replaces: '2026-02-23' }
            ] },
          { name: '清明节', start: '2026-04-04', end: '2026-04-06', makeupDays: [] },
          { name: '劳动节', start: '2026-05-01', end: '2026-05-05',
            makeupDays: [{ date: '2026-05-09', weekday: 2, replaces: '2026-05-05' }] },
          { name: '端午节', start: '2026-06-19', end: '2026-06-21', makeupDays: [] },
          { name: '中秋节', start: '2026-09-25', end: '2026-09-27', makeupDays: [] },
          { name: '国庆节', start: '2026-10-01', end: '2026-10-07',
            makeupDays: [
              { date: '2026-09-20', weekday: 2, replaces: '2026-10-06' },
              { date: '2026-10-10', weekday: 3, replaces: '2026-10-07' }
            ] }
        ]
      },
      2027: {
        year: 2027,
        official: true,
        estimated: false,
        source: '国务院办公厅关于2027年部分节假日安排的通知（国办发明电〔2026〕10号，2026-11-05公布）',
        sourceUrl: 'https://www.gov.cn/gongbao/2026/issue_13106/202611/content_7086651.html',
        holidays: [
          { name: '元旦', start: '2027-01-01', end: '2027-01-03', makeupDays: [] },
          { name: '春节', start: '2027-02-05', end: '2027-02-13',
            makeupDays: [
              { date: '2027-01-31', weekday: 4, replaces: '2027-02-11' },
              { date: '2027-02-14', weekday: 5, replaces: '2027-02-12' }
            ] },
          { name: '清明节', start: '2027-04-03', end: '2027-04-05', makeupDays: [] },
          { name: '劳动节', start: '2027-05-01', end: '2027-05-05',
            makeupDays: [{ date: '2027-05-08', weekday: 3, replaces: '2027-05-05' }] },
          { name: '端午节', start: '2027-06-09', end: '2027-06-09', makeupDays: [] },
          { name: '中秋节', start: '2027-09-15', end: '2027-09-15', makeupDays: [] },
          { name: '国庆节', start: '2027-10-01', end: '2027-10-07',
            makeupDays: [
              { date: '2027-09-26', weekday: 3, replaces: '2027-10-06' },
              { date: '2027-10-10', weekday: 4, replaces: '2027-10-07' }
            ] }
        ]
      }
    }
  };

  // 'YYYY-MM-DD' 或 'YYYYMMDD' → 'YYYY-MM-DD'；非法返回 null
  function normalize(dateStr) {
    var s = String(dateStr == null ? '' : dateStr).trim();
    var m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/) || s.match(/^(\d{4})(\d{2})(\d{2})$/);
    if (!m) return null;
    var y = +m[1], mo = +m[2], d = +m[3];
    var dt = new Date(Date.UTC(y, mo - 1, d));
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return m[1] + '-' + m[2] + '-' + m[3];
  }

  function copy(obj) { return JSON.parse(JSON.stringify(obj)); }

  function supportedYears() {
    return Object.keys(DATA.years).map(Number).sort(function (a, b) { return a - b; });
  }

  // 返回该年完整数据（深拷贝，改它不影响内置数据）；未覆盖年份返回 null
  function holidaysForYear(year) {
    var entry = DATA.years[year];
    return entry ? copy(entry) : null;
  }

  // dateStr 当天所属的放假区间，如 { name:'国庆节', start, end, year, official, estimated }
  function holidayOn(dateStr) {
    var s = normalize(dateStr);
    if (!s) return null;
    var entry = DATA.years[+s.slice(0, 4)];
    if (!entry) return null;
    for (var i = 0; i < entry.holidays.length; i++) {
      var h = entry.holidays[i];
      if (s >= h.start && s <= h.end) {
        return {
          name: h.name, start: h.start, end: h.end,
          year: entry.year, official: entry.official, estimated: entry.estimated
        };
      }
    }
    return null;
  }

  function isHoliday(dateStr) { return holidayOn(dateStr) !== null; }

  // dateStr 若为调休补课日，返回 { date, weekday, replaces, name, year, official, estimated }
  // weekday 为默认推断的补课星期（1=周一..7=周日），见文件头说明
  function makeupOn(dateStr) {
    var s = normalize(dateStr);
    if (!s) return null;
    // 调休日可能落在相邻年份（如补下一年元旦），全表扫描而非只查当年
    var years = supportedYears();
    for (var y = 0; y < years.length; y++) {
      var entry = DATA.years[years[y]];
      for (var i = 0; i < entry.holidays.length; i++) {
        var days = entry.holidays[i].makeupDays || [];
        for (var j = 0; j < days.length; j++) {
          if (days[j].date === s) {
            return {
              date: days[j].date, weekday: days[j].weekday,
              replaces: days[j].replaces || null, name: entry.holidays[i].name,
              year: entry.year, official: entry.official, estimated: entry.estimated
            };
          }
        }
      }
    }
    return null;
  }

  function makeupWeekday(dateStr) {
    var m = makeupOn(dateStr);
    return m ? m.weekday : null;
  }

  // [startStr, endStr] 闭区间内的全部调休补课日（按日期排序）
  function makeupDaysBetween(startStr, endStr) {
    var a = normalize(startStr), b = normalize(endStr);
    if (!a || !b || a > b) return [];
    var out = [];
    supportedYears().forEach(function (year) {
      DATA.years[year].holidays.forEach(function (h) {
        (h.makeupDays || []).forEach(function (d) {
          if (d.date >= a && d.date <= b) out.push(makeupOn(d.date));
        });
      });
    });
    return out.sort(function (x, y) { return x.date < y.date ? -1 : 1; });
  }

  var api = {
    data: DATA,
    version: DATA.version,
    supportedYears: supportedYears,
    holidaysForYear: holidaysForYear,
    holidayOn: holidayOn,
    isHoliday: isHoliday,
    makeupOn: makeupOn,
    makeupWeekday: makeupWeekday,
    makeupDaysBetween: makeupDaysBetween
  };
  global.KebiaoHolidays = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
