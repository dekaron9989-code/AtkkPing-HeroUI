import React, { useMemo } from 'react';
import { motion } from '../motion';
import { Chip } from '@heroui/react';
import {
  Activity, AlertTriangle, ArrowUpRight, Gauge, Send, WifiOff,
} from 'lucide-react';
import { Timeline } from '../Timeline';
import { latencyTier, TIER_TEXT_CLASS } from '../theme';
import { EMPTY_STATS, ms0, ms2, type HistoryPoint, type Stat } from '../types';
import { fadeUp } from './ui';

/* Ping statistics card + sparkline + error-category pills + packet dots.
   Moved verbatim out of src/App.tsx (Phase 2 split); the catPills /
   packetDots derivations moved here with the JSX that consumes them. */

export function Sparkline({ data, running }: { data: HistoryPoint[]; running: boolean }) {
  const pts = data.slice(-160);
  const rtts = pts.map((p) => p.rtt).filter((v): v is number => typeof v === 'number');
  const max = rtts.length ? Math.max(...rtts) : 0;
  const loss = pts.filter((p) => p.rtt === null).length;
  return (
    <div className="relative w-full overflow-hidden rounded-lg border border-slate-200/80" style={{ height: 110 }}>
      <Timeline points={pts.map((p) => ({ i: p.seq, rtt: p.rtt, t: p.t }))} height={84} maxPoints={160} />
      <span className="pointer-events-none absolute left-2 top-7 text-[10.5px] font-medium text-slate-400">
        {running ? '实时 RTT 时间轴' : 'RTT 时间轴'}
      </span>
      <span className="pointer-events-none absolute right-2 top-7 font-mono text-[10.5px] text-slate-400">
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

export function StatTile({ label, value, unit, accent, icon, pulseKey, hint, className }: {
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

export function StatsPanel({ stats, history, status }: {
  stats: Stat; history: HistoryPoint[]; status: 'idle' | 'running' | 'stopped';
}) {
  const packetDots = useMemo(() => {
    const recent = history.slice(-20);
    return Array.from({ length: 20 }, (_, i) => {
      const p = recent[i];
      if (!p) return 'idle';
      return p.rtt === null ? 'bad' : 'ok';
    });
  }, [history]);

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
    <>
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
    </>
  );
}
