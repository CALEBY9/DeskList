(function () {
  'use strict';

  const Dates = window.DeskListDates;
  const Parser = window.DeskListParser;
  const Store = window.DeskListStore;
  const Importers = window.DeskListImporters;
  const Icons = window.DeskListIcons;
  const Pickers = window.DeskListPickers;
  const API = window.desklistAPI || null;

  const params = new URLSearchParams(location.search);
  const isWidgetMode = params.has('widget') || params.get('mode') === 'widget';
  if (isWidgetMode) {
    document.body.classList.add('widget-mode');
    if (params.has('preview')) {
      document.body.classList.add('widget-preview-bg');
    }
  }

  let state = Store.createDefaultState();
  const ui = {
    mainTab: 'tasks',           // 'tasks' | 'calendar' | 'quadrant' | 'pomodoro' | 'habits' | 'search'
    sidebarView: 'today',       // 'inbox' | 'today' | 'tomorrow' | 'next7' | 'all' | 'list:<id>' | 'tag:<id>' | 'completed' | 'abandoned' | 'trash'
    selectedTaskId: null,
    collapsedGroups: new Set(),
    searchQuery: '',
    calMode: 'month',           // 'month' | 'week' | 'day'
    calCursor: new Date(),
    calSelectedDate: Dates.todayStr(),
    widgetCalCursor: new Date(),
    widgetSelectedDate: Dates.todayStr(),
    widgetState: {
      visible: false,
      clickThrough: false,
      desktopLayer: true,
      win32Mode: 'browser',
    },
    pomo: {
      mode: 'focus',            // 'focus' | 'short' | 'long'
      totalSec: 25 * 60,
      remainSec: 25 * 60,
      running: false,
      timerId: null,
      taskId: '',
      whiteNoise: false,
    },
    quickAddValue: '',
    quickDraft: {
      date: '',
      endDate: '',
      time: '',
      endTime: '',
      remind: false,
      remindOffset: null,
      repeat: '',
      priority: 0,
      listId: '',
      tagIds: [],
      notes: '',
    },
    dragTaskId: null,
    clearArmedAt: 0,
  };

  function resetQuickDraft() {
    ui.quickDraft = {
      date: '',
      endDate: '',
      time: '',
      endTime: '',
      remind: false,
      remindOffset: null,
      repeat: '',
      priority: 0,
      listId: '',
      tagIds: [],
      notes: '',
    };
  }

  function hasQuickDraftMeta() {
    const d = ui.quickDraft;
    return !!(d.date || d.time || d.endDate || d.repeat || d.remindOffset !== null || d.priority || d.listId || (d.tagIds && d.tagIds.length) || d.notes);
  }

  let saveDebounce = null;
  let toastTimer = null;
  let activePopoverClose = null;

  /* ======================== HELPERS ======================== */

  function esc(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2100);
  }

  function getList(id) {
    if (!id || id === 'inbox') return { id: 'inbox', name: '收集箱', color: '#4772FA' };
    return state.lists.find((l) => l.id === id) || { id: 'inbox', name: '收集箱', color: '#4772FA' };
  }

  function getTag(id) {
    return state.tags.find((t) => t.id === id) || null;
  }

  function applyTheme() {
    const theme = state.settings.theme === 'dark' ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', theme);
  }

  /* ======================== PERSISTENCE & SYNC ======================== */

  function persistLocalOnly() {
    try {
      localStorage.setItem(Store.LS_KEY, JSON.stringify(state));
    } catch (_) {
      // ignore storage quota failures
    }
  }

  function saveState(opts) {
    const immediate = opts && opts.immediate;
    state.settings.updatedAt = Date.now();
    persistLocalOnly();
    const pushToHost = () => {
      if (API && API.saveData) {
        API.saveData(state).catch(() => {});
      }
    };
    if (immediate) {
      clearTimeout(saveDebounce);
      pushToHost();
    } else {
      clearTimeout(saveDebounce);
      saveDebounce = setTimeout(pushToHost, 180);
    }
  }

  async function bootstrap() {
    let loaded = null;
    if (API && API.loadData) {
      try {
        loaded = await API.loadData();
      } catch (_) {
        loaded = null;
      }
    }
    if (!loaded) {
      try {
        const raw = localStorage.getItem(Store.LS_KEY);
        if (raw) loaded = JSON.parse(raw);
      } catch (_) {
        loaded = null;
      }
    }

    state = loaded ? Store.normalizeState(loaded) : Store.createDefaultState();
    // Optional URL view overrides (CSP-safe preview & deep links)
    const initTab = params.get('tab');
    if (['tasks', 'calendar', 'quadrant', 'pomodoro', 'habits', 'search'].includes(initTab)) {
      ui.mainTab = initTab;
    }
    const initTheme = params.get('theme');
    if (initTheme === 'dark' || initTheme === 'light') {
      state.settings.theme = initTheme;
    }
    persistLocalOnly();

    // Auto-select a crisp initial task in today view (matches screenshot selection)
    const todayTasks = Store.filterTasksForView(state, 'today');
    const pref = todayTasks.find((t) => t.id === 't_life_1') || todayTasks.find((t) => t.status === 'active') || todayTasks[0];
    if (pref) ui.selectedTaskId = pref.id;

    if (API) {
      if (API.getWidgetState) {
        try {
          ui.widgetState = Object.assign(ui.widgetState, await API.getWidgetState());
        } catch (_) {}
      }
      if (API.onDataChanged) {
        API.onDataChanged((incoming) => {
          if (!incoming) return;
          state = Store.normalizeState(incoming);
          persistLocalOnly();
          applyTheme();
          render();
        });
      }
      if (API.onWidgetState) {
        API.onWidgetState((ws) => {
          ui.widgetState = Object.assign(ui.widgetState, ws || {});
          render();
        });
      }
      if (API.getAutoLaunch) {
        API.getAutoLaunch().then((al) => {
          if (!al) return;
          state.settings.autoLaunch = !!al.openAtLogin;
          state.settings.autoLaunchWidgetOnly = !!al.widgetOnly;
        }).catch(() => {});
      }
      if (API.onAutoLaunchChanged) {
        API.onAutoLaunchChanged((al) => {
          if (!al) return;
          state.settings.autoLaunch = !!al.openAtLogin;
          state.settings.autoLaunchWidgetOnly = !!al.widgetOnly;
          persistLocalOnly();
        });
      }
      if (API.onShortcutAction) {
        API.onShortcutAction((action) => {
          if (action === 'quick-add') {
            ui.mainTab = 'tasks';
            render();
            setTimeout(() => {
              const inp = document.getElementById('quick-add-input');
              if (inp) inp.focus();
            }, 60);
          }
        });
      }
    }

    applyTheme();
    render();
    bindGlobalShortcuts();
    if (!isWidgetMode) {
      // In Electron desktop mode, main.js runs the authoritative persistent reminder daemon even when closed to tray.
      if (!API) startReminderTicker();
      if (params.has('openPicker')) {
        setTimeout(() => {
          const btn = document.getElementById('quick-add-date-btn');
          if (btn) btn.click();
        }, 120);
      } else if (params.has('openImport')) {
        setTimeout(() => openImportWizard(), 120);
      }
    }
  }

  function startReminderTicker() {
    setInterval(() => {
      const now = new Date();
      const nowMs = now.getTime();
      let changed = false;
      for (const t of state.tasks) {
        if (t.status !== 'active' || !t.date) continue;
        const offset = t.remindOffset !== undefined && t.remindOffset !== null ? Number(t.remindOffset) : (t.remind ? 0 : null);
        if (offset === null) continue;
        const [y, m, d] = t.date.split('-').map(Number);
        const [hh, mm] = (t.time || '09:00').split(':').map(Number);
        const dueMs = new Date(y, m - 1, d, hh, mm, 0).getTime();
        const triggerMs = dueMs - offset * 60000;
        const stamp = `${t.date} ${t.time || '09:00'}@${offset}`;
        if (nowMs >= triggerMs && nowMs - triggerMs <= 5 * 60000 && t.remindedAt !== stamp) {
          t.remindedAt = stamp;
          changed = true;
          const body = `${t.time || '09:00'} · ${Dates.formatRemindLabel(offset)} · ${getList(t.listId).name}`;
          if (API && API.notify) {
            API.notify(`待办提醒：${t.title}`, body);
          } else if ('Notification' in window && Notification.permission === 'granted') {
            new Notification(`待办提醒：${t.title}`, { body });
          } else {
            toast(`提醒：${t.title} (${t.time || '09:00'})`);
          }
        }
      }
      if (changed) saveState();
    }, 20000);
  }

  /* ======================== POPOVER & MODAL ENGINE ======================== */

  function closePopover() {
    const layer = document.getElementById('popover-layer');
    if (layer) layer.innerHTML = '';
    if (activePopoverClose) {
      document.removeEventListener('mousedown', activePopoverClose);
      activePopoverClose = null;
    }
  }

  function openPopover(anchorOrRect, html, onMount) {
    closePopover();
    const layer = document.getElementById('popover-layer');
    if (!layer) return;
    const pop = document.createElement('div');
    pop.className = 'popover';
    pop.innerHTML = html;
    layer.appendChild(pop);

    const rect = anchorOrRect instanceof Element ? anchorOrRect.getBoundingClientRect() : anchorOrRect;
    const pw = pop.offsetWidth || 220;
    const ph = pop.offsetHeight || 160;
    let left = rect.left;
    let top = rect.bottom + 6;
    if (left + pw > window.innerWidth - 10) left = Math.max(10, window.innerWidth - pw - 10);
    if (top + ph > window.innerHeight - 10) top = Math.max(10, rect.top - ph - 6);
    pop.style.left = `${Math.round(left)}px`;
    pop.style.top = `${Math.round(top)}px`;

    if (onMount) onMount(pop);

    setTimeout(() => {
      activePopoverClose = (ev) => {
        if (!pop.contains(ev.target)) closePopover();
      };
      document.addEventListener('mousedown', activePopoverClose);
    }, 0);
  }

  function closeModal() {
    const layer = document.getElementById('modal-layer');
    if (!layer) return;
    layer.classList.remove('open');
    layer.setAttribute('aria-hidden', 'true');
    layer.innerHTML = '';
  }

  function openModal(title, bodyHtml, footHtml, onMount) {
    closePopover();
    const layer = document.getElementById('modal-layer');
    if (!layer) return;
    layer.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="modal-head">
          <h3>${esc(title)}</h3>
          <button class="hdr-btn" id="modal-x" aria-label="关闭弹窗">${Icons.svg('x', 16)}</button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        ${footHtml ? `<div class="modal-foot">${footHtml}</div>` : ''}
      </div>
    `;
    layer.classList.add('open');
    layer.setAttribute('aria-hidden', 'false');
    layer.onclick = (e) => { if (e.target === layer) closeModal(); };
    const xBtn = document.getElementById('modal-x');
    if (xBtn) xBtn.onclick = closeModal;
    if (onMount) onMount(layer);
  }

  /* ======================== TASK MUTATIONS ======================== */

  function createTaskFromQuickAdd(rawText, overrides) {
    const parsed = Parser.parseQuickInput(rawText, { lists: state.lists });
    const title = parsed.title || String(rawText || '').trim();
    if (!title) return null;

    const useDraft = !(overrides && overrides.ignoreDraft);
    const qd = useDraft ? ui.quickDraft : {};
    const today = Dates.todayStr();

    let listId = parsed.listId || '';
    if (!listId && parsed.listName) {
      const created = Store.ensureListByName(state, parsed.listName);
      if (created) listId = created.id;
    }
    if (!listId && qd.listId) listId = qd.listId;
    if (!listId) {
      if (overrides && overrides.listId) listId = overrides.listId;
      else if (ui.sidebarView.startsWith('list:')) listId = ui.sidebarView.slice(5);
      else listId = 'inbox';
    }

    let date = parsed.date || qd.date || '';
    if (!date) {
      if (overrides && overrides.date !== undefined) date = overrides.date;
      else if (ui.sidebarView === 'today') date = today;
      else if (ui.sidebarView === 'tomorrow') date = Dates.addDaysStr(today, 1);
      else if (ui.sidebarView === 'next7') date = today;
      else date = '';
    }

    const time = parsed.time || qd.time || '';
    const endDate = qd.endDate || '';
    const endTime = qd.endTime || '';
    const repeat = parsed.repeat || qd.repeat || '';
    const remindOffset = qd.remindOffset !== undefined && qd.remindOffset !== null
      ? qd.remindOffset
      : (time ? 0 : null);

    const tagIds = Array.isArray(qd.tagIds) ? qd.tagIds.slice() : [];
    if (ui.sidebarView.startsWith('tag:') && !tagIds.includes(ui.sidebarView.slice(4))) {
      tagIds.push(ui.sidebarView.slice(4));
    }
    for (const tn of parsed.tagNames) {
      const tg = Store.ensureTagByName(state, tn);
      if (tg && !tagIds.includes(tg.id)) tagIds.push(tg.id);
    }

    const priority = parsed.priority !== null
      ? parsed.priority
      : (qd.priority ? qd.priority : (overrides && overrides.priority != null ? overrides.priority : 0));

    const now = Date.now();
    const task = {
      id: Store.uid('t'),
      title,
      notes: qd.notes || '',
      date,
      time,
      endDate,
      endTime,
      remind: remindOffset !== null,
      remindOffset,
      remindedAt: '',
      repeat,
      listId,
      tags: tagIds,
      priority,
      pinned: false,
      status: 'active',
      subtasks: [],
      createdAt: now,
      completedAt: null,
      updatedAt: now,
      order: state.tasks.length,
    };

    state.tasks.unshift(task);
    ui.selectedTaskId = task.id;
    ui.quickAddValue = '';
    if (useDraft) resetQuickDraft();
    saveState({ immediate: true });
    render();
    toast(`已添加「${title.slice(0, 18)}」`);
    return task;
  }

  function toggleComplete(taskId) {
    const res = Store.toggleTaskComplete(state, taskId);
    if (!res.task) return;
    saveState({ immediate: true });
    render();
    if (res.nextRecurring) {
      toast(`已完成，已生成下次重复（${Dates.formatRelativeDate(res.nextRecurring.date)}）`);
    } else if (res.task.status === 'done') {
      toast('已完成任务');
    } else {
      toast('已恢复为未完成');
    }
  }

  function updateTask(taskId, patch, opts) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    Object.assign(task, patch, { updatedAt: Date.now() });
    saveState();
    if (!opts || !opts.skipRender) {
      render();
    }
  }

  function deleteTaskPermanently(taskId) {
    state.tasks = state.tasks.filter((t) => t.id !== taskId);
    if (ui.selectedTaskId === taskId) ui.selectedTaskId = null;
    saveState({ immediate: true });
    render();
    toast('已永久删除任务');
  }

  /* ======================== SORTING & GROUPING ======================== */

  function sortTasks(list) {
    const sortBy = state.settings.sortBy || 'smart';
    return list.slice().sort((a, b) => {
      // Active before done/abandoned
      if (a.status !== b.status) {
        if (a.status === 'active') return -1;
        if (b.status === 'active') return 1;
      }
      // Pinned first
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;

      if (sortBy === 'priority') {
        if (b.priority !== a.priority) return b.priority - a.priority;
      } else if (sortBy === 'title') {
        return a.title.localeCompare(b.title, 'zh-CN');
      } else if (sortBy === 'created') {
        return (b.createdAt || 0) - (a.createdAt || 0);
      } else if (sortBy === 'date') {
        const da = a.date || '9999-99-99';
        const db = b.date || '9999-99-99';
        if (da !== db) return da.localeCompare(db);
      } else {
        // smart: priority desc for active, then date asc, then order
        if (a.status === 'active' && b.priority !== a.priority) return b.priority - a.priority;
        const da = a.date || '9999-99-99';
        const db = b.date || '9999-99-99';
        if (da !== db) return da.localeCompare(db);
      }
      return (a.order || 0) - (b.order || 0);
    });
  }

  function groupByList(tasks) {
    const order = state.lists.slice().sort((a, b) => (a.order || 0) - (b.order || 0));
    const groups = [];
    const inboxTasks = tasks.filter((t) => !t.listId || t.listId === 'inbox');
    if (inboxTasks.length) {
      groups.push({ key: 'inbox', title: '收集箱', color: '#4772FA', tasks: sortTasks(inboxTasks) });
    }
    for (const l of order) {
      const items = tasks.filter((t) => t.listId === l.id);
      if (items.length) {
        groups.push({ key: l.id, title: l.name, color: l.color, tasks: sortTasks(items) });
      }
    }
    return groups;
  }

  function groupByPriority(tasks) {
    const levels = [
      { key: 'p3', title: '高优先级', color: '#EF4444', p: 3 },
      { key: 'p2', title: '中优先级', color: '#F59E0B', p: 2 },
      { key: 'p1', title: '低优先级', color: '#3B82F6', p: 1 },
      { key: 'p0', title: '无优先级', color: '#9CA3AF', p: 0 },
    ];
    return levels
      .map((lv) => ({
        key: lv.key,
        title: lv.title,
        color: lv.color,
        tasks: sortTasks(tasks.filter((t) => (t.priority || 0) === lv.p)),
      }))
      .filter((g) => g.tasks.length > 0);
  }

  function groupTasks(tasks) {
    const groupBy = state.settings.groupBy || 'list';
    const today = Dates.todayStr();

    if (ui.sidebarView === 'trash' || ui.sidebarView === 'completed' || ui.sidebarView === 'abandoned') {
      return [{ key: 'all', title: '', color: '', tasks: sortTasks(tasks), hideHeader: true }];
    }

    // Standard TickTick "Today" view: isolate Overdue at top and Completed-Today at bottom
    if (ui.sidebarView === 'today') {
      const overdue = tasks.filter((t) => t.status === 'active' && t.date && t.date < today);
      const todayActive = tasks.filter((t) => t.status === 'active' && (!t.date || t.date >= today));
      const doneToday = tasks.filter((t) => t.status === 'done');
      const groups = [];

      if (overdue.length) {
        groups.push({
          key: 'today:overdue',
          title: '已过期',
          color: '#EF4444',
          tasks: sortTasks(overdue),
          isOverdue: true,
        });
      }

      if (todayActive.length) {
        if (groupBy === 'priority') {
          groups.push(...groupByPriority(todayActive));
        } else if (groupBy === 'date' || groupBy === 'none') {
          groups.push({
            key: 'today:today',
            title: '今天',
            color: '#4772FA',
            tasks: sortTasks(todayActive),
            hideHeader: groupBy === 'none' && !overdue.length && !doneToday.length,
          });
        } else {
          groups.push(...groupByList(todayActive));
        }
      }

      if (doneToday.length) {
        groups.push({
          key: 'today:done',
          title: '已完成',
          color: '#22C55E',
          tasks: sortTasks(doneToday),
          isCompleted: true,
        });
      }
      return groups;
    }

    if (groupBy === 'none') {
      return [{ key: 'all', title: '', color: '', tasks: sortTasks(tasks), hideHeader: true }];
    }

    if (groupBy === 'priority') {
      return groupByPriority(tasks);
    }

    if (groupBy === 'date') {
      const buckets = [
        { key: 'overdue', title: '已过期', color: '#EF4444', fn: (t) => t.date && t.date < today && t.status === 'active' },
        { key: 'today', title: '今天', color: '#4772FA', fn: (t) => t.date === today || (t.date && t.date < today && t.status !== 'active') },
        { key: 'tomorrow', title: '明天', color: '#F59E0B', fn: (t) => t.date === Dates.addDaysStr(today, 1) },
        { key: 'future', title: '之后', color: '#22C55E', fn: (t) => t.date && t.date > Dates.addDaysStr(today, 1) },
        { key: 'nodate', title: '无日期', color: '#9CA3AF', fn: (t) => !t.date },
      ];
      return buckets
        .map((b) => ({
          key: b.key,
          title: b.title,
          color: b.color,
          tasks: sortTasks(tasks.filter(b.fn)),
        }))
        .filter((g) => g.tasks.length > 0);
    }

    if (ui.sidebarView.startsWith('list:')) {
      return [{ key: ui.sidebarView, title: '', color: '', tasks: sortTasks(tasks), hideHeader: true }];
    }

    return groupByList(tasks);
  }

  /* ======================== RENDER: MAIN WORKSPACE ======================== */

  function render() {
    const app = document.getElementById('app');
    if (!app) return;
    if (isWidgetMode) {
      renderWidgetMode(app);
      return;
    }

    const counts = Store.computeCounts(state);
    const activeTask = state.tasks.find((t) => t.id === ui.selectedTaskId) || null;
    const showDetail = !state.settings.detailCollapsed && (ui.mainTab === 'tasks' || ui.mainTab === 'calendar' || ui.mainTab === 'quadrant' || ui.mainTab === 'search');

    app.innerHTML = `
      ${renderRail()}
      ${ui.mainTab === 'tasks' ? renderSidebar(counts) : ''}
      <main class="main-pane" id="main-pane">
        ${renderMainContent(counts)}
      </main>
      ${showDetail ? renderDetailPane(activeTask) : ''}
    `;

    bindWorkspaceEvents();
  }

  function renderRail() {
    const tabBtn = (id, icon, label) => `
      <button class="rail-btn${ui.mainTab === id ? ' active' : ''}" data-rail-tab="${id}" title="${label}" aria-label="${label}">
        ${Icons.svg(icon, 19)}
      </button>
    `;
    const isDark = state.settings.theme === 'dark';
    return `
      <aside class="rail" aria-label="主功能导航">
        <button class="rail-avatar" id="rail-avatar" title="个人资料与设置" aria-label="个人资料与设置">
          ${esc((state.settings.userBadge || '演').slice(0, 2))}
        </button>
        <div class="rail-group">
          ${tabBtn('tasks', 'checkSquare', '任务清单')}
          ${tabBtn('calendar', 'calendar', '日历视图')}
          ${tabBtn('quadrant', 'quadrant', '四象限')}
          ${tabBtn('pomodoro', 'clock', '番茄专注')}
          ${tabBtn('habits', 'habit', '习惯打卡')}
          ${tabBtn('search', 'search', '全局搜索 (Ctrl+K)')}
        </div>
        <div class="rail-spacer"></div>
        <div class="rail-group">
          <button class="rail-btn${ui.widgetState.visible ? ' active widget-on' : ''}" id="rail-widget" title="桌面嵌入挂件 (Ctrl+Alt+D)" aria-label="切换桌面嵌入挂件">
            ${Icons.svg('monitor', 18)}
          </button>
          <button class="rail-btn" id="rail-theme" title="${isDark ? '切换浅色模式' : '切换深色模式'}" aria-label="切换主题">
            ${Icons.svg(isDark ? 'sun' : 'moon', 18)}
          </button>
          <button class="rail-btn" id="rail-settings" title="设置与导入导出" aria-label="设置">
            ${Icons.svg('settings', 18)}
          </button>
          <button class="rail-btn" id="rail-sync" title="刷新视图" aria-label="刷新视图">
            ${Icons.svg('refresh', 17)}
          </button>
        </div>
      </aside>
    `;
  }

  function renderSidebar(counts) {
    const collapsed = state.settings.sidebarCollapsed ? ' collapsed' : '';
    const smartItem = (key, icon, label, count) => `
      <button class="nav-item${ui.sidebarView === key ? ' active' : ''}" data-nav="${key}" data-drop-view="${key}">
        <span class="nav-ico">${Icons.svg(icon, 15)}</span>
        <span class="nav-label">${label}</span>
        ${count > 0 ? `<span class="nav-cnt">${count}</span>` : ''}
      </button>
    `;

    const listItems = state.lists
      .slice()
      .sort((a, b) => (a.order || 0) - (b.order || 0))
      .map((l) => {
        const cnt = counts.lists[l.id] || 0;
        return `
          <div class="nav-item${ui.sidebarView === 'list:' + l.id ? ' active' : ''}" role="button" tabindex="0" data-nav="list:${esc(l.id)}" data-drop-list="${esc(l.id)}">
            <span class="ring-dot" style="--c:${esc(l.color)}"></span>
            <span class="nav-label">${esc(l.name)}</span>
            <button class="nav-hover-del" data-del-list="${esc(l.id)}" title="删除清单" aria-label="删除清单 ${esc(l.name)}">${Icons.svg('x', 12)}</button>
            ${cnt > 0 ? `<span class="nav-cnt">${cnt}</span>` : ''}
          </div>
        `;
      })
      .join('');

    const tagItems = state.tags
      .map((tg) => {
        const cnt = counts.tags[tg.id] || 0;
        return `
          <div class="nav-item${ui.sidebarView === 'tag:' + tg.id ? ' active' : ''}" role="button" tabindex="0" data-nav="tag:${esc(tg.id)}">
            <span class="solid-dot" style="--c:${esc(tg.color)}"></span>
            <span class="nav-label">${esc(tg.name)}</span>
            <button class="nav-hover-del" data-del-tag="${esc(tg.id)}" title="删除标签" aria-label="删除标签 ${esc(tg.name)}">${Icons.svg('x', 12)}</button>
            ${cnt > 0 ? `<span class="nav-cnt">${cnt}</span>` : ''}
          </div>
        `;
      })
      .join('');

    return `
      <nav class="sidebar${collapsed}" aria-label="清单与视图分类">
        <div class="nav-section">
          ${smartItem('inbox', 'inbox', '收集箱', counts.inbox)}
          ${smartItem('today', 'today', '今天', counts.today)}
          ${smartItem('tomorrow', 'tomorrow', '明天', counts.tomorrow)}
          ${smartItem('next7', 'next7', '最近7天', counts.next7)}
          ${smartItem('all', 'layers', '全部', counts.all)}
        </div>

        <div class="nav-divider"></div>

        <div class="nav-sec-head">
          <span>清单</span>
          <div class="nav-sec-actions">
            <button class="nav-sec-add" id="btn-add-list" title="新建清单" aria-label="新建清单">${Icons.svg('plus', 14)}</button>
          </div>
        </div>
        <div class="nav-section">${listItems}</div>

        <div class="nav-divider"></div>

        <div class="nav-sec-head">
          <span>标签</span>
          <div class="nav-sec-actions">
            <button class="nav-sec-add" id="btn-add-tag" title="新建标签" aria-label="新建标签">${Icons.svg('plus', 14)}</button>
          </div>
        </div>
        <div class="nav-section">${tagItems}</div>

        <div class="nav-divider"></div>

        <div class="nav-section">
          ${smartItem('completed', 'check', '已完成', 0)}
          ${smartItem('abandoned', 'x', '已放弃', 0)}
          ${smartItem('trash', 'trash', '垃圾桶', counts.trash)}
        </div>
      </nav>
    `;
  }

  function renderMainContent() {
    if (ui.mainTab === 'calendar') return renderCalendarView();
    if (ui.mainTab === 'quadrant') return renderQuadrantView();
    if (ui.mainTab === 'pomodoro') return renderPomodoroView();
    if (ui.mainTab === 'habits') return renderHabitsView();
    if (ui.mainTab === 'search') return renderSearchView();
    return renderTasksView();
  }

  function viewHeaderTitle() {
    const map = {
      inbox: '收集箱',
      today: '今天',
      tomorrow: '明天',
      next7: '最近7天',
      all: '全部',
      completed: '已完成',
      abandoned: '已放弃',
      trash: '垃圾桶',
    };
    if (map[ui.sidebarView]) return esc(map[ui.sidebarView]);
    if (ui.sidebarView.startsWith('list:')) {
      const l = getList(ui.sidebarView.slice(5));
      return `<span class="ring-dot" style="--c:${esc(l.color)}"></span>${esc(l.name)}`;
    }
    if (ui.sidebarView.startsWith('tag:')) {
      const tg = getTag(ui.sidebarView.slice(4));
      return tg ? `<span class="solid-dot" style="--c:${esc(tg.color)}"></span>${esc(tg.name)}` : '标签';
    }
    return '今天';
  }

  function renderTasksView() {
    const today = Dates.todayStr();
    const tasks = Store.filterTasksForView(state, ui.sidebarView, today);
    const groups = groupTasks(tasks);
    const isArchive = ['completed', 'abandoned', 'trash'].includes(ui.sidebarView);

    const groupsHtml = groups.length
      ? groups.map((g) => {
          const isCollapsed = ui.collapsedGroups.has(g.key);
          const rowsHtml = g.tasks.map((t) => renderTaskRow(t, today)).join('');
          if (g.hideHeader) {
            return `<div class="task-group"><div class="group-body">${rowsHtml}</div></div>`;
          }
          const extraCls = `${g.isOverdue ? ' overdue-group' : ''}${g.isCompleted ? ' completed-group' : ''}`;
          return `
            <section class="task-group${isCollapsed ? ' collapsed' : ''}${extraCls}" data-group-key="${esc(g.key)}">
              <div class="group-head-row">
                <button class="group-head" data-toggle-group="${esc(g.key)}">
                  <span class="group-chevron">${Icons.svg('chevronDown', 13)}</span>
                  <span class="ring-dot" style="--c:${esc(g.color || '#3B82F6')}"></span>
                  <span class="group-name">${esc(g.title)}</span>
                  <span class="group-count">${g.tasks.length}</span>
                </button>
                ${g.isOverdue ? `<button type="button" class="group-action-btn" data-postpone-overdue="1" title="将所有已过期任务调整到今天">顺延至今天</button>` : ''}
              </div>
              <div class="group-body">${rowsHtml}</div>
            </section>
          `;
        }).join('')
      : `
        <div class="empty-state">
          <div class="empty-state-ico">${Icons.svg('checkSquare', 22)}</div>
          <p>${ui.sidebarView === 'trash' ? '垃圾桶为空' : '当前视图暂无任务，在上方输入框快速添加一条吧'}</p>
        </div>
      `;

    return `
      <header class="main-header">
        <button class="hdr-btn" id="btn-toggle-sidebar" title="折叠/展开侧边栏" aria-label="折叠侧边栏">${Icons.svg('menu', 16)}</button>
        <h1 class="main-title">${viewHeaderTitle()}</h1>
        <div class="hdr-spacer"></div>
        <span class="hdr-date">${esc(Dates.formatHeaderDate())}</span>
        <button class="hdr-btn" id="btn-sort-menu" title="分组与排序" aria-label="分组与排序">${Icons.svg('sort', 15)}</button>
        <button class="hdr-btn" id="btn-more-menu" title="更多操作" aria-label="更多操作">${Icons.svg('more', 15)}</button>
      </header>

      ${!isArchive ? `
        <div class="quick-add-wrap">
          <div class="quick-add-box">
            <span class="quick-add-plus">${Icons.svg('plus', 15)}</span>
            <input type="text" id="quick-add-input" class="quick-add-input"
              value="${esc(ui.quickAddValue)}"
              placeholder="添加任务，按回车保存（点击右侧日历选时间/提醒/重复）"
              autocomplete="off" />
            <div class="quick-add-tools">
              <button type="button" class="qa-tool-btn${(ui.quickDraft.date || ui.quickDraft.time || ui.quickDraft.repeat || ui.quickDraft.remindOffset !== null) ? ' active' : ''}"
                id="quick-add-date-btn" title="设置日期、时间、提醒与重复">
                ${Icons.svg('calendar', 15)}
                ${ui.quickDraft.date ? `<span>${esc(Dates.formatRelativeDate(ui.quickDraft.date, today))}</span>` : ''}
              </button>
              <button type="button" class="qa-tool-btn${(ui.quickDraft.priority || ui.quickDraft.listId || (ui.quickDraft.tagIds && ui.quickDraft.tagIds.length) || ui.quickDraft.notes) ? ' active' : ''}"
                id="quick-add-more-btn" title="设置优先级、清单、标签、备注或批量导入" aria-label="更多任务属性">
                ${Icons.svg('chevronDown', 14)}
              </button>
              <button type="button" class="quick-add-submit" id="quick-add-submit" title="添加任务 (Enter)" aria-label="添加任务">
                ${Icons.svg('arrowRight', 15)}
              </button>
            </div>
          </div>
          <div class="nlp-preview" id="nlp-preview">${renderNlpChips(ui.quickAddValue)}</div>
        </div>
      ` : ui.sidebarView === 'trash' && tasks.length ? `
        <div class="quick-add-wrap" style="display:flex;justify-content:flex-end;">
          <button class="btn btn-danger" id="btn-empty-trash">清空垃圾桶 (${tasks.length})</button>
        </div>
      ` : ''}

      <div class="task-scroll" id="task-scroll">${groupsHtml}</div>
    `;
  }

  function renderNlpChips(text) {
    const chips = [];
    const d = ui.quickDraft;
    const today = Dates.todayStr();
    if (d.date) {
      let lbl = Dates.formatRelativeDate(d.date, today);
      if (d.endDate) lbl += ` - ${Dates.formatRelativeDate(d.endDate, today)}`;
      if (d.time) lbl += ` ${d.time}`;
      if (d.endTime) lbl += `-${d.endTime}`;
      chips.push(`<span class="nlp-chip">${Icons.svg('calendar', 11)} ${esc(lbl)}<button type="button" class="nlp-chip-rm" data-clear-draft="schedule" aria-label="清除日期">${Icons.svg('x', 10)}</button></span>`);
    }
    if (d.remindOffset !== null && d.remindOffset !== undefined) {
      chips.push(`<span class="nlp-chip">${Icons.svg('alarm', 11)} ${esc(Dates.formatRemindLabel(d.remindOffset))}<button type="button" class="nlp-chip-rm" data-clear-draft="remind" aria-label="清除提醒">${Icons.svg('x', 10)}</button></span>`);
    }
    if (d.repeat) {
      chips.push(`<span class="nlp-chip">${Icons.svg('repeat', 11)} ${esc(Dates.formatRepeatLabel(d.repeat))}<button type="button" class="nlp-chip-rm" data-clear-draft="repeat" aria-label="清除重复">${Icons.svg('x', 10)}</button></span>`);
    }
    if (d.priority) {
      chips.push(`<span class="nlp-chip prio-${d.priority}">${esc(Store.PRIORITY_META[d.priority].label)}<button type="button" class="nlp-chip-rm" data-clear-draft="priority" aria-label="清除优先级">${Icons.svg('x', 10)}</button></span>`);
    }
    if (d.listId) {
      chips.push(`<span class="nlp-chip">${esc(getList(d.listId).name)}<button type="button" class="nlp-chip-rm" data-clear-draft="list" aria-label="清除清单">${Icons.svg('x', 10)}</button></span>`);
    }
    for (const tid of d.tagIds || []) {
      const tg = getTag(tid);
      if (tg) {
        chips.push(`<span class="nlp-chip tag">#${esc(tg.name)}<button type="button" class="nlp-chip-rm" data-clear-draft-tag="${esc(tid)}" aria-label="移除标签">${Icons.svg('x', 10)}</button></span>`);
      }
    }

    if (text && text.trim()) {
      const parsed = Parser.parseQuickInput(text, { lists: state.lists });
      for (const tk of parsed.tokens) {
        let cls = 'nlp-chip';
        if (tk.kind === 'priority') cls += ` prio-${tk.value}`;
        if (tk.kind === 'tag') cls += ' tag';
        chips.push(`<span class="${cls}">${esc(tk.label)}</span>`);
      }
    }
    if (!chips.length) return '';
    return chips.join('') + `<span class="nlp-hint">按 Enter 创建</span>`;
  }

  function renderTaskRow(t, today) {
    const selected = t.id === ui.selectedTaskId ? ' selected' : '';
    const statusCls = t.status === 'done' ? ' done' : t.status === 'abandoned' ? ' abandoned' : '';
    const list = getList(t.listId);
    const subTotal = (t.subtasks || []).length;
    const subDone = (t.subtasks || []).filter((s) => s.done).length;

    // Right-side date / completion label matching screenshot style
    let dateHtml = '';
    if (t.status === 'done') {
      const dueStr = t.date ? Dates.formatRelativeDate(t.date, today) : '';
      const compStr = t.completedAt ? `完成${Dates.formatTimestampDay(t.completedAt, today)}` : '已完成';
      const label = dueStr ? `${dueStr} · ${compStr}` : compStr;
      dateHtml = `<span class="task-meta-date done-meta">${esc(label)}</span>`;
    } else if (t.date) {
      const rel = Dates.formatRelativeDate(t.date, today);
      const timePart = t.time ? ` ${t.time}` : '';
      const overdue = t.date < today ? ' overdue' : t.date === today ? ' today' : '';
      dateHtml = `<span class="task-meta-date${overdue}">${esc(rel + timePart)}</span>`;
    }

    const tagDots = (t.tags || [])
      .map((tid) => getTag(tid))
      .filter(Boolean)
      .map((tg) => `<span class="solid-dot" style="--c:${esc(tg.color)}" title="#${esc(tg.name)}"></span>`)
      .join('');

    const showListName = !ui.sidebarView.startsWith('list:');
    const prioFlag = t.priority > 0
      ? `<span class="task-flag p${t.priority}" title="${esc(Store.PRIORITY_META[t.priority].label)}">${Icons.svg('flag', 12)}</span>`
      : '';

    return `
      <div class="task-row${selected}${statusCls}" data-task-id="${esc(t.id)}" draggable="true">
        <button class="task-check prio-${t.priority || 0}${t.status === 'done' ? ' checked' : ''}"
          data-check-task="${esc(t.id)}"
          aria-label="${t.status === 'done' ? '取消完成' : '标记完成'} ${esc(t.title)}">
          ${t.status === 'done' ? Icons.svg('check', 11) : t.status === 'abandoned' ? Icons.svg('x', 10) : ''}
        </button>
        ${t.pinned ? `<span class="task-pin-badge" title="已置顶">${Icons.svg('pin', 12)}</span>` : ''}
        <span class="task-row-title">${esc(t.title)}</span>
        <div class="task-meta">
          ${tagDots ? `<span class="task-tag-dots">${tagDots}</span>` : ''}
          ${subTotal ? `<span class="task-meta-sub" title="子任务进度">${Icons.svg('subtask', 11)}${subDone}/${subTotal}</span>` : ''}
          ${t.repeat ? `<span title="重复：${esc(Dates.formatRepeatLabel(t.repeat))}">${Icons.svg('repeat', 11)}</span>` : ''}
          ${t.remind ? `<span title="提醒：${esc(Dates.formatRemindLabel(t.remindOffset))}">${Icons.svg('alarm', 11)}</span>` : ''}
          ${showListName ? `<span class="task-meta-list">${esc(list.name)}</span>` : ''}
          ${dateHtml}
          ${prioFlag}
        </div>
      </div>
    `;
  }

  /* ======================== RENDER: COLUMN 4 DETAIL INSPECTOR ======================== */

  function renderDetailPane(task) {
    if (!task) {
      return `
        <aside class="detail-pane" aria-label="任务详情">
          <div class="empty-state" style="margin:auto;">
            <div class="empty-state-ico">${Icons.svg('list', 20)}</div>
            <p>点击任意任务查看或编辑详情</p>
          </div>
        </aside>
      `;
    }

    const today = Dates.todayStr();
    const list = getList(task.listId);
    const subTotal = (task.subtasks || []).length;
    const subDone = (task.subtasks || []).filter((s) => s.done).length;
    const subPct = subTotal ? Math.round((subDone / subTotal) * 100) : 0;

    let dateLabel = '日期与提醒';
    let dateCls = '';
    if (task.date) {
      dateLabel = Dates.formatRelativeDate(task.date, today);
      if (task.endDate) dateLabel += ` - ${Dates.formatRelativeDate(task.endDate, today)}`;
      if (task.time) dateLabel += ` ${task.time}`;
      if (task.endTime) dateLabel += `-${task.endTime}`;
      if (task.status === 'active') {
        const cd = Dates.formatCountdownTag(task.date, today);
        if (cd && cd !== '今天') dateLabel += `, ${cd}`;
      }
      if (task.repeat) dateLabel += ` · ${Dates.formatRepeatLabel(task.repeat)}`;
      dateCls = task.status === 'active' && task.date < today ? ' overdue' : ' has-date';
    }

    const subtasksHtml = (task.subtasks || [])
      .map((s) => `
        <div class="subtask-row${s.done ? ' done' : ''}" data-sub-id="${esc(s.id)}">
          <button class="task-check${s.done ? ' checked' : ''}" data-toggle-sub="${esc(s.id)}" aria-label="切换子任务完成">
            ${s.done ? Icons.svg('check', 10) : ''}
          </button>
          <input type="text" class="subtask-title-input" data-edit-sub="${esc(s.id)}" value="${esc(s.title)}" />
          <button class="subtask-del" data-del-sub="${esc(s.id)}" title="删除子任务" aria-label="删除子任务">${Icons.svg('x', 12)}</button>
        </div>
      `)
      .join('');

    const tagsHtml = (task.tags || [])
      .map((tid) => getTag(tid))
      .filter(Boolean)
      .map((tg) => `
        <span class="tag-pill">
          <span class="solid-dot" style="--c:${esc(tg.color)}"></span>
          <span>${esc(tg.name)}</span>
          <button class="tag-pill-rm" data-rm-task-tag="${esc(tg.id)}" aria-label="移除标签 ${esc(tg.name)}">${Icons.svg('x', 11)}</button>
        </span>
      `)
      .join('');

    return `
      <aside class="detail-pane" id="detail-pane" aria-label="任务详情">
        <div class="detail-top">
          <button class="task-check prio-${task.priority || 0}${task.status === 'done' ? ' checked' : ''}"
            id="detail-check" aria-label="切换任务完成状态">
            ${task.status === 'done' ? Icons.svg('check', 11) : ''}
          </button>
          <button class="detail-date-btn${dateCls}" id="detail-date-btn">
            ${Icons.svg('calendar', 14)}
            <span>${esc(dateLabel)}</span>
            ${task.remind ? Icons.svg('bell', 12) : ''}
          </button>
          <div class="hdr-spacer"></div>
          <button class="hdr-btn${task.pinned ? ' active' : ''}" id="detail-pin-btn" title="${task.pinned ? '取消置顶' : '置顶任务'}" aria-label="置顶">
            ${Icons.svg('pin', 15)}
          </button>
          <button class="hdr-btn" id="detail-prio-btn" title="设置优先级" aria-label="优先级"
            style="color:${task.priority ? Store.PRIORITY_META[task.priority].color : 'var(--text-secondary)'}">
            ${Icons.svg('flag', 15)}
          </button>
        </div>

        <div class="detail-body">
          <input type="text" id="detail-title-input" class="detail-title-input${task.status === 'done' ? ' done' : ''}"
            value="${esc(task.title)}" placeholder="任务标题" />

          <div class="detail-notes-wrap">
            <textarea id="detail-notes-input" class="detail-notes" placeholder="添加备注...">${esc(task.notes || '')}</textarea>
            <span class="detail-notes-count" id="detail-notes-count">${(task.notes || '').length}字</span>
          </div>

          <div class="detail-sep"></div>

          <div>
            <div class="subtasks-head">
              <span>子任务 ${subDone}/${subTotal}</span>
              ${subTotal ? `<span style="color:var(--text-muted);font-weight:500;">${subPct}%</span>` : ''}
            </div>
            ${subTotal ? `<div class="subtask-bar"><div class="subtask-bar-fill" style="width:${subPct}%"></div></div>` : ''}
            <div class="subtask-list">${subtasksHtml}</div>
            <div class="subtask-add-row">
              ${Icons.svg('plus', 14)}
              <input type="text" id="subtask-add-input" class="subtask-add-input" placeholder="添加子任务，回车确认" />
            </div>
          </div>

          <div class="detail-sep"></div>

          <div class="detail-tags">
            ${tagsHtml}
            <button class="add-tag-btn" id="detail-add-tag-btn">
              ${Icons.svg('tag', 12)}<span>添加标签</span>
            </button>
          </div>
        </div>

        <div class="detail-footer">
          <button class="detail-list-btn" id="detail-list-btn" title="切换所属清单">
            <span class="ring-dot" style="--c:${esc(list.color)}"></span>
            <span>${esc(list.name)}</span>
          </button>
          <div style="display:flex;align-items:center;gap:2px;">
            <button class="hdr-btn" id="detail-focus-btn" title="使用番茄钟专注此任务" aria-label="专注此任务">${Icons.svg('clock', 15)}</button>
            <button class="hdr-btn" id="detail-more-btn" title="更多任务操作" aria-label="更多任务操作">${Icons.svg('more', 15)}</button>
          </div>
        </div>
      </aside>
    `;
  }

  /* ======================== RENDER: SECONDARY VIEWS ======================== */

  function renderCalendarView() {
    const cur = ui.calCursor;
    const today = Dates.todayStr();
    const titleStr = ui.calMode === 'month'
      ? `${cur.getFullYear()}年${cur.getMonth() + 1}月`
      : ui.calMode === 'week'
      ? (() => {
          const mon = Dates.weekStartDate(cur);
          const sun = Dates.addDaysDate(mon, 6);
          return `${mon.getMonth() + 1}月${mon.getDate()}日 – ${sun.getMonth() + 1}月${sun.getDate()}日`;
        })()
      : `${ui.calSelectedDate} · 星期${Dates.WEEK_JS[Dates.parseDate(ui.calSelectedDate).getDay()]}`;

    let bodyHtml = '';
    if (ui.calMode === 'month') {
      const first = new Date(cur.getFullYear(), cur.getMonth(), 1);
      const start = Dates.weekStartDate(first);
      let cells = '';
      for (let i = 0; i < 42; i++) {
        const d = Dates.addDaysDate(start, i);
        const key = Dates.fmtDate(d);
        const other = d.getMonth() !== cur.getMonth() ? ' other-month' : '';
        const td = key === today ? ' today' : '';
        const sel = key === ui.calSelectedDate ? ' selected' : '';
        const dayTasks = state.tasks.filter((t) => t.status !== 'trash' && t.date === key);
        const chips = dayTasks.slice(0, 3).map((t) => `
          <div class="cal-chip${t.status === 'done' ? ' done' : ''}" style="--c:${esc(getList(t.listId).color)}" data-cal-task="${esc(t.id)}" draggable="true" title="${esc(t.title)}">
            ${esc(t.title)}
          </div>
        `).join('');
        const more = dayTasks.length > 3 ? `<div class="cal-more">+${dayTasks.length - 3} 项</div>` : '';
        cells += `
          <div class="cal-cell${other}${td}${sel}" data-cal-day="${key}">
            <div class="cal-cell-top">
              <span class="cal-day-num">${d.getDate()}</span>
              <span class="cal-lunar">${esc(Dates.subDateLabel(d))}</span>
            </div>
            ${chips}${more}
          </div>
        `;
      }
      bodyHtml = `
        <div class="cal-weekdays">${Dates.WEEK_CN.map((w) => `<span>周${w}</span>`).join('')}</div>
        <div class="cal-month-grid">${cells}</div>
      `;
    } else if (ui.calMode === 'week') {
      const mon = Dates.weekStartDate(cur);
      let cols = '';
      for (let i = 0; i < 7; i++) {
        const d = Dates.addDaysDate(mon, i);
        const key = Dates.fmtDate(d);
        const dayTasks = state.tasks.filter((t) => t.status !== 'trash' && t.date === key);
        cols += `
          <div class="cal-week-col${key === today ? ' today' : ''}" data-cal-day="${key}">
            <div class="cal-week-head">
              <strong>周${Dates.WEEK_CN[i]} ${d.getDate()}</strong>
              <span class="cal-lunar">${esc(Dates.subDateLabel(d))}</span>
            </div>
            ${dayTasks.length ? dayTasks.map((t) => `
              <div class="cal-chip${t.status === 'done' ? ' done' : ''}" style="--c:${esc(getList(t.listId).color)}" data-cal-task="${esc(t.id)}" draggable="true">
                ${t.time ? `<span style="opacity:.7">${esc(t.time)}</span>` : ''}${esc(t.title)}
              </div>
            `).join('') : `<div style="font-size:11.5px;color:var(--text-muted);padding:6px 2px;">无安排</div>`}
          </div>
        `;
      }
      bodyHtml = `<div class="cal-week-grid">${cols}</div>`;
    } else {
      const dayTasks = sortTasks(state.tasks.filter((t) => t.status !== 'trash' && t.date === ui.calSelectedDate));
      bodyHtml = `
        <div style="padding:8px 4px;">
          <div class="quick-add-box" style="margin-bottom:12px;">
            <span class="quick-add-plus">${Icons.svg('plus', 15)}</span>
            <input type="text" id="cal-day-add" class="quick-add-input" placeholder="添加 ${ui.calSelectedDate} 的任务，按 Enter 确认..." />
          </div>
          ${dayTasks.length ? dayTasks.map((t) => renderTaskRow(t, today)).join('') : `
            <div class="empty-state"><p>这一天暂无任务安排</p></div>
          `}
        </div>
      `;
    }

    return `
      <header class="main-header bordered">
        <h1 class="main-title">${esc(titleStr)}</h1>
        <div class="hdr-spacer"></div>
        <div class="seg-ctrl">
          <button class="${ui.calMode === 'month' ? 'active' : ''}" data-cal-mode="month">月</button>
          <button class="${ui.calMode === 'week' ? 'active' : ''}" data-cal-mode="week">周</button>
          <button class="${ui.calMode === 'day' ? 'active' : ''}" data-cal-mode="day">日</button>
        </div>
        <button class="hdr-btn" id="cal-prev" aria-label="上一周期">${Icons.svg('chevronLeft', 15)}</button>
        <button class="hdr-btn" id="cal-today">今天</button>
        <button class="hdr-btn" id="cal-next" aria-label="下一周期">${Icons.svg('chevronRight', 15)}</button>
      </header>
      <div class="cal-grid-wrap">${bodyHtml}</div>
    `;
  }

  function renderQuadrantView() {
    const today = Dates.todayStr();
    const quads = [
      { p: 3, title: '重要且紧急', color: '#EF4444' },
      { p: 2, title: '重要不紧急', color: '#F59E0B' },
      { p: 1, title: '不重要但紧急', color: '#3B82F6' },
      { p: 0, title: '不重要不紧急', color: '#22C55E' },
    ];
    const cards = quads.map((q) => {
      const items = sortTasks(state.tasks.filter((t) => t.status === 'active' && (t.priority || 0) === q.p));
      return `
        <section class="quad-card" data-quad-prio="${q.p}">
          <div class="quad-head">
            <div class="quad-title" style="color:${q.color}">
              <span class="solid-dot" style="--c:${q.color}"></span>
              <span>${q.title}</span>
            </div>
            <span class="group-count">${items.length}</span>
          </div>
          <div class="quad-list">
            ${items.length ? items.map((t) => renderTaskRow(t, today)).join('') : `<div style="padding:18px;text-align:center;color:var(--text-muted);font-size:12px;">拖拽任务到此处或下方快速添加</div>`}
          </div>
          <div class="quad-add">
            ${Icons.svg('plus', 13)}
            <input type="text" data-quad-add="${q.p}" placeholder="添加至「${q.title}」，回车确认" />
          </div>
        </section>
      `;
    }).join('');

    return `
      <header class="main-header bordered">
        <h1 class="main-title">四象限</h1>
        <div class="hdr-spacer"></div>
        <span class="hdr-date">支持跨象限拖拽调整优先级</span>
      </header>
      <div class="matrix-grid">${cards}</div>
    `;
  }

  function renderPomodoroView() {
    const p = ui.pomo;
    const mm = Dates.pad2(Math.floor(p.remainSec / 60));
    const ss = Dates.pad2(p.remainSec % 60);
    const radius = 92;
    const circ = 2 * Math.PI * radius;
    const progress = p.totalSec > 0 ? (p.totalSec - p.remainSec) / p.totalSec : 0;
    const offset = circ * (1 - progress);

    const today = Dates.todayStr();
    const todaySessions = (state.pomodoro.sessions || []).filter((s) => Dates.fmtDate(new Date(s.endedAt)) === today);
    const todayMins = todaySessions.reduce((acc, s) => acc + (s.minutes || 0), 0);
    const totalMins = (state.pomodoro.sessions || []).reduce((acc, s) => acc + (s.minutes || 0), 0);
    const activeTasks = state.tasks.filter((t) => t.status === 'active');

    return `
      <header class="main-header bordered">
        <h1 class="main-title">番茄专注</h1>
        <div class="hdr-spacer"></div>
        <span class="hdr-date">今日已专注 ${todayMins} 分钟</span>
      </header>
      <div class="pomo-wrap">
        <div class="pomo-card">
          <div class="seg-ctrl">
            <button class="${p.mode === 'focus' ? 'active' : ''}" data-pomo-mode="focus">专注 ${state.pomodoro.focusMinutes || 25}m</button>
            <button class="${p.mode === 'short' ? 'active' : ''}" data-pomo-mode="short">短休 ${state.pomodoro.shortBreak || 5}m</button>
            <button class="${p.mode === 'long' ? 'active' : ''}" data-pomo-mode="long">长休 ${state.pomodoro.longBreak || 15}m</button>
          </div>

          <div class="pomo-ring-box">
            <svg width="210" height="210" viewBox="0 0 210 210" aria-hidden="true">
              <circle cx="105" cy="105" r="${radius}" fill="none" stroke="var(--border-subtle)" stroke-width="8"></circle>
              <circle cx="105" cy="105" r="${radius}" fill="none" stroke="var(--accent)" stroke-width="8"
                stroke-linecap="round" stroke-dasharray="${circ.toFixed(1)}" stroke-dashoffset="${offset.toFixed(1)}"></circle>
            </svg>
            <div class="pomo-time">${mm}:${ss}</div>
          </div>

          <select id="pomo-task-select" class="pomo-select" aria-label="绑定专注任务">
            <option value="">自由专注（不绑定具体任务）</option>
            ${activeTasks.map((t) => `<option value="${esc(t.id)}"${p.taskId === t.id ? ' selected' : ''}>${esc(t.title)}</option>`).join('')}
          </select>

          <div class="pomo-controls">
            <button class="btn btn-primary" id="pomo-toggle">
              ${Icons.svg(p.running ? 'pause' : 'play', 15)}
              <span>${p.running ? '暂停' : '开始专注'}</span>
            </button>
            <button class="btn btn-secondary" id="pomo-reset" title="重置计时">${Icons.svg('rotateCcw', 15)}<span>重置</span></button>
            <button class="btn btn-secondary" id="pomo-finish" title="提前完成并记录">完成记录</button>
            <button class="btn ${p.whiteNoise ? 'btn-primary' : 'btn-secondary'}" id="pomo-noise" title="雨声环境白噪音（本地 WebAudio 合成）">
              ${Icons.svg(p.whiteNoise ? 'volume2' : 'volumeX', 15)}
              <span>${p.whiteNoise ? '雨声中' : '白噪音'}</span>
            </button>
          </div>
        </div>

        <div class="pomo-stats">
          <div class="stat-tile"><div class="val">${todaySessions.length}</div><div class="lbl">今日番茄数</div></div>
          <div class="stat-tile"><div class="val">${todayMins}m</div><div class="lbl">今日专注时长</div></div>
          <div class="stat-tile"><div class="val">${totalMins}m</div><div class="lbl">累计专注时长</div></div>
        </div>
      </div>
    `;
  }

  function renderHabitsView() {
    const today = Dates.todayStr();
    const last7 = [];
    for (let i = 6; i >= 0; i--) {
      const ds = Dates.addDaysStr(today, -i);
      const d = Dates.parseDate(ds);
      last7.push({ ds, label: i === 0 ? '今' : String(d.getDate()) });
    }

    const cards = state.habits.map((h) => {
      const set = new Set(h.checkins || []);
      let streak = 0;
      let cursor = today;
      while (set.has(cursor)) {
        streak++;
        cursor = Dates.addDaysStr(cursor, -1);
      }
      const weekCount = last7.filter((d) => set.has(d.ds)).length;
      return `
        <div class="habit-card">
          <div class="habit-info">
            <div class="habit-name">
              <span class="solid-dot" style="--c:${esc(h.color)}"></span>
              <span>${esc(h.name)}</span>
            </div>
            <div class="habit-sub">连续打卡 ${streak} 天 · 近7天完成 ${weekCount}/${h.targetPerWeek || 7} 次</div>
          </div>
          <div class="habit-days">
            ${last7.map((d) => `
              <button class="habit-day-btn${set.has(d.ds) ? ' done' : ''}" style="--c:${esc(h.color)}"
                data-habit-toggle="${esc(h.id)}" data-habit-day="${d.ds}" title="${d.ds}">
                ${d.label}
              </button>
            `).join('')}
          </div>
          <button class="hdr-btn" data-habit-del="${esc(h.id)}" title="删除习惯" aria-label="删除习惯">${Icons.svg('trash', 14)}</button>
        </div>
      `;
    }).join('');

    return `
      <header class="main-header bordered">
        <h1 class="main-title">习惯打卡</h1>
        <div class="hdr-spacer"></div>
        <span class="hdr-date">点按圆圈记录近 7 天打卡</span>
      </header>
      <div class="quick-add-wrap" style="padding-top:12px;">
        <div class="quick-add-box">
          <span class="quick-add-plus">${Icons.svg('plus', 15)}</span>
          <input type="text" id="habit-add-input" class="quick-add-input" placeholder="添加一个新习惯，例如：早起拉伸 10 分钟（按 Enter 添加）" />
        </div>
      </div>
      <div class="habits-wrap">
        ${cards || `<div class="empty-state"><p>还没有建立习惯，在上方添加一个吧</p></div>`}
      </div>
    `;
  }

  function renderSearchView() {
    const today = Dates.todayStr();
    const matches = sortTasks(Store.filterTasksForView(state, 'search:' + ui.searchQuery, today));
    return `
      <header class="main-header bordered">
        <h1 class="main-title">全局搜索</h1>
        <div class="hdr-spacer"></div>
        <span class="hdr-date">共 ${matches.length} 条结果</span>
      </header>
      <div class="quick-add-wrap" style="padding-top:12px;">
        <div class="quick-add-box">
          <span class="quick-add-plus">${Icons.svg('search', 15)}</span>
          <input type="text" id="search-input" class="quick-add-input" value="${esc(ui.searchQuery)}" placeholder="搜索任务标题、备注或子任务..." autofocus />
          ${ui.searchQuery ? `<button class="hdr-btn" id="search-clear" aria-label="清空搜索">${Icons.svg('x', 14)}</button>` : ''}
        </div>
      </div>
      <div class="task-scroll">
        ${matches.length ? matches.map((t) => renderTaskRow(t, today)).join('') : `<div class="empty-state"><p>未找到匹配的任务</p></div>`}
      </div>
    `;
  }

  /* ======================== RENDER: DESKTOP EMBEDDED WIDGET MODE ======================== */

  function renderWidgetMode(app) {
    const today = Dates.todayStr();
    const wView = state.settings.widgetView || 'list';
    const wAlpha = Math.max(0.2, Math.min(1, (state.settings.widgetOpacity || 88) / 100));
    const wBlur = state.settings.widgetBlur != null ? state.settings.widgetBlur : 20;
    const isDarkCard = !!state.settings.widgetDark;
    const locked = !!ui.widgetState.clickThrough;

    let bodyHtml = '';
    if (wView === 'list') {
      const todayAll = Store.filterTasksForView(state, 'today', today);
      const overdueItems = sortTasks(todayAll.filter((t) => t.status === 'active' && t.date && t.date < today));
      const todayActiveItems = sortTasks(todayAll.filter((t) => t.status === 'active' && (!t.date || t.date >= today)));
      const doneTodayItems = sortTasks(todayAll.filter((t) => t.status === 'done'));
      const activeCnt = overdueItems.length + todayActiveItems.length;
      const renderWRow = (t) => {
        const list = getList(t.listId);
        const overdue = t.status === 'active' && t.date && t.date < today;
        return `
          <div class="w-row${t.status === 'done' ? ' done' : ''}" data-w-check="${esc(t.id)}">
            <button class="task-check prio-${t.priority || 0}${t.status === 'done' ? ' checked' : ''}" aria-label="切换完成">
              ${t.status === 'done' ? Icons.svg('check', 10) : ''}
            </button>
            <span class="w-row-title">${esc(t.title)}</span>
            <span class="ring-dot" style="--c:${esc(list.color)}" title="${esc(list.name)}"></span>
            ${overdue ? `<span style="font-size:10.5px;color:#EF4444;flex:none;">${esc(Dates.formatRelativeDate(t.date, today))}</span>` : t.time ? `<span class="w-muted">${esc(t.time)}</span>` : ''}
          </div>
        `;
      };
      const sectionsHtml = [
        overdueItems.length
          ? `<div class="w-sec-label overdue">已过期 · ${overdueItems.length}</div>${overdueItems.map(renderWRow).join('')}`
          : '',
        todayActiveItems.length
          ? `${overdueItems.length ? `<div class="w-sec-label">今天 · ${todayActiveItems.length}</div>` : ''}${todayActiveItems.map(renderWRow).join('')}`
          : '',
        doneTodayItems.length
          ? `<div class="w-sec-label done">今日已完成 · ${doneTodayItems.length}</div>${doneTodayItems.map(renderWRow).join('')}`
          : '',
      ].filter(Boolean).join('');
      bodyHtml = `
        <div class="w-subbar">
          <span class="w-subbar-title">今天 · ${Dates.parseDate(today).getMonth() + 1}月${Dates.parseDate(today).getDate()}日</span>
          <span class="w-muted">${esc(Dates.subDateLabel(new Date()))} · 待办 ${activeCnt}</span>
        </div>
        <div class="w-input-wrap">
          <div class="w-input-box">
            ${Icons.svg('plus', 13)}
            <input type="text" id="w-quick-add" placeholder="快速添加今日任务..." />
          </div>
        </div>
        <div class="w-body">
          ${sectionsHtml || `<div style="text-align:center;padding:34px 12px;opacity:.58;font-size:12.5px;">今日任务已全部清空</div>`}
        </div>
      `;
    } else {
      const cur = ui.widgetCalCursor;
      const start = Dates.weekStartDate(new Date(cur.getFullYear(), cur.getMonth(), 1));
      let cells = Dates.WEEK_CN.map((w) => `<div class="w-cal-wd">${w}</div>`).join('');
      for (let i = 0; i < 42; i++) {
        const d = Dates.addDaysDate(start, i);
        const key = Dates.fmtDate(d);
        const items = state.tasks.filter((t) => t.status === 'active' && t.date === key);
        const dots = items.slice(0, 3).map((t) => `<i style="background:${esc(getList(t.listId).color)}"></i>`).join('');
        cells += `
          <div class="w-cal-cell${d.getMonth() !== cur.getMonth() ? ' out' : ''}${key === today ? ' today' : ''}${key === ui.widgetSelectedDate ? ' selected' : ''}" data-w-day="${key}">
            <span class="w-cal-d">${d.getDate()}</span>
            <span class="w-cal-l">${esc(Dates.subDateLabel(d))}</span>
            <span class="w-cal-dots">${dots}</span>
          </div>
        `;
      }
      const selTasks = sortTasks(state.tasks.filter((t) => t.status !== 'trash' && t.date === ui.widgetSelectedDate));
      bodyHtml = `
        <div class="w-body">
          <div class="w-cal-nav">
            <button class="w-icon-btn" id="w-cal-prev" aria-label="上月">${Icons.svg('chevronLeft', 14)}</button>
            <strong style="font-size:13.5px;">${cur.getFullYear()}年${cur.getMonth() + 1}月</strong>
            <button class="w-icon-btn" id="w-cal-next" aria-label="下月">${Icons.svg('chevronRight', 14)}</button>
          </div>
          <div class="w-cal-grid">${cells}</div>
          <div style="border-top:1px solid rgba(128,138,158,.18);margin:8px 4px 4px;padding-top:6px;">
            <div style="font-size:11.5px;opacity:.7;padding:0 6px 4px;">${esc(Dates.formatRelativeDate(ui.widgetSelectedDate, today))}（${selTasks.length}）</div>
            ${selTasks.length ? selTasks.map((t) => `
              <div class="w-row${t.status === 'done' ? ' done' : ''}" data-w-check="${esc(t.id)}">
                <button class="task-check prio-${t.priority || 0}${t.status === 'done' ? ' checked' : ''}">
                  ${t.status === 'done' ? Icons.svg('check', 10) : ''}
                </button>
                <span class="w-row-title">${esc(t.title)}</span>
              </div>
            `).join('') : `<div style="font-size:11.5px;opacity:.55;padding:6px;">当日无待办</div>`}
          </div>
        </div>
      `;
    }

    app.innerHTML = `
      <div class="widget-shell">
        <div class="widget-card${isDarkCard ? ' widget-dark' : ''}" style="--w-alpha:${wAlpha};--w-blur:${wBlur}px;">
          <div class="w-head">
            <div class="w-seg">
              <button class="${wView === 'list' ? 'active' : ''}" data-w-view="list">${Icons.svg('list', 12)}<span>清单</span></button>
              <button class="${wView === 'month' ? 'active' : ''}" data-w-view="month">${Icons.svg('calendar', 12)}<span>月历</span></button>
            </div>
            <div class="hdr-spacer"></div>
            <button class="w-icon-btn" id="w-layer-btn" title="${ui.widgetState.desktopLayer ? '当前：嵌入桌面层（防 Win+D），点击切换悬浮置顶' : '当前：始终悬浮置顶，点击切回嵌入桌面层'}" aria-label="切换桌面层或置顶">
              ${Icons.svg(ui.widgetState.desktopLayer ? 'pin' : 'arrowUp', 12)}
            </button>
            <button class="w-icon-btn" id="w-open-main" title="打开主界面" aria-label="打开主界面">${Icons.svg('external', 12)}</button>
            <button class="w-icon-btn" id="w-toggle-dark" title="切换挂件明暗" aria-label="切换挂件明暗">${Icons.svg(isDarkCard ? 'sun' : 'moon', 12)}</button>
            <button class="w-icon-btn${locked ? ' locked-btn' : ''}" id="w-lock-btn"
              title="${locked ? '点击解锁或按 Ctrl+Alt+L' : '开启鼠标穿透 (Ctrl+Alt+L)'}">
              ${Icons.svg(locked ? 'lock' : 'unlock', 12)}<span>${locked ? '解锁' : '穿透'}</span>
            </button>
            <button class="w-icon-btn" id="w-hide-btn" title="隐藏挂件" aria-label="隐藏挂件">${Icons.svg('x', 12)}</button>
          </div>
          ${bodyHtml}
        </div>
      </div>
    `;

    bindWidgetEvents();
  }

  /* ======================== EVENT BINDINGS ======================== */

  function bindWidgetEvents() {
    document.querySelectorAll('[data-w-view]').forEach((b) => {
      b.onclick = () => {
        state.settings.widgetView = b.dataset.wView;
        saveState();
        render();
      };
    });
    document.querySelectorAll('[data-w-check]').forEach((el) => {
      el.onclick = () => toggleComplete(el.dataset.wCheck);
    });
    document.querySelectorAll('[data-w-day]').forEach((el) => {
      el.onclick = () => {
        ui.widgetSelectedDate = el.dataset.wDay;
        render();
      };
    });

    const addInp = document.getElementById('w-quick-add');
    if (addInp) {
      addInp.onkeydown = (e) => {
        if (e.key === 'Enter' && addInp.value.trim()) {
          createTaskFromQuickAdd(addInp.value, { date: Dates.todayStr() });
        }
      };
    }

    const prev = document.getElementById('w-cal-prev');
    const next = document.getElementById('w-cal-next');
    if (prev) prev.onclick = () => { ui.widgetCalCursor = new Date(ui.widgetCalCursor.getFullYear(), ui.widgetCalCursor.getMonth() - 1, 1); render(); };
    if (next) next.onclick = () => { ui.widgetCalCursor = new Date(ui.widgetCalCursor.getFullYear(), ui.widgetCalCursor.getMonth() + 1, 1); render(); };

    const layerBtn = document.getElementById('w-layer-btn');
    if (layerBtn) {
      layerBtn.onclick = () => {
        const nextDesktop = !ui.widgetState.desktopLayer;
        if (API && API.setWidgetDesktopLayer) {
          API.setWidgetDesktopLayer(nextDesktop);
        } else {
          ui.widgetState.desktopLayer = nextDesktop;
          render();
        }
      };
    }

    const openMain = document.getElementById('w-open-main');
    if (openMain) openMain.onclick = () => { if (API && API.openMainWindow) API.openMainWindow(); else location.href = 'index.html'; };

    const toggleDark = document.getElementById('w-toggle-dark');
    if (toggleDark) toggleDark.onclick = () => { state.settings.widgetDark = !state.settings.widgetDark; saveState(); render(); };

    const hideBtn = document.getElementById('w-hide-btn');
    if (hideBtn) hideBtn.onclick = () => { if (API && API.hideWidget) API.hideWidget(); };

    const lockBtn = document.getElementById('w-lock-btn');
    if (lockBtn) {
      lockBtn.onclick = () => {
        const nextLocked = !ui.widgetState.clickThrough;
        if (API && API.setWidgetClickThrough) {
          API.setWidgetClickThrough(nextLocked);
        } else {
          ui.widgetState.clickThrough = nextLocked;
          render();
          toast(nextLocked ? '浏览器预览模式：桌面版支持鼠标穿透' : '已解除穿透');
        }
      };
      // Hotzone unlock when click-through is active
      lockBtn.onmouseenter = () => {
        if (ui.widgetState.clickThrough && API && API.setWidgetHoverUnlock) {
          API.setWidgetHoverUnlock(true);
        }
      };
      lockBtn.onmouseleave = () => {
        if (ui.widgetState.clickThrough && API && API.setWidgetHoverUnlock) {
          API.setWidgetHoverUnlock(false);
        }
      };
    }
  }

  function bindWorkspaceEvents() {
    // Rail navigation
    document.querySelectorAll('[data-rail-tab]').forEach((btn) => {
      btn.onclick = () => {
        ui.mainTab = btn.dataset.railTab;
        render();
      };
    });

    const toggleWidgetAction = async () => {
      if (API && API.toggleWidget) {
        await API.toggleWidget();
      } else {
        window.open('index.html?widget=1', 'desklist-widget', 'width=390,height=560');
        toast('浏览器模式已弹出挂件预览窗口（Electron 桌面版支持 Win32 防 Win+D 嵌入）');
      }
    };

    const railWidget = document.getElementById('rail-widget');
    if (railWidget) railWidget.onclick = toggleWidgetAction;

    const railTheme = document.getElementById('rail-theme');
    if (railTheme) {
      railTheme.onclick = () => {
        state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
        applyTheme();
        saveState();
        render();
      };
    }

    const railSettings = document.getElementById('rail-settings');
    const railAvatar = document.getElementById('rail-avatar');
    if (railSettings) railSettings.onclick = openSettingsModal;
    if (railAvatar) railAvatar.onclick = openSettingsModal;

    const railSync = document.getElementById('rail-sync');
    if (railSync) {
      railSync.onclick = () => {
        render();
        toast('视图已刷新');
      };
    }

    // Sidebar navigation & drag targets
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('[data-del-list], [data-del-tag]')) return;
        ui.sidebarView = el.dataset.nav;
        const visible = Store.filterTasksForView(state, ui.sidebarView);
        if (!visible.some((t) => t.id === ui.selectedTaskId)) {
          ui.selectedTaskId = visible[0] ? visible[0].id : null;
        }
        render();
      };
    });

    document.querySelectorAll('[data-drop-list]').forEach((el) => {
      el.ondragover = (e) => { e.preventDefault(); el.classList.add('active'); };
      el.ondragleave = () => { if (ui.sidebarView !== 'list:' + el.dataset.dropList) el.classList.remove('active'); };
      el.ondrop = (e) => {
        e.preventDefault();
        const tid = e.dataTransfer.getData('text/plain') || ui.dragTaskId;
        if (tid) {
          updateTask(tid, { listId: el.dataset.dropList });
          toast(`已移至「${getList(el.dataset.dropList).name}」`);
        }
      };
    });

    document.querySelectorAll('[data-drop-view]').forEach((el) => {
      el.ondragover = (e) => e.preventDefault();
      el.ondrop = (e) => {
        e.preventDefault();
        const tid = e.dataTransfer.getData('text/plain') || ui.dragTaskId;
        const target = el.dataset.dropView;
        if (!tid) return;
        if (target === 'inbox') updateTask(tid, { listId: 'inbox' });
        else if (target === 'today') updateTask(tid, { date: Dates.todayStr() });
        else if (target === 'tomorrow') updateTask(tid, { date: Dates.addDaysStr(Dates.todayStr(), 1) });
        else if (target === 'trash') updateTask(tid, { status: 'trash' });
        else if (target === 'abandoned') updateTask(tid, { status: 'abandoned' });
      };
    });

    // Add / delete list & tag
    const btnAddList = document.getElementById('btn-add-list');
    if (btnAddList) btnAddList.onclick = () => openCreateEntityModal('list');
    const btnAddTag = document.getElementById('btn-add-tag');
    if (btnAddTag) btnAddTag.onclick = () => openCreateEntityModal('tag');

    document.querySelectorAll('[data-del-list]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.dataset.delList;
        state.lists = state.lists.filter((l) => l.id !== id);
        for (const t of state.tasks) {
          if (t.listId === id) t.listId = 'inbox';
        }
        if (ui.sidebarView === 'list:' + id) ui.sidebarView = 'today';
        saveState({ immediate: true });
        render();
        toast('清单已删除，所属任务已移入收集箱');
      };
    });

    document.querySelectorAll('[data-del-tag]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const id = btn.dataset.delTag;
        state.tags = state.tags.filter((tg) => tg.id !== id);
        for (const t of state.tasks) {
          t.tags = (t.tags || []).filter((x) => x !== id);
        }
        if (ui.sidebarView === 'tag:' + id) ui.sidebarView = 'today';
        saveState({ immediate: true });
        render();
        toast('标签已删除');
      };
    });

    // Header buttons
    const btnSidebar = document.getElementById('btn-toggle-sidebar');
    if (btnSidebar) {
      btnSidebar.onclick = () => {
        state.settings.sidebarCollapsed = !state.settings.sidebarCollapsed;
        saveState();
        render();
      };
    }

    const btnSort = document.getElementById('btn-sort-menu');
    if (btnSort) {
      btnSort.onclick = () => {
        const g = state.settings.groupBy || 'list';
        const s = state.settings.sortBy || 'smart';
        openPopover(btnSort, `
          <div class="pop-section-title">分组方式</div>
          <button class="pop-item${g === 'list' ? ' active' : ''}" data-set-group="list">按清单分组</button>
          <button class="pop-item${g === 'date' ? ' active' : ''}" data-set-group="date">按日期分组</button>
          <button class="pop-item${g === 'priority' ? ' active' : ''}" data-set-group="priority">按优先级分组</button>
          <button class="pop-item${g === 'none' ? ' active' : ''}" data-set-group="none">不分组</button>
          <div class="pop-sep"></div>
          <div class="pop-section-title">排序方式</div>
          <button class="pop-item${s === 'smart' ? ' active' : ''}" data-set-sort="smart">智能排序</button>
          <button class="pop-item${s === 'date' ? ' active' : ''}" data-set-sort="date">按截止日期</button>
          <button class="pop-item${s === 'priority' ? ' active' : ''}" data-set-sort="priority">按优先级</button>
          <button class="pop-item${s === 'title' ? ' active' : ''}" data-set-sort="title">按标题名称</button>
          <button class="pop-item${s === 'created' ? ' active' : ''}" data-set-sort="created">按创建时间</button>
        `, (pop) => {
          pop.querySelectorAll('[data-set-group]').forEach((b) => {
            b.onclick = () => { state.settings.groupBy = b.dataset.setGroup; saveState(); closePopover(); render(); };
          });
          pop.querySelectorAll('[data-set-sort]').forEach((b) => {
            b.onclick = () => { state.settings.sortBy = b.dataset.setSort; saveState(); closePopover(); render(); };
          });
        });
      };
    }

    const btnMore = document.getElementById('btn-more-menu');
    if (btnMore) {
      btnMore.onclick = () => {
        openPopover(btnMore, `
          <button class="pop-item" id="pop-toggle-done">${state.settings.showCompletedInLists ? '隐藏已完成任务' : '显示已完成任务'}</button>
          <button class="pop-item" id="pop-toggle-detail">${state.settings.detailCollapsed ? '显示右侧详情栏' : '隐藏右侧详情栏'}</button>
          <button class="pop-item" id="pop-expand-all">展开全部分组</button>
          <div class="pop-sep"></div>
          <button class="pop-item" id="pop-open-import">${Icons.svg('upload', 14)}导入任务 / 其他信息导入</button>
          <button class="pop-item" id="pop-open-settings">${Icons.svg('settings', 14)}设置与数据导出</button>
        `, (pop) => {
          pop.querySelector('#pop-toggle-done').onclick = () => { state.settings.showCompletedInLists = !state.settings.showCompletedInLists; saveState(); closePopover(); render(); };
          pop.querySelector('#pop-toggle-detail').onclick = () => { state.settings.detailCollapsed = !state.settings.detailCollapsed; saveState(); closePopover(); render(); };
          pop.querySelector('#pop-expand-all').onclick = () => { ui.collapsedGroups.clear(); closePopover(); render(); };
          pop.querySelector('#pop-open-import').onclick = () => { closePopover(); openImportWizard(); };
          pop.querySelector('#pop-open-settings').onclick = () => { closePopover(); openSettingsModal(); };
        });
      };
    }

    // Quick add & TickTick schedule/options buttons
    const qInput = document.getElementById('quick-add-input');
    const qSubmit = document.getElementById('quick-add-submit');
    const qDateBtn = document.getElementById('quick-add-date-btn');
    const qMoreBtn = document.getElementById('quick-add-more-btn');
    const refreshDraftChips = () => {
      const preview = document.getElementById('nlp-preview');
      if (preview) {
        preview.innerHTML = renderNlpChips(ui.quickAddValue);
        bindDraftChipClear();
      }
    };
    const bindDraftChipClear = () => {
      document.querySelectorAll('[data-clear-draft]').forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.clearDraft;
          if (k === 'schedule') { ui.quickDraft.date = ''; ui.quickDraft.endDate = ''; ui.quickDraft.time = ''; ui.quickDraft.endTime = ''; }
          else if (k === 'remind') { ui.quickDraft.remind = false; ui.quickDraft.remindOffset = null; }
          else if (k === 'repeat') ui.quickDraft.repeat = '';
          else if (k === 'priority') ui.quickDraft.priority = 0;
          else if (k === 'list') ui.quickDraft.listId = '';
          render();
        };
      });
      document.querySelectorAll('[data-clear-draft-tag]').forEach((b) => {
        b.onclick = () => {
          ui.quickDraft.tagIds = (ui.quickDraft.tagIds || []).filter((x) => x !== b.dataset.clearDraftTag);
          render();
        };
      });
    };
    bindDraftChipClear();

    if (qInput) {
      qInput.oninput = () => {
        ui.quickAddValue = qInput.value;
        refreshDraftChips();
      };
      qInput.onkeydown = (e) => {
        if (e.key === 'Enter' && qInput.value.trim()) {
          createTaskFromQuickAdd(qInput.value);
        }
      };
    }
    if (qSubmit) {
      qSubmit.onclick = () => {
        if (qInput && qInput.value.trim()) createTaskFromQuickAdd(qInput.value);
        else if (qInput) qInput.focus();
      };
    }
    if (qDateBtn) {
      qDateBtn.onclick = () => {
        Pickers.openSchedulePicker({
          anchor: qDateBtn,
          initial: ui.quickDraft,
          openPopover,
          closePopover,
          Dates,
          Icons,
          onApply: (sched) => {
            Object.assign(ui.quickDraft, sched);
            render();
            const inp = document.getElementById('quick-add-input');
            if (inp) inp.focus();
          },
        });
      };
    }
    if (qMoreBtn) {
      qMoreBtn.onclick = () => {
        Pickers.openQuickAddOptions({
          anchor: qMoreBtn,
          state,
          draft: ui.quickDraft,
          Store,
          Icons,
          openPopover,
          closePopover,
          onChange: () => refreshDraftChips(),
          onOpenImport: openImportWizard,
        });
      };
    }

    const emptyTrashBtn = document.getElementById('btn-empty-trash');
    if (emptyTrashBtn) {
      emptyTrashBtn.onclick = () => {
        state.tasks = state.tasks.filter((t) => t.status !== 'trash');
        ui.selectedTaskId = null;
        saveState({ immediate: true });
        render();
        toast('垃圾桶已清空');
      };
    }

    // Group collapse
    document.querySelectorAll('[data-toggle-group]').forEach((btn) => {
      btn.onclick = () => {
        const key = btn.dataset.toggleGroup;
        if (ui.collapsedGroups.has(key)) ui.collapsedGroups.delete(key);
        else ui.collapsedGroups.add(key);
        render();
      };
    });

    // Postpone all overdue active tasks to today
    const postponeBtn = document.querySelector('[data-postpone-overdue]');
    if (postponeBtn) {
      postponeBtn.onclick = (e) => {
        e.stopPropagation();
        const today = Dates.todayStr();
        const nowTs = Date.now();
        let moved = 0;
        for (const t of state.tasks) {
          if (t.status === 'active' && t.date && t.date < today) {
            t.date = today;
            t.remindedAt = '';
            t.snoozeUntil = null;
            t.updatedAt = nowTs;
            moved++;
          }
        }
        if (moved > 0) {
          saveState();
          render();
          toast(`已将 ${moved} 项已过期任务顺延至今天`);
        }
      };
    }

    // Task rows: select, check, drag, context menu
    document.querySelectorAll('[data-check-task]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        toggleComplete(btn.dataset.checkTask);
      };
    });

    document.querySelectorAll('[data-task-id]').forEach((row) => {
      const id = row.dataset.taskId;
      row.onclick = (e) => {
        if (e.target.closest('[data-check-task]')) return;
        ui.selectedTaskId = id;
        if (state.settings.detailCollapsed) state.settings.detailCollapsed = false;
        render();
      };
      row.ondragstart = (e) => {
        ui.dragTaskId = id;
        e.dataTransfer.setData('text/plain', id);
      };
      row.oncontextmenu = (e) => {
        e.preventDefault();
        openTaskContextMenu({ left: e.clientX, top: e.clientY, bottom: e.clientY, right: e.clientX }, id);
      };
    });

    // Detail inspector events
    bindDetailEvents();

    // Secondary tabs events
    bindCalendarEvents();
    bindQuadrantEvents();
    bindPomodoroEvents();
    bindHabitsEvents();
    bindSearchEvents();
  }

  function bindDetailEvents() {
    const task = state.tasks.find((t) => t.id === ui.selectedTaskId);
    if (!task) return;

    const dCheck = document.getElementById('detail-check');
    if (dCheck) dCheck.onclick = () => toggleComplete(task.id);

    const dPin = document.getElementById('detail-pin-btn');
    if (dPin) dPin.onclick = () => updateTask(task.id, { pinned: !task.pinned });

    const dTitle = document.getElementById('detail-title-input');
    if (dTitle) {
      dTitle.oninput = () => {
        updateTask(task.id, { title: dTitle.value.trim() || task.title }, { skipRender: true });
        const rowTitle = document.querySelector(`[data-task-id="${CSS.escape(task.id)}"] .task-row-title`);
        if (rowTitle) rowTitle.textContent = dTitle.value;
      };
      dTitle.onblur = () => render();
    }

    const dNotes = document.getElementById('detail-notes-input');
    if (dNotes) {
      dNotes.oninput = () => {
        updateTask(task.id, { notes: dNotes.value }, { skipRender: true });
        const cnt = document.getElementById('detail-notes-count');
        if (cnt) cnt.textContent = `${dNotes.value.length}字`;
      };
    }

    // Date & Reminder & Repeat TickTick Visual Picker
    const dDateBtn = document.getElementById('detail-date-btn');
    if (dDateBtn) {
      dDateBtn.onclick = () => {
        Pickers.openSchedulePicker({
          anchor: dDateBtn,
          initial: task,
          openPopover,
          closePopover,
          Dates,
          Icons,
          onApply: (sched) => {
            updateTask(task.id, Object.assign({}, sched, { remindedAt: '' }));
          },
        });
      };
    }

    // Priority popover
    const dPrio = document.getElementById('detail-prio-btn');
    if (dPrio) {
      dPrio.onclick = () => {
        openPopover(dPrio, [3, 2, 1, 0].map((p) => `
          <button class="pop-item${task.priority === p ? ' active' : ''}" data-set-prio="${p}">
            <span style="color:${Store.PRIORITY_META[p].color}">${Icons.svg('flag', 14)}</span>
            <span>${Store.PRIORITY_META[p].label}</span>
          </button>
        `).join(''), (pop) => {
          pop.querySelectorAll('[data-set-prio]').forEach((b) => {
            b.onclick = () => { updateTask(task.id, { priority: Number(b.dataset.setPrio) }); closePopover(); };
          });
        });
      };
    }

    // Subtasks
    document.querySelectorAll('[data-toggle-sub]').forEach((b) => {
      b.onclick = () => {
        const sub = (task.subtasks || []).find((s) => s.id === b.dataset.toggleSub);
        if (sub) { sub.done = !sub.done; task.updatedAt = Date.now(); saveState(); render(); }
      };
    });
    document.querySelectorAll('[data-edit-sub]').forEach((inp) => {
      inp.onchange = () => {
        const sub = (task.subtasks || []).find((s) => s.id === inp.dataset.editSub);
        if (sub && inp.value.trim()) { sub.title = inp.value.trim(); task.updatedAt = Date.now(); saveState(); }
      };
    });
    document.querySelectorAll('[data-del-sub]').forEach((b) => {
      b.onclick = () => {
        task.subtasks = (task.subtasks || []).filter((s) => s.id !== b.dataset.delSub);
        task.updatedAt = Date.now();
        saveState();
        render();
      };
    });

    const subAdd = document.getElementById('subtask-add-input');
    if (subAdd) {
      subAdd.onkeydown = (e) => {
        if (e.key === 'Enter' && subAdd.value.trim()) {
          task.subtasks = task.subtasks || [];
          task.subtasks.push({ id: Store.uid('st'), title: subAdd.value.trim(), done: false });
          task.updatedAt = Date.now();
          saveState();
          render();
          setTimeout(() => {
            const nextInp = document.getElementById('subtask-add-input');
            if (nextInp) nextInp.focus();
          }, 20);
        }
      };
    }

    // Task Tags
    document.querySelectorAll('[data-rm-task-tag]').forEach((b) => {
      b.onclick = () => {
        updateTask(task.id, { tags: (task.tags || []).filter((x) => x !== b.dataset.rmTaskTag) });
      };
    });
    const addTagBtn = document.getElementById('detail-add-tag-btn');
    if (addTagBtn) {
      addTagBtn.onclick = () => {
        openPopover(addTagBtn, `
          <div class="pop-form" style="padding-bottom:4px;">
            <input type="text" id="pop-new-tag" placeholder="输入新标签名回车..." />
          </div>
          ${state.tags.map((tg) => {
            const on = (task.tags || []).includes(tg.id);
            return `<button class="pop-item${on ? ' active' : ''}" data-pick-tag="${esc(tg.id)}">
              <span class="solid-dot" style="--c:${esc(tg.color)}"></span><span>${esc(tg.name)}</span>
            </button>`;
          }).join('')}
        `, (pop) => {
          const inp = pop.querySelector('#pop-new-tag');
          inp.focus();
          inp.onkeydown = (e) => {
            if (e.key === 'Enter' && inp.value.trim()) {
              const tg = Store.ensureTagByName(state, inp.value.trim());
              if (tg && !(task.tags || []).includes(tg.id)) {
                updateTask(task.id, { tags: (task.tags || []).concat([tg.id]) });
              }
              closePopover();
            }
          };
          pop.querySelectorAll('[data-pick-tag]').forEach((b) => {
            b.onclick = () => {
              const id = b.dataset.pickTag;
              const has = (task.tags || []).includes(id);
              const next = has ? task.tags.filter((x) => x !== id) : (task.tags || []).concat([id]);
              updateTask(task.id, { tags: next });
              closePopover();
            };
          });
        });
      };
    }

    // List switcher
    const listBtn = document.getElementById('detail-list-btn');
    if (listBtn) {
      listBtn.onclick = () => {
        const items = [{ id: 'inbox', name: '收集箱', color: '#4772FA' }].concat(state.lists);
        openPopover(listBtn, items.map((l) => `
          <button class="pop-item${task.listId === l.id ? ' active' : ''}" data-pick-list="${esc(l.id)}">
            <span class="ring-dot" style="--c:${esc(l.color)}"></span><span>${esc(l.name)}</span>
          </button>
        `).join(''), (pop) => {
          pop.querySelectorAll('[data-pick-list]').forEach((b) => {
            b.onclick = () => { updateTask(task.id, { listId: b.dataset.pickList }); closePopover(); };
          });
        });
      };
    }

    const focusBtn = document.getElementById('detail-focus-btn');
    if (focusBtn) {
      focusBtn.onclick = () => {
        ui.pomo.taskId = task.id;
        ui.mainTab = 'pomodoro';
        render();
      };
    }

    const moreBtn = document.getElementById('detail-more-btn');
    if (moreBtn) {
      moreBtn.onclick = () => openTaskContextMenu(moreBtn, task.id);
    }
  }

  function openTaskContextMenu(anchor, taskId) {
    const task = state.tasks.find((t) => t.id === taskId);
    if (!task) return;
    const isTrash = task.status === 'trash';
    openPopover(anchor, `
      <button class="pop-item" id="ctx-dup">复制任务</button>
      <button class="pop-item" id="ctx-focus">开始番茄专注</button>
      ${task.status !== 'abandoned' && !isTrash ? `<button class="pop-item" id="ctx-abandon">标记为已放弃</button>` : ''}
      ${task.status !== 'active' ? `<button class="pop-item" id="ctx-restore">恢复为待办</button>` : ''}
      <div class="pop-sep"></div>
      ${!isTrash
        ? `<button class="pop-item danger" id="ctx-trash">移入垃圾桶</button>`
        : `<button class="pop-item danger" id="ctx-perm-del">永久删除</button>`}
    `, (pop) => {
      const bind = (sel, fn) => { const el = pop.querySelector(sel); if (el) el.onclick = () => { closePopover(); fn(); }; };
      bind('#ctx-dup', () => {
        const copy = Object.assign({}, task, {
          id: Store.uid('t'),
          title: task.title + ' (副本)',
          status: 'active',
          completedAt: null,
          subtasks: (task.subtasks || []).map((s) => ({ id: Store.uid('st'), title: s.title, done: false })),
          createdAt: Date.now(),
          updatedAt: Date.now(),
        });
        state.tasks.unshift(copy);
        ui.selectedTaskId = copy.id;
        saveState({ immediate: true });
        render();
        toast('已复制任务');
      });
      bind('#ctx-focus', () => { ui.pomo.taskId = task.id; ui.mainTab = 'pomodoro'; render(); });
      bind('#ctx-abandon', () => { updateTask(task.id, { status: 'abandoned' }); toast('已移入已放弃'); });
      bind('#ctx-restore', () => { updateTask(task.id, { status: 'active', completedAt: null }); toast('已恢复为待办'); });
      bind('#ctx-trash', () => { updateTask(task.id, { status: 'trash' }); toast('已移入垃圾桶'); });
      bind('#ctx-perm-del', () => deleteTaskPermanently(task.id));
    });
  }

  function bindCalendarEvents() {
    if (ui.mainTab !== 'calendar') return;
    document.querySelectorAll('[data-cal-mode]').forEach((b) => {
      b.onclick = () => { ui.calMode = b.dataset.calMode; render(); };
    });
    const prev = document.getElementById('cal-prev');
    const next = document.getElementById('cal-next');
    const td = document.getElementById('cal-today');
    if (prev) prev.onclick = () => stepCalendar(-1);
    if (next) next.onclick = () => stepCalendar(1);
    if (td) td.onclick = () => { ui.calCursor = new Date(); ui.calSelectedDate = Dates.todayStr(); render(); };

    document.querySelectorAll('[data-cal-day]').forEach((el) => {
      el.onclick = (e) => {
        if (e.target.closest('[data-cal-task]')) return;
        ui.calSelectedDate = el.dataset.calDay;
        ui.calCursor = Dates.parseDate(el.dataset.calDay) || new Date();
        if (ui.calMode === 'month') ui.calMode = 'day';
        render();
      };
      el.ondragover = (e) => { e.preventDefault(); el.classList.add('selected'); };
      el.ondragleave = () => { if (el.dataset.calDay !== ui.calSelectedDate) el.classList.remove('selected'); };
      el.ondrop = (e) => {
        e.preventDefault();
        const tid = e.dataTransfer.getData('text/plain') || ui.dragTaskId;
        const targetDay = el.dataset.calDay;
        if (tid && targetDay) {
          updateTask(tid, { date: targetDay });
          toast(`已改期至 ${Dates.formatRelativeDate(targetDay)}`);
        }
      };
    });
    document.querySelectorAll('[data-cal-task]').forEach((el) => {
      el.onclick = (e) => {
        e.stopPropagation();
        ui.selectedTaskId = el.dataset.calTask;
        if (state.settings.detailCollapsed) state.settings.detailCollapsed = false;
        render();
      };
      el.ondragstart = (e) => {
        ui.dragTaskId = el.dataset.calTask;
        e.dataTransfer.setData('text/plain', el.dataset.calTask);
      };
    });
    const dayAdd = document.getElementById('cal-day-add');
    if (dayAdd) {
      dayAdd.onkeydown = (e) => {
        if (e.key === 'Enter' && dayAdd.value.trim()) {
          createTaskFromQuickAdd(dayAdd.value, { date: ui.calSelectedDate });
        }
      };
    }
  }

  function stepCalendar(delta) {
    if (ui.calMode === 'month') {
      ui.calCursor = new Date(ui.calCursor.getFullYear(), ui.calCursor.getMonth() + delta, 1);
    } else if (ui.calMode === 'week') {
      ui.calCursor = Dates.addDaysDate(ui.calCursor, delta * 7);
    } else {
      ui.calSelectedDate = Dates.addDaysStr(ui.calSelectedDate, delta);
      ui.calCursor = Dates.parseDate(ui.calSelectedDate);
    }
    render();
  }

  function bindQuadrantEvents() {
    if (ui.mainTab !== 'quadrant') return;
    document.querySelectorAll('[data-quad-add]').forEach((inp) => {
      inp.onkeydown = (e) => {
        if (e.key === 'Enter' && inp.value.trim()) {
          createTaskFromQuickAdd(inp.value, { priority: Number(inp.dataset.quadAdd), date: Dates.todayStr() });
        }
      };
    });
    document.querySelectorAll('[data-quad-prio]').forEach((card) => {
      card.ondragover = (e) => { e.preventDefault(); card.classList.add('drag-over'); };
      card.ondragleave = () => card.classList.remove('drag-over');
      card.ondrop = (e) => {
        e.preventDefault();
        card.classList.remove('drag-over');
        const tid = e.dataTransfer.getData('text/plain') || ui.dragTaskId;
        if (tid) {
          const p = Number(card.dataset.quadPrio);
          updateTask(tid, { priority: p });
          toast(`已调整为「${Store.PRIORITY_META[p].label}」`);
        }
      };
    });
  }

  function setPomoMode(mode) {
    clearInterval(ui.pomo.timerId);
    ui.pomo.running = false;
    ui.pomo.mode = mode;
    const mins = mode === 'focus' ? (state.pomodoro.focusMinutes || 25)
      : mode === 'short' ? (state.pomodoro.shortBreak || 5)
      : (state.pomodoro.longBreak || 15);
    ui.pomo.totalSec = mins * 60;
    ui.pomo.remainSec = mins * 60;
    render();
  }

  function finishPomoSession(manual) {
    clearInterval(ui.pomo.timerId);
    ui.pomo.running = false;
    if (ui.pomo.mode === 'focus') {
      const elapsedMin = Math.max(1, Math.round((ui.pomo.totalSec - ui.pomo.remainSec) / 60) || (state.pomodoro.focusMinutes || 25));
      const t = state.tasks.find((x) => x.id === ui.pomo.taskId);
      state.pomodoro.sessions.push({
        id: Store.uid('pm'),
        taskId: t ? t.id : '',
        taskTitle: t ? t.title : '自由专注',
        minutes: manual ? elapsedMin : (state.pomodoro.focusMinutes || 25),
        endedAt: Date.now(),
      });
      saveState({ immediate: true });
      const msg = `已完成一次 ${elapsedMin} 分钟番茄专注`;
      toast(msg);
      if (API && API.notify) API.notify('DeskList 番茄专注完成', msg);
    }
    setPomoMode(ui.pomo.mode);
  }

  function bindPomodoroEvents() {
    if (ui.mainTab !== 'pomodoro') return;
    document.querySelectorAll('[data-pomo-mode]').forEach((b) => {
      b.onclick = () => setPomoMode(b.dataset.pomoMode);
    });
    const sel = document.getElementById('pomo-task-select');
    if (sel) sel.onchange = () => { ui.pomo.taskId = sel.value; };

    const tog = document.getElementById('pomo-toggle');
    if (tog) {
      tog.onclick = () => {
        if (ui.pomo.running) {
          clearInterval(ui.pomo.timerId);
          ui.pomo.running = false;
          render();
        } else {
          ui.pomo.running = true;
          ui.pomo.timerId = setInterval(() => {
            ui.pomo.remainSec--;
            if (ui.pomo.remainSec <= 0) {
              finishPomoSession(false);
            } else if (ui.mainTab === 'pomodoro') {
              render();
            }
          }, 1000);
          render();
        }
      };
    }
    const rst = document.getElementById('pomo-reset');
    if (rst) rst.onclick = () => setPomoMode(ui.pomo.mode);
    const fin = document.getElementById('pomo-finish');
    if (fin) fin.onclick = () => finishPomoSession(true);
    const noiseBtn = document.getElementById('pomo-noise');
    if (noiseBtn) noiseBtn.onclick = () => toggleRainNoise();
  }

  let rainAudioCtx = null;
  let rainNode = null;
  function toggleRainNoise() {
    ui.pomo.whiteNoise = !ui.pomo.whiteNoise;
    try {
      if (ui.pomo.whiteNoise) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) { ui.pomo.whiteNoise = false; toast('当前环境不支持 WebAudio'); return; }
        rainAudioCtx = rainAudioCtx || new AudioCtx();
        if (rainAudioCtx.state === 'suspended') rainAudioCtx.resume();
        const bufSize = rainAudioCtx.sampleRate * 2;
        const buf = rainAudioCtx.createBuffer(1, bufSize, rainAudioCtx.sampleRate);
        const data = buf.getChannelData(0);
        let lastOut = 0;
        for (let i = 0; i < bufSize; i++) {
          const white = Math.random() * 2 - 1;
          data[i] = (lastOut + 0.02 * white) / 1.02;
          lastOut = data[i];
          data[i] *= 2.4;
        }
        const src = rainAudioCtx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        const filter = rainAudioCtx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.value = 620;
        const gain = rainAudioCtx.createGain();
        gain.gain.value = 0.14;
        src.connect(filter);
        filter.connect(gain);
        gain.connect(rainAudioCtx.destination);
        src.start();
        rainNode = src;
        toast('已开启雨声环境白噪音');
      } else {
        if (rainNode) { try { rainNode.stop(); } catch (_) {} rainNode = null; }
        toast('已关闭环境白噪音');
      }
    } catch (_) {
      ui.pomo.whiteNoise = false;
    }
    render();
  }

  function bindHabitsEvents() {
    if (ui.mainTab !== 'habits') return;
    const inp = document.getElementById('habit-add-input');
    if (inp) {
      inp.onkeydown = (e) => {
        if (e.key === 'Enter' && inp.value.trim()) {
          state.habits.push({
            id: Store.uid('h'),
            name: inp.value.trim().slice(0, 40),
            color: Store.LIST_PALETTE[state.habits.length % Store.LIST_PALETTE.length],
            targetPerWeek: 7,
            checkins: [],
          });
          saveState({ immediate: true });
          render();
          toast('习惯已添加');
        }
      };
    }
    document.querySelectorAll('[data-habit-toggle]').forEach((b) => {
      b.onclick = () => {
        const h = state.habits.find((x) => x.id === b.dataset.habitToggle);
        const day = b.dataset.habitDay;
        if (!h || !day) return;
        const idx = h.checkins.indexOf(day);
        if (idx >= 0) h.checkins.splice(idx, 1);
        else h.checkins.push(day);
        saveState();
        render();
      };
    });
    document.querySelectorAll('[data-habit-del]').forEach((b) => {
      b.onclick = () => {
        state.habits = state.habits.filter((x) => x.id !== b.dataset.habitDel);
        saveState({ immediate: true });
        render();
        toast('习惯已删除');
      };
    });
  }

  function bindSearchEvents() {
    if (ui.mainTab !== 'search') return;
    const inp = document.getElementById('search-input');
    if (inp) {
      inp.oninput = () => {
        ui.searchQuery = inp.value;
        const scroll = document.querySelector('.task-scroll');
        if (scroll) {
          const today = Dates.todayStr();
          const matches = sortTasks(Store.filterTasksForView(state, 'search:' + ui.searchQuery, today));
          scroll.innerHTML = matches.length
            ? matches.map((t) => renderTaskRow(t, today)).join('')
            : `<div class="empty-state"><p>未找到匹配的任务</p></div>`;
          bindWorkspaceEvents();
        }
      };
    }
    const clr = document.getElementById('search-clear');
    if (clr) clr.onclick = () => { ui.searchQuery = ''; render(); };
  }

  /* ======================== MODALS: CREATE LIST/TAG & SETTINGS ======================== */

  function openCreateEntityModal(kind) {
    let pickedColor = Store.LIST_PALETTE[0];
    const title = kind === 'list' ? '新建清单' : '新建标签';
    const swatches = Store.LIST_PALETTE.map((c, idx) =>
      `<button type="button" class="color-swatch${idx === 0 ? ' active' : ''}" data-sw="${c}" style="background:${c}" aria-label="颜色 ${c}"></button>`
    ).join('');
    openModal(
      title,
      `
        <div class="pop-form" style="padding:0;">
          <label>${kind === 'list' ? '清单名称' : '标签名称'}
            <input type="text" id="ent-name" placeholder="${kind === 'list' ? '例如：科研项目' : '例如：重要'}" maxlength="24" />
          </label>
          <label>主题色
            <div class="color-swatches">${swatches}</div>
          </label>
        </div>
      `,
      `<button class="btn btn-secondary" id="ent-cancel">取消</button><button class="btn btn-primary" id="ent-ok">创建</button>`,
      (layer) => {
        const inp = layer.querySelector('#ent-name');
        inp.focus();
        layer.querySelectorAll('[data-sw]').forEach((b) => {
          b.onclick = () => {
            pickedColor = b.dataset.sw;
            layer.querySelectorAll('[data-sw]').forEach((x) => x.classList.toggle('active', x === b));
          };
        });
        layer.querySelector('#ent-cancel').onclick = closeModal;
        const submit = () => {
          const name = inp.value.trim();
          if (!name) { inp.focus(); return; }
          if (kind === 'list') {
            const l = { id: Store.uid('list'), name, color: pickedColor, order: state.lists.length, updatedAt: Date.now() };
            state.lists.push(l);
            ui.sidebarView = 'list:' + l.id;
          } else {
            const tg = { id: Store.uid('tag'), name, color: pickedColor };
            state.tags.push(tg);
            ui.sidebarView = 'tag:' + tg.id;
          }
          saveState({ immediate: true });
          closeModal();
          render();
          toast(`${kind === 'list' ? '清单' : '标签'}「${name}」已创建`);
        };
        layer.querySelector('#ent-ok').onclick = submit;
        inp.onkeydown = (e) => { if (e.key === 'Enter') submit(); };
      }
    );
  }

  function openImportWizard() {
    const defList = ui.sidebarView.startsWith('list:') ? ui.sidebarView.slice(5) : 'inbox';
    Pickers.openImportModal({
      state,
      defaultListId: defList,
      openModal,
      closeModal,
      toast,
      Dates,
      Store,
      Importers,
      Icons,
      onImported: (res) => {
        saveState({ immediate: true });
        render();
        toast(
          res.added
            ? `导入完成：新增 ${res.added} 条` + (res.skipped ? `，跳过重复 ${res.skipped} 条` : '')
            : `没有新增任务（跳过 ${res.skipped} 条重复项）`
        );
      },
    });
  }

  function downloadFile(filename, content, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  async function openSettingsModal() {
    if (API && API.getAutoLaunch) {
      try {
        const al = await API.getAutoLaunch();
        state.settings.autoLaunch = !!al.openAtLogin;
        state.settings.autoLaunchWidgetOnly = !!al.widgetOnly;
      } catch (_) {}
    }
    const st = state.settings;
    const stamp = Dates.todayStr().replace(/-/g, '');
    openModal(
      '设置与数据管理',
      `
        <div class="setting-sec">
          <h4>系统与开机自启</h4>
          ${API ? `
            <div class="setting-row">
              <span>开机自动启动 DeskList <span id="set-al-status" style="font-size:11.5px;color:${st.autoLaunch ? 'var(--success)' : 'var(--text-muted)'};margin-left:6px;">${st.autoLaunch ? '已开启' : '未开启'}</span></span>
              <input type="checkbox" id="set-auto-launch"${st.autoLaunch ? ' checked' : ''} />
            </div>
            <div class="setting-row">
              <span>开机时静默驻留托盘并显示桌面挂件</span>
              <input type="checkbox" id="set-auto-launch-widget"${st.autoLaunchWidgetOnly ? ' checked' : ''}${st.autoLaunch ? '' : ' disabled'} />
            </div>
          ` : `
            <div class="setting-row" style="color:var(--text-muted);font-size:12px;">
              <span>当前为浏览器模式；运行 Windows 桌面版即可启用开机自启动与系统托盘。</span>
            </div>
          `}
        </div>

        <div class="setting-sec">
          <h4>外观与界面</h4>
          <div class="setting-row">
            <span>界面主题</span>
            <div class="seg-ctrl">
              <button class="${st.theme !== 'dark' ? 'active' : ''}" id="set-theme-light">浅色</button>
              <button class="${st.theme === 'dark' ? 'active' : ''}" id="set-theme-dark">深色</button>
            </div>
          </div>
          <div class="setting-row">
            <span>左上角徽章文字</span>
            <input type="text" id="set-badge" value="${esc(st.userBadge || '演')}" maxlength="2" style="width:90px;text-align:center;" />
          </div>
          <div class="setting-row">
            <span>清单内保留显示已完成项</span>
            <input type="checkbox" id="set-show-done"${st.showCompletedInLists ? ' checked' : ''} />
          </div>
        </div>

        <div class="setting-sec">
          <h4>强提醒弹窗与微信推送（免费渠道）</h4>
          ${API ? `
            <div class="setting-row">
              <span>到点弹出置顶强提醒窗（点「已知晓」才消失）</span>
              <input type="checkbox" id="set-rem-popup"${st.reminderPopup !== false ? ' checked' : ''} />
            </div>
            <div class="setting-row">
              <span>强提醒提示音策略</span>
              <select id="set-rem-sound" style="padding:5px 8px;border-radius:7px;border:1px solid var(--border-input);background:var(--bg-input);font-size:12.5px;">
                <option value="once"${(st.reminderSound || 'once') === 'once' ? ' selected' : ''}>弹出响一次，之后静音常驻（默认）</option>
                <option value="repeat"${st.reminderSound === 'repeat' ? ' selected' : ''}>每 2 分钟轻响一次直到已知晓</option>
                <option value="mute"${st.reminderSound === 'mute' ? ' selected' : ''}>完全静音，仅置顶常驻弹窗</option>
              </select>
            </div>
            <div class="setting-row">
              <span>微信到点推送渠道（免费）</span>
              <select id="set-wx-channel" style="width:248px;padding:5px 8px;border-radius:7px;border:1px solid var(--border-input);background:var(--bg-input);font-size:12px;">
                <option value="none"${(st.wechatChannel || 'none') === 'none' ? ' selected' : ''}>关闭微信推送</option>
                <option value="pushplus"${st.wechatChannel === 'pushplus' ? ' selected' : ''}>PushPlus 推送加（个人微信，免费 200条/天）</option>
                <option value="wxpusher"${st.wechatChannel === 'wxpusher' ? ' selected' : ''}>WxPusher 极简推送（个人微信，免费开源）</option>
                <option value="wecom"${st.wechatChannel === 'wecom' ? ' selected' : ''}>企业微信群机器人（官方永久免费）</option>
                <option value="serverchan"${st.wechatChannel === 'serverchan' ? ' selected' : ''}>Server酱 Turbo（个人微信，免费 5条/天）</option>
                <option value="custom"${st.wechatChannel === 'custom' ? ' selected' : ''}>通用自定义 Webhook（飞书 / 钉钉等）</option>
              </select>
            </div>
            <div class="setting-row" id="set-wx-secret-row" style="${(st.wechatChannel || 'none') === 'none' ? 'display:none;' : ''}">
              <span id="set-wx-secret-lbl">推送密钥 / Webhook</span>
              <input type="password" id="set-wx-secret" value="${esc(st.wechatSecret || '')}" placeholder="粘贴 Token / SPT / Webhook（仅存本机）" />
            </div>
            <div id="set-wx-hint" style="font-size:11.5px;color:var(--text-muted);line-height:1.6;margin:-2px 0 8px;"></div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;">
              <button class="btn btn-secondary" id="set-test-rem">${Icons.svg('alarm', 14)}测试桌面「已知晓」弹窗</button>
              <button class="btn btn-secondary" id="set-test-wx">${Icons.svg('bell', 14)}发送微信测试推送</button>
            </div>
          ` : `
            <div class="setting-row" style="color:var(--text-muted);font-size:12px;">
              <span>请使用 Windows 桌面版以启用置顶「已知晓」强提醒窗与微信推送。</span>
            </div>
          `}
        </div>

        <div class="setting-sec">
          <h4>Windows 桌面挂件</h4>
          <div class="setting-row">
            <span>挂件不透明度 (<span id="set-w-alpha-v">${st.widgetOpacity || 88}%</span>)</span>
            <input type="range" id="set-w-alpha" min="25" max="100" value="${st.widgetOpacity || 88}" />
          </div>
          <div class="setting-row">
            <span>挂件磨砂模糊 (<span id="set-w-blur-v">${st.widgetBlur != null ? st.widgetBlur : 20}px</span>)</span>
            <input type="range" id="set-w-blur" min="0" max="40" step="2" value="${st.widgetBlur != null ? st.widgetBlur : 20}" />
          </div>
          <div class="setting-row">
            <span>挂件深色磨砂卡片</span>
            <input type="checkbox" id="set-w-dark"${st.widgetDark ? ' checked' : ''} />
          </div>
          ${API ? `
            <div class="setting-row">
              <span>挂件位置与嵌入模式（${esc(ui.widgetState.win32Mode)}）</span>
              <button class="btn btn-secondary" id="set-reset-wpos">重置挂件位置</button>
            </div>
          ` : ''}
        </div>

        <div class="setting-sec">
          <h4>导出、导入与备份</h4>
          <div style="display:flex;flex-wrap:wrap;gap:8px;">
            <button class="btn btn-primary" id="set-imp-wizard">${Icons.svg('upload', 14)}多格式导入（滴答 CSV / ICS / 文本 / JSON）</button>
            <button class="btn btn-secondary" id="set-exp-json">${Icons.svg('download', 14)}导出 JSON</button>
            <button class="btn btn-secondary" id="set-exp-csv">${Icons.svg('download', 14)}导出 CSV</button>
            <button class="btn btn-secondary" id="set-exp-ics">${Icons.svg('download', 14)}导出日历 .ics</button>
          </div>
        </div>

        <div class="setting-sec">
          <h4>快捷操作与危险区</h4>
          <div style="font-size:12px;color:var(--text-muted);line-height:1.8;margin-bottom:10px;">
            全局快捷键：<code>Ctrl+Alt+D</code> 切换桌面挂件 · <code>Ctrl+Alt+L</code> 挂件鼠标穿透/解锁 · <code>Ctrl+Alt+N</code> 快速新建任务 · <code>Ctrl+K</code> 全局搜索
          </div>
          <div style="display:flex;gap:8px;">
            <button class="btn btn-danger" id="set-clear-all">清空全部待办</button>
            <button class="btn btn-secondary" id="set-reset-demo">恢复演示数据</button>
          </div>
        </div>
      `,
      `<button class="btn btn-primary" id="set-close">完成</button>`,
      (layer) => {
        layer.querySelector('#set-close').onclick = closeModal;
        layer.querySelector('#set-theme-light').onclick = () => { state.settings.theme = 'light'; applyTheme(); saveState(); openSettingsModal(); render(); };
        layer.querySelector('#set-theme-dark').onclick = () => { state.settings.theme = 'dark'; applyTheme(); saveState(); openSettingsModal(); render(); };
        layer.querySelector('#set-badge').oninput = (e) => { state.settings.userBadge = e.target.value.trim() || '演'; saveState(); render(); };
        layer.querySelector('#set-show-done').onchange = (e) => { state.settings.showCompletedInLists = e.target.checked; saveState(); render(); };

        layer.querySelector('#set-w-alpha').oninput = (e) => {
          state.settings.widgetOpacity = Number(e.target.value);
          layer.querySelector('#set-w-alpha-v').textContent = state.settings.widgetOpacity + '%';
          saveState();
        };
        layer.querySelector('#set-w-blur').oninput = (e) => {
          state.settings.widgetBlur = Number(e.target.value);
          layer.querySelector('#set-w-blur-v').textContent = state.settings.widgetBlur + 'px';
          saveState();
        };
        layer.querySelector('#set-w-dark').onchange = (e) => { state.settings.widgetDark = e.target.checked; saveState(); };

        const autoLaunch = layer.querySelector('#set-auto-launch');
        const autoLaunchWidget = layer.querySelector('#set-auto-launch-widget');
        const syncAutoLaunch = async (enabled, widgetOnly) => {
          state.settings.autoLaunch = !!enabled;
          state.settings.autoLaunchWidgetOnly = !!widgetOnly;
          saveState();
          if (autoLaunchWidget) autoLaunchWidget.disabled = !enabled;
          const badge = layer.querySelector('#set-al-status');
          if (API && API.setAutoLaunch) {
            const res = await API.setAutoLaunch(enabled, widgetOnly);
            if (res && res.ok) {
              state.settings.autoLaunch = !!res.openAtLogin;
              state.settings.autoLaunchWidgetOnly = !!res.widgetOnly;
              if (badge) {
                badge.textContent = res.openAtLogin ? '已开启' : '未开启';
                badge.style.color = res.openAtLogin ? 'var(--success)' : 'var(--text-muted)';
              }
              toast(res.openAtLogin ? (res.widgetOnly ? '已开启开机静默启动桌面挂件' : '已开启开机自动启动 DeskList') : '已关闭开机自动启动');
            } else {
              toast('设置开机自启动失败：' + ((res && res.error) || '请以常规桌面版运行'));
            }
          }
        };
        if (autoLaunch) {
          autoLaunch.onchange = (e) => syncAutoLaunch(e.target.checked, autoLaunchWidget ? autoLaunchWidget.checked : false);
        }
        if (autoLaunchWidget) {
          autoLaunchWidget.onchange = (e) => syncAutoLaunch(autoLaunch ? autoLaunch.checked : true, e.target.checked);
        }
        const resetWpos = layer.querySelector('#set-reset-wpos');
        if (resetWpos) resetWpos.onclick = () => { if (API && API.resetWidgetPosition) API.resetWidgetPosition(); toast('已重置挂件位置'); };

        // Persistent reminder & free WeChat push bindings
        const remPopup = layer.querySelector('#set-rem-popup');
        const remSound = layer.querySelector('#set-rem-sound');
        const wxChannel = layer.querySelector('#set-wx-channel');
        const wxSecretRow = layer.querySelector('#set-wx-secret-row');
        const wxSecret = layer.querySelector('#set-wx-secret');
        const wxHint = layer.querySelector('#set-wx-hint');
        const WX_HINTS = {
          none: '开启后，每条设了提醒的待办到点时将自动推送消息到你的微信（密钥仅存在本机，绝不上传代码库）。',
          pushplus: '免费获取：微信扫码登录 pushplus.plus 关注服务号 → 复制页面上的 Token 填入上方即可（免费 200 条/天）。',
          wxpusher: '免费获取：微信扫码登录 wxpusher.zjiecode.com → 极简推送（SPT）复制 SPT_ 开头的密钥填入即可。',
          wecom: '官方永久免费：在个人企业微信群添加「群机器人」→ 复制 Webhook URL 或 key 填入（配合企微“微信插件”可在个人微信直收）。',
          serverchan: '免费获取：微信扫码登录 sct.ftqq.com 绑定方糖服务号 → 复制 SendKey 填入即可（免费 5 条/天）。',
          custom: '填写任意支持 POST JSON 的 https:// Webhook URL（如飞书/钉钉机器人或自建转发服务）。',
        };
        const refreshWxHint = () => {
          const ch = (wxChannel && wxChannel.value) || 'none';
          if (wxSecretRow) wxSecretRow.style.display = ch === 'none' ? 'none' : '';
          if (wxHint) wxHint.textContent = WX_HINTS[ch] || '';
        };
        refreshWxHint();
        if (remPopup) remPopup.onchange = (e) => { state.settings.reminderPopup = e.target.checked; saveState({ immediate: true }); };
        if (remSound) remSound.onchange = (e) => { state.settings.reminderSound = e.target.value; saveState({ immediate: true }); };
        if (wxChannel) {
          wxChannel.onchange = (e) => {
            state.settings.wechatChannel = e.target.value;
            saveState({ immediate: true });
            refreshWxHint();
          };
        }
        if (wxSecret) wxSecret.onchange = (e) => { state.settings.wechatSecret = e.target.value.trim(); saveState({ immediate: true }); };

        const testRemBtn = layer.querySelector('#set-test-rem');
        if (testRemBtn && API && API.testDesktopReminder) {
          testRemBtn.onclick = () => { API.testDesktopReminder(); toast('已弹出常驻强提醒测试窗'); };
        }
        const testWxBtn = layer.querySelector('#set-test-wx');
        if (testWxBtn && API && API.testWeChatPush) {
          testWxBtn.onclick = async () => {
            const ch = (wxChannel && wxChannel.value) || state.settings.wechatChannel;
            const sec = (wxSecret && wxSecret.value.trim()) || state.settings.wechatSecret;
            if (!ch || ch === 'none' || !sec) {
              toast('请先选择微信推送渠道并填入对应的 Token / Webhook');
              return;
            }
            state.settings.wechatChannel = ch;
            state.settings.wechatSecret = sec;
            saveState({ immediate: true });
            testWxBtn.disabled = true;
            toast('正在发送微信测试推送…');
            try {
              const res = await API.testWeChatPush({ channel: ch, secret: sec });
              toast(res && res.ok ? '微信测试推送成功，请查看微信消息！' : ((res && res.message) || '微信推送失败'));
            } finally {
              testWxBtn.disabled = false;
            }
          };
        }

        layer.querySelector('#set-imp-wizard').onclick = () => { closeModal(); openImportWizard(); };
        layer.querySelector('#set-exp-json').onclick = () => { downloadFile(`DeskList-${stamp}.json`, Store.exportToJSON(state), 'application/json'); toast('已导出 JSON'); };
        layer.querySelector('#set-exp-csv').onclick = () => { downloadFile(`DeskList-${stamp}.csv`, Store.exportToCSV(state), 'text/csv'); toast('已导出 CSV'); };
        layer.querySelector('#set-exp-ics').onclick = () => { downloadFile(`DeskList-${stamp}.ics`, Store.exportToICS(state), 'text/calendar'); toast('已导出 .ics 日历文件'); };

        // Two-step confirmation for clearing all tasks (no window.confirm)
        const clrBtn = layer.querySelector('#set-clear-all');
        clrBtn.onclick = () => {
          const now = Date.now();
          if (now - ui.clearArmedAt > 4000) {
            ui.clearArmedAt = now;
            clrBtn.textContent = '再点一次确认清空';
            setTimeout(() => { if (ui.clearArmedAt === now) { ui.clearArmedAt = 0; clrBtn.textContent = '清空全部待办'; } }, 4000);
            return;
          }
          const n = state.tasks.length;
          state.tasks = [];
          ui.selectedTaskId = null;
          ui.clearArmedAt = 0;
          saveState({ immediate: true });
          closeModal();
          render();
          toast(n ? `已清空 ${n} 条任务` : '任务列表本来就是空的');
        };

        layer.querySelector('#set-reset-demo').onclick = () => {
          const prevTheme = state.settings.theme;
          state = Store.createDefaultState();
          state.settings.theme = prevTheme;
          ui.selectedTaskId = 't_life_1';
          saveState({ immediate: true });
          closeModal();
          render();
          toast('已恢复默认演示数据');
        };
      }
    );
  }

  /* ======================== KEYBOARD SHORTCUTS ======================== */

  function bindGlobalShortcuts() {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closePopover();
        closeModal();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        ui.mainTab = 'search';
        render();
        setTimeout(() => { const s = document.getElementById('search-input'); if (s) s.focus(); }, 30);
        return;
      }
      const tag = (e.target && e.target.tagName) || '';
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (!typing && !isWidgetMode && e.key.toLowerCase() === 'n' && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        ui.mainTab = 'tasks';
        render();
        setTimeout(() => { const q = document.getElementById('quick-add-input'); if (q) q.focus(); }, 30);
      }
    });
  }

  bootstrap();
})();
