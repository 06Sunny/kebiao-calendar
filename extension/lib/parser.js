/*
 * 课表解析核心（本地运行，不发送任何数据）
 * 输入：从教务课表页提取的表格数组 [{ rows: [[cellText, ...], ...] }]
 * 输出：课程数组 [{ name, teacher, location, weekday(1=周一..7=周日),
 *                    startPeriod, endPeriod, weeks:[1,2,...] }]
 */
(function (global) {
  'use strict';

  var WEEKDAY_LABELS = [
    [/^(星期|周)一$|^周一$|^星期一$/, 1],
    [/^(星期|周)二$|^周二$|^星期二$/, 2],
    [/^(星期|周)三$|^周三$|^星期三$/, 3],
    [/^(星期|周)四$|^周四$|^星期四$/, 4],
    [/^(星期|周)五$|^周五$|^星期五$/, 5],
    [/^(星期|周)六$|^周六$|^星期六$/, 6],
    [/^(星期|周)(日|天)$|^周日$|^星期日$/, 7]
  ];

  function clean(s) {
    return String(s == null ? '' : s)
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .trim();
  }

  function weekdayOf(text) {
    var t = clean(text).replace(/\s/g, '');
    for (var i = 0; i < WEEKDAY_LABELS.length; i++) {
      if (WEEKDAY_LABELS[i][0].test(t)) return WEEKDAY_LABELS[i][1];
    }
    var m = t.match(/(?:星期|周)([一二三四五六日天])/);
    if (m) return '一二三四五六日'.indexOf(m[1] === '天' ? '日' : m[1]) + 1;
    return null;
  }

  // "1-16周" / "1-16(单)周" / "第1-8周(双)" / "1-8,10-16周" / "1,3,5周"
  // 严格要求带「周」字，避免把课程代码 (2026-2027-1) 之类误认成周次。
  function parseWeeks(text) {
    var weeks = {};
    var t = String(text || '');
    var found = false;
    // 注意不允许跨行匹配：否则「大学体育2\n周九」会被误认成第 2 周
    var exprs = t.match(/(?:第)?[\d \t\-~～至、,，]+(?:[（(][单双][）)])?[ \t]*周(?:[ \t]*[（(][单双][）)])?/g) || [];
    exprs.forEach(function (expr) {
      var parityMatch = expr.match(/[（(](单|双)[）)]/);
      var parity = parityMatch ? parityMatch[1] : null;
      var body = expr.replace(/[（(][单双][）)]/g, '').replace(/第|周/g, '');
      body.split(/[、,，]/).forEach(function (seg) {
        var m = seg.trim().match(/^(\d{1,2})(?:\s*[-~～至]\s*(\d{1,2}))?$/);
        if (!m) return;
        found = true;
        var start = parseInt(m[1], 10);
        var end = m[2] ? parseInt(m[2], 10) : start;
        if (start < 1 || end > 30 || end < start) return;
        for (var w = start; w <= end; w++) {
          if (parity === '单' && w % 2 === 0) continue;
          if (parity === '双' && w % 2 === 1) continue;
          weeks[w] = true;
        }
      });
    });
    return found ? Object.keys(weeks).map(Number).sort(function (a, b) { return a - b; }) : [];
  }

  function weeksToText(weeks) {
    if (!weeks || !weeks.length) return '';
    var parts = [];
    var start = weeks[0], prev = weeks[0];
    for (var i = 1; i <= weeks.length; i++) {
      if (i === weeks.length || weeks[i] !== prev + 1) {
        parts.push(start === prev ? String(start) : start + '-' + prev);
        if (i < weeks.length) { start = weeks[i]; }
      }
      if (i < weeks.length) prev = weeks[i];
    }
    return parts.join(',') + '周';
  }

  // 行首节次："第1-2节" / "1-2节" / "第3节" / "1" / "08:00-08:45"
  function parsePeriod(text) {
    var t = clean(text);
    var m = t.match(/(?:第)?(\d{1,2})\s*[-~～至]\s*(\d{1,2})\s*节/);
    if (m) return { start: +m[1], end: +m[2] };
    m = t.match(/第(\d{1,2})节/);
    if (m) return { start: +m[1], end: +m[1] };
    m = t.match(/^(\d{1,2})$/);
    if (m) return { start: +m[1], end: +m[1] };
    // 正方节次格三行：节号 / 开始时间 / 结束时间，如 "1\n08:30\n09:15"
    m = String(text || '').trim().match(/^(\d{1,2})\s*\n\s*\d{1,2}:\d{2}/);
    if (m) return { start: +m[1], end: +m[1] };
    return null;
  }

  function splitBlocks(cellText) {
    var text = String(cellText || '').replace(/\r/g, '');
    var parts = text.split(/\n\s*[-—_]{3,}\s*\n|\n{2,}/)
      .map(function (b) { return b.trim(); })
      .filter(Boolean);
    // 空字段（如正方「选课备注」为空）造成的空行会把元数据拆成独立块；
    // 没有周次的碎片并回上一块，避免生成假课程。
    var blocks = [];
    parts.forEach(function (part) {
      if (blocks.length && !/\d\s*周/.test(part)) {
        blocks[blocks.length - 1] += '\n' + part;
      } else {
        blocks.push(part);
      }
    });
    return blocks.length ? blocks : (text.trim() ? [text.trim()] : []);
  }

  var LOCATION_HINT = /(教室|实验室|机房|体育场|体育馆|操场|游泳馆|楼|厅|馆|场|室|@)/;
  var LOCATION_CODE = /^[^\s]*\d{2,}[^\s]*$/; // 文清507 / A302 / 教学楼3-201

  function parseBlock(block, weekday, period, inheritedName) {
    // 正方 V9 网格单元格：课程名（带 */@/# /& 后缀）→ (1-2节)1-8周 →
    // 上课地点 → 教师 → 教学班名称/组成/考核方式等元数据（忽略）。
    // 同格第二块可能没有课程名行，继承上一块的课程名。
    var zfLines = block.split('\n').map(clean).filter(Boolean);
    for (var zi = 0; zi < zfLines.length; zi++) {
      var zm = zfLines[zi].match(/^[（(](\d{1,2})(?:\s*[-~～至]\s*(\d{1,2}))?节[）)]/);
      if (!zm) continue;
      var zName = zi > 0 ? zfLines[zi - 1] : (inheritedName || '');
      // 上一块的学分可能粘在课程名前（实测：「1.5C语言程序设计」），剥掉
      zName = clean(zName).replace(/[*@#&]+$/, '')
        .replace(/^\d+\.\d+(?=[\u4e00-\u9fa5A-Za-z])/, '')
        .replace(/^\d(?=[\u4e00-\u9fa5]{4,})/, '');
      if (!zName) return null;
      return {
        name: zName,
        teacher: zfLines[zi + 2] || '',
        location: zfLines[zi + 1] || '',
        weekday: weekday,
        startPeriod: +zm[1],
        endPeriod: zm[2] ? +zm[2] : +zm[1],
        weeks: parseWeeks(zfLines[zi])
      };
    }

    var weeks = parseWeeks(block);
    var teacher = '';
    var location = '';
    var name = '';

    var lines = block.split('\n').map(clean).filter(Boolean);
    var rest = [];
    lines.forEach(function (line) {
      var m;
      if ((m = line.match(/^(?:课程名称|课程)[:：]\s*(.+)$/))) { name = m[1]; return; }
      if ((m = line.match(/^(?:教师|老师|任课教师)[:：]\s*(.+)$/))) { teacher = m[1]; return; }
      if ((m = line.match(/^(?:地点|教室|上课地点)[:：]\s*(.+)$/))) { location = m[1]; return; }
      if (/^(?:周次|时间)[:：]/.test(line)) return;
      // 去掉行内的周次/星期节次描述后剩下的内容
      var stripped = line
        .replace(/(?:第)?\d{1,2}(?:\s*[-~～至]\s*\d{1,2})?\s*(?:[（(](?:单|双)[）)])?\s*周(?:\s*[（(](?:单|双)[）)])?/g, '')
        .replace(/(?:星期|周)[一二三四五六日天]\s*(?:第)?\d{0,2}(?:\s*[-~～至]\s*\d{1,2})?\s*节?/g, '')
        .replace(/[（(]\s*[）)]/g, '')
        .trim();
      if (stripped) rest.push(stripped);
    });

    // 单行紧凑格式：高等数学/张三/文清507 或 高等数学 张三 文清507
    if (rest.length === 1 && /[/／|]/.test(rest[0])) {
      rest = rest[0].split(/[/／|]/).map(clean).filter(Boolean);
    }

    rest.forEach(function (line, idx) {
      if (!name && idx === 0) { name = line; return; }
      if (!location && (LOCATION_HINT.test(line) || LOCATION_CODE.test(line))) {
        location = line.replace(/^@/, '');
        return;
      }
      if (!teacher && /^[\u4e00-\u9fa5·]{2,4}(老师)?$/.test(line)) {
        teacher = line.replace(/老师$/, '');
        return;
      }
      if (!location) { location = line; return; }
      if (!teacher) teacher = line;
    });

    name = clean(name).replace(/^\[[^\]]*\]\s*/, '').replace(/[*@#&]+$/, '');
    if (!name || !period) return null;
    return {
      name: name,
      teacher: teacher,
      location: location,
      weekday: weekday,
      startPeriod: period.start,
      endPeriod: period.end,
      weeks: weeks
    };
  }

  function mergeContiguous(courses) {
    var out = [];
    courses.forEach(function (c) {
      var key = [c.name, c.weekday, c.weeks.join(','), c.location, c.teacher].join('|');
      var hit = null;
      for (var i = 0; i < out.length; i++) {
        if (out[i]._key === key &&
            c.startPeriod <= out[i].endPeriod + 1 &&
            c.endPeriod >= out[i].startPeriod - 1) { hit = out[i]; break; }
      }
      if (hit) {
        hit.startPeriod = Math.min(hit.startPeriod, c.startPeriod);
        hit.endPeriod = Math.max(hit.endPeriod, c.endPeriod);
      } else {
        c._key = key;
        out.push(c);
      }
    });
    out.forEach(function (c) { delete c._key; });
    return out.sort(function (a, b) {
      return a.weekday - b.weekday || a.startPeriod - b.startPeriod;
    });
  }

  // 网格型课表：列=星期，行=节次
  function parseGridTable(rows) {
    var headerIdx = -1;
    var colWeekday = {};
    for (var r = 0; r < Math.min(rows.length, 10); r++) {
      var map = {};
      var count = 0;
      rows[r].forEach(function (cell, c) {
        var wd = weekdayOf(cell);
        if (wd && !map[c]) { map[c] = wd; count++; }
      });
      if (count >= 3) { headerIdx = r; colWeekday = map; break; }
    }
    if (headerIdx < 0) return null;

    var courses = [];
    for (var i = headerIdx + 1; i < rows.length; i++) {
      var row = rows[i];
      var period = null;
      for (var c = 0; c < row.length; c++) {
        if (colWeekday[c]) continue;
        period = parsePeriod(row[c]);
        if (period) break;
      }
      if (!period) continue;
      Object.keys(colWeekday).forEach(function (col) {
        var cell = row[col];
        if (!clean(cell)) return;
        var prevName = '';
        splitBlocks(cell).forEach(function (block) {
          var course = parseBlock(block, colWeekday[col], period, prevName);
          if (course) { courses.push(course); prevName = course.name; }
        });
      });
    }
    return courses;
  }

  // 列表型课表：每行一门课，表头含课程/星期/节次/周次
  function parseListTable(rows) {
    if (!rows.length) return null;
    var header = rows[0].map(clean);
    function findCol(re) {
      for (var i = 0; i < header.length; i++) if (re.test(header[i])) return i;
      return -1;
    }
    var cName = findCol(/课程/);
    var cWeekday = findCol(/星期|周次.*星期|上课时间/);
    var cPeriod = findCol(/节次|节/);
    var cWeeks = findCol(/周次|周数|教学周/);
    var cLoc = findCol(/地点|教室/);
    var cTeacher = findCol(/教师|老师/);
    if (cName < 0 || (cWeekday < 0 && cPeriod < 0)) return null;

    var courses = [];
    for (var r = 1; r < rows.length; r++) {
      var row = rows[r];
      var name = clean(row[cName]);
      if (!name) continue;
      var weekday = cWeekday >= 0 ? weekdayOf(row[cWeekday]) : null;
      var period = cPeriod >= 0 ? parsePeriod(row[cPeriod]) : null;
      if (!period && cWeekday >= 0) period = parsePeriod(row[cWeekday]);
      if (!weekday || !period) continue;
      courses.push({
        name: name,
        teacher: cTeacher >= 0 ? clean(row[cTeacher]) : '',
        location: cLoc >= 0 ? clean(row[cLoc]) : '',
        weekday: weekday,
        startPeriod: period.start,
        endPeriod: period.end,
        weeks: cWeeks >= 0 ? parseWeeks(row[cWeeks]) : parseWeeks(row.join(' '))
      });
    }
    return courses.length ? courses : null;
  }

  // 新正方教务 JSON：kbList[] 字段 kcmc 课程 / xm 教师 / cdmc 地点 /
  // xqj 星期(1-7) / jcs 节次(如 "1-2") / zcd 周次(如 "1-16周")
  // 字段形态参考开源项目 zfn_api（MPL-2.0）与 Dawn-Course（GPL-3.0）的公开说明，
  // 此处为独立实现，未复制其代码。
  function parseZhengfangKbList(data) {
    var list = Array.isArray(data) ? data : (data && data.kbList) || [];
    var courses = [];
    list.forEach(function (row) {
      if (!row || !row.kcmc) return;
      var weekday = parseInt(row.xqj, 10) || weekdayOf(row.xqjmc || '');
      var period = parsePeriod(String(row.jcs || row.jc || '') + '节') ||
        parsePeriod(String(row.jcs || row.jc || ''));
      if (!weekday || !period) return;
      courses.push({
        name: clean(row.kcmc),
        teacher: clean(row.xm || ''),
        location: clean(row.cdmc || ''),
        weekday: weekday,
        startPeriod: period.start,
        endPeriod: period.end,
        weeks: parseWeeks(row.zcd || '')
      });
    });
    return mergeContiguous(courses);
  }

  function parseTables(tables) {
    var all = [];
    (tables || []).forEach(function (table) {
      var rows = (table && table.rows) || [];
      var courses = parseGridTable(rows) || parseListTable(rows);
      if (courses) all = all.concat(courses);
    });
    return mergeContiguous(all);
  }

  // 从课表页节次列读作息：正方节次格为「节号\n开始\n结束」三行。
  // 返回 {1:['08:30','09:15'], ...}，读不到返回空对象。
  function extractPeriodTimes(tables) {
    var map = {};
    (tables || []).forEach(function (table) {
      ((table && table.rows) || []).forEach(function (row) {
        (row || []).forEach(function (cell) {
          var m = String(cell || '').trim()
            .match(/^(\d{1,2})\s*\n\s*(\d{1,2}:\d{2})\s*\n\s*(\d{1,2}:\d{2})$/);
          if (m && !map[+m[1]]) map[+m[1]] = [m[2], m[3]];
        });
      });
    });
    return map;
  }

  var api = {
    parseTables: parseTables,
    extractPeriodTimes: extractPeriodTimes,
    parseZhengfangKbList: parseZhengfangKbList,
    parseWeeks: parseWeeks,
    weeksToText: weeksToText,
    parsePeriod: parsePeriod,
    weekdayOf: weekdayOf
  };
  global.KebiaoParser = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
