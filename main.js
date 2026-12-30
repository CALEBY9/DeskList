'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  app,
  BrowserWindow,
  ipcMain,
  Tray,
  Menu,
  nativeImage,
  screen,
  globalShortcut,
  Notification,
} = require('electron');
const win32Desktop = require('./scripts/win32-desktop');
const notifier = require('./scripts/notifier');
const Dates = require('./src/dates');
const Store = require('./src/store');

const IS_SMOKE_TEST = process.argv.includes('--smoke-test');
const APP_TITLE = 'DeskList';

if (IS_SMOKE_TEST) {
  app.setPath('userData', path.join(os.tmpdir(), `desklist-smoke-${process.pid}`));
}

let mainWin = null;
let widgetWin = null;
let reminderWin = null;
let activeReminders = [];
let reminderLoopId = null;
let tray = null;
let isQuitting = false;

const widgetState = {
  visible: false,
  clickThrough: false,
  desktopLayer: true,
  win32Mode: 'init',
};

if (!IS_SMOKE_TEST) {
  const gotLock = app.requestSingleInstanceLock();
  if (!gotLock) {
    app.quit();
    process.exit(0);
  }
  app.on('second-instance', () => showMainWindow());
}

/* ======================== ATOMIC LOCAL STORAGE ======================== */

function dataFilePath() {
  return path.join(app.getPath('userData'), 'desklist-data.json');
}

function boundsFilePath() {
  return path.join(app.getPath('userData'), 'desklist-bounds.json');
}

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (_) {
    return null;
  }
}

function writeJsonAtomic(filePath, obj) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = filePath + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function loadBounds() {
  return readJsonSafe(boundsFilePath()) || {};
}

function saveBounds(key, bounds) {
  try {
    const all = loadBounds();
    all[key] = bounds;
    writeJsonAtomic(boundsFilePath(), all);
  } catch (_) {
    // non-fatal
  }
}

function defaultWidgetBounds() {
  const wa = screen.getPrimaryDisplay().workArea;
  const width = 376;
  const height = Math.min(580, Math.max(440, wa.height - 96));
  const x = Math.max(wa.x + 12, wa.x + wa.width - width - 24);
  const y = wa.y + 24;
  return { x, y, width, height };
}

function iconPath(name) {
  const unpacked = path.join(__dirname.replace('app.asar', 'app.asar.unpacked'), 'assets', name);
  if (fs.existsSync(unpacked)) return unpacked;
  return path.join(__dirname, 'assets', name);
}

function buildWindowIcon() {
  const ico = iconPath('icon.ico');
  if (process.platform === 'win32' && fs.existsSync(ico)) {
    return nativeImage.createFromPath(ico);
  }
  const png = iconPath('icon.png');
  return fs.existsSync(png) ? nativeImage.createFromPath(png) : undefined;
}

function broadcastWidgetState() {
  const payload = Object.assign({}, widgetState);
  for (const win of [mainWin, widgetWin]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('widget:state', payload);
    }
  }
  refreshTrayMenu();
}

/* ======================== MAIN WINDOW ======================== */

function createMainWindow() {
  const saved = loadBounds().main;
  const opts = {
    width: (saved && saved.width) || 1240,
    height: (saved && saved.height) || 780,
    minWidth: 880,
    minHeight: 560,
    title: APP_TITLE,
    backgroundColor: '#FFFFFF',
    autoHideMenuBar: true,
    show: false,
    icon: buildWindowIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  };
  if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
    opts.x = saved.x;
    opts.y = saved.y;
  }

  mainWin = new BrowserWindow(opts);
  const winIcon = buildWindowIcon();
  if (winIcon && !winIcon.isEmpty()) mainWin.setIcon(winIcon);
  mainWin.loadFile(path.join(__dirname, 'index.html'));

  mainWin.once('ready-to-show', () => {
    if (!IS_SMOKE_TEST && !process.argv.includes('--widget-only')) {
      mainWin.show();
    }
  });

  mainWin.on('resized', () => {
    if (mainWin && !mainWin.isDestroyed() && !mainWin.isMaximized()) {
      saveBounds('main', mainWin.getBounds());
    }
  });
  mainWin.on('moved', () => {
    if (mainWin && !mainWin.isDestroyed() && !mainWin.isMaximized()) {
      saveBounds('main', mainWin.getBounds());
    }
  });

  mainWin.on('close', (e) => {
    if (!isQuitting && !IS_SMOKE_TEST) {
      e.preventDefault();
      mainWin.hide();
    }
  });

  mainWin.on('closed', () => {
    mainWin = null;
  });
}

function showMainWindow() {
  if (!mainWin || mainWin.isDestroyed()) {
    createMainWindow();
  }
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}

/* ======================== DESKTOP EMBEDDED WIDGET ======================== */

function createWidgetWindow() {
  if (widgetWin && !widgetWin.isDestroyed()) return widgetWin;
  const saved = loadBounds().widget;
  const def = defaultWidgetBounds();
  const bounds = saved && Number.isFinite(saved.x) && Number.isFinite(saved.y) ? saved : def;

  widgetWin = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width || def.width,
    height: bounds.height || def.height,
    minWidth: 310,
    minHeight: 360,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    hasShadow: false,
    resizable: true,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  widgetWin.loadFile(path.join(__dirname, 'index.html'), { query: { widget: '1' } });

  widgetWin.once('ready-to-show', () => {
    applyWidgetLayer();
    if (!IS_SMOKE_TEST) {
      widgetWin.showInactive();
    }
    widgetState.visible = true;
    broadcastWidgetState();
  });

  widgetWin.on('moved', () => {
    if (widgetWin && !widgetWin.isDestroyed()) {
      saveBounds('widget', widgetWin.getBounds());
      if (widgetState.desktopLayer) win32Desktop.sendToBottom(widgetWin);
    }
  });

  widgetWin.on('resized', () => {
    if (widgetWin && !widgetWin.isDestroyed()) {
      saveBounds('widget', widgetWin.getBounds());
    }
  });

  widgetWin.on('blur', () => {
    if (widgetState.desktopLayer && widgetWin && !widgetWin.isDestroyed()) {
      win32Desktop.sendToBottom(widgetWin);
    }
  });

  widgetWin.on('closed', () => {
    widgetWin = null;
    widgetState.visible = false;
    widgetState.clickThrough = false;
    broadcastWidgetState();
  });

  return widgetWin;
}

function applyWidgetLayer() {
  if (!widgetWin || widgetWin.isDestroyed()) return;
  if (widgetState.desktopLayer && process.platform === 'win32') {
    widgetWin.setAlwaysOnTop(false);
    const res = win32Desktop.attachToDesktop(widgetWin);
    widgetState.win32Mode = res.ok ? `win32-desktop (${res.hostHwnd})` : `fallback (${res.reason})`;
  } else {
    if (process.platform === 'win32') {
      win32Desktop.detachFromDesktop(widgetWin, !widgetState.desktopLayer);
    }
    widgetWin.setAlwaysOnTop(!widgetState.desktopLayer, 'floating');
    widgetState.win32Mode = widgetState.desktopLayer ? 'standard' : 'floating-top';
  }
}

function toggleWidgetVisibility() {
  if (!widgetWin || widgetWin.isDestroyed()) {
    createWidgetWindow();
    return;
  }
  if (widgetWin.isVisible()) {
    widgetWin.hide();
    widgetState.visible = false;
  } else {
    applyWidgetLayer();
    widgetWin.showInactive();
    widgetState.visible = true;
  }
  broadcastWidgetState();
}

function setWidgetClickThrough(locked) {
  widgetState.clickThrough = !!locked;
  if (widgetWin && !widgetWin.isDestroyed()) {
    if (widgetState.clickThrough) {
      widgetWin.setIgnoreMouseEvents(true, { forward: true });
    } else {
      widgetWin.setIgnoreMouseEvents(false);
    }
  }
  broadcastWidgetState();
}

function resetWidgetPosition() {
  const def = defaultWidgetBounds();
  saveBounds('widget', def);
  if (widgetWin && !widgetWin.isDestroyed()) {
    widgetWin.setBounds(def);
    if (widgetState.desktopLayer) win32Desktop.sendToBottom(widgetWin);
  }
}

/* ======================== SYSTEM TRAY & SHORTCUTS ======================== */

function buildTrayIcon() {
  const p = iconPath('tray-icon.png');
  if (fs.existsSync(p)) {
    return nativeImage.createFromPath(p);
  }
  return nativeImage.createEmpty();
}

function getAutoLaunchState() {
  const saved = loadBounds().autoLaunch || {};
  const widgetOnly = !!saved.widgetOnly;
  if (process.platform !== 'win32' && process.platform !== 'darwin') {
    return { openAtLogin: false, widgetOnly, isPackaged: app.isPackaged };
  }
  try {
    const args = widgetOnly ? ['--widget-only'] : [];
    const cur = app.getLoginItemSettings({ path: process.execPath, args });
    const alt = app.getLoginItemSettings({ path: process.execPath, args: widgetOnly ? [] : ['--widget-only'] });
    return {
      openAtLogin: !!(cur.openAtLogin || alt.openAtLogin),
      widgetOnly: alt.openAtLogin ? !widgetOnly : widgetOnly,
      isPackaged: app.isPackaged,
    };
  } catch (_) {
    return { openAtLogin: !!saved.openAtLogin, widgetOnly, isPackaged: app.isPackaged };
  }
}

function applyAutoLaunch(enabled, widgetOnly) {
  const openAtLogin = !!enabled;
  const silentWidget = !!widgetOnly;
  try {
    // Clear both arg variants first so stale entries are never left behind
    app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args: [] });
    app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args: ['--widget-only'] });
    if (openAtLogin) {
      app.setLoginItemSettings({
        openAtLogin: true,
        path: process.execPath,
        args: silentWidget ? ['--widget-only'] : [],
      });
    }
    saveBounds('autoLaunch', { openAtLogin, widgetOnly: silentWidget });
    const verified = getAutoLaunchState();
    refreshTrayMenu();
    for (const win of [mainWin, widgetWin]) {
      if (win && !win.isDestroyed()) {
        win.webContents.send('app:auto-launch-changed', verified);
      }
    }
    return Object.assign({ ok: true }, verified);
  } catch (err) {
    return { ok: false, error: err.message, openAtLogin: false, widgetOnly: silentWidget };
  }
}

function refreshTrayMenu() {
  if (!tray) return;
  const auto = getAutoLaunchState();
  const menu = Menu.buildFromTemplate([
    { label: '打开 DeskList 主窗口', click: () => showMainWindow() },
    {
      label: widgetState.visible ? '隐藏桌面挂件 (Ctrl+Alt+D)' : '显示桌面挂件 (Ctrl+Alt+D)',
      click: () => toggleWidgetVisibility(),
    },
    {
      label: widgetState.clickThrough ? '解除挂件鼠标穿透 (Ctrl+Alt+L)' : '开启挂件鼠标穿透 (Ctrl+Alt+L)',
      enabled: widgetState.visible,
      click: () => setWidgetClickThrough(!widgetState.clickThrough),
    },
    {
      label: '嵌入桌面层（防 Win+D 最小化）',
      type: 'checkbox',
      checked: widgetState.desktopLayer,
      click: (item) => {
        widgetState.desktopLayer = !!item.checked;
        applyWidgetLayer();
        broadcastWidgetState();
      },
    },
    { label: '重置挂件位置', click: () => resetWidgetPosition() },
    { type: 'separator' },
    {
      label: '开机自动启动 DeskList',
      type: 'checkbox',
      checked: auto.openAtLogin,
      click: (item) => applyAutoLaunch(item.checked, auto.widgetOnly),
    },
    {
      label: '开机时静默启动桌面挂件',
      type: 'checkbox',
      checked: auto.widgetOnly,
      enabled: auto.openAtLogin,
      click: (item) => applyAutoLaunch(true, item.checked),
    },
    { type: 'separator' },
    {
      label: '彻底退出 DeskList',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  if (IS_SMOKE_TEST) return;
  tray = new Tray(buildTrayIcon());
  tray.setToolTip('DeskList — 本地待办清单与桌面日历');
  tray.on('click', () => showMainWindow());
  tray.on('double-click', () => showMainWindow());
  refreshTrayMenu();
}

function registerShortcuts() {
  if (IS_SMOKE_TEST) return;
  globalShortcut.register('CommandOrControl+Alt+D', () => toggleWidgetVisibility());
  globalShortcut.register('CommandOrControl+Alt+L', () => {
    if (widgetWin && !widgetWin.isDestroyed() && widgetWin.isVisible()) {
      setWidgetClickThrough(!widgetState.clickThrough);
    }
  });
  const focusQuickAdd = () => {
    showMainWindow();
    if (mainWin && !mainWin.isDestroyed()) {
      mainWin.webContents.send('app:shortcut', 'quick-add');
    }
  };
  globalShortcut.register('CommandOrControl+Alt+N', focusQuickAdd);
  globalShortcut.register('CommandOrControl+Shift+A', focusQuickAdd);
}

/* ======================== IPC HANDLERS ======================== */

function registerIpc() {
  ipcMain.handle('store:load', () => readJsonSafe(dataFilePath()));

  ipcMain.handle('store:save', (evt, payload) => {
    if (!payload || typeof payload !== 'object') return { ok: false };
    writeJsonAtomic(dataFilePath(), payload);
    // Sync to the sibling window
    for (const win of [mainWin, widgetWin]) {
      if (win && !win.isDestroyed() && win.webContents.id !== evt.sender.id) {
        win.webContents.send('store:changed', payload);
      }
    }
    return { ok: true };
  });

  ipcMain.handle('widget:toggle', () => {
    toggleWidgetVisibility();
    return Object.assign({}, widgetState);
  });

  ipcMain.handle('widget:hide', () => {
    if (widgetWin && !widgetWin.isDestroyed()) {
      widgetWin.hide();
      widgetState.visible = false;
      broadcastWidgetState();
    }
    return Object.assign({}, widgetState);
  });

  ipcMain.handle('widget:reset-pos', () => {
    resetWidgetPosition();
    return { ok: true };
  });

  ipcMain.handle('widget:set-click-through', (_evt, locked) => {
    setWidgetClickThrough(locked);
    return Object.assign({}, widgetState);
  });

  ipcMain.on('widget:hover-unlock', (_evt, hovering) => {
    if (!widgetState.clickThrough || !widgetWin || widgetWin.isDestroyed()) return;
    if (hovering) {
      widgetWin.setIgnoreMouseEvents(false);
    } else {
      widgetWin.setIgnoreMouseEvents(true, { forward: true });
    }
  });

  ipcMain.handle('widget:set-desktop-layer', (_evt, enabled) => {
    widgetState.desktopLayer = !!enabled;
    applyWidgetLayer();
    broadcastWidgetState();
    return Object.assign({}, widgetState);
  });

  ipcMain.handle('widget:get-state', () => Object.assign({}, widgetState));

  ipcMain.handle('main:show', () => {
    showMainWindow();
    return { ok: true };
  });

  ipcMain.handle('app:notify', (_evt, { title, body }) => {
    if (Notification.isSupported()) {
      new Notification({ title: title || APP_TITLE, body: body || '' }).show();
    }
    return { ok: true };
  });

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    userData: app.getPath('userData'),
    win32Probe: win32Desktop.probeCapability(),
  }));

  ipcMain.handle('app:get-auto-launch', () => getAutoLaunchState());

  ipcMain.handle('app:set-auto-launch', (_evt, payload) => {
    if (typeof payload === 'boolean') {
      const cur = getAutoLaunchState();
      return applyAutoLaunch(payload, cur.widgetOnly);
    }
    const opts = payload || {};
    return applyAutoLaunch(!!opts.openAtLogin, !!opts.widgetOnly);
  });

  // Persistent reminder popup & WeChat push IPC
  ipcMain.handle('reminder:get-items', () => buildReminderPayload(false));

  ipcMain.handle('reminder:ack', (_evt, id) => {
    activeReminders = activeReminders.filter((it) => it.id !== id);
    syncReminderWindow(false);
    return { ok: true, remaining: activeReminders.length };
  });

  ipcMain.handle('reminder:ack-all', () => {
    activeReminders = [];
    syncReminderWindow(false);
    return { ok: true };
  });

  ipcMain.handle('reminder:complete', (_evt, id) => {
    const raw = readJsonSafe(dataFilePath());
    if (raw) {
      const st = Store.normalizeState(raw);
      const res = Store.toggleTaskComplete(st, id);
      if (res.task) {
        if (res.task.status !== 'done') {
          // Ensure completion even if toggled
          res.task.status = 'done';
          res.task.completedAt = Date.now();
        }
        res.task.snoozeUntil = null;
        writeJsonAtomic(dataFilePath(), st);
        broadcastStoreData(st);
      }
    }
    activeReminders = activeReminders.filter((it) => it.id !== id);
    syncReminderWindow(false);
    return { ok: true };
  });

  ipcMain.handle('reminder:snooze', (_evt, { id, minutes }) => {
    const mins = Math.max(1, Number(minutes) || 5);
    const raw = readJsonSafe(dataFilePath());
    if (raw) {
      const st = Store.normalizeState(raw);
      const task = st.tasks.find((t) => t.id === id);
      if (task && task.status === 'active') {
        task.snoozeUntil = Date.now() + mins * 60000;
        task.updatedAt = Date.now();
        writeJsonAtomic(dataFilePath(), st);
        broadcastStoreData(st);
      }
    }
    activeReminders = activeReminders.filter((it) => it.id !== id);
    syncReminderWindow(false);
    return { ok: true };
  });

  ipcMain.handle('reminder:test-desktop', () => {
    const raw = readJsonSafe(dataFilePath());
    const st = raw ? Store.normalizeState(raw) : Store.createDefaultState();
    const now = new Date();
    const testItem = {
      id: 'test_' + Date.now(),
      title: '测试常驻强提醒：请点击「已知晓」关闭此弹窗',
      date: Dates.fmtDate(now),
      time: `${Dates.pad2(now.getHours())}:${Dates.pad2(now.getMinutes())}`,
      listName: '提醒测试',
      listColor: '#4772FA',
      priority: 3,
      repeatLabel: '',
      notes: '此弹窗会一直置顶停留，直到你主动点击「已知晓」按钮。',
      wechatStatus: '',
      wechatMsg: '',
      isTest: true,
    };
    activeReminders = activeReminders.filter((x) => !x.isTest).concat([testItem]);
    openOrUpdateReminderWindow(st.settings, true);
    return { ok: true };
  });

  ipcMain.handle('reminder:test-wechat', async (_evt, cfg) => {
    const now = new Date();
    const sampleTask = {
      id: 'wx_test',
      title: 'DeskList 微信提醒通道连通性测试',
      date: Dates.fmtDate(now),
      time: `${Dates.pad2(now.getHours())}:${Dates.pad2(now.getMinutes())}`,
      priority: 2,
      remindOffset: 0,
      repeat: '',
      notes: '收到这条消息说明 DeskList 到点微信提醒已配置成功！',
      subtasks: [],
    };
    return notifier.sendWeChatReminder(cfg, sampleTask, '系统测试');
  });
}

/* ======================== PERSISTENT REMINDER ENGINE ======================== */

function broadcastStoreData(payload) {
  for (const win of [mainWin, widgetWin]) {
    if (win && !win.isDestroyed()) {
      win.webContents.send('store:changed', payload);
    }
  }
}

function buildReminderPayload(playSound) {
  const raw = readJsonSafe(dataFilePath());
  const st = raw ? Store.normalizeState(raw) : null;
  const settings = (st && st.settings) || {};
  return {
    theme: settings.theme || 'light',
    soundMode: settings.reminderSound || 'once',
    playSound: !!playSound,
    items: activeReminders.slice(),
  };
}

function computeReminderBounds(itemCount) {
  const wa = screen.getPrimaryDisplay().workArea;
  const width = 412;
  const height = Math.min(540, Math.max(255, 130 + itemCount * 155));
  return {
    x: Math.max(wa.x + 12, wa.x + wa.width - width - 20),
    y: Math.max(wa.y + 12, wa.y + wa.height - height - 20),
    width,
    height,
  };
}

function syncReminderWindow(playSound) {
  if (activeReminders.length === 0) {
    if (reminderWin && !reminderWin.isDestroyed()) {
      reminderWin.destroy();
      reminderWin = null;
    }
    return;
  }
  const bounds = computeReminderBounds(activeReminders.length);
  if (reminderWin && !reminderWin.isDestroyed()) {
    reminderWin.setBounds(bounds);
    reminderWin.webContents.send('reminder:update', buildReminderPayload(playSound));
    if (!IS_SMOKE_TEST) {
      reminderWin.setAlwaysOnTop(true, 'screen-saver');
      reminderWin.show();
    }
  }
}

function openOrUpdateReminderWindow(settings, playSound) {
  const bounds = computeReminderBounds(activeReminders.length);
  if (reminderWin && !reminderWin.isDestroyed()) {
    syncReminderWindow(playSound);
    return reminderWin;
  }

  reminderWin = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    minimizable: false,
    maximizable: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    hasShadow: false,
    show: false,
    icon: buildWindowIcon(),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  reminderWin.setAlwaysOnTop(true, 'screen-saver');
  reminderWin.loadFile(path.join(__dirname, 'reminder.html'));

  reminderWin.once('ready-to-show', () => {
    if (!IS_SMOKE_TEST && reminderWin && !reminderWin.isDestroyed()) {
      reminderWin.show();
      reminderWin.flashFrame(true);
    }
    if (reminderWin && !reminderWin.isDestroyed()) {
      reminderWin.webContents.send('reminder:update', buildReminderPayload(playSound));
    }
  });

  // Prevent accidental dismissal via Alt+F4 while unacknowledged reminders remain
  reminderWin.on('close', (e) => {
    if (!isQuitting && !IS_SMOKE_TEST && activeReminders.length > 0) {
      e.preventDefault();
      reminderWin.flashFrame(true);
    }
  });

  reminderWin.on('closed', () => {
    reminderWin = null;
  });

  return reminderWin;
}

function runReminderCheckOnce() {
  const raw = readJsonSafe(dataFilePath());
  if (!raw) return;
  const st = Store.normalizeState(raw);
  const dueList = notifier.findDueReminders(st, Date.now());
  if (!dueList.length) return;

  const listMap = new Map(st.lists.map((l) => [l.id, l]));
  const settings = st.settings || {};
  const useWeChat = settings.wechatChannel && settings.wechatChannel !== 'none' && String(settings.wechatSecret || '').trim();
  const usePopup = settings.reminderPopup !== false;

  for (const entry of dueList) {
    const task = entry.task;
    task.remindedAt = entry.stamp;
    task.snoozeUntil = null;
    task.updatedAt = Date.now();

    const listObj = listMap.get(task.listId) || { name: '收集箱', color: '#4772FA' };
    const cardItem = {
      id: task.id,
      title: task.title,
      date: task.date,
      time: task.time,
      listName: listObj.name,
      listColor: listObj.color,
      priority: task.priority || 0,
      repeatLabel: task.repeat ? Dates.formatRepeatLabel(task.repeat) : '',
      notes: task.notes || '',
      wechatStatus: useWeChat ? 'pending' : '',
      wechatMsg: '',
      isTest: false,
    };

    if (usePopup) {
      activeReminders = activeReminders.filter((x) => x.id !== task.id).concat([cardItem]);
    } else if (Notification.isSupported()) {
      const n = new Notification({
        title: `DeskList 待办提醒：${task.title}`,
        body: `${task.date || ''} ${task.time || ''} · ${listObj.name}`,
      });
      n.on('click', () => showMainWindow());
      n.show();
    }

    if (useWeChat) {
      notifier
        .sendWeChatReminder({ channel: settings.wechatChannel, secret: settings.wechatSecret }, task, listObj.name)
        .then((wxRes) => {
          const cur = activeReminders.find((x) => x.id === task.id);
          if (cur) {
            cur.wechatStatus = wxRes.ok ? 'sent' : 'error';
            cur.wechatMsg = wxRes.message || '';
            syncReminderWindow(false);
          }
        })
        .catch(() => {});
    }
  }

  writeJsonAtomic(dataFilePath(), st);
  broadcastStoreData(st);

  if (usePopup && activeReminders.length > 0) {
    openOrUpdateReminderWindow(settings, true);
  }
}

function startMainReminderLoop() {
  if (IS_SMOKE_TEST) return;
  clearInterval(reminderLoopId);
  setTimeout(runReminderCheckOnce, 3000);
  reminderLoopId = setInterval(runReminderCheckOnce, 10000);
}

/* ======================== SMOKE TEST HARNESS ======================== */

async function runSmokeTest() {
  const errors = [];
  const waitLoaded = (win) =>
    new Promise((resolve) => {
      win.webContents.on('console-message', (_e, level, message) => {
        if (level >= 2) errors.push(message);
      });
      win.webContents.once('did-finish-load', () => setTimeout(resolve, 450));
    });

  createMainWindow();
  await waitLoaded(mainWin);
  const mainCheck = await mainWin.webContents.executeJavaScript(`
    (function() {
      const rows = document.querySelectorAll('.task-row').length;
      const lists = document.querySelectorAll('[data-drop-list]').length;
      const hasDetail = !!document.getElementById('detail-pane');
      const hasQuickAdd = !!document.getElementById('quick-add-input');
      const noHeaderWidgetBtn = !document.getElementById('btn-hdr-widget');
      const hasRailWidgetBtn = !!document.getElementById('rail-widget');
      const hasOverdueGroup = !!document.querySelector('[data-group-key="today:overdue"]');
      const noYesterdayDone = !document.body.innerText.includes('完成昨天');
      return { rows, lists, hasDetail, hasQuickAdd, noHeaderWidgetBtn, hasRailWidgetBtn, hasOverdueGroup, noYesterdayDone, title: document.title };
    })()
  `);

  createWidgetWindow();
  await waitLoaded(widgetWin);
  applyWidgetLayer();
  const widgetCheck = await widgetWin.webContents.executeJavaScript(`
    (function() {
      const card = document.querySelector('.widget-card');
      const hideBtn = document.getElementById('w-hide-btn');
      const lockBtn = document.getElementById('w-lock-btn');
      const innerW = window.innerWidth;
      const scrollW = document.documentElement.scrollWidth;
      const hideRight = hideBtn ? Math.round(hideBtn.getBoundingClientRect().right) : 9999;
      return {
        hasCard: !!card,
        rows: document.querySelectorAll('.w-row').length,
        hasLock: !!lockBtn,
        innerW,
        scrollW,
        hideRight,
        noOverflow: scrollW <= innerW && hideRight <= innerW
      };
    })()
  `);

  activeReminders = [
    {
      id: 'smoke_rem_1',
      title: '冒烟测试常驻提醒',
      date: '2026-12-30',
      time: '15:00',
      listName: '工作项目',
      listColor: '#F59E0B',
      priority: 3,
      repeatLabel: '每天',
      notes: '验证已知晓按钮渲染',
      wechatStatus: 'sent',
      isTest: false,
    },
  ];
  openOrUpdateReminderWindow({ theme: 'light', reminderSound: 'mute' }, false);
  await waitLoaded(reminderWin);
  const reminderCheck = await reminderWin.webContents.executeJavaScript(`
    (function() {
      const ackBtn = document.querySelector('[data-ack]');
      const doneBtn = document.querySelector('[data-done]');
      const snooze = document.querySelector('[data-snooze]');
      return { hasCard: !!document.getElementById('reminder-card'), hasAck: !!ackBtn, hasDone: !!doneBtn, hasSnooze: !!snooze };
    })()
  `);
  activeReminders = [];

  const report = {
    ok:
      errors.length === 0 &&
      mainCheck.rows > 0 &&
      mainCheck.hasDetail &&
      mainCheck.noHeaderWidgetBtn &&
      mainCheck.hasRailWidgetBtn &&
      mainCheck.hasOverdueGroup &&
      mainCheck.noYesterdayDone &&
      widgetCheck.hasCard &&
      widgetCheck.noOverflow &&
      reminderCheck.hasCard &&
      reminderCheck.hasAck &&
      reminderCheck.hasDone &&
      reminderCheck.hasSnooze,
    mainCheck,
    widgetCheck,
    reminderCheck,
    win32Mode: widgetState.win32Mode,
    errors,
  };
  console.log('SMOKE_TEST_RESULT=' + JSON.stringify(report));
  isQuitting = true;
  app.exit(report.ok ? 0 : 1);
}

/* ======================== LIFECYCLE ======================== */

app.whenReady().then(() => {
  app.setAppUserModelId('com.caleby9.desklist');
  registerIpc();
  if (IS_SMOKE_TEST) {
    runSmokeTest().catch((err) => {
      console.error('SMOKE_TEST_ERROR:', err);
      app.exit(1);
    });
    return;
  }
  createMainWindow();
  if (process.argv.includes('--widget-only')) {
    createWidgetWindow();
  }
  createTray();
  registerShortcuts();
  startMainReminderLoop();
});

app.on('will-quit', () => {
  clearInterval(reminderLoopId);
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (isQuitting) app.quit();
});
