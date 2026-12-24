import React from 'react';

export type TimelinePoint = { i: number; rtt: number | null };

/**
 * 静态 SVG 时间轴：延迟折线 + 超时竖线 + 均值参考线。
 * 产品要求「所有界面取消动画」，这里不使用任何过渡 / pathLength 动画，
 * 每一帧直接由 props 决定，重绘即最新状态。
 */
export function Timeline({
  points, height = 84, maxPoints = 240, strokeWidth = 1.6, showLoss = true, opaque = false, unit = 'ms',
}: {
  points: TimelinePoint[]; height?: number; maxPoints?: number; strokeWidth?: number;
  showLoss?: boolean; opaque?: boolean; unit?: string;
}) {
  const data = points.slice(-maxPoints);
  const w = 100;
  if (!data.length) return null;

  const rtts = data.map((d) => d.rtt).filter((v): v is number => typeof v === 'number' && v >= 0);
  const max = Math.max(10, ...rtts) * 1.12;
  const avg = rtts.length ? rtts.reduce((s, v) => s + v, 0) / rtts.length : null;
  const step = data.length > 1 ? w / (data.length - 1) : w;
  const yOf = (v: number) => height - 4 - (Math.min(v, max) / max) * (height - 10);

  let path = '';
  let pen = false;
  data.forEach((d, idx) => {
    const x = idx * step;
    if (d.rtt === null || d.rtt === undefined) { pen = false; return; }
    path += `${pen ? ' L' : ' M'}${x.toFixed(2)} ${yOf(d.rtt).toFixed(2)}`;
    pen = true;
  });

  return (
    <svg viewBox={`0 0 ${w} ${height}`} preserveAspectRatio="none" className="h-full w-full"
      style={opaque ? undefined : { background: 'linear-gradient(180deg, rgba(240,249,255,0.75), rgba(255,255,255,0))' }}>
      {[0.33, 0.66].map((g) => (
        <line key={g} x1={0} x2={w} y1={height * g} y2={height * g} stroke="rgba(100,116,139,0.14)" strokeDasharray="1.5 3" vectorEffect="non-scaling-stroke" />
      ))}
      {showLoss && data.map((d, idx) => (d.rtt === null || d.rtt === undefined)
        ? <line key={`l${idx}`} x1={idx * step} x2={idx * step} y1={2} y2={height - 2} stroke="#f43f5e" strokeWidth={0.8} opacity={0.55} vectorEffect="non-scaling-stroke" />
        : null)}
      {avg !== null && (
        <line x1={0} x2={w} y1={yOf(avg)} y2={yOf(avg)} stroke="#8b5cf6" strokeWidth={0.8} strokeDasharray="3 3" opacity={0.65} vectorEffect="non-scaling-stroke" />
      )}
      {path && <path d={path.trim()} fill="none" stroke="#2563eb" strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
