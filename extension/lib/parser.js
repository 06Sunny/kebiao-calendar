/*
 * 课表解析核心（本地运行，不发送任何数据）
 * 输入：从教务课表页提取的表格数组 [{ rows: [[cellText, ...], ...] }]
 * 输出：课程数组 [{ name, teacher, location, weekday(1=周一..7=周日),
 *                    startPeriod, endPeriod, weeks:[1,2,...] }]
 *
 * 强智 / 青果适配说明（未实测、不保证）：
 * 本地只有 popup 提取的纯文本表格，拿不到 DOM 的 id/class/title 属性，
 * 因此这里按「文本形态」适配，不按 DOM 选择器适配。形态依据来自开源项目
 * Dawn-Course（破晓课程表，GPL-3.0，https://github.com/HF-CYGG/Dawn-Course）
 * 的 feature/import/src/main/assets/parsers/qiangzhi.js 与 kingosoft.js
 * 所描述的字段形态，以及 SongJiaGang-del/Curriculum 的 parser/qiangzhi.js
 * 对 kbtable/kbcontent 的说明。此处为独立实现，未复制上述项目代码。
 * 没有真实强智/青果页面实测，解析结果不保证正确，导入前请逐项核对。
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
    // 另支持强智/青果常见的「1-15单周」「1-15(单周)」写法。
    var exprs = t.match(/(?:第)?[\d \t\-~～至、,，]+(?:[（(][单双](?:周)?[）)][ \t]*周?|[单双]周|[ \t]*周)(?:[ \t]*[（(][单双][）)])?/g) || [];
    exprs.forEach(function (expr) {
      var parityMatch = expr.match(/[（(](单|双)(?:周)?[）)]|(单|双)周/);
      var parity = parityMatch ? (parityMatch[1] || parityMatch[2]) : null;
      var body = expr.replace(/[（(][单双](?:周)?[）)]/g, '')
        .replace(/[单双]周/g, '').replace(/第|周/g, '');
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
    if(/^\d{1,2}\s*[-~至～]\s*\d{1,2}$/.test(t)) t+='节';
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

  // 裸周次列表（无「周」字）：「1-16」「1,3,5」「1-8,10-16」，可带单/双。
  // 只在上下文已明确是周次时调用（如括号时间、列表的周次列），
  // 不能拿去扫任意文本，否则课程代码会被误认。
  function parseWeekListBare(expr, parity) {
    var weeks = {};
    String(expr || '').split(/[、,，]/).forEach(function (seg) {
      var m = seg.trim().match(/^(\d{1,2})(?:\s*[-~～至]\s*(\d{1,2}))?$/);
      if (!m) return;
      var start = parseInt(m[1], 10);
      var end = m[2] ? parseInt(m[2], 10) : start;
      if (start < 1 || end > 30 || end < start) return;
      for (var w = start; w <= end; w++) {
        if (parity === '单' && w % 2 === 0) continue;
        if (parity === '双' && w % 2 === 1) continue;
        weeks[w] = true;
      }
    });
    return Object.keys(weeks).map(Number).sort(function (a, b) { return a - b; });
  }

  // 强智 / 青果的「周次[节次]」紧凑时间（未实测、不保证）：
  //   强智 title="周次(节次)" 的值形如「1-16周[1-2节]」「1-15(单周)[3-4节]」
  //     （依据 Dawn-Course qiangzhi.js 的 compact 正则所描述的形态）
  //   青果单元格形如「1-16[1-2]」「1,3,5[1-2]」（无周/节字）
  //     （依据 Dawn-Course kingosoft.js parseCell 的注释与正则）
  // 要求时间串是独立 token（前面是行首/空白/冒号），避免把
  // 「大学英语2[1-2]」这类粘在课程名后的括号误认成时间。
  // 返回 { weeks, start, end, text }，text 为命中的原文（供剥离），无命中返回 null。
  function parseBracketTime(text) {
    var t = String(text || '');
    var m = t.match(/(?:^|[\s:：])(\d{1,2}(?:\s*[-~～至]\s*\d{1,2})?(?:\s*[,，、]\s*\d{1,2}(?:\s*[-~～至]\s*\d{1,2})?)*)\s*(?:周次|周)?\s*(?:[（(](单|双)(?:周)?[）)]|(单|双)周)?\s*[[(（]\s*(\d{1,2}(?:\s*[-~～至,，、]\s*\d{1,2})*)\s*(?:节次|节)?\s*[\])）](?:节次|节)?/);
    if (m) {
      var weeks = parseWeekListBare(m[1], m[2] || m[3] || null);
      var secs = m[4].match(/\d{1,2}/g).map(Number);
      var start = Math.min.apply(null, secs);
      var end = Math.max.apply(null, secs);
      if (weeks.length && start >= 1 && end <= 20 && end >= start) {
        return { weeks: weeks, start: start, end: end, text: m[0].replace(/^[\s:：]/, '') };
      }
    }
    // 反序：「[1-2节]1-16周」
    m = t.match(/[[(（]\s*(\d{1,2})(?:\s*[-~～至]\s*(\d{1,2}))?\s*节\s*[\])）]\s*((?:第)?[\d,，、\-~～至\s]+(?:[（(][单双](?:周)?[）)]|[单双]周|周)(?:\s*[（(][单双][）)])?)/);
    if (m) {
      var weeks2 = parseWeeks(m[3]);
      if (weeks2.length) {
        return {
          weeks: weeks2, start: +m[1], end: m[2] ? +m[2] : +m[1], text: m[0]
        };
      }
    }
    return null;
  }

  function splitBlocks(cellText) {
    // Expand separated periods before parsing each block.
    var text = String(cellText || '').replace(/\r/g, '');
    // 强智同格多门课常用一串横线（--------）分隔，也可能没有空行包裹；
    // 正方的 --- 分隔线则在独立一行。两种都切。
    var lines = text.split('\n'), seenTime = false;
    lines.forEach(function(line,index){
      if (/^[-—_]{3,}$/.test(line.trim()) || !line.trim()) seenTime=false;
      if (!parseBracketTime(line)) return;
      if (seenTime && index) {
        var pos = /^\s*\d/.test(line) && !parseBracketTime(lines[index-1]) ? index-1 : index;
        lines[pos] = '\n---\n' + lines[pos];
      }
      seenTime = true;
    });
    text = lines.join('\n');
    var parts = text.split(/\n\s*[-—_]{3,}\s*\n|[-—_]{5,}|\n{2,}/)
      .map(function (b) { return b.trim(); })
      .filter(Boolean);
    // 空字段（如正方「选课备注」为空）造成的空行会把元数据拆成独立块；
    // 没有周次的碎片并回上一块，避免生成假课程。
    // 青果的「1-16[1-2]」不带「周」字，靠括号时间判断它是一门独立课程，
    // 不能并回上一块。
    var blocks = [];
    parts.forEach(function (part) {
      if (blocks.length && !/\d\s*周/.test(part) && !parseBracketTime(part)) {
        blocks[blocks.length - 1] += '\n' + part;
      } else {
        blocks.push(part);
      }
    });
    return blocks.flatMap(function(block){
      var list=block.match(/\[(\d{1,2}(?:[,，、]\d{1,2})+)(节次|节)?\]/);
      if(!list || !parseBracketTime(block))return [block];
      return list[1].split(/[,，、]/).map(n=>block.replace(list[0],'['+n+(list[2]||'')+']'));
    });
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

    // 强智/青果单元格（未实测、不保证）：课程名在首行，其余行是
    // 教师、周次[节次]、教室的某种顺序；字段的 title 标注在纯文本里已丢失，
    // 只能靠形态区分。单元格自带节次时以它为准（行首节次可能只是大节标签）。
    var bracket = parseBracketTime(block);
    var weeks = bracket ? bracket.weeks : parseWeeks(block);
    var effPeriod = bracket ? { start: bracket.start, end: bracket.end } : period;
    var teacher = '';
    var location = '';
    var name = '';

    var lines = block.split('\n').map(clean).filter(Boolean);
    var rest = [];
    lines.forEach(function (line) {
      var m;
      if (bracket) line = clean(line.replace(bracket.text, ''));
      if (!line) return;
      if ((m = line.match(/^(?:课程名称|课程名|课程|科目名称|科目)[:：]\s*(.+)$/))) { name = m[1]; return; }
      // 标签可能带冒号，也可能只是空格分隔（title 标注丢失后标签留在文本里）
      if ((m = line.match(/^(?:教师|老师|任课教师|授课教师)[:：\s]\s*(.+)$/))) { teacher = m[1]; return; }
      if ((m = line.match(/^(?:地点|教室|上课地点|校区\/上课地点)[:：\s]\s*(.+)$/))) { location = m[1]; return; }
      if (/^(?:周次[（(]节次[）)]|周次|节\/周|节次|时间)[:：]?\s*$/.test(line)) return;
      if (/^(?:周次[（(]节次[）)]|节\/周|周次|节次|时间)[:：]/.test(line)) return;
      // 去掉行内的周次/星期节次描述后剩下的内容
      var stripped = line
        .replace(/(?:第)?\d{1,2}(?:\s*[-~～至]\s*\d{1,2})?\s*(?:[（(](?:单|双)(?:周)?[）)]|[单双]周|周)(?:\s*[（(](?:单|双)[）)])?/g, '')
        .replace(/(?:星期|周)[一二三四五六日天]\s*(?:第)?\d{0,2}(?:\s*[-~～至]\s*\d{1,2})?\s*节?/g, '')
        .replace(/[（(]\s*[）)]/g, '')
        .trim();
      if (stripped) rest.push(stripped);
    });

    // 单行紧凑格式：高等数学/张三/文清507
    if (rest.length === 1 && /[/／|]/.test(rest[0])) {
      rest = rest[0].split(/[/／|]/).map(clean).filter(Boolean);
    }
    // 单行空格格式（带括号时间时）：高等数学 张三 三教202
    // 只在第二个词像教师名或地点时才拆，避免拆坏带空格的英文课程名。
    if (bracket && rest.length === 1 && /\s/.test(rest[0])) {
      var tokens = rest[0].split(/\s+/).filter(Boolean);
      if (tokens.length >= 3 &&
          (/^[\u4e00-\u9fa5·]{2,4}$/.test(tokens[1]) ||
           LOCATION_HINT.test(tokens[1]) || LOCATION_CODE.test(tokens[1]))) {
        rest = tokens;
      }
    }

    rest.forEach(function (line, idx) {
      if (!name && idx === 0) { name = line; return; }
      // 教学楼与房间号分两行时（如「三教」+「202」）拼回地点
      if (location && /^[A-Za-z]?\d{2,4}$/.test(line)) { location += line; return; }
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
    if (!name || !effPeriod) return null;
    return {
      name: name,
      teacher: teacher,
      location: location,
      weekday: weekday,
      startPeriod: effPeriod.start,
      endPeriod: effPeriod.end,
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
        // 青果等老网格表头可能只有单字「一 二 三 四 五」
        if (!wd && /^[一二三四五六日天]$/.test(clean(cell))) {
          wd = '一二三四五六日'.indexOf(clean(cell) === '天' ? '日' : clean(cell)) + 1;
        }
        if (wd && !map[c]) { map[c] = wd; count++; }
      });
      if (count >= 3) { headerIdx = r; colWeekday = map; break; }
    }
    if (headerIdx < 0) return null;

    var courses = [];
    for (var i = headerIdx + 1; i < rows.length; i++) {
      var row = rows[i];
      if (/^备注/.test(clean(row[0]))) continue; // 强智课表备注行，不是课程
      var period = null;
      for (var c = 0; c < row.length; c++) {
        if (colWeekday[c]) continue;
        period = parsePeriod(row[c]);
        if (period) break;
      }
      // 行首没有可解析的节次也不跳过：强智/青果单元格自带「周次[节次]」，
      // parseBlock 拿不到节次时自己会返回 null，不会生成假课程。
      // 强智页脚的第二个 kbtable（周次表）没有星期表头，上面已排除。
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
    return courses.length ? courses : null;
  }

  // 列表型课表：每行一门课，表头含课程/星期/节次/周次。
  // 表头不一定在第一行（上方可能有学期标题行），在前几行里找；
  // 表头用词兼容青果列表（科目/周几/上课日/校区/任课，依据
  // Dawn-Course kingosoft.js buildHeaderIndex 所列的表头形态）。
  function parseListTable(rows) {
    if (!rows.length) return null;
    var cols = null;
    var headerIdx = -1;
    for (var h = 0; h < Math.min(rows.length, 6) && !cols; h++) {
      var header = rows[h].map(clean);
      var findCol = function (re, exclude) {
        for (var i = 0; i < header.length; i++) {
          if (re.test(header[i]) && !(exclude && exclude.test(header[i]))) return i;
        }
        return -1;
      };
      var cName = findCol(/^(?:课程名称|课程名|科目名称|科目名)$/);
      if (cName < 0) cName = findCol(/课程|科目/, /代码|编号|类别|性质|学分/);
      var cand = {
        name: cName,
        weekday: findCol(/星期|周几|上课日|^周[几序]$|^礼拜$/),
        time: findCol(/上课时间|时间地点|^时间$/),
        // 「周次(节次)」是合并列，交给括号时间解析，不要当纯节次列
        period: findCol(/节次|节数|上课节次|^节$/, /周次/),
        weeks: findCol(/周次|周数|教学周|上课周|授课周/),
        loc: findCol(/上课地点|地点|教室|上课场所/),
        teacher: findCol(/教师|老师|任课|授课|讲师/)
      };
      if (cand.loc < 0) cand.loc = findCol(/校区/);
      if (cand.name >= 0 && (cand.weekday >= 0 || cand.time >= 0 ||
          cand.period >= 0 || cand.weeks >= 0)) {
        cols = cand;
        headerIdx = h;
      }
    }
    if (!cols) return null;

    var courses = [];
    for (var r = headerIdx + 1; r < rows.length; r++) {
      var row = rows[r];
      var name = clean(row[cols.name]);
      if (!name || /^(?:课程名称|课程名|科目名称|科目名|课程|科目)$/.test(name)) continue;
      var rowText = row.join(' ');
      // 金智、树维等列表的独立起止节次或逗号节次
      var heads=rows[headerIdx].map(clean);
      var first=heads.findIndex(h=>/^(起始节次?|开始节次?|起始小节)$/.test(h));
      var last=heads.findIndex(h=>/^(结束节次?|终止节次?|结束小节)$/.test(h));
      var bracket = parseBracketTime(rowText);

      var weekday = null;
      var dayCell = cols.weekday >= 0 ? clean(row[cols.weekday])
        : (cols.time >= 0 ? clean(row[cols.time]) : '');
      weekday = weekdayOf(dayCell);
      if (!weekday && /^[1-7]$/.test(dayCell)) weekday = parseInt(dayCell, 10);
      if (!weekday && /^[一二三四五六日天]$/.test(dayCell)) {
        weekday = '一二三四五六日'.indexOf(dayCell === '天' ? '日' : dayCell) + 1;
      }
      if (!weekday) weekday = weekdayOf(rowText);

      var period = null;
      if (cols.period >= 0) {
        var pCell = clean(row[cols.period]);
        period = parsePeriod(pCell) ||
          (/^\d{1,2}\s*[-~～至]\s*\d{1,2}$/.test(pCell) ? parsePeriod(pCell + '节') : null);
      }
      if(first>=0 && last>=0) period=parsePeriod(row[first]+'-'+row[last]+'节');
      if (!period && bracket) period = { start: bracket.start, end: bracket.end };
      if (!period && cols.time >= 0) period = parsePeriod(row[cols.time]);
      if (!weekday || !period) continue;

      var weeks = [];
      if (cols.weeks >= 0) {
        var wCell = clean(row[cols.weeks]);
        weeks = parseWeeks(wCell);
        // 周次列可能只有裸数字「1-16」或括号时间「1-16[1-2]」
        if (!weeks.length && bracket) weeks = bracket.weeks;
        if (!weeks.length && /^[\d,，、\-~～至\s]+(?:单|双)?$/.test(wCell)) {
          weeks = parseWeekListBare(wCell.replace(/[单双]$/, ''),
            /单$/.test(wCell) ? '单' : (/双$/.test(wCell) ? '双' : null));
        }
      }
      if (!weeks.length) weeks = bracket ? bracket.weeks : parseWeeks(rowText);

      courses.push({
        name: name,
        teacher: cols.teacher >= 0 ? clean(row[cols.teacher]) : '',
        location: cols.loc >= 0 ? clean(row[cols.loc]) : '',
        weekday: weekday,
        startPeriod: period.start,
        endPeriod: period.end,
        weeks: weeks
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

  // 强智同一格里常同时有完整版（kbcontent）与缩略副本（kbcontent1），
  // 纯文本提取会把两份都读进来。同一门课同一时间、且一份的教师/地点
  // 是另一份的子集时，丢掉信息少的那份；两份信息不同则都保留。
  function dedupeSubset(courses) {
    function fullness(c) { return (c.teacher ? 1 : 0) + (c.location ? 1 : 0); }
    return courses.filter(function (c, i) {
      for (var j = 0; j < courses.length; j++) {
        if (j === i) continue;
        var o = courses[j];
        if (c.name !== o.name || c.weekday !== o.weekday ||
            c.startPeriod !== o.startPeriod || c.endPeriod !== o.endPeriod ||
            c.weeks.join(',') !== o.weeks.join(',')) continue;
        var subset = (!c.teacher || c.teacher === o.teacher) &&
          (!c.location || c.location === o.location);
        if (subset && (fullness(o) > fullness(c) ||
            (fullness(o) === fullness(c) && j < i))) return false;
      }
      return true;
    });
  }

  // 只靠纯文本形态猜系统（拿不到 DOM 特征，未实测、不保证）：
  // 强智的括号时间带「周…[节]」，青果的括号时间是裸「1-16[1-2]」。
  // 猜不准返回 null，走通用解析；猜错也不影响结果，两个入口共用同一套
  // 单元格解析，区别只是青果多一个无表头旧网格兜底。
  function detectSystem(tables) {
    var qiangzhi = 0;
    var qingguo = 0;
    (tables || []).forEach(function (table) {
      ((table && table.rows) || []).forEach(function (row) {
        (row || []).forEach(function (cell) {
          var t = String(cell || '');
          qiangzhi += (t.match(/周\s*[[(（]\s*\d{1,2}(?:\s*[-~～至,，、]\s*\d{1,2})?\s*节/g) || []).length;
          qiangzhi += (t.match(/周次\s*[（(]节次[）)]/g) || []).length;
          qingguo += (t.match(/(?:^|[\s:：])\d{1,2}(?:\s*[-,，、]\s*\d{1,2})+\s*\[\s*\d{1,2}(?:\s*[-,，、]\s*\d{1,2})?\s*\]/g) || []).length;
        });
      });
    });
    if (qiangzhi > qingguo) return 'qiangzhi';
    if (qingguo > qiangzhi) return 'qingguo';
    return null;
  }

  // 青果旧版网格兜底（未实测、不保证）：没有星期表头，靠单元格顺序
  // 依次是周一..周日（依据 Dawn-Course kingosoft.js 旧版逻辑按
  // class="td" 单元格顺序定星期；纯文本里 class 已丢失，只能按列序猜）。
  // 为避免误伤，要求单元格带青果括号时间、且至少解析出 2 门课。
  function parseQingguoLegacyGrid(rows) {
    const startCol = rows.some(r => !parseBracketTime(r[0]) && (parsePeriod(r[0]) || /^\d{1,2}-\d{1,2}$/.test(clean(r[0])))) ? 1 : 0;
    var courses = [];
    rows.forEach(function (row) {
      if (!row || row.length < 5) return;
      if (/^备注/.test(clean(row[0]))) return;
      // 首格带括号时间说明没有节次列，首格就是周一；否则首格是节次标签

      if (startCol && parseBracketTime(row[0])) return;
      for (var c = startCol; c < row.length && c - startCol < 7; c++) {
        if (!clean(row[c]) || !parseBracketTime(row[c])) continue;
        var prevName = '';
        splitBlocks(row[c]).forEach(function (block) {
          var course = parseBlock(block, c - startCol + 1, null, prevName);
          if (course) { courses.push(course); prevName = course.name; }
        });
      }
    });
    return courses.length ? courses : null;
  }

  // 强智入口（未实测、不保证）：kbtable 网格 + 列表两种形态，
  // 单元格解析与通用路径共用，另做完整版/缩略副本去重。
  function parseQiangzhi(tables) {
    var all = [];
    (tables || []).forEach(function (table) {
      var rows = (table && table.rows) || [];
      var courses = parseGridTable(rows) || parseListTable(rows);
      if (courses) all = all.concat(courses);
    });
    return mergeContiguous(dedupeSubset(all));
  }

  // 青果入口（未实测、不保证）：网格 / 列表 / 无表头旧网格。
  function parseQingguo(tables) {
    var all = [];
    (tables || []).forEach(function (table) {
      var rows = (table && table.rows) || [];
      var courses = parseGridTable(rows) || parseListTable(rows) ||
        parseQingguoLegacyGrid(rows);
      if (courses) all = all.concat(courses);
    });
    return mergeContiguous(dedupeSubset(all));
  }

  // Score each table independently. Empty arrays must not suppress a fallback.
  function inspect(tables){
    const courses=[],warnings=[],unresolved=[];
    (tables||[]).forEach((table,i)=>{
      const rows=table.rows||[], system=detectSystem([table]);
      const candidates=[parseGridTable(rows),parseListTable(rows)].filter(x=>x?.length);
      if(!candidates.length && system==='qingguo'){
        const legacy=parseQingguoLegacyGrid(rows);
        if(legacy?.length){
          candidates.push(legacy);
          warnings.push('表 '+(i+1)+' 无星期表头，按周一首列推断，请核对或手动映射');
        }
      }
      const score=list=>list.reduce((n,c)=>n+(c.weeks.length?4:0)+(c.location?1:0)+1,0);
      candidates.sort((a,b)=>score(b)-score(a));
      if(!candidates.length){unresolved.push(i+1);return}
      if(candidates.length>1)warnings.push('表 '+(i+1)+' 存在多种解读，请核对');
      courses.push(...candidates[0]);
    });
    if(unresolved.length)warnings.push('未识别表 '+unresolved.join('、')+'，请检查是否缺课');
    return {courses:mergeContiguous(dedupeSubset(courses)),warnings,unresolved,system:detectSystem(tables)};
  }
  function parseTables(tables){return inspect(tables).courses}

  // 从课表页节次列读作息：正方节次格为「节号\n开始\n结束」三行。
  // 返回 {1:['08:30','09:15'], ...}，读不到返回空对象。
  function extractPeriodTimes(tables) {
    var map = {};
    (tables || []).forEach(function (table) {
      ((table && table.rows) || []).forEach(function (row) {
        (row || []).forEach(function (cell) {
          var m = String(cell || '').trim()
            .match(/^第?(\d{1,2})节?[\s（(]+(\d{1,2}:\d{2})[\s~～至-]+(\d{1,2}:\d{2})[）)]?$/);
          if (m && !map[+m[1]]) map[+m[1]] = [m[2], m[3]];
        });
      });
    });
    return map;
  }

  function adapt(data,system){
    var rows=Array.isArray(data)?data:data.rows || data.datas?.xskcb?.rows || data.activities;
    if (!Array.isArray(rows)) throw Error('请提供课程数组');
    return rows.map(r=>{
      var j=system==='jinzhi';
      var weeks=j?r.ZCMC:r.weekIndexes;
      var values=Array.isArray(weeks)?weeks.map(Number):parseWeekListBare(String(weeks||'').replace(/周$/,''));
      return {name:clean(j?r.KCM:r.courseName),teacher:clean(j?r.SKJS:r.teacherName),
        location:clean(j?r.JASMC:r.roomName),weekday:Number(j?r.SKXQ:r.weekday),
        startPeriod:Number(j?r.KSJC:r.startUnit),endPeriod:Number(j?r.JSJC:r.endUnit),
        weeks:values.length?values:parseWeeks(weeks)};
    });
  }
  function mapGrid(table,head,first,period,sunday,separator){
    if(!table || first<1 || period<0 || head<0 || head>=table.rows.length)throw Error('请核对行列编号');
    if(![first,period,head].every(Number.isInteger)||(period>=first&&period<first+7))throw Error('节次列和星期列不可重叠');
    var days=sunday?'日一二三四五六':'一二三四五六日';
    var count=Math.min(7,Math.max(...table.rows.map(r=>r.length))-first+1);
    if(count<3)throw Error('至少需要三个星期列');
    var rows=[['节次',...days.slice(0,count)]];
    for(var r of table.rows.slice(head)){
      var cells=r.slice(first-1,first-1+count).map(x=>separator?x.split(separator).join('\n---\n'):x);
      rows.push([period?r[period-1]:'',...cells]);
    }
    return parseTables([{rows}]);
  }
  var api = {inspect,adapt, mapGrid,
    parseTables: parseTables,
    extractPeriodTimes: extractPeriodTimes,
    parseZhengfangKbList: parseZhengfangKbList,
    parseQiangzhi: parseQiangzhi,
    parseQingguo: parseQingguo,
    detectSystem: detectSystem,
    parseWeeks: parseWeeks,
    weeksToText: weeksToText,
    parsePeriod: parsePeriod,
    weekdayOf: weekdayOf
  };
  global.KebiaoParser = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
