'use strict';
const assert = require('node:assert');
const holidays = require('../extension/lib/holidays.js');
const ics = require('../extension/lib/ics.js');

const periodTimes = { 1: ['08:00', '08:45'], 2: ['08:55', '09:40'], 3: ['10:00', '10:45'] };
const weeks = n => Array.from({ length: n }, (_, i) => i + 1);
const course = (name, weekday, n) => ({
  name, teacher: '示例教师', location: '示例楼101',
  weekday, startPeriod: 1, endPeriod: 2, weeks: weeks(n)
});

// 从 ICS 里逐条抽事件：{ uid, date:'YYYY-MM-DD', summary, description }
function eventsOf(out) {
  const text = out.ics.replace(/\r\n /g, ''); // 展开折行
  return text.split('BEGIN:VEVENT').slice(1).map(block => {
    const get = key => {
      const m = block.match(new RegExp('^' + key + '[^:\\r\\n]*:(.*)$', 'm'));
      return m ? m[1].trim() : '';
    };
    const dt = get('DTSTART');
    return {
      uid: get('UID'),
      date: dt.slice(0, 4) + '-' + dt.slice(4, 6) + '-' + dt.slice(6, 8),
      summary: get('SUMMARY'),
      description: get('DESCRIPTION')
    };
  });
}
const weekdayOfDate = s => ((new Date(s + 'T00:00:00Z').getUTCDay() + 6) % 7) + 1;

// ---- 节假日数据 API ----
assert.strictEqual(holidays.isHoliday('2026-10-01'), true, '国庆放假');
assert.strictEqual(holidays.isHoliday('20261007'), true, 'YYYYMMDD 格式也认');
assert.strictEqual(holidays.isHoliday('2026-10-08'), false, '国庆后上班');
assert.strictEqual(holidays.isHoliday('2027-06-09'), true, '2027 端午只放 1 天');
assert.strictEqual(holidays.isHoliday('2027-06-10'), false);
assert.strictEqual(holidays.isHoliday('不是日期'), false);
assert.strictEqual(holidays.holidayOn('2027-04-05').name, '清明节');
assert.strictEqual(holidays.holidayOn('2027-04-06'), null);
assert.strictEqual(holidays.makeupWeekday('2026-09-20'), 2, '2026 国庆调休：9月20日补周二');
assert.strictEqual(holidays.makeupWeekday('2026-10-10'), 3, '2026 国庆调休：10月10日补周三');
assert.strictEqual(holidays.makeupWeekday('2027-05-08'), 3, '2027 劳动节调休：5月8日补周三');
assert.strictEqual(holidays.makeupWeekday('2027-10-09'), 4, '2027 国庆后调休为 10 月 9 日，补周四为推断');
assert.strictEqual(holidays.makeupWeekday('2027-10-10'), null);
assert.strictEqual(holidays.makeupWeekday('2027-05-10'), null, '普通周一不是补课日');
assert.strictEqual(holidays.makeupOn('2026-10-10').replaces, '2026-10-07');
const y2027 = holidays.holidaysForYear(2027);
assert.deepStrictEqual([y2027.official, y2027.estimated], [true, false],
  '2027 年已由国办发明电〔2026〕10号公布，不是推定');
assert.strictEqual(holidays.holidaysForYear(2028), null, '未公布年份不编造数据');
assert.deepStrictEqual(holidays.supportedYears(), [2026, 2027]);
assert.deepStrictEqual(
  holidays.makeupDaysBetween('2026-09-01', '2026-10-31').map(m => m.date),
  ['2026-09-20', '2026-10-10']);

// 数据自洽性（将来加新年份时这组断言就是护栏）：
// 放假区间合法、调休日在周末、被补日期在放假区间内且星期与补课星期一致
for (const year of holidays.supportedYears()) {
  const entry = holidays.holidaysForYear(year);
  assert.ok(entry.source && entry.version !== '', year + ' 年须带来源');
  for (const h of entry.holidays) {
    assert.ok(h.start <= h.end, h.name + ' 区间合法');
    for (const m of h.makeupDays) {
      assert.ok(weekdayOfDate(m.date) >= 6, m.date + ' 调休日应在周末');
      assert.ok(m.replaces >= h.start && m.replaces <= h.end,
        m.date + ' 被补日期应在' + h.name + '放假区间内');
      assert.strictEqual(weekdayOfDate(m.replaces), m.weekday,
        m.date + ' 补课星期应与被补日期星期一致');
      assert.strictEqual(holidays.isHoliday(m.date), false, m.date + ' 不能既放假又补课');
    }
  }
}

// ---- 场景 A：2027 春季，2027-03-01（周一）开学，周一课 + 周三课各 1-16 周 ----
// 周一课：清明 4月5日、劳动节 5月3日被剔除 → 14 次
// 周三课：劳动节 5月5日、端午 6月9日被剔除，5月8日（周六）补周三 → 16-2+1=15 次
const spring = [course('示例课程甲', 1, 16), course('示例课程乙', 3, 16)];
const outA = ics.generateICS(spring, { semesterStart: '2027-03-01', periodTimes });
const evA = eventsOf(outA);
assert.strictEqual(outA.eventCount, 29, '春季总数 14+15');
assert.strictEqual(evA.length, 29, 'ICS 里事件条数与 eventCount 一致');
assert.strictEqual(outA.skippedHolidays, 4);
assert.strictEqual(outA.makeupEvents, 1);
assert.strictEqual(evA.filter(e => e.summary === '示例课程甲').length, 14);
assert.strictEqual(evA.filter(e => e.summary === '示例课程乙').length, 15);
for (const gone of ['2027-04-05', '2027-05-03', '2027-05-05', '2027-06-09']) {
  assert.ok(!evA.some(e => e.date === gone), gone + ' 放假不应有课');
}
const makeupA = evA.filter(e => e.description.includes('调休补课'));
assert.strictEqual(makeupA.length, 1);
assert.deepStrictEqual([makeupA[0].date, makeupA[0].summary], ['2027-05-08', '示例课程乙']);
assert.ok(makeupA[0].description.includes('补周三的课'));
assert.ok(makeupA[0].description.includes('第 10 周'), '补课周次按补课日所在自然周（5月3日那周=第10周）');
// 星期无错位：普通事件日期星期 = 课程星期；补课事件落在周六
for (const e of evA) {
  if (e.description.includes('调休补课')) assert.strictEqual(weekdayOfDate(e.date), 6);
  else assert.strictEqual(weekdayOfDate(e.date), e.summary === '示例课程甲' ? 1 : 3,
    e.date + ' 星期错位');
}
assert.strictEqual(new Set(evA.map(e => e.uid)).size, 29, 'UID 不重复（含补课事件）');
assert.deepStrictEqual(
  [outA.holidayInfo.years, outA.holidayInfo.official,
   outA.holidayInfo.estimatedYears, outA.holidayInfo.unsupportedYears],
  [[2027], true, [], []]);
assert.strictEqual(outA.holidayInfo.sources.length, 1);
assert.ok(outA.warnings.some(w => w.includes('剔除 4 次')), '剔除汇总一条 warning，不逐条刷屏');
assert.strictEqual(outA.warnings.filter(w => w.includes('剔除')).length, 1);

// 关掉剔除 = 旧版行为；只关补课；按学校通知覆盖/取消补课星期
const outOff = ics.generateICS(spring,
  { semesterStart: '2027-03-01', periodTimes, skipHolidays: false });
assert.deepStrictEqual([outOff.eventCount, outOff.skippedHolidays, outOff.makeupEvents,
  outOff.holidayInfo.enabled], [32, 0, 0, false]);
const outNoMakeup = ics.generateICS(spring,
  { semesterStart: '2027-03-01', periodTimes, includeMakeup: false });
assert.deepStrictEqual([outNoMakeup.eventCount, outNoMakeup.makeupEvents], [28, 0]);
const outOverride = ics.generateICS(spring, {
  semesterStart: '2027-03-01', periodTimes, makeupOverrides: { '2027-05-08': 1 }
});
const makeupOverride = eventsOf(outOverride).filter(e => e.description.includes('调休补课'));
assert.deepStrictEqual([outOverride.eventCount, makeupOverride[0].summary], [29, '示例课程甲'],
  '学校通知补周一时可覆盖默认推断');
const outCancel = ics.generateICS(spring, {
  semesterStart: '2027-03-01', periodTimes, makeupOverrides: { '2027-05-08': null }
});
assert.deepStrictEqual([outCancel.eventCount, outCancel.makeupEvents], [28, 0]);

// ---- 场景 B：2026 秋季，2026-09-14（周一）开学，周二/周三/周五课各 1-6 周 ----
// 周二：10月6日国庆剔除，9月20日（周日）提前补周二（记第4周）→ 6 次
// 周三：10月7日国庆剔除，10月10日（周六）补周三（记第4周）→ 6 次
// 周五：9月25日中秋、10月2日国庆剔除，无补课 → 4 次；总数 16，剔除 4，补课 2
const autumn = [course('示例课程丙', 2, 6), course('示例课程丁', 3, 6), course('示例课程戊', 5, 6)];
const outB = ics.generateICS(autumn, { semesterStart: '2026-09-14', periodTimes });
const evB = eventsOf(outB);
assert.deepStrictEqual([outB.eventCount, outB.skippedHolidays, outB.makeupEvents], [16, 4, 2]);
assert.strictEqual(evB.filter(e => e.summary === '示例课程丙').length, 6);
assert.strictEqual(evB.filter(e => e.summary === '示例课程丁').length, 6);
assert.strictEqual(evB.filter(e => e.summary === '示例课程戊').length, 4);
const makeupB = evB.filter(e => e.description.includes('调休补课'))
  .sort((a, b) => a.date < b.date ? -1 : 1);
assert.deepStrictEqual(makeupB.map(e => [e.date, e.summary]),
  [['2026-09-20', '示例课程丙'], ['2026-10-10', '示例课程丁']]);
assert.ok(makeupB[0].description.includes('第 4 周'), '提前补课记原定教学周');
assert.ok(makeupB[1].description.includes('第 4 周'));
assert.ok(makeupB[0].description.includes('原定 2026-10-06'));
for (const gone of ['2026-09-25', '2026-10-02', '2026-10-06', '2026-10-07']) {
  assert.ok(!evB.some(e => e.date === gone), gone + ' 放假不应有课');
}
assert.strictEqual(new Set(evB.map(e => e.uid)).size, 16, 'UID 不重复');

// ---- 跨年学期：2026-12-28（周一）开学，周五课 1-3 周，2027-01-01 元旦剔除 ----
const outC = ics.generateICS([course('示例课程己', 5, 3)],
  { semesterStart: '2026-12-28', periodTimes });
assert.deepStrictEqual([outC.eventCount, outC.skippedHolidays], [2, 1]);
assert.deepStrictEqual(outC.holidayInfo.years, [2026, 2027]);
assert.strictEqual(outC.holidayInfo.sources.length, 2);

// ---- 未覆盖年份：照常生成 + 一条 warning，不静默 ----
const outD = ics.generateICS([course('示例课程庚', 1, 2)],
  { semesterStart: '2028-03-06', periodTimes });
assert.deepStrictEqual([outD.eventCount, outD.skippedHolidays], [2, 0]);
assert.deepStrictEqual(outD.holidayInfo.unsupportedYears, [2028]);
assert.ok(outD.warnings.some(w => w.includes('未覆盖 2028')));

// ---- 开学对齐辅助函数 ----
assert.strictEqual(ics.alignSemesterStart('2027-03-01'), '2027-03-01', '周一不变');
assert.strictEqual(ics.alignSemesterStart('2027-03-03'), '2027-03-01', '周三归到当周周一');
assert.strictEqual(ics.alignSemesterStart('2027-03-07'), '2027-03-01', '周日归到当周周一');
assert.strictEqual(ics.alignSemesterStart('2027-01-01'), '2026-12-28', '跨年对齐');
assert.strictEqual(ics.semesterStartFromWeek('2027-04-07', 6), '2027-03-01',
  '4月7日是第6周 → 第一周周一 3月1日');
assert.strictEqual(ics.semesterStartFromWeek('2027-03-03', 1), '2027-03-01');
assert.strictEqual(ics.weekNumberOf('2027-05-08', '2027-03-01'), 10);
assert.strictEqual(ics.weekNumberOf('2027-02-22', '2027-03-01'), 0, '开学前一周为 0');
assert.throws(() => ics.alignSemesterStart('2027-02-30'), /不存在/);
assert.throws(() => ics.semesterStartFromWeek('2027-03-01', 0), /正整数/);
// 对齐结果可直接喂回 generateICS：填周三开学与填周一结果一致
const outAlign = ics.generateICS(spring,
  { semesterStart: ics.alignSemesterStart('2027-03-03'), periodTimes });
assert.strictEqual(outAlign.eventCount, outA.eventCount);

console.log('全部测试通过：节假日数据/剔除/调休补课/覆盖/跨年/未覆盖年份/开学对齐');
console.log('核对数字：春季 29 事件（剔除4+补课1）、秋季 16 事件（剔除4+补课2）、跨年 2 事件（剔除1）');
