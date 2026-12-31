# AtkkPing HeroUI

ATKKPING（原 `丢包测试.exe` / `AtkkPingβ6`）的界面重制版：保留原版 ICMP 丢包测试的全部功能，界面用 **React 18 + HeroUI + Tailwind** 重写（零动画），由 **C# WebView2 宿主**打包成**单个 exe**，免安装、免运行时依赖。

七个页签：**ICMP Ping / Tracert / 多目标 / TCP / HTTP(S) / 网段 / 批量**，另有 IP 归属地查询、托盘迷你面板、阈值告警、会话保存、HTML 报告、配置导入导出与命令行模式。需要 Windows 10/11 x64。

![界面预览](docs/preview-v142-fast.png)

![Tracert 逐跳追踪](docs/shot-tracert.png)

## 下载

到 [Releases](https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/latest) 下载 **`AtkkPing-HeroUI.exe`**（单文件绿色版，约 2.4 MB），双击即用。程序内置自动更新，会读取 GitHub Release 资产自带的 `sha256:` 摘要并在覆盖 exe 前校验，校验失败即拒绝安装；也可手动下载后按 Release 正文的 SHA-256 核对。

程序启动时把内嵌资源释放到 `%LOCALAPPDATA%\AtkkPingHeroUI\runtime_<hash>` 再加载（拒绝 junction / 符号链接目录）；配置在 `%APPDATA%\AtkkPingHeroUI\settings.json`，Ping 日志与导出默认在 `%LOCALAPPDATA%\AtkkPingHeroUI\logs`，升级不会丢。

## 功能

### ICMP Ping（与原版一致）

- **目标主机**：IPv4 / 域名，快速填入「网关」「百度」
- **间隔**：1–60000 ms，单次超时独立（默认 1000 ms）；可勾「最快 Ping」忽略间隔
- **次数**：1–999999 或「永远 Ping」
- **TTL** 1–255；**数据量** 0–1472 字节，一键「最大 MTU」，支持 固定 / 随机 / 递增 与范围、每档次数
- **不分割数据包（DF）**；**源网卡 / 源 IP** 可指定出口
- **停止条件**：累计或连续超时 N 次、运行 N 秒、出现非超时错误即停
- **统计**：发送、超时、丢包率、最小 / 最大 / 平均、抖动、标准差、P95，RTT 时间轴与错误分类
- **结果**：逐条彩色、按全部 / 回复 / 超时 / 异常筛选、复制、另存、CSV、清空

### 其他页签

- **Tracert**：逐跳追踪，协议可选 **ICMP / TCP / UDP**（TCP/UDP 用原始套接字抓 ICMP 差错反查跳，可绕过封 ICMP 的网络，需管理员），每跳 最后 / 平均 / 最好 / 最差 / 偏差 / 丢包 / 发送，PTR 反解、路由变化检测、TXT / HTML 导出、点节点查归属地
- **多目标**：最多 64 个目标并行，实时延迟 / 丢包 / 走势，可排序、可开关列
- **TCP**：端口范围（1–65535，如 `1`–`10` 逐个探测），快速并发握手，开放端口方块图标注服务名
- **HTTP(S)**：建连 / TLS / TTFB / 总耗时、状态码、证书剩余天数，可忽略证书错误
- **网段**：扫本机 /24（可自定义起止与并发），方格图显示在线 / 延迟 / 未响应
- **批量**：导入 txt / csv 主机清单，备注与分组，导出 CSV
- **命令行**：`AtkkPing-HeroUI.exe --cli -h 223.5.5.5 -n 10 -m icmp|mtr|http|https -o out.csv`，返回码 0 成功 / 2 不可达 / 64 参数错误

## 更新日志

**v2.0.0-dev（redesign/amber-celadon，未发布）** — 双主题 redesign：新增琥珀 AMBER（暖金、静态放射光线底、奶油纸卡、深棕凭证条、金色按钮、衬线标题「让延迟，落纸成金。」）与青瓷 CELADON（深绿侧栏、米白纸面、描金、衬线标题「落一纸探测，启一程安心。」），选项菜单可切换，localStorage 持久化，默认琥珀；主题改为 `src/theme.ts` 的 CSS 变量 token（亮/深色保留为回退）。动效改为分级系统：默认轻量（仅 transform/opacity，120–180ms），选项菜单可关闭（= v1.3.3 零动画模式），系统减弱动效或最快 Ping 运行时自动降级。**琥珀光条是静态的**：纯 `repeating-conic-gradient` 背景，不挂任何 animation/transition/keyframes。新增顶部凭证式状态条（目标/状态/平均/丢包/经过 + 主题标语）、左参数栏收起、页签状态点、RTT 图表悬停十字线 + tooltip + 50/150ms 分级阈值线 + P95 虚线、延迟分级着色（<50ms 正常 / 50–150ms 偏高 / >150ms 或超时 异常，统计/KPI/图表/日志一致）、常用目标收藏与最近目标、告警事件前端闪烁 + toast（宿主 webhook/提示音不变）。C# 宿主未改动。Celadon 金色取 CSS 变量块的 `#b9974f`（设计稿色板另写 `#C9A95C`，以变量块为准）。

**v2.0.0-dev（Phase 2，未发布）** — App.tsx 拆分为 components/（App 1639 行 → 751 行 + 10 个组件 + types.ts）；Timeline 增加 60秒 / 5分钟 / 1小时窗口与滚轮缩放、拖拽平移；HTTP(S) 增加证书到期分级提醒（30 / 7 / 1 天）；告警增加钉钉 / 企业微信 / Telegram 通道与告警自动导出日志切片（均未用真实 webhook 实测）；P1：智能诊断提示、持续 MTR（含每跳趋势）、Tracert 拓扑图、会话快照对比、HTML 报告内嵌 RTT 图表。琥珀光条保持静态。Windows exe 构建未验证。

**v2.0.0-dev（Phase 3，未发布）** — 网段扫描设备识别（MAC / 厂商 / 主机名）；定时任务（按间隔 / 每日定时自动探测，可随配置同步到 settings.json）；本地配置同步（导出 / 导入 JSON 包，告警密钥字段默认不导出）；Timeline 改为 3600 点环形缓冲 + 时间分桶降采样，1 小时窗口真实覆盖约 1 小时，缩放 / 平移锚定绝对时间；HTTP(S) 证书信息结构化（颁发者 / 有效期 / 剩余天数分级）；会话快照扩展到 MTR / 多目标 / HTTP(S) / 批量；钉钉告警加签、CLI 退出时刷盘。琥珀光条保持静态。

**v1.5.3** — 安全与稳定性修复：自动更新改为以 GitHub `releases/latest` 资产 `digest` 为唯一校验依据，下载流式计算 SHA-256 并在覆盖前复核，拒绝未校验的第三方镜像产物；版本检查优先官方 API，拿不到摘要时停用自动下载并提示手动下载；引导器改用 `%LOCALAPPDATA%` 运行时目录并拒绝重解析点；CLI 的 `http/https/mtr` 模式补齐 `-o` CSV 与返回码 0/2；前端数据量范围与宿主统一为 1–1472；MTR HTML 导出转义、多目标导出按当前排序；修正程序清单与界面内残留版本号；补齐 CI 构建配置与 TypeScript 配置。

**v1.5.2** — 检查更新改为多源并发取版本（直连 + gh-proxy / proxy.v2gh / ghproxy.net / ghfast / 99z / 030101），下载前自动测速并按速度换源；修 TLS 与系统代理未生效导致的更新超时。

**v1.5.1** — 修选项菜单“点了没反应”（去掉全屏遮罩与 app-region drag，标题栏拖窗改为移动 4px 才触发）、Tracert 页开始按钮被挤出视野（左栏上部滚动、按钮常驻底部）、窗口边缘不显示缩放箭头（补八方向光标）。

**v1.5.0** — 窗口可手动拖边缩放、双击标题栏最大化（最大化不再盖住任务栏）；Tracert 支持 TCP / UDP 逐跳与 IPv6 目标；ICMP 一键导出 HTML 报告；选项菜单新增配置导入导出与检查更新；告警支持连续 N 次命中并带提示音；参数框与字号整体放大一档。

**v1.4.5** — 界面整理：表头吸顶与横向滚动、键盘焦点环、左栏可拖拽调宽、深色主题（跟随系统 / 浅色 / 深色）、探测参数预设、结果区暂停跟随与虚拟滚动、表格排序与列显隐、字号收敛为三档、数字等宽、图标与悬停统一。

**v1.4.4** — HTTPS 证书真实校验（默认严格，可勾忽略并标注）、结果行显示 TLS 版本与证书剩余天数、TLS 协议显式声明；网段扫描支持自定义起止与并发；静默失败写入 `host.log`；日志行 memo 化；CLI 支持 HTTP(S)。

**v1.4.3** — TCP 端口范围扫描 + 快速并发握手 + 开放端口方块图；网段与 Tracert 可设轮次（默认 3）；多目标默认 10 轮并新增「接收」列；ICMP 可选源网卡；全部弹窗改静态卡片（修掉点开闪烁）；关于文案重写；「不分割数据包」正名。

**v1.4.1** — IP 归属地查询（本机 / IP / 域名，多源回退，Tracert 每跳可点查）；TCP / HTTP 端口可自由输入 1–65535。

**v1.4.0** — 多目标并行监控、Tracert 增强（偏差 / 丢包 / PTR / 路由变化 / 导出）、阈值告警与托盘迷你面板、IPv6、MTU 向导、会话保存、命令行模式、快捷键、RTT 时间轴。

**v1.3.3** — Tracert 重写为原生 ICMP 逐跳（不再依赖 `tracert.exe` 与中文解析），每跳统计、探测节奏错开、回包延时改用 Stopwatch；全面取消界面动画。

**v1.3.1 / v1.3.2** — P0 修复：超时与间隔解耦、修掉「开始」重入、移除无限写盘的调试日志、日志目录固定、导出走后台、高 DPI 适配、事件按帧合并；CSV 覆盖所有模式、HTTP 读头改缓冲、错误按系统码分类。

**v1.3.0 / v1.2.0** — TCP / HTTP(S) / MTR / 网段 / 批量五模式上线、全新图标、横版 1180×800 布局、源网卡选择。

## 技术架构

```
React + HeroUI + Tailwind (src/)          零动画，纯静态界面
        │  WebView2 虚拟域名 http://atkkping.local
        ▼
C# WinForms + WebView2 宿主 (host/Program.cs)
        │  IcmpSendEcho (ICMP.dll)  ← PowerShell 辅助降级 (helper/icmp.ps1)
        ▼
单文件 exe (single/Bootstrap.cs 内嵌全部资源并按需释放)
```

- 前端只负责界面；探测、统计、日志、配置全在 C# 宿主完成。
- 宿主直接调 `ICMP.dll` 被拒（code 5）时自动回退到内嵌的 PowerShell ICMP 脚本。
- 窗口圆角走 Win11 DWM `DWMWA_WINDOW_CORNER_PREFERENCE` + `Region` 裁切；标题栏拖动经 `chrome.webview.postMessage('atkk-drag')` 交给宿主。

## 项目结构

```
├─ src/                  React 前端源码
│  ├─ App.tsx            主界面与 ICMP 页
│  ├─ Probes.tsx         TCP / HTTP / Tracert / 网段 / 批量
│  ├─ MultiPanel.tsx     多目标面板
│  ├─ pane.tsx           左栏拖拽、表格排序、列显隐
│  ├─ theme.ts           主题解析与应用
│  ├─ bridge.ts          WebView2 hostObjects 桥接
│  └─ index.css          亮 / 深色主题样式
├─ host/Program.cs       C# 宿主：PingBridge + MainForm
├─ helper/icmp.ps1       ICMP 辅助脚本
├─ single/Bootstrap.cs   单文件引导器
├─ lib/                  WebView2 托管 DLL 与 x64 Loader
├─ assets/               icon.ico / icon.png
├─ build-single.ps1      一键构建单文件 exe
└─ index.html / vite.config.cjs / tailwind.config.cjs / package.json
```

## 从源码构建

环境要求：Windows 10/11 x64、[Node.js](https://nodejs.org/) 18+、系统自带 .NET Framework 4.x（`csc.exe`）。

```powershell
pnpm install          # 或 npm install
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-single.ps1
# 产物：dist\AtkkPing-HeroUI.exe
```

`pnpm dev` 可起 Vite 调前端样式，但探测功能依赖 C# 宿主，完整功能请跑构建后的 exe。

CI 流水线模板在 `ci/build.yml`（`pnpm install --frozen-lockfile` → 阻塞式 `tsc --noEmit` → 构建单文件 exe → ICMP/HTTP 命令行冒烟测试 → 输出 SHA-256 → 上传产物）。GitHub 只执行 `.github/workflows/` 下的文件；当前维护者的 OAuth 令牌没有 `workflow` scope，推送工作流文件会被 GitHub 拒绝，需要复制到 `.github/workflows/build.yml` 后在网页提交，或为令牌补 `workflow` scope 再启用。

## 配置与日志

- 配置：`%APPDATA%\AtkkPingHeroUI\settings.json`
- 宿主诊断日志：`%LOCALAPPDATA%\AtkkPingHeroUI\host.log`
- Ping 日志（选项里启用）：格式与原版兼容

```
2026/12/23 14:58:46 
---- 本文件由 AtkkPing.exe 创建 -----
Ping from 192.168.6.18 to 127.0.0.1
==============================================================================
         Ping to 127.0.0.1 with 32 bytes of data and 32 of TTL:
```

## 说明与致谢

- 原版 ATKKPING：Copyright (C) 2000 by Tomoyoshi Tsuchiya, Allied Telesis, K.K. Systems Engineerings。
- 本项目基于 ATKKPING 修改，重写了界面与宿主，与原作者及 Allied Telesis 无关。
- 仅用于网络设备评估与学习用途，请遵守当地法律法规。

## License

[MIT](LICENSE)
