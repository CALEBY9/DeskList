'use strict';

const fs = require('fs');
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

const IS_SMOKE_TEST = process.argv.includes('--smoke-test');
const APP_TITLE = 'DeskList';

let mainWin = null;
let widgetWin = null;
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
  return path.join(__dirname, 'assets', name);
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
    icon: fs.existsSync(iconPath('icon.png')) ? iconPath('icon.png') : undefined,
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

function refreshTrayMenu() {
  if (!tray) return;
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

  ipcMain.handle('app:set-auto-launch', (_evt, enabled) => {
    try {
      app.setLoginItemSettings({ openAtLogin: !!enabled });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });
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
      return { rows, lists, hasDetail, hasQuickAdd, title: document.title };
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

  const report = {
    ok: errors.length === 0 && mainCheck.rows > 0 && mainCheck.hasDetail && widgetCheck.hasCard && widgetCheck.noOverflow,
    mainCheck,
    widgetCheck,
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
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});

app.on('window-all-closed', () => {
  if (isQuitting) app.quit();
});
