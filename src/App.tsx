import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button, addToast } from '@heroui/react';
import { ShieldAlert } from 'lucide-react';
import { atkk } from './bridge';
import { SessionsPanel, loadSnapshots, saveSnapshots } from './Sessions';
import { SchedulesPanel } from './components/Schedules';
import {
  buildProbeConfig, loadSchedules, parseSchedulesFromSettings, saveSchedules,
  type Schedule,
} from './scheduler';
import { SyncDialog } from './components/SyncDialog';
import {
  applyBundleToState, buildSyncBundle, collectSyncState, serializeBundle, stashBackup,
  SECRET_ALERT_FIELDS, type ImportMode, type SyncBundle,
} from './sync';
import { buildTimelineSvg } from './Timeline';
import { TcpPanel, HttpPanel, MtrPanel, BatchPanel, SubnetPanel, type TcpPrefill } from './Probes';
import { MultiPanel } from './MultiPanel';
import { PaneGrip, useSideWidth } from './pane';
import {
  applyMotion, applyTheme, loadMotionMode, loadThemeMode, resolveTheme,
  THEME_KEY, THEME_META, THEME_TOKENS, type MotionMode, type ResolvedTheme, type ThemeMode,
} from './theme';
import {
  DEFAULT_CONFIG, EMPTY_STATS, FAV_KEY, RECENT_KEY, PRESET_KEY, PRESET_FIELDS,
  loadPresets, loadHostList, saveHostList, validateHost, ms2, ms0,
  type Config, type Stat, type LineItem, type HistoryPoint, type Preset,
  type CtxState, type Mode, type UpdateState, type chromeWebview,
} from './types';
import { TitleBar } from './components/TitleBar';
import { StatusStrip } from './components/StatusStrip';
import { TargetCard } from './components/TargetCard';
import { ParamPane } from './components/ParamPane';
import { StatsPanel } from './components/StatsPanel';
import { LogPanel } from './components/LogPanel';
import { ContextMenu } from './components/ContextMenu';
import { Modals } from './components/Modals';
import { UpdateCard } from './components/UpdateCard';

/* App shell (Phase 2 split): all state, effects, bridge wiring and handlers
   live here; the title bar, status strip, target card, parameter pane,
   statistics, log console, context menu, dialogs and update card are
   components under src/components/. No behaviour change intended. */

export default function App() {
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [stats, setStats] = useState<Stat>(EMPTY_STATS);
  const [lines, setLines] = useState<LineItem[]>([]);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [status, setStatus] = useState<'idle' | 'running' | 'stopped'>('idle');
  const [filter, setFilter] = useState<'all' | 'reply' | 'timeout' | 'error'>('all');
  const [modal, setModal] = useState<null | 'dataSize' | 'pingLog' | 'notice' | 'about' | 'permission' | 'preset' | 'alert' | 'sync'>(null);
  const [syncTab, setSyncTab] = useState<'export' | 'import'>('export');
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const updBusy = useRef(false);
  const [upd, setUpd] = useState<UpdateState>(null);
  const [localIp, setLocalIp] = useState('127.0.0.1');
  const [version, setVersion] = useState('1.5.3');
  const [logPath, setLogPath] = useState('');
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [permissionMsg, setPermissionMsg] = useState('');
  const [maximized, setMaximized] = useState(false);
  const [ctx, setCtx] = useState<CtxState>(null);
  const [ctxPos, setCtxPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });
  const ctxRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<Mode>('icmp');
  /* Phase 3 P2：子网面板“查端口”跳转用的 TCP 预填（host + 端口段 + nonce）。 */
  const [tcpPrefill, setTcpPrefill] = useState<TcpPrefill>(null);
  const jumpToTcp = useCallback((ip: string) => {
    atkk.stop(); setStatus('idle'); setCtx(null);
    setTcpPrefill({ host: ip, portFrom: 80, portTo: 443, nonce: Date.now() });
    setMode('tcp'); patchNested('ui', { mode: 'tcp' } as any);
  }, []);
  const [miniOn, setMiniOn] = useState(false);
  const [ipLookup, setIpLookup] = useState<{ open: boolean; ip: string }>({ open: false, ip: '' });
  /* v1.4.5：主题、结果区跟随、虚拟滚动、参数预设 */
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => resolveTheme(loadThemeMode()));
  const [motionMode, setMotionMode] = useState<MotionMode>(() => loadMotionMode());
  const [alertFlash, setAlertFlash] = useState(0);
  /* Phase 2 alert channel test: only success/failure text is stored, never the endpoint */
  const [alertTest, setAlertTest] = useState<{ ch: string; busy: boolean; msg: string; ok?: boolean } | null>(null);
  const testAlertChannel = useCallback(async (ch: string) => {
    setAlertTest({ ch, busy: true, msg: '发送中…' });
    const r = await atkk.testAlertChannel(ch, config.alert);
    if (r && r.ok) setAlertTest({ ch, busy: false, msg: '发送成功，请到对应群 / 对话里查看', ok: true });
    else setAlertTest({ ch, busy: false, msg: `发送失败：${(r && r.error) || '未知错误'}`, ok: false });
  }, [config.alert]);
  const [favHosts, setFavHosts] = useState<string[]>(() => loadHostList(FAV_KEY));
  const [recentHosts, setRecentHosts] = useState<string[]>(() => loadHostList(RECENT_KEY));
  const [sideCollapsed, setSideCollapsed] = useState(false);
  const [follow, setFollow] = useState(true);
  const [vScroll, setVScroll] = useState(0);
  const [vHeight, setVHeight] = useState(420);
  const [presets, setPresets] = useState<Preset[]>(() => loadPresets());
  /* Phase 3 · 定时任务：主存 localStorage（atkk_schedules_v1），并随配置一起
     镜像进 settings.json（见下方 saveConfig / loadConfig 分支）。 */
  const [schedules, setSchedules] = useState<Schedule[]>(() => loadSchedules());
  const configRef = useRef(config);
  configRef.current = config;
  const [presetName, setPresetName] = useState('');
  const [presetSel, setPresetSel] = useState('');
  const side = useSideWidth('icmp', 386);
  const toggleFav = useCallback((host: string) => {
    const h = host.trim();
    if (!h) return;
    setFavHosts((prev) => {
      const next = prev.includes(h) ? prev.filter((x) => x !== h) : [h, ...prev].slice(0, 8);
      saveHostList(FAV_KEY, next);
      return next;
    });
  }, []);
  const [ifaces, setIfaces] = useState<{ name: string; description: string; ip: string }[]>([]);
  const [gateway, setGateway] = useState('192.168.1.1');
  const lineId = useRef(0);
  const consoleRef = useRef<HTMLDivElement>(null);
  const virtualRef = useRef(false);

  const patch = useCallback((p: Partial<Config>) => setConfig((c) => ({ ...c, ...p })), []);
  const patchNested = useCallback(<K extends 'stopOn' | 'stopAfterSeconds' | 'logSettings' | 'ui' | 'alert'>(key: K, p: Partial<Config[K]>) => {
    setConfig((c) => ({ ...c, [key]: { ...c[key], ...p } }));
  }, []);

  const hostError = useMemo(() => validateHost(config.host), [config.host]);

  /* 主题：写到 html[data-theme] 并记忆；auto 时跟系统切换实时生效 */
  useEffect(() => {
    try { localStorage.setItem(THEME_KEY, themeMode); } catch {}
    setResolvedTheme(applyTheme(themeMode));
    if (themeMode !== 'auto') return;
    let mq: MediaQueryList | null = null;
    try { mq = window.matchMedia('(prefers-color-scheme: dark)'); } catch { return; }
    const onChange = () => setResolvedTheme(applyTheme('auto'));
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, [themeMode]);

  const cycleTheme = useCallback(() => {
    const order: ThemeMode[] = ['amber', 'celadon', 'light', 'dark', 'auto'];
    const next = order[(order.indexOf(themeMode) + 1) % order.length];
    setThemeMode(next);
    addToast({
      title: `主题：${next === 'auto' ? `跟随系统（当前${THEME_META[resolveTheme('auto')].label}）` : THEME_META[resolveTheme(next)].label}`,
      timeout: 1400,
    });
  }, [themeMode]);

  /* 动效：写到 html[data-motion] 并记忆；最快 Ping 运行时自动降级为 off */
  useEffect(() => {
    try { localStorage.setItem('atkk_motion', motionMode); } catch {}
    applyMotion(motionMode, status === 'running' && config.ignoreInterval);
  }, [motionMode, status, config.ignoreInterval]);

  /* 参数预设：localStorage 持久化，只存探测参数 */
  const savePresets = useCallback((next: Preset[]) => {
    setPresets(next);
    try { localStorage.setItem(PRESET_KEY, JSON.stringify(next)); } catch {}
  }, []);
  const applyPreset = useCallback((p: Preset) => {
    setConfig((c) => ({ ...c, ...p.cfg, ui: c.ui }));
    addToast({ title: `已套用预设「${p.name}」`, timeout: 1600 });
  }, []);
  const commitPreset = useCallback(() => {
    const name = presetName.trim() || config.host.trim() || `预设 ${presets.length + 1}`;
    const cfg: Partial<Config> = {};
    PRESET_FIELDS.forEach((k) => { (cfg as any)[k] = (config as any)[k]; });
    savePresets([...presets.filter((x) => x.name !== name), { id: `p${Date.now()}`, name, cfg }]);
    setPresetName('');
    setModal(null);
    setPresetSel(name);
    addToast({ title: `预设「${name}」已保存`, timeout: 1600 });
  }, [presetName, config, presets, savePresets]);

  useEffect(() => {
    let cleanup = () => {};
    (async () => {
      try {
        const saved = await atkk.loadConfig();
        if (saved && Object.keys(saved).length) {
          /* 定时任务：localStorage 为主；若本机 localStorage 为空而 settings.json
             里有镜像（换过浏览器缓存/重装后首次打开），采用镜像。 */
          const fromSettings = parseSchedulesFromSettings(saved);
          if (fromSettings.length && loadSchedules().length === 0) {
            setSchedules(fromSettings);
            saveSchedules(fromSettings);
          }
          const { schedules: _sched, ...rest } = saved;
          setConfig({
          ...DEFAULT_CONFIG, ...rest,
          stopOn: { ...DEFAULT_CONFIG.stopOn, ...(rest.stopOn || {}) },
          stopAfterSeconds: { ...DEFAULT_CONFIG.stopAfterSeconds, ...(rest.stopAfterSeconds || {}) },
          sourceIp: rest.sourceIp || '',
          logSettings: { ...DEFAULT_CONFIG.logSettings, ...(rest.logSettings || {}) },
          alert: { ...DEFAULT_CONFIG.alert, ...((rest as any).alert || {}) },
          ui: { ...DEFAULT_CONFIG.ui, ...(rest.ui || {}) },
        });
        const savedMode = (rest.ui && (rest.ui as any).mode) || '';
        if (['icmp', 'tcp', 'http', 'mtr', 'batch', 'subnet', 'multi'].indexOf(savedMode) >= 0) setMode(savedMode);
        }
        setLocalIp(await atkk.getLocalIp());
        setIfaces(await atkk.getInterfaces());
        try { const gw = await atkk.getGateway(); if (gw) setGateway(gw); } catch {}
        setVersion(await atkk.getVersion());
        setIsAdmin(await atkk.isAdmin());
        setMaximized(await atkk.isMaximized());
      } catch {}
    })();
    cleanup = atkk.onEvent((ev) => {
      /* 输出与统计只认 ICMP 模式；status 是全局状态（标题栏、开始/停止按钮）必须照收 */
      if ((ev.type === 'line' || ev.type === 'stats') && ev.mode && ev.mode !== 'icmp') return;
      if (ev.type === 'line') {
        const id = ++lineId.current;
        setLines((prev) => [...prev.slice(-1900), {
          id, line: ev.line, level: ev.level, category: ev.category, seq: ev.seq, rtt: ev.rtt, size: ev.size, tooLate: ev.tooLate,
        }]);
        if (ev.seq !== undefined) {
          /* Phase 3 · 1 小时窗口：history 是 3600 点环形缓冲（1 秒间隔 ≈ 1 小时），
             Timeline 按时间分桶降采样到 240 点渲染，不再是 240 点硬截断。 */
          setHistory((prev) => [...prev.slice(-3599), {
            seq: ev.seq,
            rtt: ev.level === 'reply' || ev.level === 'latelate' ? ev.rtt : null,
            size: ev.size || 0,
            t: Date.now(),
          }]);
        }
      } else if (ev.type === 'stats') {
        setStats(ev.stats);
      } else if (ev.type === 'status') {
        setStatus(ev.status);
        if (ev.logPath) setLogPath(ev.logPath);
      } else if (ev.type === 'updateProgress') {
        setUpd((u) => (u && u.phase === 'down'
          ? { ...u, pct: Number(ev.pct) || 0, speed: Number(ev.speed) || u.speed, src: ev.src ? String(ev.src) : u.src }
          : u));
      } else if (ev.type === 'updateRetry') {
        setUpd((u) => (u && u.phase === 'down' ? { ...u, pct: 0, src: `${String(ev.from || '')} 失败，正在换源` } : u));
      } else if (ev.type === 'updateError') {
        setUpd({ phase: 'err', pct: 0, ver: '', msg: String(ev.error || '更新失败') });
        updBusy.current = false;
      } else if (ev.type === 'alert') {
        /* Phase 2 · 告警：宿主 MaybeAlert 已按所选通道发推送、导出日志切片，
           前端再做状态条闪烁 + toast，toast 里带上导出的日志路径方便定位现场。 */
        setAlertFlash(Date.now());
        addToast({
          title: String(ev.title || '阈值告警'),
          description: String(ev.message || '') + (ev.logFile ? `\n日志切片：${ev.logFile}` : ''),
          color: 'danger', timeout: 8000,
        });
      } else if (ev.type === 'env') {
        setIsAdmin(!!ev.isAdmin);
      } else if (ev.type === 'permission') {
        setIsAdmin(!!ev.isAdmin);
        setPermissionMsg(ev.message || 'ICMP 探测需要管理员权限');
        setModal('permission');
        addToast({ title: '权限不足', description: ev.message || '需要以管理员身份运行', color: 'danger', timeout: 6000 });
      } else if (ev.type === 'validation') {
        addToast({ title: '参数校验失败', description: ev.message, color: 'danger', timeout: 5000 });
      } else if (ev.type === 'warn') {
        addToast({ title: ev.title || '提示', description: ev.message, color: 'warning', timeout: 6000 });
      } else if (ev.type === 'error') {
        addToast({ title: 'ICMP 错误', description: ev.message, color: 'danger', timeout: 5000 });
      }
    });
    const offMax = atkk.onMaximizedChange((v: boolean) => setMaximized(v));
    return () => { cleanup(); offMax(); };
  }, []);

  useEffect(() => {
    const el = consoleRef.current;
    if (!el) return;
    setVHeight(el.clientHeight);
    if (!follow) return;
    const id = requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
      setVScroll(el.scrollTop);
    });
    return () => cancelAnimationFrame(id);
  }, [lines, status, filter, follow]);

  /* 结果区滚动：手动往上翻就停跟随，滚回底部自动恢复；
     虚拟列表模式下同一个 scrollTop 决定渲染窗口。 */
  const onLogScroll = useCallback(() => {
    const el = consoleRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
    setFollow((f) => (f === nearBottom ? f : nearBottom));
    if (virtualRef.current) setVScroll(el.scrollTop);
  }, []);

  useEffect(() => {
    /* 配置 + 定时任务一起存：宿主 SaveConfig 把整个 JSON 合并进 settings.json，
       schedules 只是多一个顶层键，宿主不解析它；前端 loadConfig 时再读回。
       手动 Start 走的 config 不含 schedules（见 startScheduledProbe），
       所以探测参数里不会多出无关字段。 */
    const t = setTimeout(() => atkk.saveConfig({ ...config, schedules } as any).catch(() => {}), 350);
    return () => clearTimeout(t);
  }, [config, schedules]);

  /* Phase 3 · 定时任务启动入口（SchedulesPanel 的引擎调用）：
     icmp 同步进主界面（目标/次数可见、结果进主控制台）；multi/http 直接按
     各面板的 start 形状发给宿主，不强行切模式。 */
  const startScheduledProbe = useCallback(async (s: Schedule): Promise<{ ok: boolean; error?: string }> => {
    const cfg = buildProbeConfig(s, configRef.current);
    try {
      if (s.kind === 'icmp') {
        setLines([]); setHistory([]); setStats(EMPTY_STATS); setFilter('all'); setLogPath('');
        setFollow(true); setVScroll(0);
        setConfig(cfg);
        const res = await atkk.start(cfg);
        return res || { ok: false, error: '宿主无返回' };
      }
      const res = await atkk.start(cfg);
      return res || { ok: false, error: '宿主无返回' };
    } catch (e: any) {
      return { ok: false, error: (e && e.message) || String(e) };
    }
  }, []);

  const handleStart = useCallback(async () => {
    const h = config.host.trim();
    if (h) {
      setRecentHosts((prev) => {
        const next = [h, ...prev.filter((x) => x !== h)].slice(0, 8);
        saveHostList(RECENT_KEY, next);
        return next;
      });
    }
    if (hostError) {
      addToast({ title: '目标主机无效', description: hostError, color: 'danger', timeout: 4000 });
      return;
    }
    setLines([]); setHistory([]); setStats(EMPTY_STATS); setFilter('all'); setLogPath('');
    setFollow(true); setVScroll(0);
    try {
      const res = await atkk.start(config);
      if (res && !res.ok && res.error) {
        addToast({ title: '参数校验失败', description: res.error, color: 'danger', timeout: 5000 });
      }
    } catch (e: any) {
      addToast({ title: '启动失败', description: e.message, color: 'danger' });
    }
  }, [config, hostError]);

  const handleStop = useCallback(async () => { await atkk.stop(); }, []);

  /* Space 开始 / 停止（输入框、按钮聚焦时不拦截） */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.ctrlKey || e.altKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (t) {
        const tag = t.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'BUTTON' || tag === 'SELECT' || t.isContentEditable) return;
        if (t.getAttribute && t.getAttribute('role') === 'button') return;
      }
      e.preventDefault();
      if (status === 'running') handleStop(); else handleStart();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [status, handleStart, handleStop]);

  /* Esc 停止 / Ctrl+E 导出 TXT / F1 关于 —— 与 WinMTR、PingPlotter 的常用键位保持一致 */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { if (status === 'running') { e.preventDefault(); handleStop(); } return; }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        const txt = lines.map((l) => l.line).join('\r\n');
        if (txt) atkk.exportText(txt, `AtkkPing-${(config.host || 'result').replace(/[\\/:*?"<>|]/g, '_')}.txt`)
          .then((r) => addToast({ title: r.ok ? '已导出 TXT' : r.canceled ? '已取消' : '导出失败', description: r.ok ? r.path : r.error, color: r.ok ? 'success' : 'danger', timeout: 2600 }));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'i') { e.preventDefault(); setIpLookup({ open: true, ip: '' }); return; }
      if (e.key === 'F1') { e.preventDefault(); setModal('about'); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [status, handleStop, lines, config.host]);

  /* 点击任意位置关闭右键菜单 */
  useEffect(() => {
    if (!ctx) return;
    const close = () => setCtx(null);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setCtx(null); };
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('mousedown', close); window.removeEventListener('keydown', onKey); };
  }, [ctx]);

  /* 迷你面板：把最新丢包 / 平均延迟推给桌面小窗 */
  useEffect(() => {
    if (!miniOn) return;
    atkk.setMini(config.host, `丢包 ${stats.loss.toFixed(1)}%（${stats.received}/${stats.sent}）`, stats.avg !== null ? `平均 ${stats.avg.toFixed(1)} ms` : '平均 --');
  }, [miniOn, stats.sent, stats.loss, stats.avg, config.host]);

  const handleSaveSession = useCallback(() => {
    atkk.saveSession({ mode, config, stats, savedLines: lines }).then((r) => {
      if (r.canceled) return;
      addToast({ title: r.ok ? '会话已保存' : '保存失败', description: r.ok ? r.path : r.error, color: r.ok ? 'success' : 'danger', timeout: 3000 });
    });
  }, [mode, config, stats, lines]);

  const handleLoadSession = useCallback(() => {
    atkk.loadSession().then((r) => {
      if (r.canceled) return;
      if (!r.ok) { addToast({ title: '载入失败', description: r.error, color: 'danger', timeout: 4000 }); return; }
      const recs: any[] = Array.isArray((r as any).records) ? (r as any).records : [];
      const restored = recs.map((x: any, i: number) => ({
        id: i + 1,
        level: (x && x.level) || (x && x.ok === false ? 'timeout' : 'reply'),
        rtt: x && typeof x.rtt === 'number' ? x.rtt : null,
        line: typeof x === 'string' ? x : (x && (x.line || x.text)) || `${x && x.time ? x.time + ' ' : ''}${x && (x.message || x.result) || JSON.stringify(x)}`,
      }));
      if (restored.length) setLines(restored);
      const meta: any = (r as any).meta || {};
      const cfg = meta && meta.config ? meta.config : meta;
      if (cfg && typeof cfg === 'object' && typeof cfg.host === 'string') {
        setConfig((c) => ({ ...c, ...cfg, ui: c.ui, alert: { ...c.alert, ...(cfg.alert || {}) } }));
      }
      if (meta && meta.mode && typeof meta.mode === 'string') setMode(meta.mode);
      addToast({ title: `已载入 ${restored.length} 条记录`, description: (r as any).savedAt ? `保存于 ${(r as any).savedAt}` : undefined, color: 'success', timeout: 3000 });
    });
  }, []);

  const handleReset = () => {
    setConfig({ ...DEFAULT_CONFIG, ui: { ...DEFAULT_CONFIG.ui } });
    addToast({ title: '已恢复默认设置', color: 'success', timeout: 1800 });
  };

  const visibleLines = useMemo(() => {
    if (filter === 'all') return lines;
    if (filter === 'reply') return lines.filter((l) => ['reply', 'latelate', 'header', 'summary'].includes(l.level));
    if (filter === 'timeout') return lines.filter((l) => l.level === 'timeout');
    return lines.filter((l) => l.level === 'error' || l.level === 'latelate');
  }, [lines, filter]);

  /* 行数上限按窗口高度算：大屏能多显示，小屏不白堆 DOM */
  const MAX_ROWS = useMemo(() => Math.max(260, Math.min(4000, Math.round((window.innerHeight - 340) / 23))), []);
  const shownLines = useMemo(() => (visibleLines.length > MAX_ROWS ? visibleLines.slice(-MAX_ROWS) : visibleLines), [visibleLines, MAX_ROWS]);

  /* 虚拟滚动：超过 140 行只渲染视口内的行（固定 21px 行高） */
  const ROW_H = 23;
  const virtual = shownLines.length > 140;
  virtualRef.current = virtual;
  const winStart = virtual ? Math.max(0, Math.floor(vScroll / ROW_H) - 10) : 0;
  const winEnd = virtual
    ? Math.min(shownLines.length, Math.ceil((vScroll + Math.max(vHeight, 240)) / ROW_H) + 10)
    : shownLines.length;
  const windowLines = useMemo(
    () => (virtual ? shownLines.slice(winStart, winEnd) : shownLines),
    [virtual, shownLines, winStart, winEnd],
  );

  const exportText = useCallback(() => lines.map((l) => l.line).join('\r\n'), [lines]);
  const copyText = async (text: string, tip = '已复制') => {
    try {
      await navigator.clipboard.writeText(text);
      addToast({ title: tip, color: 'success', timeout: 1400 });
    } catch {
      addToast({ title: '复制失败', color: 'danger', timeout: 1800 });
    }
  };
  const summaryText = useCallback(() => {
    const c = stats.categories || EMPTY_STATS.categories!;
    return [
      `AtkkPing 统计摘要`,
      `目标: ${config.host}`,
      `发送 ${stats.sent} / 接收 ${stats.received} / 丢失 ${stats.loss.toFixed(2)}%`,
      `最小 ${ms0(stats.min)}ms / 平均 ${ms2(stats.avg)}ms / 最大 ${ms0(stats.max)}ms`,
      `抖动 ${ms2(stats.jitter)}ms / 标准差 ${ms2(stats.stddev)}ms`,
      `P50 ${ms2(stats.p50)}ms / P90 ${ms2(stats.p90)}ms / P95 ${ms2(stats.p95)}ms / P99 ${ms2(stats.p99)}ms`,
      `错误分类: 超时 ${c.timeouts} / 不可达 ${c.unreachable} / TTL ${c.ttl} / 被过滤 ${c.filtered} / 解析失败 ${c.resolve} / 权限 ${c.permission} / 其它 ${c.other}`,
      `开始 ${stats.start} / 结束 ${stats.stop} / 经过 ${stats.elapsed}`,
    ].join('\r\n');
  }, [config.host, stats]);

  const saveCsv = async () => {
    try {
      const res = await atkk.exportCsv(config.logSettings.timestampFormat);
      if (res.ok) addToast({ title: 'CSV 已导出', description: `${res.count ?? 0} 条记录 · ${res.path ?? ''}`, color: 'success', timeout: 3200 });
      else if (!res.canceled) addToast({ title: '导出失败', description: res.error || '未知错误', color: 'danger', timeout: 3000 });
    } catch (e: any) {
      addToast({ title: '导出失败', description: e.message, color: 'danger' });
    }
  };
  const saveTxt = async () => {
    try {
      const res = await atkk.exportText(exportText(), `AtkkPing-${(config.host || 'result').replace(/[\\/:*?"<>|]/g, '_')}.txt`);
      if (res.ok) addToast({ title: '输出已另存', description: res.path || '', color: 'success', timeout: 2600 });
      else if (!res.canceled) addToast({ title: '另存失败', description: res.error || '未知错误', color: 'danger', timeout: 3000 });
    } catch (e: any) {
      addToast({ title: '另存失败', description: e.message, color: 'danger' });
    }
  };

  const relaunchAdmin = async () => {
    try {
      const res = await atkk.relaunchAsAdmin();
      if (!res.ok) addToast({ title: '无法提升权限', description: res.error || '已取消', color: 'warning', timeout: 3000 });
    } catch (e: any) {
      addToast({ title: '无法提升权限', description: e.message, color: 'danger' });
    }
  };

  const saveReport = useCallback(async () => {
    const rows = lines.slice(-3000).map((l) => l.line);
    const c = stats.categories || EMPTY_STATS.categories!;
    const esc = (s: string) => s.replace(/[&<>]/g, (m) => (m === '&' ? '&amp;' : m === '<' ? '&lt;' : '&gt;'));
    /* P1-e：报告里嵌一张 RTT 折线内联 SVG（与 Timeline 同一套数学，导出时刻的
       静态快照，不依赖外部图片文件；折线色跟当前主题走）。 */
    const chartLine = THEME_TOKENS[resolvedTheme]?.['--atkk-chart-line'] || '#2563eb';
    const chartPts = history.slice(-3600).map((p) => ({ i: p.seq, rtt: p.rtt, t: p.t }));
    const chartSvg = chartPts.length ? buildTimelineSvg(chartPts, { lineColor: chartLine }) : '';
    const chartHtml = chartSvg
      ? `<h2>RTT 趋势图（最近 ${chartPts.length} 个点）</h2><div style="overflow-x:auto">${chartSvg}</div>`
      : '';
    const kv = (k: string, v: string) => `<tr><th>${k}</th><td>${esc(v)}</td></tr>`;
    const tiles: [string, string][] = [
      ['发送包', String(stats.sent)], ['接收', String(stats.received)], ['超时', String(stats.timeouts)],
      ['丢包率', stats.loss.toFixed(2) + '%'], ['最小', ms0(stats.min)], ['最大', ms0(stats.max)],
      ['平均', ms2(stats.avg)], ['抖动', ms2(stats.jitter)], ['标准差', ms2(stats.stddev)], ['P95', ms2(stats.p95)],
    ];
    const html = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>ATKKPING 报告 · ${esc(config.host || 'ICMP')}</title>`
      + `<style>body{font:14px/1.65 "Segoe UI",-apple-system,sans-serif;color:#0f172a;margin:0;padding:28px 32px;}`
      + `h1{font-size:19px;margin:0 0 4px}h2{font-size:14px;margin:22px 0 8px;color:#334155}`
      + `.sub{color:#64748b;font-size:12px;margin-bottom:14px}`
      + `.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:8px}`
      + `.t{border:1px solid #dbeafe;border-radius:10px;padding:8px 10px;background:#f8fbff}`
      + `.t b{display:block;font:700 18px ui-monospace,Consolas,monospace;color:#1d4ed8}`
      + `.t span{font-size:11px;color:#64748b}`
      + `table.info{border-collapse:collapse;font-size:12.5px}table.info th{text-align:left;color:#64748b;font-weight:500;padding:3px 14px 3px 0;white-space:nowrap}`
      + `table.info td{padding:3px 0;font-family:ui-monospace,Consolas,monospace}`
      + `pre{margin:0;padding:12px;border:1px solid #e2e8f0;border-radius:10px;background:#fbfdff;font:12px/1.55 ui-monospace,Consolas,monospace;white-space:pre-wrap;word-break:break-all;max-height:60vh;overflow:auto}`
      + `footer{margin-top:18px;color:#94a3b8;font-size:11px}</style>`
      + `<h1>ATKKPING 丢包测试报告</h1>`
      + `<div class="sub">目标 ${esc(config.host || '—')} · 生成时间 ${new Date().toLocaleString('zh-CN')} · 版本 v${version}</div>`
      + `<div class="grid">${tiles.map(([k, v]) => `<div class="t"><span>${k}</span><b>${esc(v)}</b></div>`).join('')}</div>`
      + chartHtml
      + `<h2>探测参数</h2><table class="info">`
      + kv('间隔', config.interval + ' ms' + (config.ignoreInterval ? '（最快 Ping）' : ''))
      + kv('次数', config.forever ? '永远' : String(config.count))
      + kv('TTL / 数据量', config.ttl + ' / ' + config.dataSize + ' B')
      + kv('不分割数据包', config.df ? '是' : '否')
      + kv('源网卡', config.sourceIp || '自动（系统默认路由）')
      + kv('开始 / 经过', stats.start + ' / ' + stats.elapsed)
      + `</table><h2>错误分类</h2><table class="info">`
      + kv('超时 / 不可达', c.timeouts + ' / ' + c.unreachable)
      + kv('TTL 过期 / 被过滤', c.ttl + ' / ' + c.filtered)
      + kv('解析失败 / 权限 / 其它', c.resolve + ' / ' + c.permission + ' / ' + c.other)
      + `</table><h2>结果明细（最近 ${rows.length} 条）</h2><pre>${esc(rows.join('\n')) || '（无数据）'}</pre>`
      + `<footer>由 AtkkPing HeroUI v${version} 生成 · 基于 ATKKPING 修改</footer></html>`;
    const r = await atkk.exportAny(html, `AtkkPing-report-${(config.host || 'icmp').replace(/[^\w.-]/g, '_')}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.html`, 'HTML 文件|*.html|所有文件|*.*');
    addToast({ title: r.ok ? '报告已导出' : r.canceled ? '已取消' : '导出失败', description: r.ok ? r.path : r.error, color: r.ok ? 'success' : 'danger', timeout: 4200 });
  }, [lines, stats, config, version, history, resolvedTheme]);

  /* Phase 3 · P2 配置同步（本地文件，无云端）：导出 / 导入共用一个对话框，
     替代旧的宿主 ExportConfigAsync / ImportConfigAsync（只搬 settings.json、
     不校验、不备份、密钥明文入库）。设置写回 settings.json 靠下面已有的
     saveConfig 防抖 effect；快照列表写 localStorage 后，Sessions 面板下次
     打开时读到新列表。 */
  const syncCounts = useMemo(() => ({
    presets: presets.length,
    favourites: favHosts.length,
    recentHosts: recentHosts.length,
    snapshots: loadSnapshots().length,
    hasSecrets: SECRET_ALERT_FIELDS.some((k) => (config.alert as any)[k]),
  }), [presets, favHosts, recentHosts, config.alert]);

  const doExportSync = useCallback(async (includeSecrets: boolean) => {
    const state = collectSyncState(config, themeMode, motionMode, version);
    const text = serializeBundle(buildSyncBundle(state, includeSecrets));
    const fileName = `AtkkPing-sync-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.json`;
    const r = await atkk.exportAny(text, fileName, 'JSON 文件|*.json|所有文件|*.*');
    if (r.ok) return r;
    // 宿主不可用（浏览器里开发预览）时走浏览器下载
    if ((r.error || '').includes('未检测到宿主')) {
      try {
        const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 2000);
        return { ok: true, path: fileName };
      } catch { /* fall through */ }
    }
    return r;
  }, [config, themeMode, motionMode, version]);

  const doApplySync = useCallback(async (bundle: SyncBundle, mode: ImportMode) => {
    try {
      const current = collectSyncState(config, themeMode, motionMode, version);
      const backupText = stashBackup(current); // 先备份，再覆盖
      const next = applyBundleToState(current, bundle, mode);
      setConfig(next.config);
      savePresets(next.presets);
      setFavHosts(next.favourites); saveHostList(FAV_KEY, next.favourites);
      setRecentHosts(next.recentHosts); saveHostList(RECENT_KEY, next.recentHosts);
      saveSnapshots(next.snapshots);
      if (next.themeMode !== themeMode) setThemeMode(next.themeMode);
      if (next.motionMode !== motionMode) setMotionMode(next.motionMode);
      return { ok: true, backupText };
    } catch (e: any) {
      return { ok: false, error: (e && e.message) || '导入时出错，配置未改动' };
    }
  }, [config, themeMode, motionMode, version, savePresets]);

  const doCheckUpdate = useCallback(async () => {
    if (updBusy.current) return;
    updBusy.current = true;
    setUpd({ phase: 'check', pct: 0, ver: '' });
    atkk.updTrace('start');

    const r = await atkk.checkUpdate();
    atkk.updTrace(`check ok=${r.ok} cur=${r.current} latest=${r.latest} hasNew=${r.hasNew} asset=${r.asset ? 'yes' : 'no'} err=${r.error || ''}`);
    if (!r.ok) {
      updBusy.current = false;
      setUpd({ phase: 'err', pct: 0, ver: '', msg: r.error || '请求 GitHub 失败（可能被网络或代理拦截）' });
      return;
    }
    if (!r.hasNew) {
      updBusy.current = false;
      setUpd(null);
      addToast({ title: '已是最新版本', description: `当前 v${r.current}`, color: 'default', timeout: 3000 });
      return;
    }
    if (!r.asset) {
      updBusy.current = false;
      setUpd({ phase: 'err', pct: 0, ver: r.latest || '', msg: r.notice || '该 Release 没有可校验的 exe 资产，请到 Releases 页面手动下载并核对 SHA-256' });
      return;
    }

    setUpd({ phase: 'down', pct: 0, ver: r.latest || '' });
    const d = await atkk.downloadUpdate(r.asset, r.sha256, r.assetSize);
    atkk.updTrace(`download ok=${d.ok} file=${d.file || ''} size=${d.size || 0} err=${d.error || ''}`);
    if (!d.ok || !d.file) {
      updBusy.current = false;
      setUpd({ phase: 'err', pct: 0, ver: r.latest || '', msg: d.error || '下载失败' });
      return;
    }

    setUpd({ phase: 'apply', pct: 100, ver: r.latest || '' });
    await new Promise((res) => setTimeout(res, 900));
    atkk.applyUpdate(d.file, r.sha256);
  }, []);

  /* 菜单点外部关闭：用 document 捕获监听，而不是铺一层全屏遮罩——
     遮罩会把「菜单打开时的第一次点击」吃掉，表现为“有概率点了没反应”。 */
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      const el = menuRef.current;
      if (el && e.target instanceof Node && el.contains(e.target)) return;
      setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('mousedown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  /* 标题栏拖动：必须真的移动超过 4px 才交给宿主开始拖窗口。
     原来按下即拖，点在标题栏空白处（比如齿轮旁边差几像素）就会把窗口拽走，
     看起来像“按钮点了没反应”。 */
  const startDrag = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement;
    if (el.closest('button,[role="button"],a,input,select,textarea,label,[data-no-drag]')) return;
    const sx = e.clientX, sy = e.clientY;
    let fired = false;
    const cleanup = () => {
      window.removeEventListener('mousemove', onMove, true);
      window.removeEventListener('mouseup', onUp, true);
    };
    const onMove = (ev: MouseEvent) => {
      if (fired) return;
      if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) < 4) return;
      fired = true;
      cleanup();
      try { (window as chromeWebview).chrome?.webview?.postMessage('atkk-drag'); } catch {}
    };
    const onUp = () => cleanup();
    window.addEventListener('mousemove', onMove, true);
    window.addEventListener('mouseup', onUp, true);
  };

  /* WebView2 铺满客户区，窗口边缘的命中测试到不了 Form：
     这里自己量边缘，把 WM_NCHITTEST 命中码发给宿主去走系统拖拽。 */
  useEffect(() => {
    const hit = (x: number, y: number) => {
      const g = 7, w = window.innerWidth, h = window.innerHeight;
      const left = x <= g, right = x >= w - g, top = y <= g, bottom = y >= h - g;
      if (top && left) return 13;
      if (top && right) return 14;
      if (bottom && left) return 16;
      if (bottom && right) return 17;
      if (left) return 10;
      if (right) return 11;
      if (top) return 12;
      if (bottom) return 15;
      return 0;
    };
    const down = (e: MouseEvent) => {
      if (e.button !== 0) return;
      const ht = hit(e.clientX, e.clientY);
      if (!ht) return;
      e.preventDefault();
      e.stopPropagation();
      try { (window as chromeWebview).chrome?.webview?.postMessage('atkk-resize:' + ht); } catch { }
    };
    /* 光标形状：WebView2 铺满客户区，浏览器不会自动给窗口边缘画缩放箭头，得自己设。 */
    const CUR: Record<number, string> = {
      10: 'w-resize', 11: 'e-resize', 12: 'n-resize', 15: 's-resize',
      13: 'nw-resize', 14: 'ne-resize', 16: 'sw-resize', 17: 'se-resize',
    };
    const move = (e: MouseEvent) => {
      const ht = hit(e.clientX, e.clientY);
      const want = CUR[ht] || '';
      const b = document.body;
      if (want) { if (b.dataset.edgeCursor !== want) { b.style.cursor = want; b.dataset.edgeCursor = want; } }
      else if (b.dataset.edgeCursor) { b.style.cursor = ''; delete b.dataset.edgeCursor; }
    };
    window.addEventListener('mousedown', down, true);
    window.addEventListener('mousemove', move, true);
    return () => {
      window.removeEventListener('mousedown', down, true);
      window.removeEventListener('mousemove', move, true);
      document.body.style.cursor = '';
      delete document.body.dataset.edgeCursor;
    };
  }, []);

  const openCtx = (e: React.MouseEvent, line?: LineItem) => {
    e.preventDefault();
    e.stopPropagation();
    setCtx({ x: e.clientX, y: e.clientY, line });
    // 先用估算尺寸落位，避免首帧闪在上一位置，随后按真实尺寸校正
    setCtxPos({
      left: Math.max(8, Math.min(e.clientX, window.innerWidth - 206)),
      top: Math.max(8, Math.min(e.clientY, window.innerHeight - 226)),
    });
  };

  /* 传给 memo 行的回调必须稳定，否则 memo 形同虚设 */
  const rowCtxRef = useRef(openCtx);
  rowCtxRef.current = openCtx;
  const rowCtx = useCallback((e: React.MouseEvent, l: LineItem) => { rowCtxRef.current(e, l); }, []);


  /* 右键菜单按真实尺寸夹取边界：不再用固定 190px 估算，避免贴底/贴右溢出 */
  useEffect(() => {
    if (!ctx) return;
    const el = ctxRef.current;
    const pad = 8;
    const w = el?.offsetWidth || 190;
    const h = el?.offsetHeight || 210;
    setCtxPos({
      left: Math.max(pad, Math.min(ctx.x, window.innerWidth - w - pad)),
      top: Math.max(pad, Math.min(ctx.y, window.innerHeight - h - pad)),
    });
  }, [ctx]);

  return (
    <div className="app-shell">

      <TitleBar
        status={status} mode={mode} version={version} sent={stats.sent} loss={stats.loss}
        maximized={maximized} miniOn={miniOn} menuOpen={menuOpen} menuRef={menuRef}
        themeMode={themeMode} resolvedTheme={resolvedTheme} motionMode={motionMode}
        onStartDrag={startDrag}
        onSelectMode={(k) => { if (mode !== k) { atkk.stop(); setStatus('idle'); setCtx(null); setMode(k); patchNested('ui', { mode: k } as any); } }}
        onIpLookup={() => setIpLookup({ open: true, ip: config.host.trim() })}
        onIpLookupBlank={() => setIpLookup({ open: true, ip: '' })}
        onMiniToggle={() => { const next = !miniOn; setMiniOn(next); atkk.miniToggle(next); }}
        onToggleMenu={() => setMenuOpen((v) => !v)}
        onCloseMenu={() => setMenuOpen(false)}
        onSaveSession={handleSaveSession} onLoadSession={handleLoadSession}
        onTestAlert={() => atkk.testAlert()} onAlertSettings={() => setModal('alert')}
        onPingLog={() => setModal('pingLog')}
        onPresetModal={() => setModal('preset')}
        onExportConfig={() => { setSyncTab('export'); setModal('sync'); }} onImportConfig={() => { setSyncTab('import'); setModal('sync'); }}
        onCheckUpdate={doCheckUpdate} onReset={handleReset}
        onCycleTheme={cycleTheme}
        onToggleMotion={() => setMotionMode((m) => (m === 'light' ? 'off' : 'light'))}
        onNotice={() => setModal('notice')} onAbout={() => setModal('about')}
        onMinimize={() => atkk.minimize()}
        onToggleMaximize={() => { atkk.toggleMaximize(); setMaximized((v) => !v); }}
        onCloseWindow={() => atkk.close()}
      />

      <StatusStrip
        status={status} host={config.host} avg={stats.avg} loss={stats.loss} elapsed={stats.elapsed}
        slogan={THEME_META[resolvedTheme].slogan} alertFlash={alertFlash}
        sideCollapsed={sideCollapsed} onToggleSide={() => setSideCollapsed((v) => !v)}
      />

      {/* ============ Workspace (横版：左配置 / 右统计+输出) ============ */}
      {mode === 'icmp' ? (
      <div className="workspace">
        <aside className="workspace-side" style={{ width: sideCollapsed ? 0 : side.width, display: sideCollapsed ? 'none' : undefined }}>

          <TargetCard
            host={config.host} hostError={hostError} status={status}
            favHosts={favHosts} recentHosts={recentHosts} gateway={gateway} localIp={localIp}
            onHostChange={(v) => patch({ host: v })} onToggleFav={toggleFav}
            onStart={handleStart} onStop={handleStop}
          />

          {/* --- 权限提示 --- */}
          {isAdmin === false && (
            <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50/80 px-2.5 py-2">
              <ShieldAlert size={15} className="shrink-0 text-amber-600" />
              <div className="min-w-0 flex-1">
                <div className="text-[11.5px] font-semibold text-amber-800">非管理员权限运行</div>
                <div className="truncate text-[10.5px] text-amber-700/80">常规探测无需管理员，仅高级选项受限</div>
              </div>
              <Button size="sm" variant="flat" className="h-7 min-w-0 shrink-0 rounded-lg border border-amber-300 bg-white px-2 text-[11px] font-medium text-amber-700"
                onPress={relaunchAdmin}>
                以管理员重启
              </Button>
            </div>
          )}

          <ParamPane
            config={config} patch={patch} patchNested={patchNested}
            presets={presets} presetSel={presetSel} setPresetSel={setPresetSel} applyPreset={applyPreset}
            onOpenPresetModal={() => { setPresetName(config.host.trim()); setModal('preset'); }}
            onOpenDataSizeModal={() => setModal('dataSize')} ifaces={ifaces}
          />
        </aside>
        {!sideCollapsed && <PaneGrip onDown={side.onDown} onReset={side.reset} />}

        <main className="workspace-main">
          <StatsPanel stats={stats} history={history} status={status} />
          <LogPanel
            consoleRef={consoleRef} onLogScroll={onLogScroll} openCtx={openCtx} rowCtx={rowCtx}
            shownLines={shownLines} visibleLines={visibleLines} windowLines={windowLines}
            virtual={virtual} winStart={winStart} rowH={ROW_H}
            filter={filter} setFilter={setFilter} follow={follow} setFollow={setFollow}
            exportText={exportText} onClear={() => { setLines([]); setHistory([]); }}
            copyText={copyText} saveTxt={saveTxt} saveCsv={saveCsv}
            saveReport={saveReport} logPath={logPath}
          />
          <SessionsPanel current={stats.sent > 0 ? { target: config.host.trim(), mode: 'icmp', min: stats.min, avg: stats.avg, p95: stats.p95, loss: stats.loss, sent: stats.sent, received: stats.received } : null} />
          {/* Phase 3 · 定时任务：挂在 ICMP 主工作区最下方（快照面板之下），仅此处
              挂载一个计时器；应用关闭/--cli 时不运行，见 src/scheduler.ts。 */}
          <SchedulesPanel
            schedules={schedules} setSchedules={setSchedules}
            isRunning={status === 'running'} config={config}
            onStartProbe={startScheduledProbe}
          />
        </main>
      </div>
      ) : mode === 'tcp' ? (<TcpPanel ifaces={ifaces} prefill={tcpPrefill} />) : mode === 'http' ? (<HttpPanel ifaces={ifaces} />) : mode === 'mtr' ? (<MtrPanel onLookupIp={(v) => setIpLookup({ open: true, ip: v })} />) : mode === 'subnet' ? (<SubnetPanel localIp={localIp} onCheckPorts={jumpToTcp} />) : mode === 'multi' ? (<MultiPanel />) : (<BatchPanel />)}

      <ContextMenu
        ctx={ctx} ctxPos={ctxPos} ctxRef={ctxRef} host={config.host}
        copyText={copyText} exportText={exportText} summaryText={summaryText}
        onClear={() => { setLines([]); setHistory([]); }} onClose={() => setCtx(null)}
      />

      <Modals
        modal={modal} onClose={() => setModal(null)} config={config} patch={patch} patchNested={patchNested}
        presets={presets} presetName={presetName} setPresetName={setPresetName}
        commitPreset={commitPreset} applyPreset={applyPreset} savePresets={savePresets}
        permissionMsg={permissionMsg} onRelaunchAdmin={relaunchAdmin} version={version}
        ipLookup={ipLookup} onCloseIpLookup={() => setIpLookup({ open: false, ip: '' })}
        alertTest={alertTest} testAlertChannel={testAlertChannel}
        onUseIpAsTarget={(v) => { patch({ host: v }); addToast({ title: '已设为目标主机', description: v, color: 'success', timeout: 1600 }); }}
      />

      <SyncDialog open={modal === 'sync'} tab={syncTab} onTab={setSyncTab}
        counts={syncCounts} version={version}
        onExport={doExportSync} onApply={doApplySync} onClose={() => setModal(null)} />

      <UpdateCard upd={upd} onClose={() => { setUpd(null); updBusy.current = false; }} />
    </div>
  );
}
