'use strict';

const assert = require('assert');
const Dates = require('../src/dates');
const Parser = require('../src/parser');
const Store = require('../src/store');
const Importers = require('../src/importers');
const Notifier = require('../scripts/notifier');

const refNow = new Date(2026, 7, 24, 9, 0, 0); // 2026-08-24 (Mon)
const refToday = Dates.fmtDate(refNow);
const sampleLists = Store.createDefaultState(refNow).lists;

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  PASS  ${name}`);
}

console.log('Running DeskList unit tests...');

test('Dates: relative labels & recurrence calculation', () => {
  assert.strictEqual(Dates.formatRelativeDate('2026-08-24', refToday), '今天');
  assert.strictEqual(Dates.formatRelativeDate('2026-08-23', refToday), '昨天');
  assert.strictEqual(Dates.formatRelativeDate('2026-08-25', refToday), '明天');
  assert.strictEqual(Dates.nextRecurrenceDate('2026-08-24', 'daily'), '2026-08-25');
  assert.strictEqual(Dates.nextRecurrenceDate('2026-08-28', 'weekdays'), '2026-08-31'); // Fri -> Mon
  assert.strictEqual(Dates.nextRecurrenceDate('2026-08-24', 'weekly'), '2026-08-31');
  assert.strictEqual(Dates.nextRecurrenceDate('2026-01-31', 'monthly'), '2026-02-28');
  assert.strictEqual(Dates.nextRecurrenceDate('2026-08-24', 'custom:3:days'), '2026-08-27');
  assert.strictEqual(Dates.nextRecurrenceDate('2026-08-24', 'custom:2:weeks'), '2026-09-07');
  assert.strictEqual(Dates.formatRepeatLabel('custom:3:months'), '每 3 个月');
  assert.strictEqual(Dates.formatRemindLabel(15), '提前 15 分钟');
  assert.strictEqual(Dates.formatCountdownTag('2026-08-30', refToday), '剩余 6 天');
  assert.ok(Dates.subDateLabel(new Date(2026, 4, 1)) === '劳动节');
});

test('Parser: full Chinese natural language sentence', () => {
  const res = Parser.parseQuickInput('明天 14:30 测试重构版本 #重要 #紧急 !高 ~工作项目 每天', {
    lists: sampleLists,
    now: refNow,
  });
  assert.strictEqual(res.title, '测试重构版本');
  assert.strictEqual(res.date, '2026-08-25');
  assert.strictEqual(res.time, '14:30');
  assert.strictEqual(res.priority, 3);
  assert.strictEqual(res.listId, 'work');
  assert.deepStrictEqual(res.tagNames, ['重要', '紧急']);
  assert.strictEqual(res.repeat, 'daily');
});

test('Parser: Chinese spoken time & weekday', () => {
  const res = Parser.parseQuickInput('下周三 下午3点半 评审设计稿 !中 ~生活项目', {
    lists: sampleLists,
    now: refNow,
  });
  assert.strictEqual(res.title, '评审设计稿');
  assert.strictEqual(res.date, '2026-09-02');
  assert.strictEqual(res.time, '15:30');
  assert.strictEqual(res.priority, 2);
  assert.strictEqual(res.listId, 'life');
});

test('Store: default state counts & view filtering', () => {
  const st = Store.createDefaultState(refNow);
  const counts = Store.computeCounts(st, refToday);
  assert.strictEqual(counts.today, 5);
  assert.strictEqual(counts.tomorrow, 1);
  assert.strictEqual(counts.all, 7);
  // Plan A: "today" includes active overdue + today tasks, excludes tasks completed yesterday
  const todayItems = Store.filterTasksForView(st, 'today', refToday);
  assert.strictEqual(todayItems.length, 5);
  assert.ok(todayItems.every((t) => t.status === 'active'));
  assert.strictEqual(todayItems.filter((t) => t.date < refToday).length, 2);

  // Completing a task today makes it appear in "today" when showCompletedInLists=true
  Store.toggleTaskComplete(st, 't_ref_1', refNow);
  const todayWithDone = Store.filterTasksForView(st, 'today', refToday);
  assert.ok(todayWithDone.some((t) => t.id === 't_ref_1' && t.status === 'done'));
  st.settings.showCompletedInLists = false;
  const todayHiddenDone = Store.filterTasksForView(st, 'today', refToday);
  assert.ok(!todayHiddenDone.some((t) => t.id === 't_ref_1'));
});

test('Store: recurring task completion generates next instance with reset subtasks', () => {
  const st = Store.createDefaultState(refNow);
  const before = st.tasks.length;
  const res = Store.toggleTaskComplete(st, 't_work_3', refNow);
  assert.strictEqual(res.task.status, 'done');
  assert.ok(res.nextRecurring);
  assert.strictEqual(res.nextRecurring.date, '2026-08-31');
  assert.strictEqual(res.nextRecurring.status, 'active');
  assert.ok(res.nextRecurring.subtasks.every((s) => !s.done));
  assert.strictEqual(st.tasks.length, before + 1);
});

test('Store: JSON/CSV/ICS export & deduplicated import', () => {
  const st = Store.createDefaultState(refNow);
  const jsonStr = Store.exportToJSON(st);
  const csvStr = Store.exportToCSV(st);
  const icsStr = Store.exportToICS(st);
  assert.ok(csvStr.includes('整理周末采购清单'));
  assert.ok(icsStr.includes('BEGIN:VCALENDAR') && icsStr.includes('整理周末采购清单'));

  // Importing the same payload twice deduplicates cleanly
  const r1 = Store.importFromJSON(st, JSON.parse(jsonStr));
  assert.strictEqual(r1.added, 0);
  assert.strictEqual(r1.skipped, st.tasks.length);

  // Importing generic wrapped JSON shape works too
  const r2 = Store.importFromJSON(st, {
    data: { tasks: [{ id: 's99', title: '外部导入新任务', date: '2026-08-26', listId: 'work', status: 'active' }] },
  });
  assert.strictEqual(r2.added, 1);
});

test('Importers: TickTick official CSV with preamble, checklist subtasks, priority, and RRULE', () => {
  const ticktickCsv = [
    '"Date: 2026-08-24"',
    '"Version: 6.2"',
    'Folder Name,List Name,Title,Kind,Tags,Content,Is Check list,Start Date,Due Date,Reminder,Repeat,Priority,Status,Created Time,Completed Time',
    ',日常事务,"保养：宠粉日（紫桶, 工时）",CHECKLIST,"汽车,重要","▫预约4S店\n▪核对券码",Y,2026-08-25T10:00:00+0800,2026-08-25T10:00:00+0800,TRIGGER:PT0S,RRULE:FREQ=MONTHLY;INTERVAL=6,5,0,2026-08-24,',
    ',日常事务,无人机充电,TEXT,,注意温度,N,,2026-08-26T20:00:00+0800,,RRULE:FREQ=WEEKLY,3,0,2026-08-24,',
  ].join('\n');

  const drafts = Importers.previewFromCSV(ticktickCsv);
  assert.strictEqual(drafts.length, 2);
  assert.strictEqual(drafts[0].listName, '日常事务');
  assert.strictEqual(drafts[0].priority, 3); // TickTick 5 -> High 3
  assert.strictEqual(drafts[0].repeat, 'custom:6:months');
  assert.strictEqual(drafts[0].subtasks.length, 2);
  assert.strictEqual(drafts[0].subtasks[1].done, true);
  assert.strictEqual(drafts[1].priority, 2); // TickTick 3 -> Medium 2
  assert.strictEqual(drafts[1].repeat, 'weekly');

  const st = Store.createDefaultState(refNow);
  const res = Importers.commitImportedDrafts(st, drafts);
  assert.strictEqual(res.added, 2);
  assert.ok(st.lists.some((l) => l.name === '日常事务'));
  assert.ok(st.tags.some((t) => t.name === '汽车'));
  // Re-importing same CSV skips duplicates
  const resDup = Importers.commitImportedDrafts(st, drafts);
  assert.strictEqual(resDup.added, 0);
  assert.strictEqual(resDup.skipped, 2);
});

test('Importers: ICS calendar VEVENT + Markdown/text indented subtasks', () => {
  const ics = [
    'BEGIN:VCALENDAR',
    'BEGIN:VEVENT',
    'SUMMARY:项目里程碑评审',
    'DTSTART:20260901T143000',
    'RRULE:FREQ=WEEKLY',
    'CATEGORIES:工作项目',
    'DESCRIPTION:准备PPT\\n核对里程碑',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n');
  const icsDrafts = Importers.previewFromICS(ics);
  assert.strictEqual(icsDrafts.length, 1);
  assert.strictEqual(icsDrafts[0].date, '2026-09-01');
  assert.strictEqual(icsDrafts[0].time, '14:30');
  assert.strictEqual(icsDrafts[0].repeat, 'weekly');

  const mdText = [
    '- [ ] 明天 09:30 停车缴费 #重要 !高 ~生活项目 每月',
    '  - 核对车牌号',
    '  - [x] 准备发票抬头',
    '- [x] 已完成旧事项',
  ].join('\n');
  const mdDrafts = Importers.previewFromPlainText(mdText, { lists: sampleLists, now: refNow });
  assert.strictEqual(mdDrafts.length, 2);
  assert.strictEqual(mdDrafts[0].title, '停车缴费');
  assert.strictEqual(mdDrafts[0].date, '2026-08-25');
  assert.strictEqual(mdDrafts[0].time, '09:30');
  assert.strictEqual(mdDrafts[0].repeat, 'monthly');
  assert.strictEqual(mdDrafts[0].subtasks.length, 2);
  assert.strictEqual(mdDrafts[0].subtasks[1].done, true);
  assert.strictEqual(mdDrafts[1].status, 'done');
});

test('Notifier: due reminder evaluation (offset, snooze, dedup)', () => {
  const st = {
    tasks: [
      { id: 'r1', title: '准时任务', status: 'active', date: '2026-08-24', time: '10:00', remind: true, remindOffset: 0, remindedAt: '' },
      { id: 'r2', title: '提前15分任务', status: 'active', date: '2026-08-24', time: '10:15', remind: true, remindOffset: 15, remindedAt: '' },
      { id: 'r3', title: '已提醒不重复', status: 'active', date: '2026-08-24', time: '10:00', remind: true, remindOffset: 0, remindedAt: '2026-08-24 10:00@0' },
      { id: 'r4', title: '延后到期任务', status: 'active', date: '2026-08-24', time: '09:00', remind: true, remindOffset: 0, snoozeUntil: new Date(2026, 7, 24, 9, 58, 0).getTime(), remindedAt: '' },
      { id: 'r5', title: '尚未到点', status: 'active', date: '2026-08-24', time: '11:00', remind: true, remindOffset: 0, remindedAt: '' },
    ],
  };
  const nowMs = new Date(2026, 7, 24, 10, 0, 5).getTime();
  const due = Notifier.findDueReminders(st, nowMs);
  assert.deepStrictEqual(due.map((x) => x.task.id), ['r1', 'r2', 'r4']);
});

test('Notifier: free WeChat push payload builders (PushPlus/WxPusher/WeCom/ServerChan/Custom)', () => {
  const task = { id: 't1', title: '博士预答辩', date: '2026-12-23', time: '14:00', priority: 3, remindOffset: 0, notes: '带激光笔', subtasks: [] };
  const pp = Notifier.buildWeChatRequest('pushplus', 'demo_token', task, '工作项目');
  assert.strictEqual(pp.url, 'https://www.pushplus.plus/send');
  assert.strictEqual(JSON.parse(pp.body).token, 'demo_token');

  const wxp = Notifier.buildWeChatRequest('wxpusher', 'SPT_12345', task, '工作项目');
  assert.strictEqual(wxp.url, 'https://wxpusher.zjiecode.com/api/send/message/simple-push');
  assert.strictEqual(JSON.parse(wxp.body).spt, 'SPT_12345');

  const wc = Notifier.buildWeChatRequest('wecom', 'abc-key', task, '工作项目');
  assert.strictEqual(wc.url, 'https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=abc-key');
  assert.strictEqual(JSON.parse(wc.body).msgtype, 'markdown');

  const sc = Notifier.buildWeChatRequest('serverchan', 'SCT999', task, '工作项目');
  assert.strictEqual(sc.url, 'https://sctapi.ftqq.com/SCT999.send');

  const cu = Notifier.buildWeChatRequest('custom', 'https://example.com/hook', task, '工作项目');
  assert.strictEqual(cu.url, 'https://example.com/hook');
});

console.log(`All ${passed} tests passed!`);
