import React, { useMemo, useRef, useState } from 'react';

export type TimelinePoint = { i: number; rtt: number | null };

/**
 * RTT 时间轴（v2）：延迟折线 + 超时竖线 + 均值线 + P95 虚线 + 50/150ms 分级阈值线。
 * 交互：悬停十字线 + tooltip（序号 / RTT / 分级），不做缩放动画；每一帧直接由
 * props 决定。颜色走 CSS 变量（--atkk-chart-line / --atkk-ok / --atkk-warn /
 * --atkk-bad），琥珀 / 青瓷两版自动换色；变量缺失时回退到旧版蓝色。
 * 性能：纯 SVG + memo 化计算，默认最多 240 点；悬停只改本地 state，不触发
 * 上层重渲染（父组件的 history 仍按帧合并）。
 */
export function Timeline({
  points, height = 84, maxPoints = 240, strokeWidth = 1.6, showLoss = true, opaque = false, unit = 'ms',
}: {
  points: TimelinePoint[]; height?: number; maxPoints?: number; strokeWidth?: number;
  showLoss?: boolean; opaque?: boolean; unit?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const data = useMemo(() => points.slice(-maxPoints), [points, maxPoints]);
  const w = 100;
  if (!data.length) return null;

  const rtts = data.map((d) => d.rtt).filter((v): v is number => typeof v === 'number' && v >= 0);
  const max = Math.max(10, ...rtts) * 1.12;
  const avg = rtts.length ? rtts.reduce((s, v) => s + v, 0) / rtts.length : null;
  const sorted = [...rtts].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null;
  const step = data.length > 1 ? w / (data.length - 1) : w;
  const yOf = (v: number) => height - 4 - (Math.min(v, max) / max) * (height - 10);
  const tierOf = (v: number | null | undefined) =>
    v === null || v === undefined ? 'bad' : v < 50 ? 'ok' : v <= 150 ? 'warn' : 'bad';

  let path = '';
  let pen = false;
  data.forEach((d, idx) => {
    const x = idx * step;
    if (d.rtt === null || d.rtt === undefined) { pen = false; return; }
    path += `${pen ? ' L' : ' M'}${x.toFixed(2)} ${yOf(d.rtt).toFixed(2)}`;
    pen = true;
  });

  const onMove = (e: React.MouseEvent) => {
    const el = wrapRef.current;
    if (!el || data.length < 2) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHover(Math.round(ratio * (data.length - 1)));
  };

  const hoverPoint = hover !== null ? data[hover] : null;
  const hoverTier = hoverPoint ? tierOf(hoverPoint.rtt) : null;

  return (
    <div ref={wrapRef} className="relative h-full w-full"
      onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
      <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="h-full w-full"
        style={opaque ? undefined : { background: 'linear-gradient(180deg, rgba(240,249,255,0.75), rgba(255,255,255,0))' }}>
        {[0.33, 0.66].map((g) => (
          <line key={g} x1={0} x2={w} y1={height * g} y2={height * g} stroke="rgba(100,116,139,0.14)" strokeDasharray="1.5 3" vectorEffect="non-scaling-stroke" />
        ))}
        {/* 分级阈值线：50ms（正常/偏高分界）、150ms（偏高/异常分界） */}
        {[50, 150].map((t) => (
          <line key={t} x1={0} x2={w} y1={yOf(t)} y2={yOf(t)}
            stroke="var(--atkk-warn, #d97706)" strokeWidth={0.7} strokeDasharray="2 3" opacity={0.45} vectorEffect="non-scaling-stroke" />
        ))}
        {showLoss && data.map((d, idx) => (d.rtt === null || d.rtt === undefined)
          ? <line key={`l${idx}`} x1={idx * step} x2={idx * step} y1={2} y2={height - 2} stroke="var(--atkk-bad, #f43f5e)" strokeWidth={0.8} opacity={0.55} vectorEffect="non-scaling-stroke" />
          : null)}
        {avg !== null && (
          <line x1={0} x2={w} y1={yOf(avg)} y2={yOf(avg)} stroke="#8b5cf6" strokeWidth={0.8} strokeDasharray="3 3" opacity={0.65} vectorEffect="non-scaling-stroke" />
        )}
        {p95 !== null && (
          <line x1={0} x2={w} y1={yOf(p95)} y2={yOf(p95)} stroke="var(--atkk-warn, #d97706)" strokeWidth={0.8} strokeDasharray="5 3" opacity={0.7} vectorEffect="non-scaling-stroke" />
        )}
        {path && <path d={path.trim()} fill="none" stroke="var(--atkk-chart-line, #2563eb)" strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
        {hover !== null && (
          <g>
            <line x1={hover * step} x2={hover * step} y1={2} y2={height - 2} stroke="rgba(100,116,139,0.5)" strokeWidth={0.7} vectorEffect="non-scaling-stroke" />
            {hoverPoint && hoverPoint.rtt !== null && hoverPoint.rtt !== undefined && (
              <circle cx={hover * step} cy={yOf(hoverPoint.rtt)} r={1.6} fill="var(--atkk-chart-line, #2563eb)" stroke="#fff" strokeWidth={0.6} />
            )}
          </g>
        )}
      </svg>
      {hoverPoint && (
        <div className="pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-md border border-slate-200 bg-white/95 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 shadow-sm"
          style={{ left: `${Math.min(78, Math.max(0, (hover! / Math.max(1, data.length - 1)) * 100))}%` }}>
          #{hoverPoint.i} · {hoverPoint.rtt === null || hoverPoint.rtt === undefined ? `超时` : `${hoverPoint.rtt}${unit} · ${hoverTier === 'ok' ? '正常' : hoverTier === 'warn' ? '偏高' : '异常'}`}
        </div>
      )}
    </div>
  );
}
