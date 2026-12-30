import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from './motion';
import {
  Button, Checkbox, Chip, Input,
  Radio, RadioGroup, Tooltip, addToast,
} from '@heroui/react';
import {
  Activity, AlertTriangle, ArrowDownToLine, ArrowUpRight, Bookmark, ChevronDown, Copy, Database, Download, FileSpreadsheet,
  FileBarChart, FileText, FolderOpen, Gauge, Globe2, Info, Maximize2, Minimize2, Minus, Monitor, Moon, Play, Radar, RadioTower, RefreshCw, RotateCcw, Save, Upload,
  Send, ShieldAlert, SlidersHorizontal, Sparkles, Square, Star, Sun, Terminal, Timer, Trash2, WifiOff, X,
} from 'lucide-react';
import { atkk } from './bridge';
import { TcpPanel, HttpPanel, MtrPanel, BatchPanel, SubnetPanel, SourceSelect } from './Probes';
import { MultiPanel } from './MultiPanel';
import { IpLookupModal } from './IpLookup';
import { Timeline } from './Timeline';
import { PaneGrip, useSideWidth } from './pane';
import { applyMotion, applyTheme, latencyTier, loadMotionMode, loadThemeMode, resolveTheme, THEME_KEY, THEME_META, TIER_TEXT_CLASS, type MotionMode, type ResolvedTheme, type ThemeMode } from './theme';
import appIcon from '../assets/icon.png';

type UiState = { paramsOpen: boolean; stopOpen: boolean; alertOpen?: boolean; mode?: string };

type Config = {
  host: string;
  sourceIp: string;
  interval: number;
  ignoreInterval: boolean;
  count: number;
  forever: boolean;
  stopOn: { enabled: boolean; count: number; mode: 'consecutive' | 'total' };
  stopAfterSeconds: { enabled: boolean; seconds: number };
  stopOnError: boolean;
  alert: { enabled: boolean; lossPct: number; rttMs: number; cooldownSec: number; webhook: string };
  logEnabled: boolean;
  ttl: number;
  dataSize: number;
  df: boolean;
  dataSizeMode: 'fixed' | 'random' | 'incremental';
  rangeFrom: number;
  rangeTo: number;
  repeatPerSize: number;
  logSettings: {
    enabled: boolean;
    recordTooLate: boolean;
    overAveragePct: number;
    mode: 'full' | 'small' | 'error';
    timestampFormat: string;
  };
  ui: UiState;
};

type ErrorBuckets = {
  timeouts: number; unreachable: number; ttl: number;
  filtered: number; resolve: number; permission: number; other: number;
};

type Stat = {
  sent: number; received: number; timeouts: number; errors: number;
  loss: number; min: number | null; max: number | null; avg: number | null;
  jitter: number | null; stddev: number | null;
  p50: number | null; p90: number | null; p95: number | null; p99: number | null;
  categories?: ErrorBuckets;
  start: string; elapsed: string; stop: string; sampleWindow?: number;
};

type LineItem = { id: number; line: string; level: string; category?: string; seq?: number; rtt?: number; size?: number; tooLate?: boolean };

/* v1.4.5 · 参数预设：只存「探测参数」，站点/界面状态不进来 */
type Preset = { id: string; name: string; cfg: Partial<Config> };
const PRESET_KEY = 'atkk_presets_v1';
const PRESET_FIELDS: (keyof Config)[] = [
  'interval', 'ignoreInterval', 'count', 'forever', 'ttl', 'dataSize', 'df',
  'dataSizeMode', 'rangeFrom', 'rangeTo', 'repeatPerSize', 'sourceIp',
  'stopOn', 'stopAfterSeconds', 'stopOnError',
];
function loadPresets(): Preset[] {
  try {
    const j = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]');
    return Array.isArray(j) ? j.filter((p) => p && typeof p.name === 'string') : [];
  } catch { return []; }
}

/* v2 · 常用目标收藏 + 最近目标（P0）：只存主机名/IP，不存探测参数 */
const FAV_KEY = 'atkk_fav_hosts_v1';
const RECENT_KEY = 'atkk_recent_hosts_v1';
function loadHostList(key: string): string[] {
  try {
    const j = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(j) ? j.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch { return []; }
}
function saveHostList(key: string, list: string[]) {
  try { localStorage.setItem(key, JSON.stringify(list.slice(0, 8))); } catch {}
}

/* 日志行 memo 化：最快 Ping 时每帧都会追加一行，原来整表整页 diff。
   dense=true 时进入虚拟滚动模式：固定 21px 行高 + 单行省略，长行用 title 看全文。 */
const LogRow = memo(function LogRow({ l, tone, onCtx, dense }: {
  l: LineItem; tone: string; onCtx: (e: React.MouseEvent, l: LineItem) => void; dense?: boolean;
}) {
  return (
    <div onContextMenu={(e) => onCtx(e, l)} title={dense ? l.line : undefined}
      className={`flex items-start gap-1.5 ${tone} ${dense ? 'h-[23px] overflow-hidden' : ''}`}>
      {l.seq !== undefined && <span className="mt-[2px] shrink-0 rounded bg-slate-100 px-1 text-[10px] text-slate-500">#{l.seq}</span>}
      <span className={`min-w-0 flex-1 ${dense ? 'truncate whitespace-nowrap' : 'whitespace-pre-wrap break-words'}`}>{l.line}</span>
      {typeof l.rtt === 'number' && (
        <span className={`mt-[1px] shrink-0 rounded px-1.5 text-[10px] ${l.tooLate ? 'bg-amber-100 text-amber-700' : 'bg-emerald-50 text-emerald-600'}`}>
          {l.rtt < 1 ? '<1ms' : `${l.rtt}ms`}
        </span>
      )}
    </div>
  );
});
type HistoryPoint = { seq: number; rtt: number | null; size: number };

const DEFAULT_CONFIG: Config = {
  host: '',
  sourceIp: '',
  interval: 1000,
  ignoreInterval: false,
  count: 4,
  forever: false,
  stopOn: { enabled: false, count: 1, mode: 'total' },
  stopAfterSeconds: { enabled: false, seconds: 4 },
  stopOnError: false,
  alert: { enabled: false, lossPct: 50, rttMs: 500, cooldownSec: 60, webhook: '' },
  logEnabled: false,
  ttl: 32,
  dataSize: 32,
  df: false,
  dataSizeMode: 'fixed',
  rangeFrom: 0,
  rangeTo: 1472,
  repeatPerSize: 1,
  logSettings: { enabled: true, recordTooLate: false, overAveragePct: 50, mode: 'small', timestampFormat: 'yyyy-MM-dd HH:mm:ss.fff' },
  ui: { paramsOpen: true, stopOpen: true },
};

const EMPTY_STATS: Stat = {
  sent: 0, received: 0, timeouts: 0, errors: 0, loss: 0,
  min: null, max: null, avg: null, jitter: null, stddev: null,
  p50: null, p90: null, p95: null, p99: null,
  categories: { timeouts: 0, unreachable: 0, ttl: 0, filtered: 0, resolve: 0, permission: 0, other: 0 },
  start: '--', elapsed: '--', stop: '--',
};

const TS_FORMATS: { value: string; label: string }[] = [
  { value: 'yyyy-MM-dd HH:mm:ss.fff', label: '2026-12-23 14:30:00.123' },
  { value: 'yyyy/MM/dd HH:mm:ss', label: '2026/12/23 14:30:00' },
  { value: 'HH:mm:ss.fff', label: '14:30:00.123' },
  { value: 'yyyyMMdd-HHmmss', label: '20261223-143000' },
];

const fadeUp = {
  hidden: { opacity: 1, y: 0 },
  show: () => ({ opacity: 1, y: 0, transition: { duration: 0 } }),
};

function num(v: string, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function ms2(v: number | null | undefined) {
  if (v === null || v === undefined) return '--';
  return Number(v).toFixed(2);
}
function ms0(v: number | null | undefined) {
  if (v === null || v === undefined) return '--';
  return String(Math.round(Number(v)));
}

/* ---------------- Sparkline ---------------- */
function Sparkline({ data, running }: { data: HistoryPoint[]; running: boolean }) {
  const pts = data.slice(-160);
  const rtts = pts.map((p) => p.rtt).filter((v): v is number => typeof v === 'number');
  const max = rtts.length ? Math.max(...rtts) : 0;
  const loss = pts.filter((p) => p.rtt === null).length;
  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-slate-200/80" style={{ height: 84 }}>
      <Timeline points={pts.map((p) => ({ i: p.seq, rtt: p.rtt }))} height={84} maxPoints={160} />
      <span className="pointer-events-none absolute left-2 top-1 text-[10.5px] font-medium text-slate-400">
        {running ? '实时 RTT 时间轴' : 'RTT 时间轴'}
      </span>
      <span className="pointer-events-none absolute right-2 top-1 font-mono text-[10.5px] text-slate-400">
        {pts.length ? `峰值 ${max}ms · 超时 ${loss}` : ''}
      </span>
      <span className="pointer-events-none absolute bottom-1 left-2 flex items-center gap-2 text-[9.5px] text-slate-400">
        <span className="flex items-center gap-1"><span className="h-[2px] w-3 bg-blue-500" /> 延迟</span>
        <span className="flex items-center gap-1"><span className="h-[2px] w-3 bg-violet-500" /> 均值</span>
        <span className="flex items-center gap-1"><span className="h-2 w-[2px] bg-rose-500" /> 超时</span>
      </span>
    </div>
  );
}

function StatTile({ label, value, unit, accent, icon, pulseKey, hint, className }: {
  label: string; value: string | number; unit?: string; accent?: string; icon?: React.ReactNode; pulseKey?: any; hint?: string; className?: string;
}) {
  return (
    <motion.div
      className={`stat-tile ${className || ''}`}
      title={hint}
      key={pulseKey !== undefined ? String(pulseKey) : label}
      initial={pulseKey !== undefined ? { scale: 1.04 } : false}
      animate={{ scale: 1 }}
      transition={{ type: 'spring', stiffness: 420, damping: 26 }}
    >
      <div className="flex items-center justify-between text-[11.5px] leading-none text-slate-500">
        <span className="truncate">{label}</span>
        {icon && <span className={`${accent || 'text-slate-400'} opacity-80`}>{icon}</span>}
      </div>
      <div className="mt-1.5 flex items-baseline gap-0.5 leading-none">
        <span className={`font-mono text-[19px] font-bold tabular-nums ${accent || 'text-slate-800'}`}>{value}</span>
        {unit && <span className="text-[11.5px] text-slate-400">{unit}</span>}
      </div>
    </motion.div>
  );
}

function TinyNum({ value, onChange, min = 0, max = 999999, disabled, w = 'w-[70px]', suffix }: {
  value: number; onChange: (n: number) => void; min?: number; max?: number; disabled?: boolean; w?: string; suffix?: string;
}) {
  return (
    <div className="flex items-center gap-1">
      <Input
        type="number" size="sm" min={min} max={max} value={String(value)} disabled={disabled}
        onValueChange={(v) => onChange(num(v, value))}
        classNames={{
          inputWrapper: `input-shell h-9 min-h-9 ${w} !px-2 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500 group-data-[focus=true]:bg-white`,
          input: 'text-center font-mono !text-[13.5px] !text-slate-800',
        }}
      />
      {suffix && <span className="text-[12px] text-slate-400">{suffix}</span>}
    </div>
  );
}

function Chk({ children, checked, onChange, className = '' }: {
  children: React.ReactNode; checked: boolean; onChange: (v: boolean) => void; className?: string;
}) {
  return (
    <Checkbox size="sm" isSelected={checked} onValueChange={onChange}
      classNames={{
        base: `m-0 p-0 min-w-0 ${className}`,
        wrapper: 'h-[19px] w-[19px] rounded-[5px] after:rounded-[5px]',
        label: '!text-[13.5px] !text-slate-600 ps-1.5 pe-0 leading-none',
      }}>
      {children}
    </Checkbox>
  );
}

function Rad({ children, value }: { children: React.ReactNode; value: string }) {
  return (
    <Radio value={value} size="sm"
      classNames={{
        base: 'm-0 p-0 min-w-0',
        wrapper: 'h-[19px] w-[19px]',
        label: '!text-[13.5px] !text-slate-600 ps-1.5 pe-0 leading-none',
      }}>
      {children}
    </Radio>
  );
}

function Section({ title, icon, open, onToggle, children, custom = 0 }: {
  title: string; icon: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode; custom?: number;
}) {
  return (
    <motion.div variants={fadeUp} initial="hidden" animate="show" custom={custom} className="glass-card rounded-xl px-3 py-2">
      <button className="flex w-full items-center gap-1.5" onClick={onToggle} type="button">
        <span className="section-caption">{icon}{title}</span>
        <ChevronDown size={13} className={`ml-auto text-slate-400 transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} style={{ overflow: 'hidden' }}>
            <div className="mt-1.5">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/* 静态弹窗：不用 HeroUI Modal —— WebView2 下 Modal 的 presence/measure 会先渲染一帧测量尺寸，
   视觉上就是闪一下。这里打开即定型，零动画零重绘。 */
function StaticModal({ open, onClose, title, icon, width = 440, footer, children }: {
  open: boolean; onClose: () => void; title: string; icon?: React.ReactNode; width?: number;
  footer?: React.ReactNode; children: React.ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="static-mask" onClick={onClose}>
      <div className="static-card" style={{ width }} onClick={(e) => e.stopPropagation()}>
        <div className="static-head">
          {icon}
          <span>{title}</span>
          <button className="static-x" type="button" aria-label="关闭" onClick={onClose}>×</button>
        </div>
        <div className="static-body">{children}</div>
        {footer && <div className="static-foot">{footer}</div>}
      </div>
    </div>
  );
}

function validateHost(raw: string) {
  const h = raw.trim();
  if (!h) return '请输入目标主机 IP 地址或主机名';
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const bad = [m[1], m[2], m[3], m[4]].some((seg) => Number(seg) > 255);
    return bad ? 'IPv4 每段需在 0~255 之间' : '';
  }
  if (h.includes(':')) {
    if (/^[0-9a-fA-F:]+$/.test(h) && h.split(':').length >= 3) return '';
    return 'IPv6 地址格式不正确';
  }
  const hostnameRe = /^(?=.{1,253}$)([a-zA-Z0-9_](?:[a-zA-Z0-9_-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
  if (!hostnameRe.test(h)) return '主机名格式不正确（示例：192.168.1.1 或 www.example.com）';
  return '';
}

type CtxState = { x: number; y: number; line?: LineItem } | null;

export default function App() {
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [stats, setStats] = useState<Stat>(EMPTY_STATS);
  const [lines, setLines] = useState<LineItem[]>([]);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [status, setStatus] = useState<'idle' | 'running' | 'stopped'>('idle');
  const [filter, setFilter] = useState<'all' | 'reply' | 'timeout' | 'error'>('all');
  const [modal, setModal] = useState<null | 'dataSize' | 'pingLog' | 'notice' | 'about' | 'permission' | 'preset'>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const updBusy = useRef(false);
  const [upd, setUpd] = useState<{ phase: 'check' | 'down' | 'apply' | 'err'; pct: number; ver: string; msg?: string; speed?: number; src?: string } | null>(null);
  const [localIp, setLocalIp] = useState('127.0.0.1');
  const [version, setVersion] = useState('1.5.3');
  const [logPath, setLogPath] = useState('');
  const [isAdmin, setIsAdmin] = useState<boolean | null>(null);
  const [permissionMsg, setPermissionMsg] = useState('');
  const [maximized, setMaximized] = useState(false);
  const [ctx, setCtx] = useState<CtxState>(null);
  const [ctxPos, setCtxPos] = useState<{ left: number; top: number }>({ left: -9999, top: -9999 });
  const ctxRef = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'icmp' | 'tcp' | 'http' | 'mtr' | 'batch' | 'subnet' | 'multi'>('icmp');
  const [miniOn, setMiniOn] = useState(false);
  const [ipLookup, setIpLookup] = useState<{ open: boolean; ip: string }>({ open: false, ip: '' });
  /* v1.4.5：主题、结果区跟随、虚拟滚动、参数预设 */
  const [themeMode, setThemeMode] = useState<ThemeMode>(() => loadThemeMode());
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>(() => resolveTheme(loadThemeMode()));
  const [motionMode, setMotionMode] = useState<MotionMode>(() => loadMotionMode());
  const [alertFlash, setAlertFlash] = useState(0);
  const [favHosts, setFavHosts] = useState<string[]>(() => loadHostList(FAV_KEY));
  const [recentHosts, setRecentHosts] = useState<string[]>(() => loadHostList(RECENT_KEY));
  const [sideCollapsed, setSideCollapsed] = useState(false);
  const [follow, setFollow] = useState(true);
  const [vScroll, setVScroll] = useState(0);
  const [vHeight, setVHeight] = useState(420);
  const [presets, setPresets] = useState<Preset[]>(() => loadPresets());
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
        if (saved && Object.keys(saved).length) setConfig({
          ...DEFAULT_CONFIG, ...saved,
          stopOn: { ...DEFAULT_CONFIG.stopOn, ...(saved.stopOn || {}) },
          stopAfterSeconds: { ...DEFAULT_CONFIG.stopAfterSeconds, ...(saved.stopAfterSeconds || {}) },
          sourceIp: saved.sourceIp || '',
          logSettings: { ...DEFAULT_CONFIG.logSettings, ...(saved.logSettings || {}) },
          ui: { ...DEFAULT_CONFIG.ui, ...(saved.ui || {}) },
        });
        const savedMode = (saved.ui && (saved.ui as any).mode) || '';
        if (['icmp', 'tcp', 'http', 'mtr', 'batch', 'subnet', 'multi'].indexOf(savedMode) >= 0) setMode(savedMode);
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
          setHistory((prev) => [...prev.slice(-119), {
            seq: ev.seq,
            rtt: ev.level === 'reply' || ev.level === 'latelate' ? ev.rtt : null,
            size: ev.size || 0,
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
        /* v2 · 告警升级钩子：宿主 MaybeAlert 已发 webhook/提示音，前端再做
           状态条闪烁 + toast。钉钉/企业微信/Telegram 与告警自动导出需宿主
           侧 Program.cs 改动，见 PR 描述的 follow-up，不在这里假装实现。 */
        setAlertFlash(Date.now());
        addToast({ title: String(ev.title || '阈值告警'), description: String(ev.message || ''), color: 'danger', timeout: 6000 });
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
    const t = setTimeout(() => atkk.saveConfig(config).catch(() => {}), 350);
    return () => clearTimeout(t);
  }, [config]);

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

  const packetDots = useMemo(() => {
    const recent = history.slice(-20);
    return Array.from({ length: 20 }, (_, i) => {
      const p = recent[i];
      if (!p) return 'idle';
      return p.rtt === null ? 'bad' : 'ok';
    });
  }, [history]);

  const lineColor = (l: LineItem) => {
    switch (l.level) {
      case 'header': return 'text-sky-700';
      /* 摘要原来是 amber，与「超时」撞色；改成中性深色，告警色只留给异常 */
      case 'summary': return 'text-slate-700 font-semibold';
      case 'timeout': return 'text-amber-600';
      case 'error':
        switch (l.category) {
          case 'ttl': return 'text-orange-600';
          case 'filtered': return 'text-fuchsia-600';
          case 'permission': return 'text-rose-600 font-semibold';
          default: return 'text-red-600';
        }
      case 'latelate': return 'text-amber-600';
      default: return 'text-emerald-700';
    }
  };

  const saveReport = useCallback(async () => {
    const rows = lines.slice(-3000).map((l) => l.line);
    const c = stats.categories || EMPTY_STATS.categories!;
    const esc = (s: string) => s.replace(/[&<>]/g, (m) => (m === '&' ? '&amp;' : m === '<' ? '&lt;' : '&gt;'));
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
  }, [lines, stats, config, version]);

  const doExportConfig = useCallback(async () => {
    const r = await atkk.exportConfig();
    addToast({ title: r.ok ? '配置已导出' : r.canceled ? '已取消' : '导出失败', description: r.ok ? r.path : r.error, color: r.ok ? 'success' : 'danger', timeout: 4200 });
  }, []);

  const doImportConfig = useCallback(async () => {
    const r = await atkk.importConfig();
    if (r.ok) {
      addToast({ title: '配置已导入', description: '即将重载界面', color: 'success', timeout: 1600 });
      setTimeout(() => { try { location.reload(); } catch { } }, 700);
    } else if (!r.canceled) {
      addToast({ title: '导入失败', description: r.error, color: 'danger', timeout: 4200 });
    }
  }, []);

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

  const cats = stats.categories || EMPTY_STATS.categories!;
  const catPills: [string, number, string][] = [
    ['超时', cats.timeouts, 'text-amber-600 border-amber-200 bg-amber-50'],
    ['不可达', cats.unreachable, 'text-rose-600 border-rose-200 bg-rose-50'],
    ['TTL 过期', cats.ttl, 'text-orange-600 border-orange-200 bg-orange-50'],
    ['被过滤', cats.filtered, 'text-fuchsia-600 border-fuchsia-200 bg-fuchsia-50'],
    ['解析失败', cats.resolve, 'text-rose-600 border-rose-200 bg-rose-50'],
    ['权限', cats.permission, 'text-rose-700 border-rose-300 bg-rose-100'],
    ['其它', cats.other, 'text-slate-600 border-slate-200 bg-slate-50'],
  ];

  const updSpeed = upd && upd.speed && upd.speed > 0 ? ` · ${Math.max(1, Math.round(upd.speed / 1024))} KB/s` : '';
  const updSrc = upd && upd.src ? ` · ${upd.src}` : '';
  const updText = !upd ? '' : upd.phase === 'check' ? '正在检查更新…'
    : upd.phase === 'down' ? `正在下载 v${upd.ver}${upd.pct > 0 ? '  ' + upd.pct + '%' : ''}${updSpeed}${updSrc}`
      : upd.phase === 'apply' ? '下载完成，正在替换并重启…' : '更新失败';

  return (
    <div className="app-shell">

      {/* ============ Title bar ============ */}
      <div className="titlebar" onMouseDown={startDrag}
        onDoubleClick={() => { try { (window as chromeWebview).chrome?.webview?.postMessage('atkk-max'); } catch { } }}>
        <div className="flex items-center gap-2.5">
          <img src={appIcon} alt="AtkkPing" draggable={false} className="h-8 w-8 rounded-[9px] object-contain shadow-[0_4px_12px_-3px_rgba(22,119,255,0.55)]" />
          <span className="text-[16px] font-extrabold tracking-wide text-slate-900">ATKKPING</span>
          <Chip size="sm" variant="flat" classNames={{ base: 'h-[20px] border border-blue-200 bg-blue-50 px-1.5', content: 'text-[10.5px] font-bold tracking-wide text-blue-600' }}>
            HeroUI
          </Chip>
          <Chip size="sm" variant="flat" classNames={{ base: 'h-[20px] border border-slate-200 bg-slate-50 px-1.5', content: 'font-mono text-[10px] text-slate-500' }}>
            v{version}
          </Chip>
        </div>

        <div className="flex items-center gap-1.5">
          <div className={`mr-1.5 flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[11.5px] font-medium transition-colors ${
            status === 'running' ? 'border-blue-200 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${status === 'running' ? 'bg-blue-500' : status === 'stopped' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
            {status === 'running' ? (mode === 'icmp' ? `探测中 #${stats.sent}` : `探测中 · ${mode === 'http' ? 'HTTP' : mode.toUpperCase()}`) : status === 'stopped' ? '已停止' : '就绪'}
          </div>
          <div className="mr-1.5 flex items-center rounded-xl border border-slate-200/80 bg-white/80 p-0.5">
            {([['icmp', 'ICMP Ping'], ['mtr', 'Tracert'], ['multi', '多目标'], ['tcp', 'TCP'], ['http', 'HTTP(S)'], ['subnet', '网段'], ['batch', '批量']] as const).map(([k, label]) => (
              <button key={k} title={k === 'multi' ? '多目标并行 Ping（最多 64 个）' : k === 'mtr' ? 'Tracert 路由追踪' : k === 'subnet' ? '网段 Ping（254 台主机方格图）' : k === 'batch' ? '批量 Ping / 主机清单' : k === 'tcp' ? 'TCP 端口连通探测' : k === 'http' ? 'HTTP / HTTPS 探测' : 'ICMP 丢包测试'}
                onClick={() => { if (mode !== k) { atkk.stop(); setStatus('idle'); setCtx(null); setMode(k); patchNested('ui', { mode: k } as any); } }}
                className={`rounded-lg px-2.5 py-[5px] text-[11.5px] font-semibold transition ${mode === k ? 'bg-gradient-to-r from-blue-500 to-indigo-500 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}>
                {k === 'icmp' && (
                  <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${status === 'running' ? (stats.loss > 0 ? 'bg-rose-500' : 'bg-emerald-500') : 'bg-slate-300'}`} />
                )}
                {label}
              </button>
            ))}
          </div>
          <button className="win-btn" aria-label="IP 归属地查询" onClick={() => setIpLookup({ open: true, ip: config.host.trim() })} title="IP 归属地查询 (Ctrl+I)">
            <Globe2 size={16} />
          </button>
          <button className="win-btn" aria-label={miniOn ? '关闭迷你面板' : '打开迷你面板'} onClick={() => { const next = !miniOn; setMiniOn(next); atkk.miniToggle(next); }} title={miniOn ? '关闭迷你面板' : '迷你面板（置顶小窗）'}>
            <Monitor size={16} className={miniOn ? 'text-blue-500' : ''} />
          </button>
          {/* 选项菜单：静态绝对定位浮层（HeroUI Dropdown 的 popover 在 WebView2 下会闪一帧） */}
          <div className="menu-anchor" ref={menuRef}>
            <button className="win-btn" aria-label="选项菜单" aria-expanded={menuOpen} title="选项" onClick={() => setMenuOpen((v) => !v)}><SlidersHorizontal size={16} /></button>
            {menuOpen && (
                <div className="menu-pop">
                  {([
                    ['saveSession', <Save size={15} className="text-emerald-500" />, '保存会话(S)...', handleSaveSession],
                    ['loadSession', <FolderOpen size={15} className="text-emerald-600" />, '载入会话(O)...', handleLoadSession],
                    ['ipLookup', <Globe2 size={15} className="text-sky-500" />, 'IP 归属地查询(I)...', () => setIpLookup({ open: true, ip: '' })],
                    ['testAlert', <AlertTriangle size={15} className="text-amber-500" />, '测试阈值通知', () => atkk.testAlert()],
                    ['log', <FileText size={15} className="text-blue-500" />, 'Ping 日志(L)...', () => setModal('pingLog')],
                    ['preset', <Bookmark size={15} className="text-blue-500" />, '参数预设...', () => setModal('preset')],
                    ['expCfg', <Upload size={15} className="text-slate-500" />, '导出配置...', doExportConfig],
                    ['impCfg', <Download size={15} className="text-slate-500" />, '导入配置...', doImportConfig],
                    ['update', <RefreshCw size={15} className="text-emerald-600" />, '检查更新', doCheckUpdate],
                    ['default', <RotateCcw size={15} className="text-indigo-500" />, '默认设置(D)', handleReset],
                    ['theme', resolvedTheme === 'dark' ? <Moon size={15} className="text-indigo-400" /> : <Sun size={15} className="text-amber-500" />,
                      `主题：${themeMode === 'auto' ? '跟随系统' : THEME_META[resolveTheme(themeMode)].label}`, cycleTheme],
                    ['motion', <Gauge size={15} className="text-violet-500" />,
                      `动效：${motionMode === 'light' ? '轻量' : '关闭'}`, () => setMotionMode((m) => (m === 'light' ? 'off' : 'light'))],
                    ['notice', <Info size={15} className="text-amber-500" />, '注意消息(M)', () => setModal('notice')],
                    ['about', <Sparkles size={15} className="text-sky-500" />, '关于(A)...', () => setModal('about')],
                  ] as const).map(([key, icon, label, run]) => (
                    <button key={key} className="menu-item" type="button"
                      onClick={() => { setMenuOpen(false); (run as () => void)(); }}>
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
                      <span className="text-[13px] text-slate-700">{label}</span>
                    </button>
                  ))}
                </div>
            )}
          </div>
        
          <button className="win-btn" aria-label="最小化" onClick={() => atkk.minimize()} title="最小化"><Minus size={16} /></button>
          <button className="win-btn" aria-label={maximized ? '还原窗口' : '最大化'} onClick={() => { atkk.toggleMaximize(); setMaximized((v) => !v); }} title={maximized ? '还原' : '最大化'}>
            {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button className="win-btn close" aria-label="退出程序" onClick={() => atkk.close()} title="退出"><X size={17} /></button>
        </div>
      </div>

      {/* ============ v2 状态条：凭证式深色条，目标 / 状态 / 平均 / 丢包 / 经过 ============ */}
      <div className="flex shrink-0 items-center gap-3 px-3 py-1.5 text-[11.5px]"
        style={{
          background: 'linear-gradient(90deg, var(--atkk-dark2, #1e293b), var(--atkk-dark, #0f172a))',
          color: 'var(--atkk-on-dark, #e2e8f0)',
          borderBottom: alertFlash && Date.now() - alertFlash < 10000 ? '2px solid var(--atkk-bad, #e11d48)' : undefined,
        }}>
        <span className={`h-2 w-2 shrink-0 rounded-full ${status === 'running' ? 'live-dot bg-emerald-400' : status === 'stopped' ? 'bg-amber-400' : 'bg-slate-400'}`} />
        <span className="font-serif text-[13px] font-bold tracking-wide" style={{ fontFamily: '"Noto Serif SC", "Songti SC", "SimSun", serif' }}>
          {THEME_META[resolvedTheme].slogan}
        </span>
        <span className="hidden min-[720px]:inline font-mono opacity-80">目标 {config.host || '—'}</span>
        <span className="font-mono opacity-80">{status === 'running' ? '探测中' : status === 'stopped' ? '已停止' : '就绪'}</span>
        <span className="font-mono">平均 {ms2(stats.avg)}ms</span>
        <span className={`font-mono font-semibold ${stats.loss > 0 ? 'text-rose-300' : ''}`}>丢包 {stats.loss.toFixed(2)}%</span>
        <span className="ml-auto flex items-center gap-2">
          <span className="hidden min-[720px]:inline font-mono opacity-70">经过 {stats.elapsed}</span>
          <button type="button" onClick={() => setSideCollapsed((v) => !v)}
            className="rounded-md px-2 py-0.5 text-[11px] font-semibold opacity-80 hover:opacity-100"
            style={{ border: '1px solid var(--atkk-on-dark-muted, #94a3b8)' }}>
            {sideCollapsed ? '展开参数 ▶' : '◀ 收起参数'}
          </button>
        </span>
      </div>

      {/* ============ Workspace (横版：左配置 / 右统计+输出) ============ */}
      {mode === 'icmp' ? (
      <div className="workspace">
        <aside className="workspace-side" style={{ width: sideCollapsed ? 0 : side.width, display: sideCollapsed ? 'none' : undefined }}>
          {/* --- Target + Start --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={0} className="glass-card hero-card rounded-2xl px-3 py-2.5">
            <div className="flex items-start gap-2">
              <Input
                size="md" label="目标主机" labelPlacement="outside-top" placeholder="IP 或主机名"
                value={config.host} onValueChange={(v) => patch({ host: v })}
                isInvalid={!!hostError && config.host.trim().length > 0}
                errorMessage={config.host.trim().length > 0 ? hostError || undefined : undefined}
                startContent={<RadioTower size={17} className="text-blue-500" />}
                classNames={{
                  base: 'flex-1 min-w-0',
                  mainWrapper: 'flex-1 min-w-0',
                  label: '!text-[12px] font-semibold text-slate-600 pb-1',
                  inputWrapper: 'h-9 min-h-9 rounded-xl border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500 group-data-[focus=true]:bg-white group-data-[focus=true]:shadow-[0_0_0_3px_rgba(22,119,255,0.12)]',
                  input: 'font-mono !text-[13.5px] text-slate-800 placeholder:text-slate-400',
                  errorMessage: 'text-[10.5px] text-rose-500 pt-0.5',
                }}
              />
              <motion.div whileHover={{ scale: 1.02 }} className={`action-stage mt-[22px] h-9 w-[96px] shrink-0 ${status === 'running' ? 'stop-mode' : ''}`}>
                <button className={`action-btn text-[13.5px] ${status === 'running' ? 'stop-mode' : ''}`} onClick={() => { status === 'running' ? handleStop() : handleStart(); }}>
                  <AnimatePresence mode="wait" initial={false}>
                    {status === 'running' ? (
                      <motion.span key="stop" className="flex items-center gap-1.5" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                        <Square size={12} className="fill-white" /> 停止
                      </motion.span>
                    ) : (
                      <motion.span key="start" className="flex items-center gap-1.5" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                        <Play size={13} className="fill-white" /> 开始
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              </motion.div>
            </div>
            {(favHosts.length > 0 || recentHosts.length > 0) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <button type="button" onClick={() => toggleFav(config.host)} title={favHosts.includes(config.host.trim()) ? '取消收藏当前目标' : '收藏当前目标'}
                  className="flex h-5 w-5 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-400 hover:text-amber-500">
                  <Star size={12} className={favHosts.includes(config.host.trim()) ? 'fill-amber-400 text-amber-400' : ''} />
                </button>
                {favHosts.map((h) => (
                  <button key={`f-${h}`} onClick={() => patch({ host: h })} title={`收藏：${h}`}
                    className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-[1px] font-mono text-[11px] text-amber-700 hover:border-amber-400">★ {h}</button>
                ))}
                {recentHosts.filter((h) => !favHosts.includes(h)).slice(0, 5).map((h) => (
                  <button key={`r-${h}`} onClick={() => patch({ host: h })} title={`最近：${h}`}
                    className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-[1px] font-mono text-[11px] text-slate-500 hover:border-blue-300 hover:text-blue-600">{h}</button>
                ))}
              </div>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="whitespace-nowrap text-[10.5px] text-slate-400">快速填入</span>
              {([['网关', gateway], ['百度', 'www.baidu.com']] as const).map(([label, p]) => (
                <button key={label} onClick={() => patch({ host: p })} title={p}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-[2px] font-mono text-[11px] text-slate-500 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600">
                  {label}
                </button>
              ))}
              <span className="ml-auto whitespace-nowrap font-mono text-[10.5px] text-slate-400">本机 {localIp}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-400">
              <Info size={11} className="shrink-0" /> 快捷键 <span className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-500">Space</span> 开始 / 停止
            </div>
          </motion.div>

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

          {/* --- Parameters --- */}
          <Section title="探测参数" icon={<SlidersHorizontal size={13} />} open={config.ui.paramsOpen}
            onToggle={() => patchNested('ui', { paramsOpen: !config.ui.paramsOpen })} custom={1}>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 text-[12px] text-slate-500">预设</span>
                <select
                  aria-label="参数预设"
                  value={presetSel}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPresetSel(v);
                    const p = presets.find((x) => x.name === v);
                    if (p) applyPreset(p);
                  }}
                  className="h-7 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-1.5 text-[12px] text-slate-700 outline-none focus:border-blue-500">
                  <option value="">未选择（当前参数）</option>
                  {presets.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
                </select>
                <button type="button" title="把当前探测参数存成预设" aria-label="保存为预设"
                  onClick={() => { setPresetName(config.host.trim()); setModal('preset'); }}
                  className="shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-1.5 py-[3px] text-[11px] font-medium text-blue-600 hover:bg-blue-100">
                  <Bookmark size={11} className="mr-0.5 inline" />保存
                </button>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-[30px] shrink-0 text-[12px] text-slate-500">间隔</span>
                <TinyNum value={config.interval} onChange={(v) => patch({ interval: v })} min={1} max={60000} disabled={config.ignoreInterval} w="w-[76px]" suffix="ms" />
                <span className="ml-auto text-[12px] text-slate-500">次数</span>
                <TinyNum value={config.count} onChange={(v) => patch({ count: v })} min={1} max={999999} disabled={config.forever} w="w-[70px]" />
              </div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-1.5">
                <Chk checked={config.ignoreInterval} onChange={(v) => patch({ ignoreInterval: v })}>最快 Ping</Chk>
                <Chk checked={config.forever} onChange={(v) => patch({ forever: v })}>永远 Ping</Chk>
                <Chk checked={config.logEnabled} onChange={(v) => patch({ logEnabled: v })}>Ping 日志</Chk>
                <span title="Don't Fragment：禁止路由器把数据包分片。数据包大于路径 MTU 时会被直接丢弃并返回「数据包过大」，配合增大数据量可探测路径 MTU。">
                  <Chk checked={config.df} onChange={(v) => patch({ df: v })}>不分割数据包</Chk>
                </span>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-[30px] shrink-0 text-[12px] text-slate-500" title="多网卡机器可以指定出口网卡，指定后走 Raw ICMP 发包（需管理员）">网卡</span>
                <div className="min-w-0 flex-1">
                  <SourceSelect ifaces={ifaces} value={config.sourceIp || ''} onChange={(v) => patch({ sourceIp: v })} />
                </div>
              </div>
              {!!config.sourceIp && <div className="text-[10px] leading-relaxed text-amber-600">已指定源地址：走 Raw ICMP 发包，需要管理员权限。</div>}
              <div className="flex items-center gap-2">
                <span className="w-[30px] shrink-0 text-[12px] text-slate-500">TTL</span>
                <TinyNum value={config.ttl} onChange={(v) => patch({ ttl: v })} min={1} max={255} w="w-[62px]" />
                <span className="ml-1 text-[12px] text-slate-500">数据量</span>
                <TinyNum value={config.dataSize} onChange={(v) => patch({ dataSize: v })} min={0} max={1472} w="w-[66px]" />
                <span className="text-[11px] text-slate-400">B</span>
                <button className="ml-1 rounded-md border border-violet-200 bg-violet-50 px-1.5 py-[2px] text-[10.5px] font-medium text-violet-600 hover:bg-violet-100"
                  onClick={async () => {
                    const h = config.host.trim();
                    if (!h) { addToast({ title: '请先填写目标主机', color: 'warning', timeout: 1800 }); return; }
                    addToast({ title: '正在探测路径 MTU…', description: '从 1200 递增到 1472，二分查找最大不分片尺寸', color: 'default', timeout: 2600 });
                    const r = await atkk.probeMtu(h, 1200, 1472, 1200);
                    if (r && r.ok && typeof r.mtu === 'number') {
                      const payload = typeof r.payload === 'number' ? r.payload : r.mtu - 28;
                      patch({ dataSize: payload, df: true });
                      addToast({ title: `路径 MTU ≈ ${r.mtu} 字节`, description: `已把数据量设为 ${payload} 字节并勾选「不分割数据包」`, color: 'success', timeout: 5000 });
                    } else {
                      addToast({ title: 'MTU 探测失败', description: (r && r.error) || '目标未响应不分片探测包', color: 'danger', timeout: 4000 });
                    }
                  }}>
                  测 MTU
                </button>
              </div>
              <div className="flex items-center gap-1.5">
                <Button size="md" variant="flat" className="glow-btn h-7 min-w-0 flex-1 rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11px] font-medium text-blue-600"
                  onPress={() => { patch({ dataSize: 1472 }); addToast({ title: '已设置最大 MTU', description: '数据量 1472 字节（以太网）', color: 'success', timeout: 1500 }); }}>
                  <Gauge size={11} /> 最大 MTU
                </Button>
                <Button size="md" variant="flat" className="glow-btn h-7 min-w-0 flex-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-medium text-indigo-600" onPress={() => setModal('dataSize')}>
                  <Database size={11} /> 数据量选项
                </Button>
              </div>
            </div>
          </Section>

          {/* --- Auto stop --- */}
          <Section title="停止条件" icon={<Timer size={13} />} open={config.ui.stopOpen}
            onToggle={() => patchNested('ui', { stopOpen: !config.ui.stopOpen })} custom={2}>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-2">
                <Chk checked={config.stopOn.enabled} onChange={(v) => patchNested('stopOn', { enabled: v })}>当</Chk>
                <TinyNum value={config.stopOn.count} onChange={(v) => patchNested('stopOn', { count: v })} min={1} max={999999} disabled={!config.stopOn.enabled} w="w-[58px]" />
                <span className="text-[12.5px] text-slate-500">次</span>
                <RadioGroup orientation="horizontal" value={config.stopOn.mode} isDisabled={!config.stopOn.enabled}
                  onValueChange={(v) => patchNested('stopOn', { mode: v as any })}
                  classNames={{ base: '!flex-row !flex-nowrap items-center gap-2.5 ml-auto', wrapper: '!m-0 !flex-row !flex-nowrap !gap-2.5' }}>
                  <Rad value="total">总计超时</Rad>
                  <Rad value="consecutive">连续超时</Rad>
                </RadioGroup>
              </div>
              <div className="flex items-center gap-2">
                <Chk checked={config.stopAfterSeconds.enabled} onChange={(v) => patchNested('stopAfterSeconds', { enabled: v })}>在</Chk>
                <TinyNum value={config.stopAfterSeconds.seconds} onChange={(v) => patchNested('stopAfterSeconds', { seconds: v })} min={1} max={999999} disabled={!config.stopAfterSeconds.enabled} w="w-[58px]" />
                <span className="text-[12.5px] text-slate-500">秒后停止</span>
              </div>
              <div className="flex items-center gap-2">
                <Chk checked={config.stopOnError} onChange={(v) => patch({ stopOnError: v })}>出现除超时外的错误时停止</Chk>
                <span className="ml-auto flex shrink-0 items-center gap-1 text-[10px] text-slate-400" title="多个条件都勾选时，任意一条命中就停止"><Info size={10} /> 任一命中即停</span>
              </div>
            </div>
          </Section>
        </aside>
        {!sideCollapsed && <PaneGrip onDown={side.onDown} onReset={side.reset} />}

        <main className="workspace-main">
          {/* --- Statistics --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={3} className="glass-card flex shrink-0 flex-col gap-2 rounded-2xl px-3 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="section-caption"><Activity size={13} /> Ping 统计信息</div>
              <Chip size="sm" variant="flat" color={stats.loss > 0 ? 'danger' : 'success'} classNames={{ base: 'h-[20px] px-2', content: 'font-mono text-[11px] font-semibold' }}>
                丢包 {stats.loss.toFixed(2)}%
              </Chip>
              <span className="font-mono text-[10.5px] text-slate-400">{stats.received} 接收 / {stats.sent} 发送</span>
              <span className="ml-auto flex items-center gap-2.5 font-mono text-[10.5px] text-slate-500">
                <span>开始 {stats.start}</span>
                <span>经过 {stats.elapsed}</span>
              </span>
            </div>

            <div className="grid grid-cols-3 gap-1.5 min-[720px]:grid-cols-6">
              <StatTile label="发送包" value={stats.sent} accent="text-blue-600" icon={<Send size={13} />} pulseKey={stats.sent} />
              <StatTile label="超时" value={stats.timeouts} accent={stats.timeouts ? 'text-rose-600' : 'text-slate-800'} icon={<WifiOff size={13} />} pulseKey={stats.timeouts} />
              <StatTile label="包丢失" value={stats.loss.toFixed(2)} unit="%" accent={stats.loss ? 'text-rose-600' : 'text-emerald-600'} icon={<AlertTriangle size={13} />} pulseKey={stats.loss} />
              <StatTile label="最小值" value={ms0(stats.min)} unit={stats.min !== null ? 'ms' : ''} accent={TIER_TEXT_CLASS[latencyTier(stats.min)]} icon={<ArrowUpRight size={13} />} pulseKey={stats.min} />
              <StatTile label="最大值" value={ms0(stats.max)} unit={stats.max !== null ? 'ms' : ''} accent={TIER_TEXT_CLASS[latencyTier(stats.max)]} icon={<Activity size={13} />} pulseKey={stats.max} />
              <StatTile label="平均值" value={ms2(stats.avg)} unit={stats.avg !== null ? 'ms' : ''} accent={TIER_TEXT_CLASS[latencyTier(stats.avg)]} icon={<Gauge size={13} />} pulseKey={stats.avg} />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <StatTile label="抖动" value={ms2(stats.jitter)} unit={stats.jitter !== null ? 'ms' : ''} accent="text-sky-600" hint="相邻两次 RTT 差值绝对值的平均（网络稳定性）" pulseKey={stats.jitter} />
              <StatTile label="标准差" value={ms2(stats.stddev)} unit={stats.stddev !== null ? 'ms' : ''} accent="text-violet-600" hint="RTT 的离散程度，越小越稳定" pulseKey={stats.stddev} />
              <StatTile label="P95 延迟" value={ms2(stats.p95)} unit={stats.p95 !== null ? 'ms' : ''} accent={TIER_TEXT_CLASS[latencyTier(stats.p95)]} hint="95% 的探测包 RTT 低于该值（尾延迟）" pulseKey={stats.p95} />
            </div>

            <Sparkline data={history} running={status === 'running'} />

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] text-slate-400">错误分类</span>
              {catPills.map(([label, count, cls]) => (
                <span key={label}
                  className={`rounded-md border px-1.5 py-[1px] font-mono text-[10px] transition ${count ? cls : 'border-slate-200 bg-slate-50 text-slate-400'}`}>
                  {label} {count}
                </span>
              ))}
              <div className="ml-auto flex items-center gap-[3px]">
                {packetDots.map((state, i) => (
                  <span key={i} className={`packet-dot ${state === 'ok' ? 'ok' : state === 'bad' ? 'bad' : ''}`} />
                ))}
              </div>
            </div>
          </motion.div>

          {/* --- Console --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={4} className="console-panel flex min-h-[170px] flex-1 flex-col rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white/70 px-3 py-1.5">
              <div className="flex items-center gap-2">
                <Terminal size={14} className="text-blue-500" />
                <span className="text-[12px] font-bold tracking-wide text-slate-600">结果输出</span>
                <div className="ml-1 flex items-center rounded-lg bg-slate-100/80 p-0.5">
                  {([['all', '全部'], ['reply', '回复'], ['timeout', '超时'], ['error', '异常']] as const).map(([key, label]) => (
                    <button key={key} onClick={() => setFilter(key)}
                      className={`rounded-md px-2 py-[2px] text-[11px] transition ${filter === key ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[10.5px] text-slate-400">{shownLines.length}{visibleLines.length > shownLines.length ? ` / 共 ${visibleLines.length}` : ''} 条</span>
              </div>
              <div className="flex items-center gap-0.5">
                <Tooltip content={follow ? '结果区跟随最新（点击暂停）' : '已暂停滚动（点击恢复）'} placement="top">
                  <Button isIconOnly size="sm" variant="light" aria-label={follow ? '暂停跟随最新' : '恢复跟随最新'}
                    className={`h-7 w-7 min-w-7 hover:bg-slate-100 ${follow ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}
                    onPress={() => setFollow((f) => !f)}><ArrowDownToLine size={14} /></Button>
                </Tooltip>
                <Tooltip content="复制全部" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="复制全部结果" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-blue-600" onPress={() => copyText(exportText(), '已复制输出')}><Copy size={14} /></Button></Tooltip>
                <Tooltip content="另存 TXT" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="另存为 TXT" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-blue-600" onPress={saveTxt}><Download size={14} /></Button></Tooltip>
                <Tooltip content="导出 CSV" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="导出 CSV" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-emerald-600" onPress={saveCsv}><FileSpreadsheet size={14} /></Button></Tooltip>
                <Tooltip content="生成 HTML 报告" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="生成 HTML 报告" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-indigo-600" onPress={saveReport}><FileBarChart size={14} /></Button></Tooltip>
                <Tooltip content="清空" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="清空结果" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-rose-500" onPress={() => { setLines([]); setHistory([]); }}><Trash2 size={14} /></Button></Tooltip>
              </div>
            </div>
            <div ref={consoleRef} onScroll={onLogScroll} className="console-scroll min-h-0 flex-1" onContextMenu={(e) => openCtx(e)}>
              {shownLines.length === 0 ? (
                <div className="flex h-[110px] flex-col items-center justify-center gap-1.5 text-slate-400">
                  <Radar size={20} className="opacity-50" />
                  <span className="text-[11.5px]">输入目标主机并点击「开始」启动 ICMP 丢包探测</span>
                </div>
              ) : (
                <div
                  className="px-3 pb-3 pt-2 font-mono text-[13px] leading-[23px]"
                  style={virtual ? { height: shownLines.length * ROW_H, position: 'relative' } : undefined}>
                  <div style={virtual ? { transform: `translateY(${winStart * ROW_H}px)` } : undefined}>
                    {windowLines.map((l) => (
                      <LogRow key={l.id} l={l} tone={lineColor(l)} onCtx={rowCtx} dense={virtual} />
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-blue-50/40 px-3 py-1">
              <span className="truncate font-mono text-[10px] text-blue-600/80">{logPath ? `日志：${logPath}` : '右键结果可复制单条 / 统计摘要'}</span>
              {logPath && <button className="ml-2 shrink-0 text-[10px] text-blue-600/80 underline hover:text-blue-700" onClick={() => atkk.openLogFolder()}>打开目录</button>}
            </div>
          </motion.div>
        </main>
      </div>
      ) : mode === 'tcp' ? (<TcpPanel ifaces={ifaces} />) : mode === 'http' ? (<HttpPanel ifaces={ifaces} />) : mode === 'mtr' ? (<MtrPanel onLookupIp={(v) => setIpLookup({ open: true, ip: v })} />) : mode === 'subnet' ? (<SubnetPanel localIp={localIp} />) : mode === 'multi' ? (<MultiPanel />) : (<BatchPanel />)}

      {/* ============ Context Menu ============ */}
      <AnimatePresence>
        {ctx && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.12 }}
            ref={ctxRef}
            style={{ left: ctxPos.left, top: ctxPos.top }}
            className="ctx-menu"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button className="ctx-item" disabled={!ctx.line}
              onClick={() => { if (ctx.line) copyText(ctx.line.line, '已复制本条记录'); setCtx(null); }}>
              <Copy size={13} /> 复制本条记录
            </button>
            <button className="ctx-item" onClick={() => { copyText(config.host, '已复制目标地址'); setCtx(null); }}>
              <RadioTower size={13} /> 复制目标地址
            </button>
            <button className="ctx-item" onClick={() => { copyText(exportText(), '已复制全部结果'); setCtx(null); }}>
              <FileText size={13} /> 复制全部结果
            </button>
            <button className="ctx-item" onClick={() => { copyText(summaryText(), '已复制统计摘要'); setCtx(null); }}>
              <Activity size={13} /> 复制统计摘要
            </button>
            <div className="my-1 h-px bg-slate-100" />
            <button className="ctx-item danger" onClick={() => { setLines([]); setHistory([]); setCtx(null); }}>
              <Trash2 size={13} /> 清空结果
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ============ Data Size Modal ============ */}
      <StaticModal open={modal === 'dataSize'} onClose={() => setModal(null)} width={460}
        title="数据量 (Data Size) 选项"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50"><Database size={15} className="text-indigo-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={() => setModal(null)}>取消</button>
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => {
            if (config.dataSizeMode !== 'fixed') {
              if (config.rangeFrom < 1 || config.rangeTo > 1472) { addToast({ title: '范围需在 1 ~ 1472 字节之间', color: 'warning', timeout: 2200 }); return; }
              if (config.rangeFrom >= config.rangeTo) { addToast({ title: '起始字节必须小于结束字节', color: 'warning', timeout: 2200 }); return; }
            }
            setModal(null);
          }}>确定</button>
        </>}>
        <div className="flex gap-3">
          <RadioGroup value={config.dataSizeMode} onValueChange={(v) => patch({ dataSizeMode: v as any })} classNames={{ base: 'w-[104px] shrink-0', wrapper: 'flex-col gap-2' }}>
            {([['fixed', '固定(F)'], ['random', '随机(R)'], ['incremental', '递增(I)']] as const).map(([v, t]) => (
              <Rad key={v} value={v}>{t}</Rad>
            ))}
          </RadioGroup>
          <div className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
            <div className="mb-2 text-[11.5px] font-semibold text-slate-500">随机 &amp; 递增范围</div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1 text-[12.5px] text-slate-600">
                <span>从</span>
                <TinyNum value={config.rangeFrom} onChange={(v) => patch({ rangeFrom: v })} min={1} max={1472} disabled={config.dataSizeMode === 'fixed'} w="w-[64px]" />
                <span>字节 到</span>
                <TinyNum value={config.rangeTo} onChange={(v) => patch({ rangeTo: v })} min={1} max={1472} disabled={config.dataSizeMode === 'fixed'} w="w-[64px]" />
                <span>字节</span>
              </div>
              <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
                <span>每档 Ping</span>
                <TinyNum value={config.repeatPerSize} onChange={(v) => patch({ repeatPerSize: v })} min={1} max={999999} disabled={config.dataSizeMode === 'fixed'} w="w-[60px]" />
                <span>次</span>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-2 rounded-lg border border-amber-200/70 bg-amber-50/70 px-2.5 py-2 font-mono text-[11px] leading-[1.65] text-amber-800/80">
          0~18 字节 = 60 字节 MTU；1472 字节 = 1514 字节 MTU。<br />
          以太网中超过 1472 字节的数据量会被分段。
        </div>
      </StaticModal>

      {/* ============ IP 归属地查询 ============ */}
      <IpLookupModal open={ipLookup.open} initialIp={ipLookup.ip}
        onClose={() => setIpLookup({ open: false, ip: '' })}
        onUseAsTarget={(v) => { patch({ host: v }); addToast({ title: '已设为目标主机', description: v, color: 'success', timeout: 1600 }); }} />

      {/* ============ Ping Log Modal ============ */}
      <StaticModal open={modal === 'pingLog'} onClose={() => setModal(null)} width={460}
        title="Ping 日志设置"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50"><FileText size={15} className="text-emerald-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={() => setModal(null)}>取消</button>
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => {
            if (config.logSettings.enabled) patch({ logEnabled: true });
            setModal(null);
            addToast({ title: 'Ping 日志设置已保存', color: 'success', timeout: 1600 });
          }}>确定</button>
        </>}>
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium text-slate-700">启用 Ping 日志</span>
          <Chk checked={config.logSettings.enabled} onChange={(v) => patchNested('logSettings', { enabled: v })}>写入 %LOCALAPPDATA%\AtkkPingHeroUI\logs</Chk>
        </div>
        <div className="my-2 h-px bg-slate-100" />
        <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
          <Chk checked={config.logSettings.recordTooLate} onChange={(v) => patchNested('logSettings', { recordTooLate: v })}>记录过迟响应（超过平均值的</Chk>
          <TinyNum value={config.logSettings.overAveragePct} onChange={(v) => patchNested('logSettings', { overAveragePct: v })} min={1} max={10000} w="w-[58px]" />
          <span className="text-[12.5px]">%）</span>
        </div>
        <RadioGroup value={config.logSettings.mode} onValueChange={(v) => patchNested('logSettings', { mode: v as any })} classNames={{ base: 'mt-2', wrapper: 'flex-col gap-2' }}>
          {([['small', '小型日志：仅最小 / 最大 / 错误'], ['full', '完整日志：所有 Ping 信息'], ['error', '错误日志：仅记录超时与过迟']] as const).map(([v, t]) => (
            <Rad key={v} value={v}>{t}</Rad>
          ))}
        </RadioGroup>
        <div className="my-2 h-px bg-slate-100" />
        <div>
          <div className="mb-1.5 text-[11.5px] font-semibold text-slate-500">时间戳格式（日志 / CSV 导出）</div>
          <div className="flex flex-wrap gap-1.5">
            {TS_FORMATS.map((f) => (
              <button key={f.value}
                onClick={() => patchNested('logSettings', { timestampFormat: f.value })}
                className={`rounded-lg border px-2 py-1 font-mono text-[10.5px] ${config.logSettings.timestampFormat === f.value
                  ? 'border-blue-400 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500 hover:border-blue-300'}`}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 rounded-lg border border-sky-200/70 bg-sky-50/60 px-2.5 py-2 font-mono text-[10.5px] leading-[1.65] text-sky-800/80">
          日志文件名示例：<br />2026Dec23.143000.123from192.168.1.2to127.0.0.1.txt
        </div>
      </StaticModal>

      {/* ============ Notice ============ */}
      <StaticModal open={modal === 'notice'} onClose={() => setModal(null)} width={460}
        title="注意消息"
        icon={<Info size={16} className="text-amber-500" />}
        footer={<button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => setModal(null)}>知道了</button>}>
        <div className="space-y-1.5 text-[12.5px] leading-relaxed text-slate-600">
          <p>选中「最快 Ping（忽略间隔）」时，间隔时间仅作为超时使用，不再作为发送间隔，此时 Ping 速度最快。</p>
          <p>数据量超过 MTU 时数据包会被分段，以太网最大数据量为 1472 字节。</p>
          <p>抖动、标准差与 P50~P99 百分位基于最近 5000 个成功回包计算，适合长时间巡检。</p>
          <p>部分 ICMP 模式需要管理员权限，权限不足时程序会给出提示，不会静默失败。</p>
        </div>
      </StaticModal>

      {/* ============ Permission ============ */}
      <StaticModal open={modal === 'permission'} onClose={() => setModal(null)} width={440}
        title="需要管理员权限"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50"><ShieldAlert size={15} className="text-rose-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={() => setModal(null)}>知道了</button>
          <button className="h-8 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => { setModal(null); relaunchAdmin(); }}>
            重新以管理员启动
          </button>
        </>}>
        <div className="space-y-1.5 text-[12.5px] leading-relaxed text-slate-600">
          <p>{permissionMsg || 'ICMP 探测需要管理员权限。'}</p>
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-500">
            也可以手动右键程序 → 以管理员身份运行
          </p>
        </div>
      </StaticModal>

      {/* ============ 参数预设 ============ */}
      <StaticModal open={modal === 'preset'} onClose={() => setModal(null)} width={460}
        title="参数预设"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50"><Bookmark size={14} className="text-blue-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={() => setModal(null)}>取消</button>
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={commitPreset}>保存预设</button>
        </>}>
        <div className="text-[12.5px] leading-relaxed text-slate-600">
          把当前「间隔 / 次数 / TTL / 数据量 / 不分割数据包 / 停止条件 / 源网卡」存成一条预设，下次在左栏「预设」下拉里一键套用。
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="shrink-0 text-[12.5px] text-slate-500">名称</span>
          <Input size="sm" value={presetName} onValueChange={setPresetName} placeholder="例如 内网网关 1s×100"
            classNames={{ inputWrapper: 'h-8 min-h-8 rounded-lg border border-slate-200 bg-white !px-2 shadow-none', input: '!text-[12.5px] text-slate-800' }} />
        </div>
        {presets.length > 0 && (
          <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2">
            <div className="mb-1 text-[11.5px] font-semibold text-slate-500">已有预设（{presets.length}）</div>
            <div className="max-h-[190px] space-y-1 overflow-y-auto">
              {presets.map((p) => (
                <div key={p.id} className="flex items-center gap-2 rounded-md bg-white px-2 py-1">
                  <button className="min-w-0 flex-1 truncate text-left text-[12px] text-slate-700 hover:text-blue-600"
                    title="点击套用该预设" onClick={() => { applyPreset(p); setModal(null); }}>{p.name}</button>
                  <button className="shrink-0 text-slate-400 hover:text-rose-600" title="删除该预设" aria-label={`删除预设 ${p.name}`}
                    onClick={() => savePresets(presets.filter((x) => x.id !== p.id))}><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
          </div>
        )}
      </StaticModal>

      {/* ============ About ============ */}
      {/* 关于：不用 HeroUI Modal（它的 presence/measure 在 WebView2 下会闪一帧），
          直接静态遮罩 + 固定宽度卡片，打开即成型，零动画零重绘。 */}
      {modal === 'about' && (
        <div className="about-mask" onClick={() => setModal(null)}>
          <div className="about-card" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 flex items-center gap-2 text-[14.5px] font-bold text-slate-900">
              <Sparkles size={15} className="text-blue-500" /> 关于 ATKKPING
              <button className="ml-auto rounded-md px-1.5 text-[15px] leading-none text-slate-400 hover:text-slate-600" aria-label="关闭关于" onClick={() => setModal(null)}>×</button>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600"><Radar size={22} className="text-white" /></div>
              <div>
                <div className="text-[16px] font-extrabold text-slate-900">ATKKPING <span className="text-blue-600">HeroUI</span></div>
                <div className="font-mono text-[11px] text-slate-400">v{version} · Ping Tool for Network Devices</div>
              </div>
            </div>
            <div className="my-2 h-px bg-slate-100" />
            <div className="space-y-1.5 text-[12.5px] leading-relaxed text-slate-600">
              <p className="text-slate-700">本软件基于 <span className="font-semibold text-slate-900">ATKKPING</span> 修改：保留其 ICMP 探测思路与界面信息布局，界面用 React + HeroUI 重做，宿主改为 C# WinForms + WebView2，并新增 TCP / HTTP(S) / Tracert / 网段 / 多目标等模式。</p>
              <p>v1.4.5 · 界面整理：表头吸顶与横向滚动 / 键盘焦点环 / 左栏可拖拽 / 深色主题 / 参数预设 / 结果区暂停跟随与虚拟滚动 / 表格排序与列显隐 / 三档字号</p>
              <p>v1.4.4 · HTTPS 证书真实校验（可忽略）并显示到期天数 / 网段自定义扫描范围与并发 / 静默失败留痕 host.log</p>
              <p className="text-slate-500">原版 Copyright (C) 2000 by Tomoyoshi Tsuchiya · Allied Telesis, K.K. Systems Engineerings</p>
              <p className="text-[11.5px] text-slate-400">开源地址：github.com/dekaron9989-code/AtkkPing-HeroUI</p>
            </div>
            <div className="mt-3 flex justify-end">
              <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => setModal(null)}>确定</button>
            </div>
          </div>
        </div>
      )}

      {upd && (
        <div data-no-drag className="fixed bottom-4 right-4 z-[90] w-[312px] rounded-xl border border-slate-200 bg-white p-3 shadow-[0_18px_48px_-20px_rgba(15,23,42,0.45)]">
          <div className="flex items-center gap-2">
            <RefreshCw size={14} className={upd.phase === 'err' ? 'text-rose-500' : 'text-blue-600'} />
            <span className="text-[12.5px] font-medium text-slate-700">{updText}</span>
            {(upd.phase === 'err' || upd.phase === 'down') && (
              <button className="ml-auto text-[11px] text-slate-400 hover:text-slate-600" onClick={() => { setUpd(null); updBusy.current = false; }}>关闭</button>
            )}
          </div>
          {upd.phase === 'down' && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-blue-500" style={{ width: Math.max(2, Math.min(100, upd.pct)) + '%' }} />
            </div>
          )}
          {upd.phase === 'err' && upd.msg && (
            <div className="mt-1.5 text-[11px] leading-relaxed text-rose-600">{upd.msg}</div>
          )}
        </div>
      )}
    </div>
  );
}

type chromeWebview = { chrome?: any };
