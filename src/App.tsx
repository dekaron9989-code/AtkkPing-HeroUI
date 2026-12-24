import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from './motion';
import {
  Button, Checkbox, Chip, Divider, Dropdown, DropdownItem, DropdownMenu,
  DropdownTrigger, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader,
  Radio, RadioGroup, Tooltip, addToast,
} from '@heroui/react';
import {
  Activity, AlertTriangle, ArrowUpRight, ChevronDown, Copy, Database, Download, FileSpreadsheet,
  FileText, FolderOpen, Gauge, Globe2, Info, Maximize2, Minimize2, Minus, Monitor, Play, Radar, RadioTower, RotateCcw, Save,
  Send, ShieldAlert, SlidersHorizontal, Sparkles, Square, Terminal, Timer, Trash2, WifiOff, X,
} from 'lucide-react';
import { atkk } from './bridge';
import { TcpPanel, HttpPanel, MtrPanel, BatchPanel, SubnetPanel, SourceSelect } from './Probes';
import { MultiPanel } from './MultiPanel';
import { IpLookupModal } from './IpLookup';
import { Timeline } from './Timeline';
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
      <div className="flex items-center justify-between text-[10.5px] leading-none text-slate-500">
        <span className="truncate">{label}</span>
        {icon && <span className={`${accent || 'text-slate-400'} opacity-80`}>{icon}</span>}
      </div>
      <div className="mt-1.5 flex items-baseline gap-0.5 leading-none">
        <span className={`font-mono text-[16px] font-bold tabular-nums ${accent || 'text-slate-800'}`}>{value}</span>
        {unit && <span className="text-[10.5px] text-slate-400">{unit}</span>}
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
          inputWrapper: `input-shell h-8 min-h-8 ${w} !px-2 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500 group-data-[focus=true]:bg-white`,
          input: 'text-center font-mono !text-[12.5px] !text-slate-800',
        }}
      />
      {suffix && <span className="text-[11.5px] text-slate-400">{suffix}</span>}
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
        wrapper: 'h-[18px] w-[18px] rounded-[5px] after:rounded-[5px]',
        label: '!text-[12.5px] !text-slate-600 ps-1.5 pe-0 leading-none',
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
        wrapper: 'h-[18px] w-[18px]',
        label: '!text-[12.5px] !text-slate-600 ps-1.5 pe-0 leading-none',
      }}>
      {children}
    </Radio>
  );
}

function Section({ title, icon, open, onToggle, children, custom = 0 }: {
  title: string; icon: React.ReactNode; open: boolean; onToggle: () => void; children: React.ReactNode; custom?: number;
}) {
  return (
    <motion.div variants={fadeUp} initial="hidden" animate="show" custom={custom} className="glass-card rounded-2xl px-3 py-2.5">
      <button className="flex w-full items-center gap-1.5" onClick={onToggle} type="button">
        <span className="section-caption">{icon}{title}</span>
        <ChevronDown size={13} className={`ml-auto text-slate-400 transition-transform ${open ? '' : '-rotate-90'}`} />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }} style={{ overflow: 'hidden' }}>
            <div className="mt-2">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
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
  const [modal, setModal] = useState<null | 'dataSize' | 'pingLog' | 'notice' | 'about' | 'permission'>(null);
  const [localIp, setLocalIp] = useState('127.0.0.1');
  const [version, setVersion] = useState('1.3.3');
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
  const [ifaces, setIfaces] = useState<{ name: string; description: string; ip: string }[]>([]);
  const [gateway, setGateway] = useState('192.168.1.1');
  const lineId = useRef(0);
  const consoleRef = useRef<HTMLDivElement>(null);

  const patch = useCallback((p: Partial<Config>) => setConfig((c) => ({ ...c, ...p })), []);
  const patchNested = useCallback(<K extends 'stopOn' | 'stopAfterSeconds' | 'logSettings' | 'ui' | 'alert'>(key: K, p: Partial<Config[K]>) => {
    setConfig((c) => ({ ...c, [key]: { ...c[key], ...p } }));
  }, []);

  const hostError = useMemo(() => validateHost(config.host), [config.host]);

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
      } else if (ev.type === 'env') {
        setIsAdmin(!!ev.isAdmin);
      } else if (ev.type === 'permission') {
        setIsAdmin(!!ev.isAdmin);
        setPermissionMsg(ev.message || 'ICMP 探测需要管理员权限');
        setModal('permission');
        addToast({ title: '权限不足', description: ev.message || '需要以管理员身份运行', color: 'danger', timeout: 6000 });
      } else if (ev.type === 'validation') {
        addToast({ title: '参数校验失败', description: ev.message, color: 'danger', timeout: 5000 });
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
    const id = requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: 'auto' });
    });
    return () => cancelAnimationFrame(id);
  }, [lines, status, filter]);

  useEffect(() => {
    const t = setTimeout(() => atkk.saveConfig(config).catch(() => {}), 350);
    return () => clearTimeout(t);
  }, [config]);

  const handleStart = useCallback(async () => {
    if (hostError) {
      addToast({ title: '目标主机无效', description: hostError, color: 'danger', timeout: 4000 });
      return;
    }
    setLines([]); setHistory([]); setStats(EMPTY_STATS); setFilter('all'); setLogPath('');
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

  const MAX_ROWS = 500;
  const shownLines = useMemo(() => (visibleLines.length > MAX_ROWS ? visibleLines.slice(-MAX_ROWS) : visibleLines), [visibleLines]);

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
      case 'summary': return 'text-amber-600 font-semibold';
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

  const startDrag = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement;
    if (el.closest('button,[role="button"],a,input,select,textarea')) return;
    try { (window as chromeWebview).chrome?.webview?.postMessage('atkk-drag'); } catch {}
  };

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

  return (
    <div className="app-shell">

      {/* ============ Title bar ============ */}
      <div className="titlebar" onMouseDown={startDrag}>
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
            <span className={`h-1.5 w-1.5 rounded-full ${status === 'running' ? 'bg-blue-500 animate-pulse' : status === 'stopped' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
            {status === 'running' ? (mode === 'icmp' ? `探测中 #${stats.sent}` : `探测中 · ${mode === 'http' ? 'HTTP' : mode.toUpperCase()}`) : status === 'stopped' ? '已停止' : '就绪'}
          </div>
          <div className="mr-1.5 flex items-center rounded-xl border border-slate-200/80 bg-white/80 p-0.5">
            {([['icmp', 'ICMP Ping'], ['mtr', 'Tracert'], ['multi', '多目标'], ['tcp', 'TCP'], ['http', 'HTTP(S)'], ['subnet', '网段'], ['batch', '批量']] as const).map(([k, label]) => (
              <button key={k} title={k === 'multi' ? '多目标并行 Ping（最多 64 个）' : k === 'mtr' ? 'Tracert 路由追踪' : k === 'subnet' ? '网段 Ping（254 台主机方格图）' : k === 'batch' ? '批量 Ping / 主机清单' : k === 'tcp' ? 'TCP 端口连通探测' : k === 'http' ? 'HTTP / HTTPS 探测' : 'ICMP 丢包测试'}
                onClick={() => { if (mode !== k) { atkk.stop(); setStatus('idle'); setCtx(null); setMode(k); patchNested('ui', { mode: k } as any); } }}
                className={`rounded-lg px-2.5 py-[5px] text-[11.5px] font-semibold transition ${mode === k ? 'bg-gradient-to-r from-blue-500 to-indigo-500 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}>
                {label}
              </button>
            ))}
          </div>
          <button className="win-btn" onClick={() => setIpLookup({ open: true, ip: config.host.trim() })} title="IP 归属地查询 (Ctrl+I)">
            <Globe2 size={16} />
          </button>
          <button className="win-btn" onClick={() => { const next = !miniOn; setMiniOn(next); atkk.miniToggle(next); }} title={miniOn ? '关闭迷你面板' : '迷你面板（置顶小窗）'}>
            <Monitor size={16} className={miniOn ? 'text-blue-500' : ''} />
          </button>
          <Dropdown placement="bottom-end">
            <DropdownTrigger>
              <button className="win-btn" title="选项"><SlidersHorizontal size={16} /></button>
            </DropdownTrigger>
            <DropdownMenu aria-label="选项" variant="flat" classNames={{ base: 'min-w-[170px] border border-slate-200 bg-white p-1 shadow-xl' }}>
              <DropdownItem key="saveSession" startContent={<Save size={15} className="text-emerald-500" />} onPress={handleSaveSession}>
                <span className="text-[13px] text-slate-700">保存会话(S)...</span>
              </DropdownItem>
              <DropdownItem key="loadSession" startContent={<FolderOpen size={15} className="text-emerald-600" />} onPress={handleLoadSession}>
                <span className="text-[13px] text-slate-700">载入会话(O)...</span>
              </DropdownItem>
              <DropdownItem key="ipLookup" startContent={<Globe2 size={15} className="text-sky-500" />} onPress={() => setIpLookup({ open: true, ip: '' })}>
                <span className="text-[13px] text-slate-700">IP 归属地查询(I)...</span>
              </DropdownItem>
              <DropdownItem key="testAlert" startContent={<AlertTriangle size={15} className="text-amber-500" />} onPress={() => atkk.testAlert()}>
                <span className="text-[13px] text-slate-700">测试阈值通知</span>
              </DropdownItem>
              <DropdownItem key="log" startContent={<FileText size={15} className="text-blue-500" />} onPress={() => setModal('pingLog')}>
                <span className="text-[13px] text-slate-700">Ping 日志(L)...</span>
              </DropdownItem>
              <DropdownItem key="default" startContent={<RotateCcw size={15} className="text-indigo-500" />} onPress={handleReset}>
                <span className="text-[13px] text-slate-700">默认设置(D)</span>
              </DropdownItem>
              <DropdownItem key="notice" startContent={<Info size={15} className="text-amber-500" />} onPress={() => setModal('notice')}>
                <span className="text-[13px] text-slate-700">注意消息(M)</span>
              </DropdownItem>
              <DropdownItem key="about" startContent={<Sparkles size={15} className="text-sky-500" />} onPress={() => setModal('about')}>
                <span className="text-[13px] text-slate-700">关于(A)...</span>
              </DropdownItem>
            </DropdownMenu>
          </Dropdown>
          <button className="win-btn" onClick={() => atkk.minimize()} title="最小化"><Minus size={16} /></button>
          <button className="win-btn" onClick={() => { atkk.toggleMaximize(); setMaximized((v) => !v); }} title={maximized ? '还原' : '最大化'}>
            {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button className="win-btn close" onClick={() => atkk.close()} title="退出"><X size={17} /></button>
        </div>
      </div>

      {/* ============ Workspace (横版：左配置 / 右统计+输出) ============ */}
      {mode === 'icmp' ? (
      <div className="workspace">
        <aside className="workspace-side">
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
            <div className="flex flex-col gap-2">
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
              <div>
                <div className="mb-1 text-[11.5px] text-slate-500">源网卡 / 源 IP（多网卡出口选择）</div>
                <SourceSelect ifaces={ifaces} value={config.sourceIp || ''} onChange={(v) => patch({ sourceIp: v })} />
                {!!config.sourceIp && <div className="mt-1 text-[10px] leading-relaxed text-amber-600">指定源地址后走 Raw ICMP 发包，需要管理员权限。</div>}
              </div>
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
                <Button size="md" variant="flat" className="glow-btn h-8 min-w-0 flex-1 rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11.5px] font-medium text-blue-600"
                  onPress={() => { patch({ dataSize: 1472 }); addToast({ title: '已设置最大 MTU', description: '数据量 1472 字节（以太网）', color: 'success', timeout: 1500 }); }}>
                  <Gauge size={12} /> 最大 MTU
                </Button>
                <Button size="md" variant="flat" className="glow-btn h-8 min-w-0 flex-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 text-[11.5px] font-medium text-indigo-600" onPress={() => setModal('dataSize')}>
                  <Database size={12} /> 数据量选项
                </Button>
              </div>
            </div>
          </Section>

          {/* --- Auto stop --- */}
          <Section title="停止条件" icon={<Timer size={13} />} open={config.ui.stopOpen}
            onToggle={() => patchNested('ui', { stopOpen: !config.ui.stopOpen })} custom={2}>
            <div className="flex flex-col gap-2">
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
              <Chk checked={config.stopOnError} onChange={(v) => patch({ stopOnError: v })}>出现除超时外的错误时停止</Chk>
              <span className="flex items-center gap-1 text-[10.5px] text-slate-400"><Info size={11} /> 任一条件满足即停止</span>
            </div>
          </Section>
          <Section title="阈值告警" icon={<AlertTriangle size={13} />} open={config.ui.alertOpen !== false}
            onToggle={() => patchNested('ui', { alertOpen: !(config.ui.alertOpen !== false) })} custom={3}>
            <div className="flex flex-col gap-2">
              <Chk checked={config.alert.enabled} onChange={(v) => patchNested('alert', { enabled: v })}>丢包或延迟超阈值时弹桌面通知</Chk>
              <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
                <span>丢包 ≥</span>
                <TinyNum value={config.alert.lossPct} onChange={(v) => patchNested('alert', { lossPct: v })} min={1} max={100} disabled={!config.alert.enabled} w="w-[58px]" />
                <span>% 或 平均 ≥</span>
                <TinyNum value={config.alert.rttMs} onChange={(v) => patchNested('alert', { rttMs: v })} min={1} max={60000} disabled={!config.alert.enabled} w="w-[62px]" />
                <span>ms</span>
              </div>
              <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
                <span className="shrink-0">Webhook</span>
                <Input size="sm" value={config.alert.webhook} isDisabled={!config.alert.enabled}
                  onValueChange={(v) => patchNested('alert', { webhook: v })} placeholder="可选，POST JSON 到该地址"
                  classNames={{ inputWrapper: 'h-7 min-h-7 rounded-md border border-slate-200 bg-white shadow-none', input: 'font-mono !text-[11px]' }} />
              </div>
              <span className="flex items-center gap-1 text-[10.5px] text-slate-400"><Info size={11} /> 同一目标 60 秒内只提醒一次</span>
            </div>
          </Section>
        </aside>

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
              <StatTile label="最小值" value={ms0(stats.min)} unit={stats.min !== null ? 'ms' : ''} accent="text-emerald-600" icon={<ArrowUpRight size={13} />} pulseKey={stats.min} />
              <StatTile label="最大值" value={ms0(stats.max)} unit={stats.max !== null ? 'ms' : ''} accent="text-amber-600" icon={<Activity size={13} />} pulseKey={stats.max} />
              <StatTile label="平均值" value={ms2(stats.avg)} unit={stats.avg !== null ? 'ms' : ''} accent="text-indigo-600" icon={<Gauge size={13} />} pulseKey={stats.avg} />
            </div>

            <div className="grid grid-cols-3 gap-1.5">
              <StatTile label="抖动" value={ms2(stats.jitter)} unit={stats.jitter !== null ? 'ms' : ''} accent="text-sky-600" hint="相邻两次 RTT 差值绝对值的平均（网络稳定性）" pulseKey={stats.jitter} />
              <StatTile label="标准差" value={ms2(stats.stddev)} unit={stats.stddev !== null ? 'ms' : ''} accent="text-violet-600" hint="RTT 的离散程度，越小越稳定" pulseKey={stats.stddev} />
              <StatTile label="P95 延迟" value={ms2(stats.p95)} unit={stats.p95 !== null ? 'ms' : ''} accent="text-cyan-600" hint="95% 的探测包 RTT 低于该值（尾延迟）" pulseKey={stats.p95} />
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
                <Tooltip content="复制全部" placement="top"><Button isIconOnly size="sm" variant="light" className="h-7 w-7 min-w-7 text-slate-400 hover:text-blue-600" onPress={() => copyText(exportText(), '已复制输出')}><Copy size={14} /></Button></Tooltip>
                <Tooltip content="另存 TXT" placement="top"><Button isIconOnly size="sm" variant="light" className="h-7 w-7 min-w-7 text-slate-400 hover:text-blue-600" onPress={saveTxt}><Download size={14} /></Button></Tooltip>
                <Tooltip content="导出 CSV" placement="top"><Button isIconOnly size="sm" variant="light" className="h-7 w-7 min-w-7 text-slate-400 hover:text-emerald-600" onPress={saveCsv}><FileSpreadsheet size={14} /></Button></Tooltip>
                <Tooltip content="清空" placement="top"><Button isIconOnly size="sm" variant="light" className="h-7 w-7 min-w-7 text-slate-400 hover:text-rose-500" onPress={() => { setLines([]); setHistory([]); }}><Trash2 size={14} /></Button></Tooltip>
              </div>
            </div>
            <div ref={consoleRef} className="console-scroll min-h-0 flex-1" onContextMenu={(e) => openCtx(e)}>
              <div className="px-3 pb-3 pt-2 font-mono text-[12px] leading-[1.7]">
                <AnimatePresence initial={false}>
                  {shownLines.length === 0 ? (
                    <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                      className="flex h-[110px] flex-col items-center justify-center gap-1.5 text-slate-400">
                      <Radar size={20} className="opacity-50" />
                      <span className="text-[11.5px]">输入目标主机并点击「开始」启动 ICMP 丢包探测</span>
                    </motion.div>
                  ) : shownLines.map((l) => (
                    <motion.div key={l.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.14 }}
                      onContextMenu={(e) => openCtx(e, l)}
                      className={`flex items-start gap-1.5 ${lineColor(l)}`}>
                      {l.seq !== undefined && <span className="mt-[2px] shrink-0 rounded bg-slate-100 px-1 text-[10px] text-slate-500">#{l.seq}</span>}
                      <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{l.line}</span>
                      {l.rtt !== undefined && (
                        <span className={`mt-[1px] shrink-0 rounded px-1.5 text-[10px] ${l.tooLate ? 'bg-amber-100 text-amber-700' : 'bg-emerald-50 text-emerald-600'}`}>
                          {l.rtt < 1 ? '<1ms' : `${l.rtt}ms`}
                        </span>
                      )}
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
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
      <Modal isOpen={modal === 'dataSize'} onOpenChange={(o) => !o && setModal(null)} placement="center" backdrop="opaque"
        classNames={{ base: 'w-[420px] max-w-[92vw]', backdrop: 'bg-slate-900/30' }}>
        <ModalContent className="rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <ModalHeader className="flex items-center gap-2 pb-1.5 text-[15px] font-bold text-slate-900">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50"><Database size={15} className="text-indigo-600" /></span>
            数据量 (Data Size) 选项
          </ModalHeader>
          <ModalBody className="gap-2.5 py-1.5">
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
                    <TinyNum value={config.rangeFrom} onChange={(v) => patch({ rangeFrom: v })} min={1} max={999} disabled={config.dataSizeMode === 'fixed'} w="w-[64px]" />
                    <span>字节 到</span>
                    <TinyNum value={config.rangeTo} onChange={(v) => patch({ rangeTo: v })} min={1} max={999} disabled={config.dataSizeMode === 'fixed'} w="w-[64px]" />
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
            <div className="rounded-lg border border-amber-200/70 bg-amber-50/70 px-2.5 py-2 font-mono text-[11px] leading-[1.65] text-amber-800/80">
              0~18 字节 = 60 字节 MTU；1472 字节 = 1514 字节 MTU。<br />
              以太网中超过 1472 字节的数据量会被分段。
            </div>
          </ModalBody>
          <ModalFooter className="gap-2 pt-1">
            <Button size="sm" variant="light" className="h-8 px-4 text-[13px] text-slate-500" onPress={() => setModal(null)}>取消</Button>
            <Button size="sm" color="primary" className="h-8 px-5 text-[13px] font-semibold" onPress={() => {
              if (config.dataSizeMode !== 'fixed') {
                if (config.rangeFrom < 1 || config.rangeTo > 999) { addToast({ title: '范围需在 1 ~ 999 字节之间', color: 'warning', timeout: 2200 }); return; }
                if (config.rangeFrom >= config.rangeTo) { addToast({ title: '起始字节必须小于结束字节', color: 'warning', timeout: 2200 }); return; }
              }
              setModal(null);
            }}>确定</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* ============ IP 归属地查询 ============ */}
      <IpLookupModal open={ipLookup.open} initialIp={ipLookup.ip}
        onClose={() => setIpLookup({ open: false, ip: '' })}
        onUseAsTarget={(v) => { patch({ host: v }); addToast({ title: '已设为目标主机', description: v, color: 'success', timeout: 1600 }); }} />

      {/* ============ Ping Log Modal ============ */}
      <Modal isOpen={modal === 'pingLog'} onOpenChange={(o) => !o && setModal(null)} placement="center" backdrop="opaque"
        classNames={{ base: 'w-[440px] max-w-[92vw]', backdrop: 'bg-slate-900/30' }}>
        <ModalContent className="rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <ModalHeader className="flex items-center gap-2 pb-1.5 text-[15px] font-bold text-slate-900">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50"><FileText size={15} className="text-emerald-600" /></span>
            Ping 日志设置
          </ModalHeader>
          <ModalBody className="gap-2.5 py-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[13px] font-medium text-slate-700">启用 Ping 日志</span>
              <Chk checked={config.logSettings.enabled} onChange={(v) => patchNested('logSettings', { enabled: v })}>写入程序目录</Chk>
            </div>
            <Divider className="bg-slate-100" />
            <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
              <Chk checked={config.logSettings.recordTooLate} onChange={(v) => patchNested('logSettings', { recordTooLate: v })}>记录过迟响应（超过平均值的</Chk>
              <TinyNum value={config.logSettings.overAveragePct} onChange={(v) => patchNested('logSettings', { overAveragePct: v })} min={1} max={10000} w="w-[58px]" />
              <span className="text-[12.5px]">%）</span>
            </div>
            <RadioGroup value={config.logSettings.mode} onValueChange={(v) => patchNested('logSettings', { mode: v as any })} classNames={{ wrapper: 'flex-col gap-2' }}>
              {([['small', '小型日志：仅最小 / 最大 / 错误'], ['full', '完整日志：所有 Ping 信息'], ['error', '错误日志：仅记录超时与过迟']] as const).map(([v, t]) => (
                <Rad key={v} value={v}>{t}</Rad>
              ))}
            </RadioGroup>
            <Divider className="bg-slate-100" />
            <div>
              <div className="mb-1.5 text-[11.5px] font-semibold text-slate-500">时间戳格式（日志 / CSV 导出）</div>
              <div className="flex flex-wrap gap-1.5">
                {TS_FORMATS.map((f) => (
                  <button key={f.value}
                    onClick={() => patchNested('logSettings', { timestampFormat: f.value })}
                    className={`rounded-lg border px-2 py-1 font-mono text-[10.5px] transition ${config.logSettings.timestampFormat === f.value
                      ? 'border-blue-400 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500 hover:border-blue-300'}`}>
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded-lg border border-sky-200/70 bg-sky-50/60 px-2.5 py-2 font-mono text-[10.5px] leading-[1.65] text-sky-800/80">
              日志文件名示例：<br />2026Dec23.143000.123from192.168.1.2to127.0.0.1.txt
            </div>
          </ModalBody>
          <ModalFooter className="gap-2 pt-1">
            <Button size="sm" variant="light" className="h-8 px-4 text-[13px] text-slate-500" onPress={() => setModal(null)}>取消</Button>
            <Button size="sm" color="primary" className="h-8 px-5 text-[13px] font-semibold" onPress={() => {
              if (config.logSettings.enabled) patch({ logEnabled: true });
              setModal(null);
              addToast({ title: 'Ping 日志设置已保存', color: 'success', timeout: 1600 });
            }}>确定</Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* ============ Notice ============ */}
      <Modal isOpen={modal === 'notice'} onOpenChange={(o) => !o && setModal(null)} placement="center" backdrop="opaque"
        classNames={{ base: 'w-[440px] max-w-[92vw]', backdrop: 'bg-slate-900/30' }}>
        <ModalContent className="rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <ModalHeader className="flex items-center gap-2 pb-1.5 text-[15px] font-bold text-slate-900"><Info size={16} className="text-amber-500" /> 注意消息</ModalHeader>
          <ModalBody className="gap-2 py-1.5 text-[13px] leading-relaxed text-slate-600">
            <p>选中「最快 Ping（忽略间隔）」时，间隔时间仅作为超时使用，不再作为发送间隔，此时 Ping 速度最快。</p>
            <p>数据量超过 MTU 时数据包会被分段，以太网最大数据量为 1472 字节。</p>
            <p>抖动、标准差与 P50~P99 百分位基于最近 5000 个成功回包计算，适合长时间巡检。</p>
            <p>部分 ICMP 模式需要管理员权限，权限不足时程序会给出提示，不会静默失败。</p>
          </ModalBody>
          <ModalFooter className="pt-1"><Button size="sm" color="primary" className="h-8 px-5 text-[13px]" onPress={() => setModal(null)}>知道了</Button></ModalFooter>
        </ModalContent>
      </Modal>

      {/* ============ Permission ============ */}
      <Modal isOpen={modal === 'permission'} onOpenChange={(o) => !o && setModal(null)} placement="center" backdrop="opaque"
        classNames={{ base: 'w-[430px] max-w-[92vw]', backdrop: 'bg-slate-900/30' }}>
        <ModalContent className="rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <ModalHeader className="flex items-center gap-2 pb-1.5 text-[15px] font-bold text-slate-900">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50"><ShieldAlert size={15} className="text-rose-600" /></span>
            需要管理员权限
          </ModalHeader>
          <ModalBody className="gap-2 py-1.5 text-[13px] leading-relaxed text-slate-600">
            <p>{permissionMsg || 'ICMP 探测需要管理员权限。'}</p>
            <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-500">
              也可以手动右键程序 → 以管理员身份运行
            </p>
          </ModalBody>
          <ModalFooter className="gap-2 pt-1">
            <Button size="sm" variant="light" className="h-8 px-4 text-[13px] text-slate-500" onPress={() => setModal(null)}>知道了</Button>
            <Button size="sm" color="primary" className="h-8 px-4 text-[13px] font-semibold" onPress={() => { setModal(null); relaunchAdmin(); }}>
              重新以管理员启动
            </Button>
          </ModalFooter>
        </ModalContent>
      </Modal>

      {/* ============ About ============ */}
      {/* 关于：不用 HeroUI Modal（它的 presence/measure 在 WebView2 下会闪一帧），
          直接静态遮罩 + 固定宽度卡片，打开即成型，零动画零重绘。 */}
      {modal === 'about' && (
        <div className="about-mask" onClick={() => setModal(null)}>
          <div className="about-card" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 flex items-center gap-2 text-[14.5px] font-bold text-slate-900">
              <Sparkles size={15} className="text-blue-500" /> 关于 ATKKPING
              <button className="ml-auto rounded-md px-1.5 text-[15px] leading-none text-slate-400 hover:text-slate-600" onClick={() => setModal(null)}>×</button>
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
              <p>v1.4.2 · TCP 端口范围扫描 + 开放端口服务方块图 / 快速并发探测 / IP 归属地查询 / 全站无动画</p>
              <p>Copyright (C) 2000 by Tomoyoshi Tsuchiya<br />Allied Telesis, K.K. Systems Engineerings</p>
              <p>汉化：偃月青龙　Windows2000b@163.com</p>
            </div>
            <div className="mt-3 flex justify-end">
              <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => setModal(null)}>确定</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

type chromeWebview = { chrome?: any };
