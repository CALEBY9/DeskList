'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desklistAPI', {
  isElectron: true,
  platform: process.platform,

  // Shared local persistence between main window & desktop widget
  loadData: () => ipcRenderer.invoke('store:load'),
  saveData: (payload) => ipcRenderer.invoke('store:save', payload),
  onDataChanged: (cb) => {
    const handler = (_evt, payload) => cb(payload);
    ipcRenderer.on('store:changed', handler);
    return () => ipcRenderer.removeListener('store:changed', handler);
  },

  // Desktop widget window control
  toggleWidget: () => ipcRenderer.invoke('widget:toggle'),
  openMainWindow: () => ipcRenderer.invoke('main:show'),
  hideWidget: () => ipcRenderer.invoke('widget:hide'),
  resetWidgetPosition: () => ipcRenderer.invoke('widget:reset-pos'),
  setWidgetClickThrough: (locked) => ipcRenderer.invoke('widget:set-click-through', !!locked),
  setWidgetHoverUnlock: (hoveringUnlock) => ipcRenderer.send('widget:hover-unlock', !!hoveringUnlock),
  setWidgetDesktopLayer: (desktopLayer) => ipcRenderer.invoke('widget:set-desktop-layer', !!desktopLayer),
  getWidgetState: () => ipcRenderer.invoke('widget:get-state'),
  onWidgetState: (cb) => {
    const handler = (_evt, st) => cb(st);
    ipcRenderer.on('widget:state', handler);
    return () => ipcRenderer.removeListener('widget:state', handler);
  },

  // App services
  notify: (title, body) => ipcRenderer.invoke('app:notify', { title, body }),
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  getAutoLaunch: () => ipcRenderer.invoke('app:get-auto-launch'),
  setAutoLaunch: (openAtLogin, widgetOnly) =>
    ipcRenderer.invoke('app:set-auto-launch', { openAtLogin: !!openAtLogin, widgetOnly: !!widgetOnly }),
  onAutoLaunchChanged: (cb) => {
    const handler = (_evt, st) => cb(st);
    ipcRenderer.on('app:auto-launch-changed', handler);
    return () => ipcRenderer.removeListener('app:auto-launch-changed', handler);
  },
  onShortcutAction: (cb) => {
    const handler = (_evt, action) => cb(action);
    ipcRenderer.on('app:shortcut', handler);
    return () => ipcRenderer.removeListener('app:shortcut', handler);
  },

  // Persistent reminder popup & WeChat push
  getReminderItems: () => ipcRenderer.invoke('reminder:get-items'),
  onReminderUpdate: (cb) => {
    const handler = (_evt, payload) => cb(payload);
    ipcRenderer.on('reminder:update', handler);
    return () => ipcRenderer.removeListener('reminder:update', handler);
  },
  ackReminder: (id) => ipcRenderer.invoke('reminder:ack', id),
  ackAllReminders: () => ipcRenderer.invoke('reminder:ack-all'),
  completeReminder: (id) => ipcRenderer.invoke('reminder:complete', id),
  snoozeReminder: (id, minutes) => ipcRenderer.invoke('reminder:snooze', { id, minutes }),
  testDesktopReminder: () => ipcRenderer.invoke('reminder:test-desktop'),
  testWeChatPush: (cfg) => ipcRenderer.invoke('reminder:test-wechat', cfg),
});
