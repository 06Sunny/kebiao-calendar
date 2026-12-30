'use strict';
const assert = require('node:assert');
const parser = require('../extension/lib/parser.js');
const ics = require('../extension/lib/ics.js');

// 周次解析
assert.deepStrictEqual(parser.parseWeeks('1-16周'), Array.from({ length: 16 }, (_, i) => i + 1));
assert.deepStrictEqual(parser.parseWeeks('1-15周(单)'), [1, 3, 5, 7, 9, 11, 13, 15]);
assert.deepStrictEqual(parser.parseWeeks('2-14周(双)'), [2, 4, 6, 8, 10, 12, 14]);
assert.deepStrictEqual(parser.parseWeeks('1-8,10-16周'), [1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15, 16]);
assert.deepStrictEqual(parser.parseWeeks('1,3,5周'), [1, 3, 5]);
assert.deepStrictEqual(parser.parseWeeks('(2026-2027-1)-B32211'), [], '课程代码不能误认成周次');

// 网格课表：一格多课 + 单双周
const grid = [{
  rows: [
    ['节次', '星期一', '星期二', '星期三'],
    ['第1-2节', '高等数学Ⅰ2\n张三\n文清507\n1-16周', '', '大学物理Ⅱ\n李四\n文新711\n1-16周'],
    ['第3节', '实验课\n王五\n实验楼402\n1-8周', '', ''],
    ['第4节', '实验课\n王五\n实验楼402\n1-8周', '', ''],
    ['第5-6节', '', '大学体育2\n周九\n东区田径场\n1-15周(单)\n\n人工智能基础\n吴十\n文新201\n2-14周(双)', '']
  ]
}];
const courses = parser.parseTables(grid);
assert.strictEqual(courses.length, 5, '应解析出 5 条（实验课两节合并为一条）: ' + JSON.stringify(courses));
const math = courses.find(c => c.name === '高等数学Ⅰ2');
assert.deepStrictEqual([math.weekday, math.startPeriod, math.endPeriod, math.location, math.teacher],
  [1, 1, 2, '文清507', '张三']);
const lab = courses.find(c => c.name === '实验课');
assert.deepStrictEqual([lab.startPeriod, lab.endPeriod], [3, 4], '相邻节次应合并');
const pe = courses.find(c => c.name === '大学体育2');
assert.deepStrictEqual(pe.weeks, [1, 3, 5, 7, 9, 11, 13, 15]);
const ai = courses.find(c => c.name === '人工智能基础');
assert.deepStrictEqual(ai.weeks, [2, 4, 6, 8, 10, 12, 14]);

// 列表型课表
const list = [{
  rows: [
    ['课程名称', '星期', '节次', '周次', '地点', '教师'],
    ['电路Ⅱ', '星期二', '第3-4节', '1-16周', '文新113', '钱七']
  ]
}];
const listCourses = parser.parseTables(list);
assert.strictEqual(listCourses.length, 1);
assert.strictEqual(listCourses[0].weekday, 2);

// 新正方 kbList JSON
const kb = parser.parseZhengfangKbList({
  kbList: [{ kcmc: '线性代数', xm: '孙八', cdmc: '文清507', xqj: '4', jcs: '3-4', zcd: '1-8,10-16周' }]
});
assert.strictEqual(kb.length, 1);
assert.deepStrictEqual([kb[0].weekday, kb[0].startPeriod, kb[0].weeks.length], [4, 3, 15]);

// ICS 生成：2027-03-01 是周一，第 1 周周一 1-2 节
// skipHolidays:false 测基础生成（默认剔除节假日时 4月5日清明、5月3日劳动节
// 两个周一会被剔除变 14 次，节假日行为见 holidays.test.js）
const out = ics.generateICS([math], {
  semesterStart: '2027-03-01',
  periodTimes: { 1: ['08:00', '08:45'], 2: ['08:55', '09:40'] },
  reminderMinutes: 30,
  calendarName: '我的课表',
  skipHolidays: false
});
assert.strictEqual(out.eventCount, 16);
assert.ok(out.ics.includes('DTSTART;TZID=Asia/Shanghai:20270301T080000'));
assert.ok(out.ics.includes('DTEND;TZID=Asia/Shanghai:20270301T094000'));
assert.ok(out.ics.includes('SUMMARY:高等数学Ⅰ2'));
assert.ok(out.ics.includes('LOCATION:文清507'));
assert.ok(out.ics.includes('TRIGGER:-PT30M'));
assert.ok(out.ics.includes('\r\n'), 'ICS 应使用 CRLF');
// 稳定 UID：同一输入两次生成 UID 一致（订阅增量更新的前提）
const out2 = ics.generateICS([math], {
  semesterStart: '2027-03-01',
  periodTimes: { 1: ['08:00', '08:45'], 2: ['08:55', '09:40'] },
  reminderMinutes: 30,
  skipHolidays: false
});
const uid = s => s.match(/UID:(.+)/)[1];
assert.strictEqual(uid(out.ics), uid(out2.ics));

// 正方 V9 网格（合成数据，结构按真实课表页）：星期日在首列、节次格三行、
// 单元格字段顺序固定带元数据、同格第二块无课程名、单双周分段
const zf = [{
  rows: [
    ['时间段', '节次', '星期日', '星期一', '星期二'],
    ['上午', '1\n08:30\n09:15', '',
      '示例课程甲*\n(1-2节)1-8周\n大学城 示例楼101\n张三\n(2026-2027-2)-000000001-01\n示例班1\n考试\n\n理论:16,实践:16\n2\n16\n1.5\n---\n示例课程甲@\n(1-2节)9-16周\n大学城 示例楼101\n张三\n(2026-2027-2)-000000001-01A\n示例班1\n未安排',
      '示例课程乙*\n(1-2节)1-5周(单),8周\n大学城 示例楼202\n李四\n(2026-2027-2)-000000002-01\n示例班2\n考查'],
    ['上午', '2\n09:20\n10:05', '',
      '示例课程甲*\n(1-2节)1-8周\n大学城 示例楼101\n张三\n---\n示例课程甲@\n(1-2节)9-16周\n大学城 示例楼101\n张三', ''],
    ['上午', '3\n10:25\n11:10', '', '',
      '示例课程丙&\n(3-4节)7-10周,12-14周\n大学城 示例楼303\n王五\n---\n(3-4节)第11周\n大学城 示例楼101\n王五']
  ]
}];
const zfCourses = parser.parseTables(zf);
assert.strictEqual(zfCourses.length, 5, '正方网格应解析出 5 条: ' + JSON.stringify(zfCourses));
const jia1 = zfCourses.find(c => c.name === '示例课程甲' && c.weeks[0] === 1);
assert.deepStrictEqual([jia1.weekday, jia1.startPeriod, jia1.endPeriod, jia1.location, jia1.teacher, jia1.weeks.length],
  [1, 1, 2, '大学城 示例楼101', '张三', 8]);
const yi = zfCourses.find(c => c.name === '示例课程乙');
assert.deepStrictEqual(yi.weeks, [1, 3, 5, 8], '单周分段 + 第8周');
const bing2 = zfCourses.filter(c => c.name === '示例课程丙');
assert.strictEqual(bing2.length, 2, '无课程名第二块应继承课程名');
assert.deepStrictEqual(bing2[1].weeks, [11]);

// 实测 bug：上一块学分粘在下一块课程名前
const glued = parser.parseTables([{ rows: [
  ['节次', '星期一', '星期二', '星期三'],
  ['1\n08:30\n09:15', '示例课程甲*\n(1-2节)1-8周\n大学城 示例楼101\n张三\n---\n1.5示例课程甲@\n(1-2节)9-16周\n大学城 示例楼101\n张三', '', '']
]}]);
assert.deepStrictEqual(glued.map(c => c.name), ['示例课程甲', '示例课程甲'], '学分不能粘进课程名');

// 作息自动读取：正方节次格三行
assert.deepStrictEqual(
  parser.extractPeriodTimes([{ rows: [['上午', '1\n08:30\n09:15'], ['上午', '5\n13:50\n14:35']] }]),
  { 1: ['08:30', '09:15'], 5: ['13:50', '14:35'] });

console.log('全部测试通过：周次/网格/列表/kbList/正方V9 解析 + ICS 生成');
