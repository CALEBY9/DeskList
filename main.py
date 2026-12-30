#!/usr/bin/env python3
"""DeskList 零 Node.js 备选启动入口（Python 3.10+ + pywebview + Win32 user32）。

当本机未安装 Node.js 时，可执行 `python main.py`（主界面）或 `python main.py --widget`（桌面挂件）。
"""
import ctypes
import json
import os
import sys
from pathlib import Path

try:
    import webview
except ImportError:
    sys.exit("缺少 pywebview 依赖，请先执行：pip install pywebview")

IS_WIN = sys.platform == "win32"
DATA_FILE = Path(os.getenv("APPDATA", ".")) / "DeskList" / "desklist-data.json"


class DeskListBridge:
    def load_data(self):
        if DATA_FILE.exists():
            try:
                return json.loads(DATA_FILE.read_text(encoding="utf-8"))
            except Exception:
                return None
        return None

    def save_data(self, payload):
        DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
        tmp = DATA_FILE.with_suffix(".tmp")
        tmp.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(DATA_FILE)
        return {"ok": True}


def find_defview_hwnd(user32):
    progman = user32.FindWindowW("Progman", None)
    if not progman:
        return 0
    defview = user32.FindWindowExW(progman, 0, "SHELLDLL_DefView", None)
    if defview:
        return defview
    worker = 0
    while True:
        worker = user32.FindWindowExW(progman, worker, "WorkerW", None)
        if not worker:
            break
        defview = user32.FindWindowExW(worker, 0, "SHELLDLL_DefView", None)
        if defview:
            return defview
    return progman


def pin_hwnd_to_windows_desktop(window_title: str):
    if not IS_WIN:
        return
    user32 = ctypes.windll.user32
    hwnd = user32.FindWindowW(None, window_title)
    owner = find_defview_hwnd(user32)
    if hwnd and owner:
        get_long = getattr(user32, "GetWindowLongPtrW", user32.GetWindowLongW)
        set_long = getattr(user32, "SetWindowLongPtrW", user32.SetWindowLongW)
        ex_style = get_long(hwnd, -20)
        set_long(hwnd, -20, ex_style | 0x00000080 | 0x08000000)
        set_long(hwnd, -8, owner)


def main():
    api = DeskListBridge()
    html_path = Path(__file__).resolve().parent / "index.html"
    if "--widget" in sys.argv:
        webview.create_window(
            "DeskListWidget",
            url=f"{html_path.as_uri()}?widget=1",
            js_api=api,
            width=376,
            height=560,
            frameless=True,
            transparent=True,
        )
        webview.start(lambda: pin_hwnd_to_windows_desktop("DeskListWidget"))
    else:
        webview.create_window(
            "DeskList",
            url=html_path.as_uri(),
            js_api=api,
            width=1240,
            height=780,
            min_size=(880, 560),
        )
        webview.start()


if __name__ == "__main__":
    main()
