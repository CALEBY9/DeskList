'use strict';

/**
 * Win32 desktop-layer embedding helper using koffi.
 * Anchors a transparent Electron widget window to the Windows desktop shell
 * (Progman / WorkerW hosting SHELLDLL_DefView) so it survives Win+D ("Show Desktop")
 * while staying interactive and resting behind ordinary application windows.
 */
let win32 = null;
let loadError = null;

function ensureWin32() {
  if (win32 || loadError) return win32;
  if (process.platform !== 'win32') {
    loadError = new Error('Win32 desktop embedding is only available on Windows');
    return null;
  }
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');

    const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(uintptr_t hwnd, intptr_t lParam)');

    const FindWindowW = user32.func('uintptr_t __stdcall FindWindowW(str16 lpClassName, str16 lpWindowName)');
    const FindWindowExW = user32.func(
      'uintptr_t __stdcall FindWindowExW(uintptr_t hwndParent, uintptr_t hwndChildAfter, str16 lpszClass, str16 lpszWindow)'
    );
    const SendMessageTimeoutW = user32.func(
      'uintptr_t __stdcall SendMessageTimeoutW(uintptr_t hWnd, uint32 Msg, uintptr_t wParam, intptr_t lParam, uint32 fuFlags, uint32 uTimeout, _Out_ uintptr_t *lpdwResult)'
    );
    const EnumWindows = user32.func(
      'bool __stdcall EnumWindows(EnumWindowsProc *lpEnumFunc, intptr_t lParam)'
    );
    const GetWindowLongPtrW = user32.func(
      'intptr_t __stdcall GetWindowLongPtrW(uintptr_t hWnd, int32 nIndex)'
    );
    const SetWindowLongPtrW = user32.func(
      'intptr_t __stdcall SetWindowLongPtrW(uintptr_t hWnd, int32 nIndex, intptr_t dwNewLong)'
    );
    const SetWindowPos = user32.func(
      'bool __stdcall SetWindowPos(uintptr_t hWnd, intptr_t hWndInsertAfter, int32 X, int32 Y, int32 cx, int32 cy, uint32 uFlags)'
    );

    win32 = {
      koffi,
      EnumWindowsProc,
      FindWindowW,
      FindWindowExW,
      SendMessageTimeoutW,
      EnumWindows,
      GetWindowLongPtrW,
      SetWindowLongPtrW,
      SetWindowPos,
    };
    return win32;
  } catch (err) {
    loadError = err;
    return null;
  }
}

const GWL_EXSTYLE = -20;
const GWLP_HWNDPARENT = -8;
const WS_EX_TOOLWINDOW = 0x00000080n;
const WS_EX_APPWINDOW = 0x00040000n;
const WS_EX_NOACTIVATE = 0x08000000n;
const HWND_BOTTOM = 1;
const HWND_TOPMOST = -1;
const HWND_NOTOPMOST = -2;
const SWP_NOSIZE = 0x0001;
const SWP_NOMOVE = 0x0002;
const SWP_NOZORDER = 0x0004;
const SWP_NOACTIVATE = 0x0010;
const SWP_FRAMECHANGED = 0x0020;
const SWP_SHOWWINDOW = 0x0040;
const SMTO_NORMAL = 0x0000;

function readHwnd(browserWindow) {
  const buf = browserWindow.getNativeWindowHandle();
  if (!buf || buf.length < 4) return 0n;
  if (buf.length >= 8) {
    return buf.readBigUInt64LE(0);
  }
  return BigInt(buf.readUInt32LE(0));
}

/**
 * Compatible with Win10, Win11 23H2, and Win11 24H2 desktop window hierarchies:
 * 1) Direct child SHELLDLL_DefView of Progman
 * 2) Child WorkerW inside Progman hosting SHELLDLL_DefView (Win11 24H2)
 * 3) Top-level WorkerW hosting SHELLDLL_DefView via EnumWindows (Win10 / Win11 23H2)
 */
function findDesktopOwnerHwnd(api) {
  const progman = BigInt(api.FindWindowW('Progman', null) || 0);
  if (progman) {
    const directDefView = BigInt(api.FindWindowExW(progman, 0, 'SHELLDLL_DefView', null) || 0);
    if (directDefView) return directDefView;

    let childWorker = 0n;
    while (true) {
      childWorker = BigInt(api.FindWindowExW(progman, childWorker, 'WorkerW', null) || 0);
      if (!childWorker) break;
      const dv = BigInt(api.FindWindowExW(childWorker, 0, 'SHELLDLL_DefView', null) || 0);
      if (dv) return dv;
    }
  }

  let foundDefView = 0n;
  const cb = api.koffi.register((hwnd) => {
    const h = BigInt(hwnd || 0);
    if (!h) return true;
    const defView = BigInt(api.FindWindowExW(h, 0, 'SHELLDLL_DefView', null) || 0);
    if (defView) {
      foundDefView = defView;
      return false;
    }
    return true;
  }, api.koffi.pointer(api.EnumWindowsProc));

  try {
    api.EnumWindows(cb, 0);
  } finally {
    api.koffi.unregister(cb);
  }

  return foundDefView || progman;
}

function attachToDesktop(browserWindow) {
  const api = ensureWin32();
  if (!api) {
    return { ok: false, mode: 'fallback', reason: loadError ? loadError.message : 'unavailable' };
  }
  try {
    const hwnd = readHwnd(browserWindow);
    if (!hwnd) {
      return { ok: false, mode: 'fallback', reason: 'invalid window handle' };
    }
    const owner = findDesktopOwnerHwnd(api);
    if (!owner) {
      return { ok: false, mode: 'fallback', reason: 'desktop shell window not found' };
    }

    // Hide from Alt-Tab & Taskbar via WS_EX_TOOLWINDOW and avoid stealing focus
    const exStyle = BigInt(api.GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
    const nextEx = (exStyle | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE) & ~WS_EX_APPWINDOW;
    api.SetWindowLongPtrW(hwnd, GWL_EXSTYLE, nextEx);

    // Anchor owner to SHELLDLL_DefView / Progman -> immune to Win+D while remaining interactive
    api.SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, owner);

    api.SetWindowPos(
      hwnd,
      HWND_NOTOPMOST,
      0,
      0,
      0,
      0,
      SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED | SWP_SHOWWINDOW
    );

    return { ok: true, mode: 'win32-desktop', hostHwnd: '0x' + owner.toString(16) };
  } catch (err) {
    return { ok: false, mode: 'fallback', reason: err.message };
  }
}

function detachFromDesktop(browserWindow, topmost) {
  const api = ensureWin32();
  if (!api) return { ok: false };
  try {
    const hwnd = readHwnd(browserWindow);
    if (!hwnd) return { ok: false };
    api.SetWindowLongPtrW(hwnd, GWLP_HWNDPARENT, 0n);
    api.SetWindowPos(
      hwnd,
      topmost ? HWND_TOPMOST : HWND_NOTOPMOST,
      0,
      0,
      0,
      0,
      SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED
    );
    return { ok: true };
  } catch (_) {
    return { ok: false };
  }
}

function sendToBottom(browserWindow) {
  const api = ensureWin32();
  if (!api || !browserWindow || browserWindow.isDestroyed()) return false;
  try {
    const hwnd = readHwnd(browserWindow);
    if (!hwnd) return false;
    return !!api.SetWindowPos(
      hwnd,
      HWND_BOTTOM,
      0,
      0,
      0,
      0,
      SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE
    );
  } catch (_) {
    return false;
  }
}

function probeCapability() {
  const api = ensureWin32();
  if (!api) {
    return { supported: false, reason: loadError ? loadError.message : 'not windows' };
  }
  const owner = findDesktopOwnerHwnd(api);
  return {
    supported: !!owner,
    hostHwnd: owner ? '0x' + owner.toString(16) : null,
  };
}

module.exports = {
  attachToDesktop,
  detachFromDesktop,
  sendToBottom,
  probeCapability,
};
