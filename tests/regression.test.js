const { test } = require('node:test');
const assert = require('node:assert/strict');
const p = require('../extension/lib/parser'),
  i = require('../extension/lib/ics');
const grid = (s) =>
  p.parseTables([
    {
      rows: [
        ['', '周一', '周二', '周三'],
        ['1', s, '', ''],
      ],
    },
  ]);
test('空周一不移动青果后续列', () => {
  const rows = [['', '示例甲 1-8[1-2]', '示例乙 2-8[3-4]', '', '', '', '']];
  assert.deepEqual(
    p.parseTables([{ rows }]).map((x) => x.weekday),
    [2, 3],
  );
});
test('强智连续课程块和离散节次', () => {
  assert.deepEqual(
    grid('示例甲\n1-8周[1-2节]\n示例乙\n9-16周[1-2节]').map((c) => c.name),
    ['示例甲', '示例乙'],
  );
  assert.deepEqual(
    grid('示例甲\n1-8周[1,3节]').map((c) => c.startPeriod),
    [1, 3],
  );
});
test('调休使用原教学周，补课落在实际日期', () => {
  const build = (week) =>
    i.generateICS(
      [{ name: '示例甲', weekday: 2, startPeriod: 1, endPeriod: 1, weeks: [week], teacher: '合成教师' }],
      { semesterStart: '2026-08-31', periodTimes: { 1: ['08:00', '08:45'] }, omitTeacher: true },
    );
  assert.equal(build(3).makeupEvents, 0);
  assert.equal(build(6).eventCount, 1);
  assert.match(build(6).ics, /20260920T080000/);
  assert.doesNotMatch(build(6).ics, /合成教师/);
});
test('金智及树维字段映射（仅合成结构）', () => {
  const a = p.adapt([{ KCM: '甲', KSJC: 1, JSJC: 2, SKXQ: 2, ZCMC: '1-2周' }], 'jinzhi');
  const b = p.adapt(
    { activities: [{ courseName: '甲', startUnit: 1, endUnit: 2, weekday: 2, weekIndexes: [1, 2] }] },
    'shuwei',
  );
  assert.deepEqual(a, b);
  assert.deepEqual(a[0].weeks, [1, 2]);
});
test('自定义星期日首列与分隔符', () => {
  const a = p.mapGrid({ rows: [['1', '甲\n1-2周|乙\n3-4周', '', '']] }, 0, 2, 1, true, '|');
  assert.deepEqual(
    a.map((c) => c.weekday),
    [7, 7],
  );
});

test('末周之后补课及手动取消', () => {
  const c = [{ name: '示例甲', weekday: 1, weeks: [1], startPeriod: 1, endPeriod: 1 }];
  const options = { semesterStart: '2026-09-07', periodTimes: { 1: ['08:00', '08:45'] } };
  const result = i.generateICS(c, { ...options, makeupOverrides: { '2026-09-19': '2026-09-07' } });
  assert.equal(result.makeupEvents, 1);
  assert.match(result.ics, /20260919T080000/);
  assert.equal(
    i.generateICS(c, { ...options, makeupOverrides: { '2026-09-19': null } }).makeupEvents,
    0,
  );
});
test('候选表失败不被吞掉，作息支持单行区间', () => {
  const data = p.inspect([
    { rows: [['周一', '周二', '周三']] },
    { rows: [['', '示例 1-8[1-2]', '', '', '']] },
  ]);
  assert.deepEqual(data.unresolved, [1]);
  assert.equal(data.courses.length, 1);
  assert.ok(data.warnings.length >= 2);
  assert.deepEqual(p.extractPeriodTimes([{ rows: [['第1节 8:30-09:15']] }]), { 1: ['8:30', '09:15'] });
});
test('列表起止节次，星期取自独立列', () => {
  const data = p.parseTables([
    {
      rows: [
        ['课程名称', '星期', '起始节次', '结束节次', '上课周', '上课场所'],
        ['示例课程', '2', '1', '3', '2-4', '甲楼'],
      ],
    },
  ]);
  assert.equal(data[0].endPeriod, 3);
  assert.deepEqual(data[0].weeks, [2, 3, 4]);
});
