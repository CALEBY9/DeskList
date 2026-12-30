(function (root, factory) {
  let Dates = root.DeskListDates;
  if (!Dates && typeof require === 'function') {
    Dates = require('./dates');
  }
  const api = factory(Dates);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.DeskListStore = api;
})(typeof globalThis !== 'undefined' ? globalThis : window, function (Dates) {
  'use strict';

  const SCHEMA_VERSION = 2;
  const LS_KEY = 'desklist-state-v2';

  const LIST_PALETTE = [
    '#F59E0B', '#EF4444', '#3B82F6', '#EAB308', '#22C55E',
    '#8B5CF6', '#EC4899', '#14B8A6', '#6366F1', '#64748B',
  ];

  const PRIORITY_META = {
    0: { label: '无优先级', short: '', color: '#9CA3AF' },
    1: { label: '低优先级', short: '低', color: '#3B82F6' },
    2: { label: '中优先级', short: '中', color: '#F59E0B' },
    3: { label: '高优先级', short: '高', color: '#EF4444' },
  };

  function uid(prefix) {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function defaultSettings() {
    return {
      theme: 'light',
      userBadge: '演',
      groupBy: 'list',
      sortBy: 'smart',
      showCompletedInLists: true,
      sidebarCollapsed: false,
      detailCollapsed: false,
      widgetOpacity: 88,
      widgetBlur: 20,
      widgetDark: false,
      widgetView: 'list',
      autoLaunch: false,
      autoLaunchWidgetOnly: false,
      reminderPopup: true,
      reminderSound: 'once',
      wechatChannel: 'none',
      wechatSecret: '',
      updatedAt: 0,
    };
  }

  function createDefaultState(now) {
    const ref = now ? new Date(now) : new Date();
    const t0 = Dates.fmtDate(ref);
    const tPrev = Dates.addDaysStr(t0, -1);
    const tNext = Dates.addDaysStr(t0, 1);
    const tNext2 = Dates.addDaysStr(t0, 2);
    const baseMs = ref.getTime();
    const prevMs = baseMs - 86400000;

    return {
      schemaVersion: SCHEMA_VERSION,
      lists: [
        { id: 'work', name: '工作项目', color: '#F59E0B', order: 0, updatedAt: baseMs },
        { id: 'life', name: '生活项目', color: '#EF4444', order: 1, updatedAt: baseMs },
        { id: 'ref', name: '参考资料', color: '#3B82F6', order: 2, updatedAt: baseMs },
        { id: 'social', name: '社交关系', color: '#EAB308', order: 3, updatedAt: baseMs },
        { id: 'habit', name: '习惯日程', color: '#22C55E', order: 4, updatedAt: baseMs },
      ],
      tags: [
        { id: 'urgent', name: '紧急', color: '#EF4444' },
        { id: 'idea', name: '灵感', color: '#8B5CF6' },
      ],
      tasks: [
        {
          id: 't_work_1',
          title: '整理季度工作目标与重点里程碑',
          notes: '结合团队周会反馈梳理 Q1 核心交付清单与风险项。',
          date: t0,
          time: '10:00',
          remind: false,
          remindedAt: '',
          repeat: '',
          listId: 'work',
          tags: ['idea'],
          priority: 2,
          pinned: false,
          status: 'done',
          subtasks: [],
          createdAt: prevMs - 3600000,
          completedAt: prevMs,
          updatedAt: prevMs,
          order: 0,
        },
        {
          id: 't_work_2',
          title: '同步项目进展与评审文档',
          notes: '',
          date: tPrev,
          time: '',
          remind: false,
          remindedAt: '',
          repeat: '',
          listId: 'work',
          tags: [],
          priority: 1,
          pinned: false,
          status: 'done',
          subtasks: [],
          createdAt: prevMs - 7200000,
          completedAt: prevMs,
          updatedAt: prevMs,
          order: 1,
        },
        {
          id: 't_work_3',
          title: '周会同步项目进展',
          notes: '重点同步测试环境进度与本周发布窗口。',
          date: t0,
          time: '15:00',
          remind: false,
          remindedAt: '',
          repeat: 'weekly',
          listId: 'work',
          tags: ['urgent'],
          priority: 3,
          pinned: false,
          status: 'active',
          subtasks: [
            { id: 'st_w1', title: '汇总各模块完成率', done: true },
            { id: 'st_w2', title: '确认下周排期依赖', done: false },
          ],
          createdAt: baseMs - 5000000,
          completedAt: null,
          updatedAt: baseMs,
          order: 2,
        },
        {
          id: 't_life_1',
          title: '整理周末采购清单',
          notes: '',
          date: tPrev,
          time: '',
          remind: false,
          remindedAt: '',
          repeat: '',
          listId: 'life',
          tags: [],
          priority: 0,
          pinned: false,
          status: 'active',
          subtasks: [
            { id: 'st_1', title: '蔬菜水果', done: true },
            { id: 'st_2', title: '洗护用品', done: false },
            { id: 'st_3', title: '零食饮料', done: false },
          ],
          createdAt: prevMs,
          completedAt: null,
          updatedAt: baseMs,
          order: 3,
        },
        {
          id: 't_ref_1',
          title: '阅读《深入理解计算机系统》第3章',
          notes: '重点记录 x86-64 栈帧布局与过程调用约定笔记。',
          date: t0,
          time: '',
          remind: false,
          remindedAt: '',
          repeat: '',
          listId: 'ref',
          tags: ['idea'],
          priority: 1,
          pinned: false,
          status: 'active',
          subtasks: [],
          createdAt: baseMs - 3000000,
          completedAt: null,
          updatedAt: baseMs,
          order: 4,
        },
        {
          id: 't_social_1',
          title: '给张伟回复邮件',
          notes: '',
          date: tPrev,
          time: '',
          remind: false,
          remindedAt: '',
          repeat: '',
          listId: 'social',
          tags: ['urgent'],
          priority: 2,
          pinned: false,
          status: 'active',
          subtasks: [],
          createdAt: prevMs,
          completedAt: null,
          updatedAt: baseMs,
          order: 5,
        },
        {
          id: 't_habit_1',
          title: '每日运动打卡',
          notes: '慢跑 5 公里或力量训练 30 分钟。',
          date: t0,
          time: '20:30',
          remind: false,
          remindedAt: '',
          repeat: 'daily',
          listId: 'habit',
          tags: [],
          priority: 0,
          pinned: false,
          status: 'active',
          subtasks: [],
          createdAt: prevMs,
          completedAt: null,
          updatedAt: baseMs,
          order: 6,
        },
        {
          id: 't_next_1',
          title: '预约年度体检并整理报告',
          notes: '',
          date: tNext,
          time: '09:30',
          remind: false,
          remindedAt: '',
          repeat: '',
          listId: 'life',
          tags: [],
          priority: 1,
          pinned: false,
          status: 'active',
          subtasks: [],
          createdAt: baseMs,
          completedAt: null,
          updatedAt: baseMs,
          order: 7,
        },
        {
          id: 't_next_2',
          title: '梳理读书笔记模板',
          notes: '',
          date: tNext2,
          time: '',
          remind: false,
          remindedAt: '',
          repeat: '',
          listId: 'ref',
          tags: ['idea'],
          priority: 0,
          pinned: false,
          status: 'active',
          subtasks: [],
          createdAt: baseMs,
          completedAt: null,
          updatedAt: baseMs,
          order: 8,
        },
      ],
      habits: [
        { id: 'h_run', name: '每日运动 30 分钟', color: '#22C55E', targetPerWeek: 5, checkins: [Dates.addDaysStr(t0, -2), tPrev] },
        { id: 'h_read', name: '深度阅读 25 分钟', color: '#3B82F6', targetPerWeek: 7, checkins: [Dates.addDaysStr(t0, -3), Dates.addDaysStr(t0, -2), tPrev, t0] },
        { id: 'h_water', name: '早起喝一杯温水', color: '#F59E0B', targetPerWeek: 7, checkins: [tPrev, t0] },
      ],
      pomodoro: {
        focusMinutes: 25,
        shortBreak: 5,
        longBreak: 15,
        sessions: [],
      },
      settings: defaultSettings(),
    };
  }

  function normalizeTask(raw, fallbackListId) {
    if (!raw || typeof raw !== 'object') return null;
    const title = String(raw.title || '').trim().slice(0, 200);
    if (!title) return null;
    const now = Date.now();
    const status = ['active', 'done', 'abandoned', 'trash'].includes(raw.status)
      ? raw.status
      : raw.done ? 'done' : 'active';
    const date = typeof raw.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : '';
    const time = typeof raw.time === 'string' && /^\d{2}:\d{2}$/.test(raw.time) ? raw.time : '';
    const endDate = typeof raw.endDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.endDate) ? raw.endDate : '';
    const endTime = typeof raw.endTime === 'string' && /^\d{2}:\d{2}$/.test(raw.endTime) ? raw.endTime : '';
    const remindOffset = raw.remindOffset === null || raw.remindOffset === undefined || raw.remindOffset === ''
      ? (raw.remind ? 0 : null)
      : Number(raw.remindOffset);
    const validRepeat = ['daily', 'weekdays', 'weekly', 'monthly', 'yearly'].includes(raw.repeat)
      || (typeof raw.repeat === 'string' && /^custom:\d+:(days|weeks|months|years)$/.test(raw.repeat))
      ? raw.repeat
      : '';
    const priority = [0, 1, 2, 3].includes(Number(raw.priority)) ? Number(raw.priority) : 0;
    const subtasks = Array.isArray(raw.subtasks)
      ? raw.subtasks
          .filter((s) => s && String(s.title || '').trim())
          .map((s) => ({
            id: String(s.id || uid('st')),
            title: String(s.title).trim().slice(0, 160),
            done: !!s.done,
          }))
      : [];
    const listId = String(raw.listId || raw.cat || fallbackListId || 'inbox');
    return {
      id: String(raw.id || uid('t')),
      title,
      notes: typeof raw.notes === 'string' ? raw.notes : '',
      date,
      time,
      endDate,
      endTime,
      remind: remindOffset !== null,
      remindOffset,
      remindedAt: typeof raw.remindedAt === 'string' ? raw.remindedAt : '',
      snoozeUntil: Number.isFinite(Number(raw.snoozeUntil)) && Number(raw.snoozeUntil) > 0 ? Number(raw.snoozeUntil) : null,
      repeat: validRepeat,
      listId,
      tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
      priority,
      pinned: !!raw.pinned,
      status,
      subtasks,
      createdAt: Number(raw.createdAt) || now,
      completedAt: status === 'done' ? (Number(raw.completedAt) || Number(raw.updatedAt) || now) : null,
      updatedAt: Number(raw.updatedAt) || now,
      order: Number.isFinite(Number(raw.order)) ? Number(raw.order) : 0,
    };
  }

  function normalizeState(raw) {
    if (!raw || typeof raw !== 'object') return createDefaultState();

    const base = createDefaultState();
    const lists = Array.isArray(raw.lists)
      ? raw.lists
          .filter((l) => l && String(l.name || '').trim())
          .map((l, idx) => ({
            id: String(l.id || uid('list')),
            name: String(l.name).trim().slice(0, 30),
            color: String(l.color || LIST_PALETTE[idx % LIST_PALETTE.length]),
            order: Number.isFinite(Number(l.order)) ? Number(l.order) : idx,
            updatedAt: Number(l.updatedAt) || Date.now(),
          }))
      : base.lists;

    const tags = Array.isArray(raw.tags)
      ? raw.tags
          .filter((t) => t && String(t.name || '').trim())
          .map((t, idx) => ({
            id: String(t.id || uid('tag')),
            name: String(t.name).trim().slice(0, 24),
            color: String(t.color || LIST_PALETTE[idx % LIST_PALETTE.length]),
          }))
      : base.tags;

    const tasks = Array.isArray(raw.tasks)
      ? raw.tasks.map((t) => normalizeTask(t, 'inbox')).filter(Boolean)
      : base.tasks;

    const habits = Array.isArray(raw.habits)
      ? raw.habits.filter((h) => h && h.name).map((h) => ({
          id: String(h.id || uid('h')),
          name: String(h.name).trim().slice(0, 40),
          color: String(h.color || '#22C55E'),
          targetPerWeek: Math.min(7, Math.max(1, Number(h.targetPerWeek) || 7)),
          checkins: Array.isArray(h.checkins) ? Array.from(new Set(h.checkins.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)))) : [],
        }))
      : base.habits;

    const pomodoro = Object.assign(
      { focusMinutes: 25, shortBreak: 5, longBreak: 15, sessions: [] },
      raw.pomodoro && typeof raw.pomodoro === 'object' ? raw.pomodoro : {}
    );
    if (!Array.isArray(pomodoro.sessions)) pomodoro.sessions = [];

    return {
      schemaVersion: SCHEMA_VERSION,
      lists,
      tags,
      tasks,
      habits,
      pomodoro,
      settings: Object.assign(defaultSettings(), raw.settings && typeof raw.settings === 'object' ? raw.settings : {}),
    };
  }

  function isSameOrBeforeToday(dateStr, today) {
    return !!dateStr && dateStr <= today;
  }

  function filterTasksForView(state, viewKey, refToday) {
    const today = refToday || Dates.todayStr();
    const tomorrow = Dates.addDaysStr(today, 1);
    const plus6 = Dates.addDaysStr(today, 6);
    const showDone = !!(state.settings && state.settings.showCompletedInLists);

    const active = state.tasks.filter((t) => t.status === 'active');
    const done = state.tasks.filter((t) => t.status === 'done');

    const includeCompleted = (pred) => {
      const a = active.filter(pred);
      if (!showDone) return a;
      const d = done.filter(pred);
      return a.concat(d);
    };

    if (viewKey === 'inbox') {
      return includeCompleted((t) => !t.listId || t.listId === 'inbox');
    }
    if (viewKey === 'today') {
      return includeCompleted((t) => {
        if (t.status === 'active') return isSameOrBeforeToday(t.date, today);
        const compDay = t.completedAt ? Dates.fmtDate(new Date(t.completedAt)) : '';
        return compDay === today;
      });
    }
    if (viewKey === 'tomorrow') {
      return includeCompleted((t) => t.date === tomorrow);
    }
    if (viewKey === 'next7') {
      return includeCompleted((t) => {
        if (t.status === 'active') return !!t.date && t.date <= plus6;
        const compDay = t.completedAt ? Dates.fmtDate(new Date(t.completedAt)) : '';
        return compDay === today || (!!t.date && t.date >= today && t.date <= plus6);
      });
    }
    if (viewKey === 'all') {
      return includeCompleted(() => true);
    }
    if (viewKey === 'completed') {
      return done.slice().sort((a, b) => (b.completedAt || b.updatedAt) - (a.completedAt || a.updatedAt));
    }
    if (viewKey === 'abandoned') {
      return state.tasks.filter((t) => t.status === 'abandoned');
    }
    if (viewKey === 'trash') {
      return state.tasks.filter((t) => t.status === 'trash');
    }
    if (viewKey.startsWith('list:')) {
      const id = viewKey.slice(5);
      return includeCompleted((t) => t.listId === id);
    }
    if (viewKey.startsWith('tag:')) {
      const id = viewKey.slice(4);
      return includeCompleted((t) => Array.isArray(t.tags) && t.tags.includes(id));
    }
    if (viewKey.startsWith('search:')) {
      const q = viewKey.slice(7).trim().toLowerCase();
      if (!q) return state.tasks.filter((t) => t.status !== 'trash');
      return state.tasks.filter((t) => {
        if (t.status === 'trash') return false;
        if (t.title.toLowerCase().includes(q)) return true;
        if ((t.notes || '').toLowerCase().includes(q)) return true;
        if ((t.subtasks || []).some((s) => s.title.toLowerCase().includes(q))) return true;
        return false;
      });
    }
    return active;
  }

  function computeCounts(state, refToday) {
    const today = refToday || Dates.todayStr();
    const tomorrow = Dates.addDaysStr(today, 1);
    const plus6 = Dates.addDaysStr(today, 6);
    const active = state.tasks.filter((t) => t.status === 'active');

    const lists = {};
    for (const l of state.lists) lists[l.id] = 0;
    const tags = {};
    for (const tg of state.tags) tags[tg.id] = 0;

    let inbox = 0, todayCount = 0, tomorrowCount = 0, next7Count = 0;
    for (const t of active) {
      if (!t.listId || t.listId === 'inbox') inbox++;
      else if (lists[t.listId] !== undefined) lists[t.listId]++;
      if (t.date && t.date <= today) todayCount++;
      if (t.date === tomorrow) tomorrowCount++;
      if (t.date && t.date <= plus6) next7Count++;
      if (Array.isArray(t.tags)) {
        for (const tid of t.tags) {
          if (tags[tid] !== undefined) tags[tid]++;
        }
      }
    }

    return {
      inbox,
      today: todayCount,
      tomorrow: tomorrowCount,
      next7: next7Count,
      all: active.length,
      completed: state.tasks.filter((t) => t.status === 'done').length,
      abandoned: state.tasks.filter((t) => t.status === 'abandoned').length,
      trash: state.tasks.filter((t) => t.status === 'trash').length,
      lists,
      tags,
    };
  }

  function ensureTagByName(state, tagName) {
    const name = String(tagName || '').trim().slice(0, 24);
    if (!name) return null;
    const existing = state.tags.find((t) => t.name === name);
    if (existing) return existing;
    const color = LIST_PALETTE[state.tags.length % LIST_PALETTE.length];
    const created = { id: uid('tag'), name, color };
    state.tags.push(created);
    return created;
  }

  function ensureListByName(state, listName) {
    const name = String(listName || '').trim().slice(0, 30);
    if (!name) return null;
    const existing = state.lists.find((l) => l.name === name);
    if (existing) return existing;
    const color = LIST_PALETTE[state.lists.length % LIST_PALETTE.length];
    const created = { id: uid('list'), name, color, order: state.lists.length, updatedAt: Date.now() };
    state.lists.push(created);
    return created;
  }

  function toggleTaskComplete(state, taskId, now) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return { task: null, nextRecurring: null };
    const ts = now ? new Date(now).getTime() : Date.now();
    const today = Dates.fmtDate(new Date(ts));
    let nextRecurring = null;

    if (task.status === 'done') {
      task.status = 'active';
      task.completedAt = null;
      task.updatedAt = ts;
    } else {
      task.status = 'done';
      task.completedAt = ts;
      task.updatedAt = ts;

      if (task.repeat) {
        const nextDate = Dates.nextRecurrenceDate(task.date || today, task.repeat, today);
        if (nextDate) {
          nextRecurring = Object.assign({}, task, {
            id: uid('t'),
            date: nextDate,
            status: 'active',
            completedAt: null,
            remindedAt: '',
            subtasks: (task.subtasks || []).map((s) => ({ id: uid('st'), title: s.title, done: false })),
            createdAt: ts,
            updatedAt: ts,
          });
          state.tasks.push(nextRecurring);
        }
      }
    }
    return { task, nextRecurring };
  }

  function exportToJSON(state) {
    return JSON.stringify(
      {
        schemaVersion: SCHEMA_VERSION,
        exportedAt: new Date().toISOString(),
        lists: state.lists,
        tags: state.tags,
        tasks: state.tasks,
        habits: state.habits,
        pomodoro: state.pomodoro,
        settings: state.settings,
      },
      null,
      2
    );
  }

  function importFromJSON(state, raw) {
    const src = raw && !Array.isArray(raw) && raw.data && typeof raw.data === 'object' ? raw.data : raw;
    const incomingTasks = Array.isArray(src)
      ? src
      : src && Array.isArray(src.tasks)
      ? src.tasks
      : src && Array.isArray(src.todos)
      ? src.todos
      : null;

    if (!incomingTasks) {
      throw new Error('JSON 文件中未找到 tasks 或 todos 数组');
    }

    const incomingLists = Array.isArray(src && src.lists)
      ? src.lists
      : Array.isArray(src && src.categories)
      ? src.categories
      : Array.isArray(src && src.cats)
      ? src.cats
      : [];

    for (const l of incomingLists) {
      if (!l || !l.id || !l.name) continue;
      if (!state.lists.some((x) => x.id === String(l.id))) {
        state.lists.push({
          id: String(l.id),
          name: String(l.name).slice(0, 30),
          color: String(l.color || LIST_PALETTE[state.lists.length % LIST_PALETTE.length]),
          order: state.lists.length,
          updatedAt: Date.now(),
        });
      }
    }

    if (Array.isArray(src && src.tags)) {
      for (const tg of src.tags) {
        if (!tg || !tg.id || !tg.name) continue;
        if (!state.tags.some((x) => x.id === String(tg.id))) {
          state.tags.push({
            id: String(tg.id),
            name: String(tg.name).slice(0, 24),
            color: String(tg.color || '#8B5CF6'),
          });
        }
      }
    }

    let added = 0;
    let skipped = 0;
    for (const rawTask of incomingTasks) {
      const nt = normalizeTask(rawTask, 'inbox');
      if (!nt) {
        skipped++;
        continue;
      }
      if (state.tasks.some((x) => x.title === nt.title && x.date === nt.date && x.status !== 'trash')) {
        skipped++;
        continue;
      }
      if (state.tasks.some((x) => x.id === nt.id)) {
        nt.id = uid('t');
      }
      if (nt.listId !== 'inbox' && !state.lists.some((l) => l.id === nt.listId)) {
        nt.listId = 'inbox';
      }
      state.tasks.push(nt);
      added++;
    }
    return { added, skipped };
  }

  function exportToCSV(state) {
    const listMap = new Map(state.lists.map((l) => [l.id, l.name]));
    const tagMap = new Map(state.tags.map((t) => [t.id, t.name]));
    const statusMap = { active: '未完成', done: '已完成', abandoned: '已放弃', trash: '垃圾桶' };
    const escCsv = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;

    const rows = state.tasks
      .filter((t) => t.status !== 'trash')
      .slice()
      .sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
      .map((t) => {
        const subDone = (t.subtasks || []).filter((s) => s.done).length;
        const subTot = (t.subtasks || []).length;
        return [
          t.date || '',
          t.time || '',
          escCsv(t.title),
          escCsv(t.listId === 'inbox' ? '收集箱' : (listMap.get(t.listId) || '收集箱')),
          PRIORITY_META[t.priority]?.label || '无优先级',
          escCsv((t.tags || []).map((id) => tagMap.get(id)).filter(Boolean).join(';')),
          Dates.REPEAT_LABELS[t.repeat] || '不重复',
          statusMap[t.status] || '未完成',
          subTot ? `${subDone}/${subTot}` : '',
          escCsv((t.notes || '').replace(/\r?\n/g, ' ')),
        ].join(',');
      });

    return '\ufeff日期,时间,任务标题,清单,优先级,标签,重复,状态,子任务,备注\n' + rows.join('\n');
  }

  function exportToICS(state) {
    const listMap = new Map(state.lists.map((l) => [l.id, l.name]));
    const dS = (s) => s.replace(/-/g, '');
    const nowStamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
    let ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nPRODID:-//DeskList//CN\r\nCALSCALE:GREGORIAN\r\n';
    for (const t of state.tasks) {
      if (t.status === 'trash' || !t.date) continue;
      const listName = t.listId === 'inbox' ? '收集箱' : (listMap.get(t.listId) || '收集箱');
      const nextDay = Dates.addDaysStr(t.date, 1);
      ics += 'BEGIN:VEVENT\r\n';
      ics += `UID:${t.id}@desklist\r\n`;
      ics += `DTSTAMP:${nowStamp}\r\n`;
      if (t.time) {
        const hhmm = t.time.replace(':', '') + '00';
        ics += `DTSTART:${dS(t.date)}T${hhmm}\r\n`;
      } else {
        ics += `DTSTART;VALUE=DATE:${dS(t.date)}\r\n`;
        ics += `DTEND;VALUE=DATE:${dS(nextDay)}\r\n`;
      }
      ics += `SUMMARY:[${listName}]${t.status === 'done' ? ' [已完成]' : ''} ${t.title.replace(/\r?\n/g, ' ')}\r\n`;
      if (t.notes) {
        ics += `DESCRIPTION:${t.notes.replace(/\r?\n/g, '\\n')}\r\n`;
      }
      ics += `CATEGORIES:${listName}\r\n`;
      ics += 'END:VEVENT\r\n';
    }
    return ics + 'END:VCALENDAR\r\n';
  }

  return {
    SCHEMA_VERSION,
    LS_KEY,
    LIST_PALETTE,
    PRIORITY_META,
    uid,
    defaultSettings,
    createDefaultState,
    normalizeTask,
    normalizeState,
    filterTasksForView,
    computeCounts,
    ensureTagByName,
    ensureListByName,
    toggleTaskComplete,
    exportToJSON,
    importFromJSON,
    exportToCSV,
    exportToICS,
  };
});
