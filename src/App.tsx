import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Button, Checkbox, Chip, Divider, Dropdown, DropdownItem, DropdownMenu,
  DropdownTrigger, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader,
  Radio, RadioGroup, Tooltip, addToast,
} from '@heroui/react';
import {
  Activity, AlertTriangle, ArrowUpRight, Copy, Database, Download, FileText,
  Gauge, Info, Minus, Play, Radar, RadioTower, RotateCcw, Send, SlidersHorizontal,
  Sparkles, Square, Terminal, Timer, Trash2, WifiOff, X,
} from 'lucide-react';
import { atkk } from './bridge';

type Config = {
  host: string;
  interval: number;
  ignoreInterval: boolean;
  count: number;
  forever: boolean;
  stopOn: { enabled: boolean; count: number; mode: 'consecutive' | 'total' };
  stopAfterSeconds: { enabled: boolean; seconds: number };
  stopOnError: boolean;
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
  };
};

type Stat = {
  sent: number; received: number; timeouts: number; errors: number;
  loss: number; min: number | null; max: number | null; avg: number | null;
  start: string; elapsed: string; stop: string;
};

type LineItem = { id: number; line: string; level: string; seq?: number; rtt?: number; size?: number; tooLate?: boolean };
type HistoryPoint = { seq: number; rtt: number | null; size: number };

const DEFAULT_CONFIG: Config = {
  host: '',
  interval: 1000,
  ignoreInterval: false,
  count: 4,
  forever: false,
  stopOn: { enabled: false, count: 1, mode: 'total' },
  stopAfterSeconds: { enabled: false, seconds: 4 },
  stopOnError: false,
  logEnabled: false,
  ttl: 32,
  dataSize: 32,
  df: false,
  dataSizeMode: 'fixed',
  rangeFrom: 0,
  rangeTo: 1472,
  repeatPerSize: 1,
  logSettings: { enabled: true, recordTooLate: false, overAveragePct: 50, mode: 'small' },
};

const EMPTY_STATS: Stat = {
  sent: 0, received: 0, timeouts: 0, errors: 0, loss: 0,
  min: null, max: null, avg: null, start: '--', elapsed: '--', stop: '--',
};

const fadeUp = {
  hidden: { opacity: 0, y: 8 },
  show: (i = 0) => ({ opacity: 1, y: 0, transition: { delay: i * 0.045, duration: 0.34, ease: [0.22, 1, 0.36, 1] } }),
};

function num(v: string, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/* ---------------- Sparkline ---------------- */
function Sparkline({ data, running }: { data: HistoryPoint[]; running: boolean }) {
  const pts = data.slice(-48);
  const max = Math.max(10, ...pts.map((p) => p.rtt || 0));
  const w = 400, h = 44, pad = 4;
  const coords = pts.map((p, i) => {
    const x = pad + (pts.length === 1 ? (w - pad * 2) / 2 : (i / (pts.length - 1)) * (w - pad * 2));
    const y = p.rtt === null ? h - pad : h - pad - (p.rtt / max) * (h - pad * 2 - 2);
    return { x, y, ...p };
  });
  const path = coords.filter((c) => c.rtt !== null).map((c, i) => `${i === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const area = path ? `${path} L${coords[coords.length - 1].x.toFixed(1)},${h - pad} L${coords[0].x.toFixed(1)},${h - pad} Z` : '';
  const last = coords[coords.length - 1];
  return (
    <div className="relative h-[46px] w-full overflow-hidden rounded-lg border border-slate-200/80 bg-gradient-to-b from-sky-50/70 to-white">
      <svg viewBox={`0 0 ${w} ${h}`} className="h-full w-full" preserveAspectRatio="none">
        <defs>
          <linearGradient id="spFillL" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#1677ff" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#1677ff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="spStrokeL" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#6366f1" />
            <stop offset="55%" stopColor="#1677ff" />
            <stop offset="100%" stopColor="#06b6d4" />
          </linearGradient>
        </defs>
        {[0.33, 0.66].map((r) => (
          <line key={r} x1="0" x2={w} y1={h * r} y2={h * r} stroke="rgba(100,116,139,0.12)" strokeDasharray="2 4" />
        ))}
        {area && <path d={area} fill="url(#spFillL)" />}
        {path && (
          <motion.path d={path} fill="none" stroke="url(#spStrokeL)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.45 }} />
        )}
        {coords.filter((c) => c.rtt === null).map((c) => (
          <circle key={`t-${c.seq}`} cx={c.x} cy={h - pad} r="2" fill="#f43f5e" opacity="0.9" />
        ))}
        {last && last.rtt !== null && (
          <g>
            <circle cx={last.x} cy={last.y} r="5" fill="#1677ff" opacity="0.16" />
            <circle cx={last.x} cy={last.y} r="2.2" fill="#1677ff" />
          </g>
        )}
      </svg>
      <span className="pointer-events-none absolute left-2 top-1 text-[10.5px] font-medium text-slate-400">
        {running ? '实时 RTT' : 'RTT 波形'}
      </span>
      <span className="pointer-events-none absolute right-2 top-1 font-mono text-[10.5px] text-slate-400">
        {pts.length ? `max ${max}ms` : ''}
      </span>
    </div>
  );
}

function StatTile({ label, value, unit, accent, icon, pulseKey }: {
  label: string; value: string | number; unit?: string; accent?: string; icon?: React.ReactNode; pulseKey?: any;
}) {
  return (
    <motion.div
      className="stat-tile"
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

/* numeric input */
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

/* compact HeroUI checkbox / radio wrappers */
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

export default function App() {
  const [config, setConfig] = useState<Config>(DEFAULT_CONFIG);
  const [stats, setStats] = useState<Stat>(EMPTY_STATS);
  const [lines, setLines] = useState<LineItem[]>([]);
  const [history, setHistory] = useState<HistoryPoint[]>([]);
  const [status, setStatus] = useState<'idle' | 'running' | 'stopped'>('idle');
  const [filter, setFilter] = useState<'all' | 'reply' | 'timeout' | 'error'>('all');
  const [modal, setModal] = useState<null | 'dataSize' | 'pingLog' | 'notice' | 'about'>(null);
  const [localIp, setLocalIp] = useState('127.0.0.1');
  const [version, setVersion] = useState('1.0.0');
  const [logPath, setLogPath] = useState('');
  const [ripple, setRipple] = useState<{ x: number; y: number; key: number } | null>(null);
  const lineId = useRef(0);
  const consoleRef = useRef<HTMLDivElement>(null);

  const patch = useCallback((p: Partial<Config>) => setConfig((c) => ({ ...c, ...p })), []);
  const patchNested = useCallback(<K extends 'stopOn' | 'stopAfterSeconds' | 'logSettings'>(key: K, p: Partial<Config[K]>) => {
    setConfig((c) => ({ ...c, [key]: { ...c[key], ...p } }));
  }, []);

  useEffect(() => {
    let cleanup = () => {};
    (async () => {
      try {
        const saved = await atkk.loadConfig();
        if (saved && Object.keys(saved).length) setConfig({
          ...DEFAULT_CONFIG, ...saved,
          stopOn: { ...DEFAULT_CONFIG.stopOn, ...(saved.stopOn || {}) },
          stopAfterSeconds: { ...DEFAULT_CONFIG.stopAfterSeconds, ...(saved.stopAfterSeconds || {}) },
          logSettings: { ...DEFAULT_CONFIG.logSettings, ...(saved.logSettings || {}) },
        });
        setLocalIp(await atkk.getLocalIp());
        setVersion(await atkk.getVersion());
      } catch {}
    })();
    cleanup = atkk.onEvent((ev) => {
      if (ev.type === 'line') {
        const id = ++lineId.current;
        setLines((prev) => [...prev.slice(-1500), { id, line: ev.line, level: ev.level, seq: ev.seq, rtt: ev.rtt, size: ev.size, tooLate: ev.tooLate }]);
        if (ev.seq !== undefined) {
          setHistory((prev) => [...prev.slice(-47), {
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
      } else if (ev.type === 'validation') {
        addToast({ title: '参数校验失败', description: ev.message, color: 'danger', timeout: 5000 });
      } else if (ev.type === 'error') {
        addToast({ title: 'ICMP 错误', description: ev.message, color: 'danger', timeout: 5000 });
      }
    });
    const offMax = atkk.onMaximizedChange(() => {});
    return () => { cleanup(); offMax(); };
  }, []);

  useEffect(() => {
    const el = consoleRef.current;
    if (!el) return;
    const id = requestAnimationFrame(() => {
      el.scrollTo({ top: el.scrollHeight, behavior: status === 'running' ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(id);
  }, [lines, status, filter]);

  useEffect(() => {
    const t = setTimeout(() => atkk.saveConfig(config).catch(() => {}), 350);
    return () => clearTimeout(t);
  }, [config]);

  const handleStart = async () => {
    setLines([]); setHistory([]); setStats(EMPTY_STATS); setFilter('all'); setLogPath('');
    try {
      const res = await atkk.start(config);
      if (res && !res.ok && res.error) {
        addToast({ title: '参数校验失败', description: res.error, color: 'danger', timeout: 5000 });
      }
    } catch (e: any) {
      addToast({ title: '启动失败', description: e.message, color: 'danger' });
    }
  };
  const handleStop = async () => { await atkk.stop(); };
  const handleReset = () => {
    setConfig({ ...DEFAULT_CONFIG });
    addToast({ title: '已恢复默认设置', color: 'success', timeout: 1800 });
  };
  const handleRipple = (e: React.MouseEvent<HTMLButtonElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    setRipple({ x: e.clientX - r.left, y: e.clientY - r.top, key: Date.now() });
    e.currentTarget.style.setProperty('--rx', `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty('--ry', `${e.clientY - r.top}px`);
  };
  const handleMouseMove = (e: React.MouseEvent) => {
    document.documentElement.style.setProperty('--mx', `${e.clientX}px`);
    document.documentElement.style.setProperty('--my', `${e.clientY}px`);
  };

  const visibleLines = useMemo(() => {
    if (filter === 'all') return lines;
    if (filter === 'reply') return lines.filter((l) => ['reply', 'latelate', 'header', 'summary'].includes(l.level));
    if (filter === 'timeout') return lines.filter((l) => l.level === 'timeout');
    return lines.filter((l) => l.level === 'error' || l.level === 'latelate');
  }, [lines, filter]);

  const exportText = () => lines.map((l) => l.line).join('\r\n');
  const copyOutput = async () => {
    try { await navigator.clipboard.writeText(exportText()); addToast({ title: '已复制输出', color: 'success', timeout: 1600 }); }
    catch { addToast({ title: '复制失败', color: 'danger', timeout: 1800 }); }
  };
  const saveOutput = () => {
    const blob = new Blob([exportText()], { type: 'text/plain;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `AtkkPing-${config.host || 'result'}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
    addToast({ title: '输出已另存', color: 'success', timeout: 1800 });
  };

  const packetDots = useMemo(() => {
    const recent = history.slice(-20);
    return Array.from({ length: 20 }, (_, i) => {
      const p = recent[i];
      if (!p) return 'idle';
      return p.rtt === null ? 'bad' : 'ok';
    });
  }, [history]);

  const lineColor = (level: string) => {
    switch (level) {
      case 'header': return 'text-sky-700';
      case 'summary': return 'text-amber-600 font-semibold';
      case 'timeout': return 'text-rose-600';
      case 'error': return 'text-red-600';
      case 'latelate': return 'text-amber-600';
      default: return 'text-emerald-700';
    }
  };

  const startDrag = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const el = e.target as HTMLElement;
    if (el.closest('button,[role="button"],a,input,select,textarea')) return;
    try { (window as any).chrome?.webview?.postMessage('atkk-drag'); } catch {}
  };

  return (
    <div className="app-shell" onMouseMove={handleMouseMove}>
      <div className="aurora-blob animate-blob-drift" style={{ width: 280, height: 280, left: -80, top: -120, background: 'radial-gradient(circle, #93c5fd, transparent 68%)' }} />
      <div className="aurora-blob animate-blob-drift" style={{ width: 300, height: 300, right: -90, top: -140, background: 'radial-gradient(circle, #ddd6fe, transparent 70%)', animationDelay: '-7s' }} />
      <div className="aurora-blob animate-blob-drift" style={{ width: 260, height: 260, left: '38%', bottom: -170, background: 'radial-gradient(circle, #a5f3fc, transparent 70%)', animationDelay: '-12s' }} />
      <div className="spotlight" />

      {/* ============ Title bar ============ */}
      <div className="titlebar" onMouseDown={startDrag}>
        <div className="flex items-center gap-2.5">
          <motion.div
            animate={{ rotate: status === 'running' ? 360 : 0 }}
            transition={{ repeat: status === 'running' ? Infinity : 0, duration: 7, ease: 'linear' }}
            className="relative flex h-8 w-8 items-center justify-center rounded-[10px] bg-gradient-to-br from-sky-500 via-blue-600 to-indigo-600 shadow-[0_4px_12px_-2px_rgba(22,119,255,0.55)]"
          >
            <Radar size={18} className="text-white" />
            {status === 'running' && <span className="absolute inset-0 rounded-[10px] animate-pulse-ring ring-2 ring-blue-400/60" />}
          </motion.div>
          <span className="text-[16px] font-extrabold tracking-wide text-slate-900">ATKKPING</span>
          <Chip size="sm" variant="flat" classNames={{ base: 'h-[20px] border border-blue-200 bg-blue-50 px-1.5', content: 'text-[10.5px] font-bold tracking-wide text-blue-600' }}>
            HeroUI
          </Chip>
        </div>

        <div className="flex items-center gap-1.5">
          <div className={`mr-1.5 flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[11.5px] font-medium transition-colors ${
            status === 'running' ? 'border-blue-200 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${status === 'running' ? 'bg-blue-500 animate-pulse' : status === 'stopped' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
            {status === 'running' ? `探测中 #${stats.sent}` : status === 'stopped' ? '已停止' : '就绪'}
          </div>
          <Dropdown placement="bottom-end">
            <DropdownTrigger>
              <button className="win-btn" title="选项"><SlidersHorizontal size={16} /></button>
            </DropdownTrigger>
            <DropdownMenu aria-label="选项" variant="flat" classNames={{ base: 'min-w-[170px] border border-slate-200 bg-white p-1 shadow-xl' }}>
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
          <button className="win-btn close" onClick={() => atkk.close()} title="退出"><X size={17} /></button>
        </div>
      </div>

      {/* ============ Content ============ */}
      <div className="flex-1 overflow-y-auto px-3.5 py-3">
        <div className="flex flex-col gap-2.5">

          {/* --- Target + Start --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={0} className="glass-card hero-card rounded-2xl px-3.5 py-3">
            <div className="flex items-center gap-2.5">
              <Input
                size="md" label="目标主机" labelPlacement="outside-left" placeholder="IP 地址或主机名，例如 127.0.0.1"
                value={config.host} onValueChange={(v) => patch({ host: v })}
                startContent={<RadioTower size={17} className="text-blue-500" />}
                classNames={{
                  base: 'flex-1 min-w-0',
                  mainWrapper: 'flex-1 min-w-0',
                  label: '!w-[70px] shrink-0 !ps-0 !pe-1 text-[13px] font-semibold text-slate-600',
                  inputWrapper: 'h-9 min-h-9 rounded-xl border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500 group-data-[focus=true]:bg-white group-data-[focus=true]:shadow-[0_0_0_3px_rgba(22,119,255,0.12)]',
                  input: 'font-mono !text-[13.5px] text-slate-800 placeholder:text-slate-400',
                }}
              />
              <motion.div whileHover={{ scale: 1.02 }} className={`action-stage h-9 w-[104px] shrink-0 ${status === 'running' ? 'stop-mode' : ''}`}>
                <button className={`action-btn text-[14px] ${status === 'running' ? 'stop-mode' : ''}`} onClick={(e) => { handleRipple(e); status === 'running' ? handleStop() : handleStart(); }}>
                  <AnimatePresence>
                    {ripple && (
                      <motion.span key={ripple.key} className="pointer-events-none absolute rounded-full bg-white/40"
                        style={{ left: ripple.x, top: ripple.y }}
                        initial={{ width: 0, height: 0, opacity: 0.7, x: 0, y: 0 }}
                        animate={{ width: 240, height: 240, opacity: 0, x: -120, y: -120 }}
                        exit={{ opacity: 0 }} transition={{ duration: 0.55, ease: 'easeOut' }} />
                    )}
                  </AnimatePresence>
                  <AnimatePresence mode="wait" initial={false}>
                    {status === 'running' ? (
                      <motion.span key="stop" className="flex items-center gap-1.5" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                        <Square size={13} className="fill-white" /> 停止
                      </motion.span>
                    ) : (
                      <motion.span key="start" className="flex items-center gap-1.5" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                        <Play size={14} className="fill-white" /> 开始
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              </motion.div>
            </div>
            <div className="mt-2 flex items-center gap-1.5 pl-[70px]">
              <span className="whitespace-nowrap text-[10.5px] text-slate-400">快速填入</span>
              {['127.0.0.1', 'localhost', '192.168.1.1'].map((p) => (
                <button key={p} onClick={() => patch({ host: p })}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-[2px] font-mono text-[11px] text-slate-500 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600">
                  {p}
                </button>
              ))}
              <span className="ml-auto whitespace-nowrap font-mono text-[10.5px] text-slate-400">本机 {localIp}</span>
            </div>
          </motion.div>

          {/* --- Parameters --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={1} className="glass-card rounded-2xl px-3.5 py-3">
            <div className="mb-2 section-caption"><SlidersHorizontal size={13} /> 探测参数</div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-[36px] text-[12.5px] text-slate-500">间隔</span>
                <TinyNum value={config.interval} onChange={(v) => patch({ interval: v })} min={1} max={60000} disabled={config.ignoreInterval} w="w-[72px]" suffix="ms" />
                <Chk checked={config.ignoreInterval} onChange={(v) => patch({ ignoreInterval: v })}>最快 Ping（忽略间隔）</Chk>
                <Chk className="ml-auto" checked={config.logEnabled} onChange={(v) => patch({ logEnabled: v })}>Ping 日志</Chk>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="w-[36px] text-[12.5px] text-slate-500">次数</span>
                <TinyNum value={config.count} onChange={(v) => patch({ count: v })} min={1} max={999999} disabled={config.forever} w="w-[72px]" />
                <Chk checked={config.forever} onChange={(v) => patch({ forever: v })}>永远 Ping</Chk>
                <Chk className="ml-auto" checked={config.df} onChange={(v) => patch({ df: v })}>不分割数据包 (DF)</Chk>
              </div>
              <div className="flex items-center gap-2">
                <span className="w-[36px] text-[12.5px] text-slate-500">TTL</span>
                <TinyNum value={config.ttl} onChange={(v) => patch({ ttl: v })} min={1} max={255} w="w-[64px]" />
                <span className="ml-1.5 text-[12.5px] text-slate-500">数据量</span>
                <TinyNum value={config.dataSize} onChange={(v) => patch({ dataSize: v })} min={0} max={1472} w="w-[68px]" />
                <span className="text-[11px] text-slate-400">B</span>
                <Button size="md" variant="flat" className="glow-btn ml-auto h-8 min-w-0 rounded-lg border border-blue-200 bg-blue-50 px-3 text-[12px] font-medium text-blue-600"
                  onPress={() => { patch({ dataSize: 1472 }); addToast({ title: '已设置最大 MTU', description: '数据量 1472 字节（以太网）', color: 'success', timeout: 1500 }); }}>
                  <Gauge size={13} /> 最大 MTU
                </Button>
                <Button size="md" variant="flat" className="glow-btn h-8 min-w-0 rounded-lg border border-indigo-200 bg-indigo-50 px-3 text-[12px] font-medium text-indigo-600" onPress={() => setModal('dataSize')}>
                  <Database size={13} /> 数据量选项
                </Button>
              </div>
            </div>
          </motion.div>

          {/* --- Auto stop --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={2} className="glass-card rounded-2xl px-3.5 py-3">
            <div className="mb-2 section-caption"><Timer size={13} /> 停止条件</div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Chk checked={config.stopOn.enabled} onChange={(v) => patchNested('stopOn', { enabled: v })}>当</Chk>
                <TinyNum value={config.stopOn.count} onChange={(v) => patchNested('stopOn', { count: v })} min={1} max={999999} disabled={!config.stopOn.enabled} w="w-[58px]" />
                <span className="text-[12.5px] text-slate-500">次</span>
                <RadioGroup orientation="horizontal" value={config.stopOn.mode} isDisabled={!config.stopOn.enabled}
                  onValueChange={(v) => patchNested('stopOn', { mode: v as any })}
                  classNames={{ base: '!flex-row !flex-nowrap items-center gap-3', wrapper: '!m-0 !flex-row !flex-nowrap !gap-3' }}>
                  <Rad value="total">总计超时</Rad>
                  <Rad value="consecutive">连续超时</Rad>
                </RadioGroup>
                <Chk className="ml-auto" checked={config.stopAfterSeconds.enabled} onChange={(v) => patchNested('stopAfterSeconds', { enabled: v })}>在</Chk>
                <TinyNum value={config.stopAfterSeconds.seconds} onChange={(v) => patchNested('stopAfterSeconds', { seconds: v })} min={1} max={999999} disabled={!config.stopAfterSeconds.enabled} w="w-[58px]" />
                <span className="text-[12.5px] text-slate-500">秒后停止</span>
              </div>
              <div className="flex items-center">
                <Chk checked={config.stopOnError} onChange={(v) => patch({ stopOnError: v })}>出现除超时外的错误时停止</Chk>
                <span className="ml-auto flex items-center gap-1 text-[11px] text-slate-400"><Info size={12} /> 任一条件满足即停止</span>
              </div>
            </div>
          </motion.div>

          {/* --- Statistics --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={3} className="glass-card rounded-2xl px-3.5 py-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="section-caption"><Activity size={13} /> Ping 统计信息</div>
              <div className="flex items-center gap-1.5">
                <Chip size="sm" variant="flat" color={stats.loss > 0 ? 'danger' : 'success'} classNames={{ base: 'h-[22px] px-2', content: 'font-mono text-[11.5px] font-semibold' }}>
                  丢包 {stats.loss.toFixed(2)}%
                </Chip>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <StatTile label="发送包" value={stats.sent} accent="text-blue-600" icon={<Send size={13} />} pulseKey={stats.sent} />
              <StatTile label="超时" value={stats.timeouts} accent={stats.timeouts ? 'text-rose-600' : 'text-slate-800'} icon={<WifiOff size={13} />} pulseKey={stats.timeouts} />
              <StatTile label="包丢失" value={stats.loss.toFixed(2)} unit="%" accent={stats.loss ? 'text-rose-600' : 'text-emerald-600'} icon={<AlertTriangle size={13} />} pulseKey={stats.loss} />
              <StatTile label="Ping 最小值" value={stats.min ?? '--'} unit={stats.min !== null ? 'ms' : ''} accent="text-emerald-600" icon={<ArrowUpRight size={13} />} pulseKey={stats.min} />
              <StatTile label="Ping 最大值" value={stats.max ?? '--'} unit={stats.max !== null ? 'ms' : ''} accent="text-amber-600" icon={<Activity size={13} />} pulseKey={stats.max} />
              <StatTile label="Ping 平均值" value={stats.avg !== null ? stats.avg.toFixed(2) : '--'} unit={stats.avg !== null ? 'ms' : ''} accent="text-indigo-600" icon={<Gauge size={13} />} pulseKey={stats.avg} />
            </div>

            <div className="mt-2"><Sparkline data={history} running={status === 'running'} /></div>

            <div className="mt-2 flex items-center gap-2">
              <div className="flex flex-1 items-center gap-[4px]">
                {packetDots.map((state, i) => (
                  <motion.span key={i} className={`packet-dot ${state === 'ok' ? 'ok' : state === 'bad' ? 'bad' : ''}`}
                    animate={status === 'running' && i === (stats.sent % 20) ? { scale: [1, 1.55, 1] } : {}}
                    transition={{ duration: 0.5, repeat: status === 'running' ? Infinity : 0 }} />
                ))}
              </div>
              <span className="font-mono text-[10.5px] text-slate-400">{stats.received} 接收 / {stats.sent} 发送</span>
            </div>

            <div className="mt-2 grid grid-cols-3 gap-2 border-t border-slate-100 pt-1.5 text-[11px] text-slate-500">
              {[
                ['开始', stats.start], ['经过', stats.elapsed], ['停止', stats.stop],
              ].map(([k, v]) => (
                <div key={k as string} className="flex items-center gap-1 truncate">
                  <span className="shrink-0 text-slate-400">{k}</span>
                  <span className="truncate font-mono text-[11px] text-slate-600" title={v as string}>{v}</span>
                </div>
              ))}
            </div>
          </motion.div>

          {/* --- Console --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={4} className="console-panel flex h-[190px] shrink-0 flex-col rounded-2xl">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-white/70 px-3 py-1.5">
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
              </div>
              <div className="flex items-center gap-0.5">
                <Tooltip content="复制" placement="top"><Button isIconOnly size="sm" variant="light" className="h-7 w-7 min-w-7 text-slate-400 hover:text-blue-600" onPress={copyOutput}><Copy size={14} /></Button></Tooltip>
                <Tooltip content="另存为" placement="top"><Button isIconOnly size="sm" variant="light" className="h-7 w-7 min-w-7 text-slate-400 hover:text-blue-600" onPress={saveOutput}><Download size={14} /></Button></Tooltip>
                <Tooltip content="清空" placement="top"><Button isIconOnly size="sm" variant="light" className="h-7 w-7 min-w-7 text-slate-400 hover:text-rose-500" onPress={() => { setLines([]); setHistory([]); }}><Trash2 size={14} /></Button></Tooltip>
              </div>
            </div>
            <div ref={consoleRef} className="console-scroll min-h-0 flex-1">
              <div className="px-3 pb-3 pt-2 font-mono text-[12px] leading-[1.7]">
                <AnimatePresence initial={false}>
                  {visibleLines.length === 0 ? (
                    <motion.div key="empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}
                      className="flex h-[124px] flex-col items-center justify-center gap-1.5 text-slate-400">
                      <Radar size={20} className="opacity-50" />
                      <span className="text-[11.5px]">输入目标主机并点击「开始」启动 ICMP 丢包探测</span>
                    </motion.div>
                  ) : visibleLines.map((l) => (
                    <motion.div key={l.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.14 }}
                      className={`flex items-start gap-1.5 ${lineColor(l.level)}`}>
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
            {logPath && (
              <div className="flex items-center justify-between border-t border-slate-100 bg-blue-50/50 px-3 py-1 font-mono text-[10px] text-blue-600/80">
                <span className="truncate">日志：{logPath}</span>
                <button className="ml-2 shrink-0 underline hover:text-blue-700" onClick={() => atkk.openLogFolder()}>打开目录</button>
              </div>
            )}
          </motion.div>
        </div>
      </div>

      {/* ============ Data Size Modal ============ */}
      <Modal isOpen={modal === 'dataSize'} onOpenChange={(o) => !o && setModal(null)} size="sm" placement="center" backdrop="blur"
        classNames={{ base: 'max-w-[420px]', backdrop: 'bg-slate-900/25 backdrop-blur-[2px]' }}>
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

      {/* ============ Ping Log Modal ============ */}
      <Modal isOpen={modal === 'pingLog'} onOpenChange={(o) => !o && setModal(null)} size="sm" placement="center" backdrop="blur"
        classNames={{ base: 'max-w-[420px]', backdrop: 'bg-slate-900/25 backdrop-blur-[2px]' }}>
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
      <Modal isOpen={modal === 'notice'} onOpenChange={(o) => !o && setModal(null)} size="sm" placement="center" backdrop="blur"
        classNames={{ base: 'max-w-[420px]', backdrop: 'bg-slate-900/25 backdrop-blur-[2px]' }}>
        <ModalContent className="rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <ModalHeader className="flex items-center gap-2 pb-1.5 text-[15px] font-bold text-slate-900"><Info size={16} className="text-amber-500" /> 注意消息</ModalHeader>
          <ModalBody className="gap-2 py-1.5 text-[13px] leading-relaxed text-slate-600">
            <p>选中「最快 Ping（忽略间隔）」时，间隔时间仅作为超时使用，不再作为发送间隔，此时 Ping 速度最快。</p>
            <p>数据量超过 MTU 时数据包会被分段，以太网最大数据量为 1472 字节。</p>
          </ModalBody>
          <ModalFooter className="pt-1"><Button size="sm" color="primary" className="h-8 px-5 text-[13px]" onPress={() => setModal(null)}>知道了</Button></ModalFooter>
        </ModalContent>
      </Modal>

      {/* ============ About ============ */}
      <Modal isOpen={modal === 'about'} onOpenChange={(o) => !o && setModal(null)} size="sm" placement="center" backdrop="blur"
        classNames={{ base: 'max-w-[420px]', backdrop: 'bg-slate-900/25 backdrop-blur-[2px]' }}>
        <ModalContent className="rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <ModalHeader className="flex items-center gap-2 pb-1.5 text-[15px] font-bold text-slate-900"><Sparkles size={16} className="text-blue-500" /> 关于 ATKKPING</ModalHeader>
          <ModalBody className="gap-2 py-1.5 text-[13px] leading-relaxed text-slate-600">
            <div className="flex items-center gap-2.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600 shadow-btn"><Radar size={22} className="text-white" /></div>
              <div>
                <div className="text-[16px] font-extrabold text-slate-900">ATKKPING <span className="text-blue-600">HeroUI</span></div>
                <div className="font-mono text-[11px] text-slate-400">v{version} · Ping Tool for Network Devices</div>
              </div>
            </div>
            <Divider className="bg-slate-100" />
            <p>Copyright (C) 2000 by Tomoyoshi Tsuchiya<br />Allied Telesis, K.K. Systems Engineerings</p>
            <p>汉化：偃月青龙　Windows2000b@163.com</p>
          </ModalBody>
          <ModalFooter className="pt-1"><Button size="sm" color="primary" className="h-8 px-5 text-[13px]" onPress={() => setModal(null)}>确定</Button></ModalFooter>
        </ModalContent>
      </Modal>
    </div>
  );
}
