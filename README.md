# DeskList

**本地优先、开箱即用的 Windows 桌面待办清单与桌面嵌入日历挂件。**

全部数据离线保存在本机（Electron 原子 JSON 持久化 / 浏览器 `localStorage`），无需云账号、断网全功能可用；内置四栏高密度主工作台、可视化日期/时间/提醒/重复选择器、多格式导入导出以及防 `Win + D` 最小化的 Windows 原生桌面嵌入挂件。

![四栏浅色主工作台](docs/screenshot-workspace.jpg)

| 日期 / 时间 / 提醒 / 重复选择器 | 日历视图（含农历与跨天拖拽） | 四象限（支持跨象限拖拽） | Windows 透明桌面挂件 |
| :---: | :---: | :---: | :---: |
| ![排期选择器](docs/screenshot-picker.jpg) | ![日历视图](docs/screenshot-calendar.jpg) | ![四象限](docs/screenshot-quadrant.jpg) | ![桌面挂件](docs/screenshot-widget.jpg) |

## 下载安装（Windows 10 / 11 免环境直装）

前往 **[GitHub Releases](https://github.com/CALEBY9/DeskList/releases/latest)** 直接下载最新版本：

- **安装版（推荐）**：`DeskList Setup 2.0.0.exe` — 支持自定义安装目录、开始菜单/桌面快捷方式、系统托盘与开机自启，升级时直接覆盖安装即可保留全部本地待办数据（请勿将安装包放入安装目标目录内）。
- **便携版**：`DeskList-2.0.0-Portable.exe` — 免安装单文件，双击即用。

## 核心特性

1. **四栏高效主工作台（亮色 / 深色双主题）**
   - **左侧功能轨**：一键切换任务清单、日历、四象限、番茄专注、习惯打卡与全局搜索（`Ctrl + K`）。
   - **智能视图与自定义分类**：收集箱、今天、明天、最近 7 天、全部、自定义彩色清单、彩色标签，以及已完成 / 已放弃 / 垃圾桶归档区；支持拖拽任务到清单或日期视图。
   - **可视化日期/时间/提醒/重复选择器 + 自然语言快录**：输入框右侧内置日历选择器（支持「日期 / 时间段」切换、迷你月历、具体时间、多档提醒提前量、标准与自定义周期重复 `每 N 天/周/月/年`）与 `∨` 属性菜单（优先级、清单、标签、备注）；同时兼容手敲自然语言 `明天 14:30 周会评审 #紧急 !高 ~工作项目 每天`。
   - **完整任务详情栏**：倒计时/逾期天数提示、共用可视化日期提醒重复选择器、置顶与四级优先级旗标、备注字数统计、可勾选子任务与进度条、多标签与清单切换。
2. **多维度效率视图**
   - **日历视图**：月 / 周 / 日三视图，内置中国农历与节假日显示，支持拖拽任务芯片跨天改期。
   - **四象限（艾森豪威尔矩阵）**：支持象限内快速新增与跨象限拖拽调整优先级。
   - **番茄专注**：专注 / 短休 / 长休倒计时圆环，支持绑定任务与本地 WebAudio 雨声环境白噪音。
   - **习惯打卡**：近 7 天可视化圆点打卡与连续天数统计。
3. **Windows 桌面嵌入挂件（Win32 原生防最小化）**
   - 点击左下角功能轨的「桌面挂件」图标或按全局快捷键 `Ctrl + Alt + D` 唤出磨砂透明挂件，支持「清单 / 月历」一键切换，勾选状态与主窗口实时同步。
   - 通过 `koffi` 调用 Win32 `user32.dll` 兼容 Windows 10 / Windows 11 23H2 & 24H2 桌面壳层（`SHELLDLL_DefView`），**按 `Win + D` 显示桌面时挂件不消失**，也可一键切换悬浮置顶。
   - 支持**鼠标穿透锁定（`Ctrl + Alt + L`）**与右上角红色「解锁」热区悬浮点击恢复；支持系统托盘常驻与开机自启。
4. **常驻强提醒弹窗 & 免费微信到点推送**
   - 主进程后台守护扫描，即便关闭主窗口到系统托盘也能准时触发；弹出**置顶常驻强提醒窗**（默认响一次柔和提示音后静音停留，不点击「已知晓」「已完成」或「稍后提醒」不会自动消失）。
   - 支持免费微信推送通道：**PushPlus 推送加**、**WxPusher 极简推送**、**企业微信群机器人 Webhook**、**Server酱**及自定义 Webhook（密钥仅保存于本机，内置一键测试推送按钮）。
5. **多格式导入与开放导出**
   - 内置「导入任务 / 其他信息导入」向导（位于输入框 `∨` 下拉菜单、顶部 `···` 菜单与设置中）：支持**文本 / Markdown / 剪贴板批量解析导入**（缩进子行自动转为子任务），以及**滴答清单官方备份 `.csv`、通用 `.csv`、日历 `.ics` 与 `.json`** 拖拽文件导入（含解析预览与「标题 + 日期」自动判重）。
   - 支持随时导出 **JSON**、**CSV** 与标准日历 **`.ics`**。

## 快速开始（Windows 10 / 11）

环境要求：**Node.js 18+**（推荐 20 / 22 LTS）。

```powershell
# 1. 克隆仓库
git clone https://github.com/CALEBY9/DeskList.git
cd DeskList

# 2. 安装依赖（国内网络建议配置 Electron 镜像加速）
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_BUILDER_BINARIES_MIRROR="https://npmmirror.com/mirrors/electron-builder-binaries/"
npm install

# 3. 启动桌面应用
npm start
```

也可直接双击根目录的 `Start-DeskList.bat` 自动检查环境并启动；若无 Node.js 环境，可安装 `pip install pywebview` 后运行 `python main.py`（或直接用浏览器打开 `index.html` 离线使用）。

## 打包与自动发布 Windows `.exe`

- **本地编译**（内置 `rcedit` 图标与 PE 元数据嵌入，无需管理员权限或 `winCodeSign`）：

```powershell
npm run pack:win
```

- **GitHub Releases 自动发布**：推送 `v*` 标签（如 `git tag v2.0.0 && git push origin v2.0.0`），或在 GitHub 仓库的 **Actions → Build & Release Windows DeskList → Run workflow** 勾选 `publish_release`，云端自动完成测试、编译并将 `DeskList Setup *.exe` 与 `DeskList-*-Portable.exe` 发布到 **Releases** 页面。

## 全局快捷键

| 快捷键 | 功能 |
|---|---|
| `Ctrl + Alt + D` | 显示 / 隐藏 Windows 桌面嵌入挂件 |
| `Ctrl + Alt + L` | 开启 / 解除挂件鼠标穿透锁定 |
| `Ctrl + Alt + N` / `Ctrl + Shift + A` | 唤起主窗口并聚焦快速输入框 |
| `Ctrl + K` | 窗口内打开全局搜索 |
| `N` | 窗口内快速聚焦新增任务输入框 |

## 目录结构

```text
DeskList/
├── index.html                  # 主工作台与桌面挂件统一前端入口
├── main.js                     # Electron 主进程、系统托盘、全局快捷键与原子存储
├── preload.js                  # 安全上下文桥接 API
├── main.py                     # 可选 Python pywebview 桌面启动入口
├── Start-DeskList.bat          # Windows 一键启动脚本
├── src/
│   ├── styles.css              # 亮/暗双主题、排期选择器与透明挂件样式表
│   ├── app.js                  # 四栏工作台、日历、四象限、番茄钟、习惯与挂件视图
│   ├── pickers.js              # 可视化日期/时间/提醒/重复选择器与多格式导入向导
│   ├── importers.js            # 滴答 CSV / 通用 CSV / ICS / Markdown 文本解析引擎
│   ├── store.js                # 状态管理与 JSON/CSV/ICS 导出
│   ├── parser.js               # 中文自然语言快速解析器
│   ├── dates.js                # 日期、自定义重复周期与中国农历工具
│   └── icons.js                # 统一矢量 SVG 图标集
├── scripts/
│   ├── win32-desktop.js        # Win32 桌面层嵌入（koffi）
│   └── generate-icons.js       # 矢量程序化生成 PNG / ICO 应用图标
├── tests/
│   └── unit.test.js            # 核心逻辑单元测试
├── docs/                       # 界面预览截图与无头截图脚本
└── .github/workflows/
    └── release-windows.yml     # Windows .exe 云端自动打包流水线
```

## License

[MIT License](LICENSE) © 2026 CALEBY9
