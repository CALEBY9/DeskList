#!/usr/bin/env python3
"""生成 DeskList 界面预览截图（基于本机 Edge / Chrome 无头模式）。

用法：
    python docs/make-screenshots.py
"""
import os
import subprocess
import sys
from urllib.parse import quote

BROWSER_CANDIDATES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
]

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "index.html")
REMINDER_SRC = os.path.join(ROOT, "reminder.html")
OUT = os.path.join(ROOT, "docs")

VARIANTS = [
    ("screenshot-workspace", SRC, "?theme=light&tab=tasks", "1440,880"),
    ("screenshot-picker", SRC, "?theme=light&tab=tasks&openPicker=1", "1440,880"),
    ("screenshot-import", SRC, "?theme=light&tab=tasks&openImport=1", "1440,880"),
    ("screenshot-calendar", SRC, "?theme=light&tab=calendar", "1440,880"),
    ("screenshot-quadrant", SRC, "?theme=light&tab=quadrant", "1440,880"),
    ("screenshot-dark", SRC, "?theme=dark&tab=tasks", "1440,880"),
    ("screenshot-widget", SRC, "?widget=1&preview=1", "540,640"),
    ("screenshot-reminder", REMINDER_SRC, "?preview=1", "520,560"),
]


def find_browser():
    env = os.environ.get("CHROME")
    if env and os.path.exists(env):
        return env
    for path in BROWSER_CANDIDATES:
        if os.path.exists(path):
            return path
    sys.exit("未找到 Edge / Chrome 浏览器，可通过环境变量 CHROME 指定路径。")


def file_url(path_str, query=""):
    norm = os.path.abspath(path_str).replace("\\", "/")
    if not norm.startswith("/"):
        norm = "/" + norm
    return "file://" + quote(norm, safe="/:") + query


def capture(browser, url, size, out_png):
    subprocess.run(
        [
            browser,
            "--headless=new",
            "--no-sandbox",
            "--disable-gpu",
            "--hide-scrollbars",
            "--force-device-scale-factor=2",
            "--virtual-time-budget=3500",
            f"--window-size={size}",
            f"--screenshot={out_png}",
            url,
        ],
        check=True,
        capture_output=True,
    )


def maybe_to_jpeg(png_path):
    jpg_path = os.path.splitext(png_path)[0] + ".jpg"
    try:
        from PIL import Image  # type: ignore
        with Image.open(png_path) as im:
            im = im.convert("RGB")
            im.save(jpg_path, "JPEG", quality=90, optimize=True)
        os.unlink(png_path)
        return jpg_path
    except ImportError:
        return png_path


def main():
    browser = find_browser()
    os.makedirs(OUT, exist_ok=True)
    for name, src_file, query, size in VARIANTS:
        png_path = os.path.join(OUT, name + ".png")
        capture(browser, file_url(src_file, query), size, png_path)
        final_path = maybe_to_jpeg(png_path)
        print("ok", os.path.relpath(final_path, ROOT), os.path.getsize(final_path) // 1024, "KB")
    return 0


if __name__ == "__main__":
    sys.exit(main())
