import React from 'react';
import { ms2 } from '../types';

/* v2 status strip: dark credential-style bar — target / status / average /
   loss / elapsed, theme slogan, alert flash border, side-pane toggle.
   Moved verbatim out of src/App.tsx (Phase 2 split). */

export function StatusStrip({ status, host, avg, loss, elapsed, slogan,
  alertFlash, sideCollapsed, onToggleSide }: {
  status: 'idle' | 'running' | 'stopped';
  host: string;
  avg: number | null;
  loss: number;
  elapsed: string;
  slogan: string;
  alertFlash: number;
  sideCollapsed: boolean;
  onToggleSide: () => void;
}) {
  return (
    <>
      {/* ============ v2 状态条：凭证式深色条，目标 / 状态 / 平均 / 丢包 / 经过 ============ */}
      <div className="flex shrink-0 items-center gap-3 px-3 py-1.5 text-[11.5px]"
        style={{
          background: 'linear-gradient(90deg, var(--atkk-dark2, #1e293b), var(--atkk-dark, #0f172a))',
          color: 'var(--atkk-on-dark, #e2e8f0)',
          borderBottom: alertFlash && Date.now() - alertFlash < 10000 ? '2px solid var(--atkk-bad, #e11d48)' : undefined,
        }}>
        <span className={`h-2 w-2 shrink-0 rounded-full ${status === 'running' ? 'live-dot bg-emerald-400' : status === 'stopped' ? 'bg-amber-400' : 'bg-slate-400'}`} />
        <span className="font-serif text-[13px] font-bold tracking-wide" style={{ fontFamily: '"Noto Serif SC", "Songti SC", "SimSun", serif' }}>
          {slogan}
        </span>
        <span className="hidden min-[720px]:inline font-mono opacity-80">目标 {host || '—'}</span>
        <span className="font-mono opacity-80">{status === 'running' ? '探测中' : status === 'stopped' ? '已停止' : '就绪'}</span>
        <span className="font-mono">平均 {ms2(avg)}ms</span>
        <span className={`font-mono font-semibold ${loss > 0 ? 'text-rose-300' : ''}`}>丢包 {loss.toFixed(2)}%</span>
        <span className="ml-auto flex items-center gap-2">
          <span className="hidden min-[720px]:inline font-mono opacity-70">经过 {elapsed}</span>
          <button type="button" onClick={onToggleSide}
            className="rounded-md px-2 py-0.5 text-[11px] font-semibold opacity-80 hover:opacity-100"
            style={{ border: '1px solid var(--atkk-on-dark-muted, #94a3b8)' }}>
            {sideCollapsed ? '展开参数 ▶' : '◀ 收起参数'}
          </button>
        </span>
      </div>
    </>
  );
}
