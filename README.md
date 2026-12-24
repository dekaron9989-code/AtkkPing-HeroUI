# AtkkPing HeroUI

ATKKPING（原 `丢包测试.exe` / `AtkkPingβ6`）的界面重制版：保留全部 ICMP 丢包测试功能，使用 **React 18 + HeroUI + Tailwind CSS**（界面无动画）重写界面，并通过 **C# WebView2 宿主** 打包为**单个 exe 文件**，无需安装任何运行时依赖文件（Windows 10/11 自带 WebView2）。

![界面预览](docs/preview-v133.png)

![多目标并行监控](docs/preview-v140-multi.png)

## v1.4.4 更新内容

- **HTTPS 证书真正校验（默认开启）**：原来 `RemoteCertificateValidationCallback` 无条件 `return true`，自签、过期、域名不匹配、链不完整一律判「通过」，巡检会得出错误结论。现在默认严格校验，判失败时直接给出原因：`证书校验失败：域名不匹配（GlobalSign RSA OV SSL CA 2018 · 剩余 30 天）`。
- **「忽略证书错误」开关**：HTTP(S) 面板在 HTTPS 下多一个勾选项，勾上才放行自签 / 过期证书（探测老设备的自签 Web 界面时用），结果行会标注 `已忽略证书错误（域名不匹配）`，不会把忽略过的当成证书正常。
- **结果行显示证书与协议**：每行 HTTPS 结果追加协商到的协议版本（`TLS1.2` / `TLS1.3`）与证书信息（颁发者 · 剩余天数 / 已过期 N 天），证书快到期一眼能看出来。
- **TLS 协议显式声明**：`SslStream` 不再只传 host 用运行时默认值，改为显式 `TLS1.0~1.3`（系统不支持 1.3 时不带），避免同一目标在两台机器上一成一败。
- **网段扫描支持自定义范围与并发**：新增「起始 / 结束 / 并发」三个输入（1–254 / 1–128，默认 1–254、并发 32），可以只扫 `.1–.100` 这种小段；家用路由器被 32 并发打丢包时可以把并发降到 8。方格图、在线 / 未响应 / 待探测计数都跟着范围走。
- **静默失败留痕**：新增 `%LOCALAPPDATA%\AtkkPingHeroUI\host.log`（超过 512KB 轮转 `.1`），设置读写失败、未处理异常、线程异常都会落盘；设置保存失败还会在界面弹提示，不再「点了没反应」。
- **日志行渲染优化**：结果行改成 memo 化组件，最快 Ping 时只挂载新行，不再每帧 diff 500 行；顺手修掉 `rtt = null` 的行被显示成「<1ms」的老瑕疵。
- **CLI 支持 HTTP(S)**：`AtkkPing-HeroUI.exe --cli -m https -h host [-p 443] [--path /] [--insecure] [-n 4]`，与界面共用同一套探测实现，便于计划任务 / 脚本巡检。

## v1.4.3 更新内容

- **TCP 端口范围扫描**：TCP 面板的端口改成「起始 / 结束」两个输入框，例如 `1` 到 `10` 就是依次探测 1~10 每个端口；起始 = 结束就是原来的单端口 tcping。每行输出带端口号（`127.0.0.1:3`），一轮扫完整个范围后再按「探测间隔」等下一轮，`探测次数` 按轮计。范围上限 1024 个端口，超出或结束 < 起始会直接拦下提示。
- 快捷端口 chip 仍保留，点一下等于把起始和结束都设成该端口（单端口模式）；右侧实时显示当前范围的端口个数。
- **快速探测（并发握手）**：TCP 面板新增「快速探测」开关与并发数（默认 128，2–256）。开启后一轮内多线程同时握手，1024 个端口实测 ~8 秒扫完（串行约 17 分钟）；耗时 ≈ 端口数 ÷ 并发 × 超时。关闭则回到逐端口串行，报文最干净。
- **网段 Ping 可设轮次**：网段页新增「轮次」，默认 3 轮，填 0 表示一直扫；达到轮数自动停，上方的「已扫描 / 轮次」计数同步。
- **Tracert 可设轮次**：路由追踪页新增「轮次」，默认 3 轮，填 0 表示一直跑；跑满自动停并按「已完成轮次」计数。
- **多目标默认 10 轮 + 接收列**：「各目标实时状态」表格在「发送」右侧新增「接收」列（实时回显收到包数），轮次上限默认改成 10。
- **ICMP 页可选源网卡**：探测参数里新增「源网卡 / 源 IP」，多网卡机器可以指定出口网卡再 ping。指定后走 Raw ICMP 自己发 Echo 请求并绑定源地址（`System.Net.NetworkInformation.Ping` 不支持绑源 IP），因此需要管理员权限；留「自动」则维持原来的系统默认路由。
- **「关于」文案重写**：明确写出「本软件基于 ATKKPING 修改」，说明重写了界面与宿主、新增了哪些模式；去掉原来的汉化署名行，只保留原版 Copyright 与开源地址。
- **记住上次所在标签页**：退出时记住当前标签页，下次打开直接回到该页。
- **ICMP 页去掉「阈值告警」卡片**：左栏只留目标、探测参数、停止条件三块；阈值通知仍可在 Tracert / 多目标页各自开启，选项菜单里也有「测试阈值通知」。
- **探测参数 / 停止条件 卡片压缩**：内边距与行距收紧，「源网卡」改成行内一行、底部 MTU / 数据量两个按钮降到 28px 高、「任一命中即停」提示并入错误停止那一行，两块的竖向高度合计少了约 70px，小窗口下不用滚动也能看全。
- **全部弹窗改为静态卡片**：数据量选项、Ping 日志、注意消息、权限提示、IP 归属地查询，以及标题栏「选项」下拉菜单，都不再走 HeroUI 的 Modal / Dropdown —— 它们都带 presence + 定位测量，WebView2 下点开必闪一帧。现在统一用静态遮罩 + 固定尺寸卡片 / 静态绝对定位浮层，点开即最终形态。
- **开放端口方块图**：TCP 输出默认改成方块图 —— 只显示握手**成功**的端口，每个方块里写着端口号、对应服务名（HTTP / HTTPS / FTP / SSH / SMB / RDP / MYSQL / REDIS / VMWARE …）和握手耗时，未连通的端口不出现。右上角可在「开放端口方块 / 原始日志」之间切换，统计口径也随之变成 已探测 / 连通端口 / 未连通端口。

### 修复

- **关于弹窗闪烁（彻底版）**：第一版只把遮罩改成实色，仍会闪 —— 根因是两处：① `index.css` 里 `.glass-card` / `.titlebar` 还挂着 `backdrop-filter: blur(14px)`，弹窗一出现整屏玻璃卡都要重算背景模糊；② HeroUI `Modal` 自身的 presence / measure 在 WebView2 下会先渲染一帧测量尺寸。现在 `backdrop-filter` 全部删除，「关于」不再用 HeroUI `Modal`，改成静态遮罩 + 固定宽度卡片（`.about-mask` / `.about-card`，`contain: layout paint`），点开即成型、零动画零重绘。
- **各页面弹窗不再闪烁**：见上面「全部弹窗改为静态卡片」。
- **切标签页串数据**：`line` / `stats` / `status` 事件现在都带 `mode`，TCP / HTTP / ICMP 各面板只认自己的输出。之前停在 TCP 页跑完后切回 ICMP，ICMP 页会显示一堆 `TCP 连接失败`，统计也被顶掉。
- **ICMP 页**「DF 不分片」改名为「**不分割数据包**」（MTU 提示文案同步）。

## v1.4.1 更新内容

- **IP 归属地查询**：标题栏新增地球按钮（`Ctrl+I`）、选项菜单新增「IP 归属地查询(I)...」。留空直接查本机公网 IP，也可填 IP / 域名；结果显示 国家·省·市、运营商、ASN、组织、经纬度、时区与数据来源，可一键复制或「设为目标主机」。多源回退：`vore.top`（中文地区 + ASN）→ `ip-api.com`（中文）→ `ip.sb`；结果缓存 500 条，查询走后台线程不阻塞界面。
- **Tracert 每跳可查归属地**：节点地址带虚线下划线，点一下直接弹出该跳的归属地（不用再复制到别处查）。
- **TCP / HTTP 端口可自由输入 1–65535**：原来数字框清空再输会变成 `0` + `6` = `06`，现在用文本态自己管（只收数字、最多 5 位、失焦回车夹到 1–65535），并补了 80 / 443 / 22 / 3389 / 3306 / 8080 快捷端口；点开始前若端口非法会直接提示。


## v1.4.0 更新内容

### 新增功能

- **多目标并行监控（新标签页「多目标」）**：一次最多 64 个目标并行探测（并发上限 12），逐目标显示 最新 / 平均 / 最好 / 最差 / 丢包率 / 发送数与走势迷你时间轴，左侧给出平均丢包、平均延迟与最稳/最差目标，支持一键导出。对标 MultiPing / PingInfoView 的多目标视图。
- **Tracert 全面增强**：每跳新增 **偏差（StDev）**、**丢包数**、**PTR 主机名**；新增 **路由变化检测**（只比较两轮都有响应的跳，命中时顶部弹提示条并给该跳描边）；新增 **复制 / TXT / HTML 导出 / 保存会话** 工具栏。
- **阈值告警**：丢包率 / 平均延迟双阈值，命中后托盘气泡提醒，可选 Webhook（POST JSON），同一目标 60 秒冷却；ICMP 左栏、Tracert 左栏、多目标页均有开关与「测试通知」。
- **托盘图标 + 迷你面板**：关闭主窗不退出，托盘右键可显示主窗 / 迷你面板 / 退出；迷你面板是 230×104 置顶深色小窗，实时显示丢包与平均延迟，可拖动。
- **IPv6 支持**：TCP / HTTP 解析先找 A 记录，没有才走 AAAA，并按地址族创建对应 Socket。
- **MTU 向导**：探测参数里新增「测 MTU」，置 DF 后在 1200–1472 之间二分，结果自动回填「数据量」并勾选 DF 不分片。
- **会话保存 / 载入（`.atkk`）**：把当前参数与结果记录存成单个 JSON 文件，载入后自动恢复配置并回填输出区。
- **命令行模式**：`AtkkPing-HeroUI.exe --cli -h 223.5.5.5 -n 10 -m icmp|mtr -o out.csv`，返回码 0 成功 / 2 目标不可达 / 64 参数错误，便于脚本与计划任务调用。
- **快捷键**：`Space` 开始/停止、`Esc` 停止、`Ctrl+E` 导出 TXT、`F1` 关于。
- **长跑优化**：结果区只渲染最近 500 行（标题显示「最近 500 / 共 N 条」），万级输出不再掉帧。

### 界面

- **RTT 时间轴**替换原波形图：延迟折线 + 均值参考线 + 超时竖线，左下角带图例，静态 SVG、零动画。
- Tracert 表格 11 列重新对齐收窄（跳 / 节点 / 地址 / 延迟条 / 最后 / 平均 / 最好 / 最差 / 偏差 / 丢包 / 发送），数值统一右对齐。
- 左栏新增可折叠「阈值告警」卡片，开关状态随配置持久化。
- 标题栏新增迷你面板按钮；选项菜单新增保存会话 / 载入会话 / 测试阈值通知。
- 继续保持**全局零动画**（无过渡、无脉冲、无平滑滚动）。

### 修复

- **多目标模式永远启动失败**：`ValidateProbe` 里 host 必填检查排在 multi 分支之前，multi 没有单一 host，必然先被判「请输入目标主机」。
- **多目标 targets 恒为空**：JavaScriptSerializer 反序列化到 `object` 时数组是 `ArrayList` 而非 `object[]`，原 `raw is object[]` 判断永不成立；改为统一解析 `IEnumerable`，校验与执行共用 `TargetList()`。
- **Tracert 节点列全是 `???`**：PTR 解析只等 400ms，超时后把空字符串**永久写进缓存**；改为后台解析、只缓存成功结果，未解析完的下一轮自动补上。
- **路由变化误报**：原来逐跳字符串全量比对，任一跳偶发超时都会被判成「路由变化」；改为只比较两轮都拿到地址的跳（至少 2 跳可比且存在差异才提示）。


## v1.3.3 更新内容

- **路由追踪重写为原生 ICMP 逐跳**：原来起 `tracert.exe` 并按 GBK（936）解析中文文本，代码页/系统语言一变就整块空白、也拿不到每跳统计。现在自己发 ICMP、`TTL` 从 1 逐跳递增，用 `TtlExpired` / `TtlReassemblyTimeExceeded` 回包定位每一跳、`Success` 判定到达，不再依赖系统 `tracert` 与中文解析。
- **每跳统计**：累计 最后 / 平均 / 最好 / 最差 / 丢包率 / 发送数，跨轮次保留，读法与 WinMTR 一致；表格按跳序列出节点地址与延迟条，到达目标跳高亮。
- **探测节奏修正**：逐跳起始时间错开（避免整轮同时打出几十个 ICMP 被路由器限速）、同一跳多次采样间隔 120ms、并发上限 8；上一轮已到目标就只探到那一跳，不再对目标之后的空跳发包。
- **回包延时兜底**：.NET 的 `PingReply.RoundtripTime` 对 TTL 过期应答恒为 0，改用 `Stopwatch` 计时，每跳不再全显示 0ms。
- **取消所有界面动画**：新增 `src/motion.tsx` 用 Proxy 把 `framer-motion` 的组件降级为普通 DOM 组件（丢弃 initial/animate/exit/transition/variants/whileHover/layout），`index.css` 全局封禁 `animation` / `transition` / 平滑滚动，移除极光装饰层、鼠标光斑与点击涟漪；前端 bundle 从 831KB 降到 734KB。
- **DF 文案纠正**：`DF 不分段` 改为 `DF 不分片`（Don't Fragment），鼠标悬停提示其含义；`PacketTooBig` 的提示改为「已置 Don't Fragment，本跳 MTU 更小，包被丢弃」。
- **参数校验**：每跳探测 1–5 次、最大跳数 1–64、每跳超时 200–5000ms 均做范围校验。


## v1.3.2 更新内容（P1 修复）

- **CSV 不再只有 ICMP 有数据**：TCP / HTTP(S) / 网段 / 批量模式改为逐条写入结果记录，导出 CSV 时统一带出；表头末尾新增 `mode` 列（`icmp` / `tcp` / `http` / `https` / `subnet` / `batch`），前 11 列顺序保持不变，旧脚本按列名读取不受影响。
- **HTTP 读头不再逐字节**：原来 1 字节一次 `Read` + 每字节 `ToArray()` 是 O(n²)，现在 4KB 缓冲增量查找 `\r\n\r\n`，上限 32KB；TTFB 仍取首字节到达时刻。
- **HTTP 超时与间隔解耦**：原来 `timeout = max(interval, 1500)`，间隔 50ms 时会把正常响应判成失败；现在默认 3000ms，夹在 700–15000ms。
- **TCP / HTTP 错误按系统码分类**：不再用 `error.IndexOf("超时")` 匹配中文文案判断超时；`ConnectSocket` 增加 `kind` 输出（resolve / timeout / refused / unreachable / denied / other），行事件同时带 `category`，界面配色与统计不再依赖中文串。
- **数据量上限统一**：固定模式 0–1472，随机/递增模式原来只允许 1–999，同一参数两套上限；范围模式统一到 1–1472（默认 1–1472）。

## v1.3.1 更新内容（P0 修复）

- **修复探测日志无限写盘**：`Echo()` 里每次发包都会同步 `File.AppendAllText` 写调试日志（网段模式一轮 254 条），已整段移除，不再产生 `echo_debug.log`。
- **超时与间隔解耦**：原来 `timeout = interval`，间隔设 100ms 就等于 100ms 判丢包，正常网络也会被误判；现在默认 1000ms，可被配置项覆盖并夹在 700–4000ms。TCP / 网段 / 批量模式同步统一。
- **修复「开始」重入**：原来只 `Join(300)` 就复位停止标志，旧线程还在跑 → 两个 worker 同时输出、统计互相覆盖；现在必须等旧线程真正退出，4 秒退不掉就返回「请稍候再试」而不是硬起新线程。
- **日志目录固定**：日志不再写进运行时目录（`%TEMP%\AtkkPingHeroUI_<hash>`，升级会被清理），改为 `%LOCALAPPDATA%\AtkkPingHeroUI\logs`，「打开目录」与导出默认位置同步。
- **导出不再卡界面**：CSV / TXT 导出改由后台线程执行 + 事件回执（`ExportCsvAsync` / `ExportTextAsync`），模态保存框不再阻塞 WebView2 消息泵。
- **高 DPI 适配**：新增 `host/app.manifest`（PerMonitorV2），宿主与单文件引导均以 `/win32manifest` 编译，125% / 150% 缩放下不再整界面位图拉伸发虚。
- **事件按帧合并**：网段 / 批量模式数百条消息改为攒一帧统一派发，交给 React 批量更新，避免多个面板逐条 `setState` 掉帧。
- **移除调试错误覆盖层**：生产包里任何 JS 异常不再糊成整屏红底，改为 `console.error`。
- **界面**：恢复被全局封杀的动效（卡片流光 / 按钮 ripple / HeroUI 弹窗过渡与 Spinner）；补齐统计第二行（抖动 / 标准差 / P95）；右键菜单按实测尺寸夹取边界；切换模式立即复位状态胶囊；权限提示改为「常规探测无需管理员，仅高级选项受限」。

## v1.3.0 更新内容

- **全新应用图标**：蓝青渐变圆角图标 + 信号脉冲标识，exe、窗口标题栏同步启用；图标源码见 `tools/make_icon.py`。
- **Tracert 路由追踪**：改为调用系统 `tracert` 并持续逐轮回显逐跳地址、延迟与丢包；失败时给出错误提示。
- **网段 Ping**：扫描本机所在 /24 网段 254 台主机，16 列方格图实时显示在线/延迟/离线，批量事件合并推送。
- **界面稳定与可读性**：全局取消闪烁动画，统一放大偏小字号，适配 1180×800 横版布局。
- **Ping 统计精简**：保留发送/接收/丢包/最小/最大/平均/抖动，去掉标准差与 P50/P90/P95/P99。
- **快速填入**：改为「网关」（自动获取默认网关）与「百度」。
- **批量监控增强**：主机唯一 ID 防冲突、结果导出 CSV；TCP/HTTP/Tracert 输出支持复制与保存日志。
- **稳定性**：单实例运行、清理旧运行时目录、统一版本号 v1.3.0。

## v1.2.0 功能

- **TCP Ping**：指定端口 TCP 连通性探测，记录连接握手耗时，适合 ICMP 被封禁的服务器。
- **HTTP / HTTPS 探测**：支持自定义协议、端口与路径，记录 TCP 建连、TLS 握手、TTFB、总耗时与 HTTP 响应状态码。
- **MTR 持续路由追踪**：逐跳递增 TTL 持续探测，可视化路由链路，统计每一跳的延迟、丢包与到达状态，定位链路故障点。
- **源网卡 / 源 IP 选择**：自动枚举本机多网卡出口，可在 TCP / HTTP(S) 探测中手动指定出口源 IP。
- **批量 Ping / 主机清单**：支持导入 txt / csv 主机列表，多目标同时监控；支持主机备注、分组筛选与本地持久化。
- 顶部新增模式切换页签：`ICMP Ping` / `TCP` / `HTTP(S)` / `MTR` / `批量`。

> 图标多尺寸预览见 `docs/icon-preview.png`。

## 下载

前往 [Releases](https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/latest) 下载 **`AtkkPing-HeroUI.exe`**（单文件绿色版，约 2.4 MB）或 **`AtkkPing-HeroUI-Setup-1.3.1.exe`**（安装包，自动创建快捷方式与卸载项）。

> Windows 10/11 x64。程序启动时会将内嵌资源释放到 `%TEMP%\AtkkPingHeroUI_<hash>` 并加载运行；Ping 日志与导出默认位置为 `%LOCALAPPDATA%\AtkkPingHeroUI\logs`，升级不会丢。

## 功能

与原版 ATKKPING 一致：

- **目标主机**：支持 IPv4 地址或域名，快速填入「网关」/「百度」
- **Ping 间隔时间**：1–60000 ms；单次超时独立（默认 1000 ms，不随间隔缩短）；可勾选「最快 Ping（忽略间隔）」
- **Ping 次数**：1–999999 次，或「永远 Ping」
- **TTL**：1–255
- **数据量 (Data Size)**：0–1472 字节，一键「最大 MTU」（以太网 1472 字节），支持 **固定 / 随机 / 递增** 三种模式与范围、每档次数
- **不分割数据包 (DF)**：设置 IP 头 Don't Fragment 标志
- **停止条件**：累计/连续超时达到指定次数、运行指定秒数后停止、出现除超时外的错误时停止
- **Ping 日志**：写入程序目录，文件名含时间与起止 IP；支持完整 / 小型 / 错误三种日志级别，可记录过迟响应（超过平均值指定百分比）
- **统计信息**：发送包、超时、丢包率、最小/最大/平均 RTT、开始/经过/停止时间，实时 RTT 波形图与数据包流动点阵
- **结果输出**：逐条彩色显示、按全部/回复/超时/异常筛选、自动滚动到最新一条、复制、另存为、清空
- **界面**：白色亮色主题、圆角窗口、可拖动标题栏（上下左右自由移动）、无闪烁静态界面、清晰易读的放大字号、紧凑弹窗

## 技术架构

```
React + HeroUI + Framer Motion (src/)
        │  WebView2 虚拟域名 http://atkkping.local
        ▼
C# WinForms + WebView2 宿主 (host/Program.cs)
        │  IcmpSendEcho (ICMP.dll)  ← PowerShell 辅助降级 (helper/icmp.ps1)
        ▼
单文件 exe (single/Bootstrap.cs 内嵌全部资源并按需释放)
```

- 前端只负责界面；探测逻辑、日志、配置全部在 C# 宿主完成。
- 若宿主进程直接调用 `ICMP.dll` 被系统拒绝（返回 code 5），自动回退到内嵌的 PowerShell ICMP 辅助脚本。
- 窗口圆角：Win11 DWM `DWMWA_WINDOW_CORNER_PREFERENCE` + 窗口 `Region` 裁切。
- 窗口拖动：标题栏按下时通过 `chrome.webview.postMessage('atkk-drag')` 通知宿主执行 `ReleaseCapture + WM_NCLBUTTONDOWN(HTCAPTION)`。

## 项目结构

```
├─ src/                  React 前端源码
│  ├─ App.tsx            主界面（HeroUI 组件 + 动画 + 交互）
│  ├─ bridge.ts          WebView2 hostObjects 桥接
│  ├─ index.css          亮色主题样式与动效
│  └─ main.tsx           入口
├─ host/Program.cs       C# 宿主：PingBridge（ICMP/日志/配置）+ MainForm（WebView2 窗口）
├─ helper/icmp.ps1       ICMP 辅助脚本（PowerShell + Add-Type）
├─ single/Bootstrap.cs   单文件引导器：解压内嵌资源并加载 app.dll
├─ lib/                  WebView2 托管 DLL 与 x64 Loader（内嵌进 exe）
├─ assets/               icon.ico / icon.png
├─ build-single.ps1      一键构建单文件 exe
├─ docs/preview.png      界面预览
├─ index.html / vite.config.cjs / tailwind.config.cjs / postcss.config.cjs
└─ package.json
```

## 从源码构建

环境要求：Windows 10/11 x64、[Node.js](https://nodejs.org/) 18+、Windows 自带的 .NET Framework 4.x（`csc.exe`）。

```powershell
# 1. 安装前端依赖（pnpm 或 npm 均可）
pnpm install
# 或 npm install

# 2. 构建单文件 exe（会先执行 Vite 构建，再编译 C# 宿主并内嵌所有资源）
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-single.ps1

# 产物：dist\AtkkPing-HeroUI.exe
```

开发前端界面时可运行 `pnpm dev` 启动 Vite 开发服务器，但 ICMP 探测相关功能依赖 C# 宿主（`chrome.webview.hostObjects`），完整功能请运行构建后的 exe。

## 配置与日志

- 界面配置自动保存到 `%APPDATA%\AtkkPingHeroUI\settings.json`
- Ping 日志默认写入 exe 所在目录（可在「选项 → Ping 日志」中启用），格式与原版兼容：

```
2026/12/23 14:58:46 
---- 本文件由 AtkkPing.exe 创建 -----
Ping from 192.168.6.18 to 127.0.0.1
==============================================================================
         Ping to 127.0.0.1 with 32 bytes of data and 32 of TTL:
...
```

## 说明与致谢

- 原版 ATKKPING：Copyright (C) 2000 by Tomoyoshi Tsuchiya, Allied Telesis, K.K. Systems Engineerings；汉化：偃月青龙。
- 本项目为界面重制版，与原作者及 Allied Telesis 无关。
- 仅用于网络设备评估与学习用途，请遵守当地法律法规。

## License

[MIT](LICENSE)
