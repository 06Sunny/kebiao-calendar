'use strict';
/*
 * 强智 / 青果适配测试。
 * 全部为合成数据：形态依据 Dawn-Course（GPL-3.0）qiangzhi.js / kingosoft.js
 * 描述的字段形态构造，没有真实强智/青果页面实测，解析不保证与真实页面一致。
 */
const assert = require('node:assert');
const parser = require('../extension/lib/parser.js');

function find(courses, name) {
  const c = courses.find(x => x.name === name);
  assert.ok(c, '应解析出课程「' + name + '」: ' + JSON.stringify(courses));
  return c;
}
function check(c, weekday, start, end, teacher, location, weeks) {
  assert.deepStrictEqual(
    [c.weekday, c.startPeriod, c.endPeriod, c.teacher, c.location, c.weeks],
    [weekday, start, end, teacher, location, weeks],
    '课程「' + c.name + '」字段不符: ' + JSON.stringify(c));
}
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// ---------- 周次新写法 ----------
assert.deepStrictEqual(parser.parseWeeks('1-15单周'), [1, 3, 5, 7, 9, 11, 13, 15]);
assert.deepStrictEqual(parser.parseWeeks('2-14(双周)'), [2, 4, 6, 8, 10, 12, 14]);
assert.deepStrictEqual(parser.parseWeeks('(2026-2027-1)-B32211'), [], '课程代码仍不能误认成周次');

// ---------- 强智：kbtable 网格（合成） ----------
// 单元格：课程名 / 教师 / 周次[节次] / 教室；同格多门课用 -------- 分隔；
// 同格完整版 + 缩略副本重复出现；行首可能只有「上午」这类大节标签；
// 页脚还有一个无星期表头的周次表，不能当课表解析。
const qiangzhiGrid = {
  rows: [
    ['节次', '星期一', '星期二', '星期三', '星期四', '星期五'],
    ['第1-2节',
      '高等数学\n张三\n1-16周[1-2节]\n三教202',
      '大学英语\n李四\n1-15(单周)[1-2节]\n外语楼301',
      '', '', ''],
    ['上午',
      '线性代数\n王五\n1-8周[3-4节]\n三教101\n--------\n概率统计\n赵六\n9-16周[3-4节]\n三教102',
      '',
      '大学物理\n教师：孙八\n教室：实验楼201\n周次(节次)：2-14周(双)[7-8节]',
      '', ''],
    ['下午', '',
      '程序设计\n钱七\n1-16周[5-6节]\n机房402\n\n程序设计\n1-16周[5-6节]',
      '', '', ''],
    ['备注', '实验课另行通知 1-16周[1-2节]', '实验课另行通知 1-16周[1-2节]', '', '', '']
  ]
};
const qiangzhiFooter = { rows: [['1', '2', '3', '4'], ['9月1日', '9月8日', '9月15日', '9月22日']] };

assert.strictEqual(parser.detectSystem([qiangzhiGrid]), 'qiangzhi');
const qz = parser.parseQiangzhi([qiangzhiGrid, qiangzhiFooter]);
assert.strictEqual(qz.length, 6, '强智网格应解析出 6 条（副本去重、备注/页脚排除）: ' + JSON.stringify(qz));
check(find(qz, '高等数学'), 1, 1, 2, '张三', '三教202', range(1, 16));
check(find(qz, '大学英语'), 2, 1, 2, '李四', '外语楼301', [1, 3, 5, 7, 9, 11, 13, 15]);
check(find(qz, '线性代数'), 1, 3, 4, '王五', '三教101', range(1, 8));
check(find(qz, '概率统计'), 1, 3, 4, '赵六', '三教102', range(9, 16));
check(find(qz, '大学物理'), 3, 7, 8, '孙八', '实验楼201', [2, 4, 6, 8, 10, 12, 14]);
assert.strictEqual(qz.filter(c => c.name === '程序设计').length, 1, '缩略副本应被去重');
check(find(qz, '程序设计'), 2, 5, 6, '钱七', '机房402', range(1, 16));
// parseTables 自动分发结果一致
assert.deepStrictEqual(parser.parseTables([qiangzhiGrid, qiangzhiFooter]), qz);

// 粘在课程名后的括号不是时间：节次应取行首的第3-4节，周次取 1-16周
const glued = parser.parseTables([{ rows: [
  ['节次', '星期一', '星期二', '星期三'],
  ['第3-4节', '大学英语2[1-2]\n李四\n1-16周\n外语楼301', '', '']
]}]);
assert.strictEqual(glued.length, 1);
assert.deepStrictEqual([glued[0].startPeriod, glued[0].endPeriod, glued[0].weeks.length], [3, 4, 16]);

// ---------- 青果：网格（合成） ----------
// 表头单字星期；单元格：课程名 / 教师 / 裸周次[节次] / 地点；
// 同格两门课空行分隔；也有单行空格紧凑格式。
const qingguoGrid = {
  rows: [
    ['', '一', '二', '三', '四', '五'],
    ['1-2',
      '高等数学\n张三\n1-16[1-2]\n三教202',
      '体育\n周九\n1,3,5[1-2]\n东区田径场',
      '', '', ''],
    ['3-4', '', '',
      '电路\n钱七\n1-8[3-4]\n实验楼101\n\n信号与系统\n吴十\n9-16[3-4]\n实验楼102',
      '数据结构 孙八 1-16[3-4] 机房301',
      '']
  ]
};
assert.strictEqual(parser.detectSystem([qingguoGrid]), 'qingguo');
const qg = parser.parseQingguo([qingguoGrid]);
assert.strictEqual(qg.length, 5, '青果网格应解析出 5 条: ' + JSON.stringify(qg));
check(find(qg, '高等数学'), 1, 1, 2, '张三', '三教202', range(1, 16));
check(find(qg, '体育'), 2, 1, 2, '周九', '东区田径场', [1, 3, 5]);
check(find(qg, '电路'), 3, 3, 4, '钱七', '实验楼101', range(1, 8));
check(find(qg, '信号与系统'), 3, 3, 4, '吴十', '实验楼102', range(9, 16));
check(find(qg, '数据结构'), 4, 3, 4, '孙八', '机房301', range(1, 16));
assert.deepStrictEqual(parser.parseTables([qingguoGrid]), qg);

// ---------- 青果：无表头旧网格（合成） ----------
// 没有星期表头，靠列序依次为周一..周五，首列是节次标签。
const qingguoLegacy = [{
  rows: [
    ['第1-2节', '高等数学\n张三\n1-16[1-2]\n三教202', '', '大学英语\n李四\n1-16[1-2]\n外语楼301', '', ''],
    ['第3-4节', '', '线性代数\n王五\n1-8[3-4]\n三教101', '', '', '']
  ]
}];
const legacy = parser.parseTables(qingguoLegacy);
assert.strictEqual(legacy.length, 3, '青果旧网格应解析出 3 条: ' + JSON.stringify(legacy));
check(find(legacy, '高等数学'), 1, 1, 2, '张三', '三教202', range(1, 16));
check(find(legacy, '大学英语'), 3, 1, 2, '李四', '外语楼301', range(1, 16));
check(find(legacy, '线性代数'), 2, 3, 4, '王五', '三教101', range(1, 8));

// ---------- 青果：列表（合成） ----------
// 表头不在第一行；科目名称/任课教师/周几/校区表头；
// 星期单字或数字；节次、周次列是裸数字。
const qingguoList = [{
  rows: [
    ['2026-2027学年第一学期课表'],
    ['科目名称', '任课教师', '周几', '节次', '周次', '校区'],
    ['线性代数', '王五', '四', '3-4', '1-16', '东校区'],
    ['大学体育', '周九', '5', '5-6', '1-15单', '东校区']
  ]
}];
const list = parser.parseQingguo(qingguoList);
assert.strictEqual(list.length, 2, '青果列表应解析出 2 条: ' + JSON.stringify(list));
check(find(list, '线性代数'), 4, 3, 4, '王五', '东校区', range(1, 16));
check(find(list, '大学体育'), 5, 5, 6, '周九', '东校区', [1, 3, 5, 7, 9, 11, 13, 15]);

// 列表合并时间列：「星期二 1-16周[3-4节]」
const combinedList = [{
  rows: [
    ['课程名称', '教师', '上课时间', '上课地点'],
    ['大学物理', '孙八', '星期二 1-16周[3-4节]', '实验楼201']
  ]
}];
const combined = parser.parseTables(combinedList);
assert.strictEqual(combined.length, 1, '合并时间列应解析出 1 条: ' + JSON.stringify(combined));
check(combined[0], 2, 3, 4, '孙八', '实验楼201', range(1, 16));

// ---------- 通用/正方形态不回归（抽查） ----------
assert.strictEqual(parser.detectSystem([{ rows: [['节次', '星期一']] }]), null);
const generic = parser.parseTables([{ rows: [
  ['节次', '星期一', '星期二', '星期三'],
  ['第1-2节', '高等数学Ⅰ2\n张三\n文清507\n1-16周', '', '']
]}]);
assert.strictEqual(generic.length, 1);
check(generic[0], 1, 1, 2, '张三', '文清507', range(1, 16));

console.log('强智/青果合成测试全部通过（未实测真实页面，不保证）');
