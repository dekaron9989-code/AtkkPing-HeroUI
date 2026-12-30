import React, { useEffect, useMemo, useRef, useState } from 'react';

export type TimelinePoint = { i: number; rtt: number | null; t?: number };

type WindowKey = '60s' | '5m' | '1h' | 'all';
const WINDOWS: { key: WindowKey; label: string; seconds: number | null }[] = [
  { key: '60s', label: '60秒', seconds: 60 },
  { key: '5m', label: '5分钟', seconds: 300 },
  { key: '1h', label: '1小时', seconds: 3600 },
  { key: 'all', label: '全部', seconds: null },
];

/**
 * RTT 时间轴（v3）：Phase 1 的延迟折线 + 超时竖线 + 均值线 + P95 虚线 +
 * 50/150ms 分级阈值线 + 悬停十字线全部保留；新增时间窗口（60秒 / 5分钟 /
 * 1小时 / 全部）与滚轮缩放 + 拖拽平移 + 重置。
 *
 * 时间：TimelinePoint.t 为毫秒时间戳（调用方在收到回包时记 Date.now()）。
 * 没有 t 时退化为序号顺序，并按 1 点 ≈ 1 秒估算窗口（老数据 / 旧调用方兼容）。
 * 统计（最大值 / 均值 / P95）按当前可见窗口计算，而不是全量历史。
 *
 * 性能：与 Phase 1 相同，纯 SVG + memo 化计算，默认最多 240 点；窗口过滤与
 * 缩放只改本地 state，不触发上层重渲染。注意：240 点上限意味着 1 小时窗口
 * 实际只覆盖缓冲区内的最近 240 点（1 秒间隔 ≈ 4 分钟）；要真覆盖 1 小时，
 * 调用方需把 history 换成降采样环形缓冲（见 App.tsx 的 TODO）。
 *
 * 颜色走 CSS 变量（--atkk-chart-line / --atkk-ok / --atkk-warn /
 * --atkk-bad / --atkk-line / --atkk-muted），琥珀 / 青瓷两版自动换色。
 * 无动画：缩放 / 平移直接改 viewBox 坐标，不挂 transition；遵循
 * prefers-reduced-motion（本组件本来就没有动效）。
 */
/* ==========================================================================
   buildTimelineSvg：Timeline 折线的静态字符串版（P1-e，HTML 报告导出用）。
   - 与上方交互版同一套数学：max/均值/P95/50/150ms 阈值线/超时竖线。
   - 颜色全部用固定十六进制（独立 HTML 文件里没有 --atkk-* 变量），lineColor
     可由调用方按当前主题传入；不依赖 DOM、不挂事件，纯函数。
   ========================================================================== */
export function buildTimelineSvg(
  points: TimelinePoint[],
  opts?: { width?: number; height?: number; maxPoints?: number; lineColor?: string },
): string {
  const width = opts?.width ?? 760;
  const height = opts?.height ?? 180;
  const data = points.slice(-(opts?.maxPoints ?? 240));
  if (!data.length) return '';
  const line = opts?.lineColor ?? '#2563eb';
  const rtts = data.map((d) => d.rtt).filter((v): v is number => typeof v === 'number' && v >= 0);
  const max = Math.max(10, ...rtts) * 1.12;
  const avg = rtts.length ? rtts.reduce((s, v) => s + v, 0) / rtts.length : null;
  const sorted = [...rtts].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null;
  const step = data.length > 1 ? width / (data.length - 1) : width;
  const yOf = (v: number) => height - 8 - (Math.min(v, max) / max) * (height - 16);
  let path = '';
  let pen = false;
  data.forEach((d, idx) => {
    const x = idx * step;
    if (d.rtt === null || d.rtt === undefined) { pen = false; return; }
    path += `${pen ? ' L' : ' M'}${x.toFixed(2)} ${yOf(d.rtt).toFixed(2)}`;
    pen = true;
  });
  const lossBars = data.map((d, idx) => (d.rtt === null || d.rtt === undefined)
    ? `<line x1="${(idx * step).toFixed(2)}" x2="${(idx * step).toFixed(2)}" y1="4" y2="${height - 4}" stroke="#e11d48" stroke-width="1" opacity="0.55" />`
    : '').join('');
  const legend = `<g font-family="ui-monospace,Consolas,monospace" font-size="11" fill="#64748b">`
    + `<line x1="0" y1="14" x2="16" y2="14" stroke="${line}" stroke-width="2" /><text x="20" y="18">延迟</text>`
    + `<line x1="70" y1="14" x2="86" y2="14" stroke="#8b5cf6" stroke-width="1.5" stroke-dasharray="3 3" /><text x="90" y="18">均值${avg !== null ? ` ${avg.toFixed(1)}ms` : ''}</text>`
    + `<line x1="190" y1="14" x2="206" y2="14" stroke="#d97706" stroke-width="1.5" stroke-dasharray="5 3" /><text x="210" y="18">P95${p95 !== null ? ` ${p95.toFixed(1)}ms` : ''}</text>`
    + `<line x1="300" y1="14" x2="302" y2="14" stroke="#e11d48" stroke-width="2" /><text x="306" y="18">超时</text></g>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="RTT 趋势图">`
    + `<rect x="0" y="0" width="${width}" height="${height}" fill="#f8fbff" rx="8" />`
    + [0.33, 0.66].map((g) => `<line x1="0" x2="${width}" y1="${(height * g).toFixed(1)}" y2="${(height * g).toFixed(1)}" stroke="rgba(100,116,139,0.14)" stroke-dasharray="1.5 3" />`).join('')
    + [50, 150].map((t) => `<line x1="0" x2="${width}" y1="${yOf(t).toFixed(1)}" y2="${yOf(t).toFixed(1)}" stroke="#d97706" stroke-width="1" stroke-dasharray="2 3" opacity="0.45" />`).join('')
    + lossBars
    + (avg !== null ? `<line x1="0" x2="${width}" y1="${yOf(avg).toFixed(1)}" y2="${yOf(avg).toFixed(1)}" stroke="#8b5cf6" stroke-width="1.2" stroke-dasharray="3 3" opacity="0.65" />` : '')
    + (p95 !== null ? `<line x1="0" x2="${width}" y1="${yOf(p95).toFixed(1)}" y2="${yOf(p95).toFixed(1)}" stroke="#d97706" stroke-width="1.2" stroke-dasharray="5 3" opacity="0.7" />` : '')
    + (path ? `<path d="${path.trim()}" fill="none" stroke="${line}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" />` : '')
    + legend
    + `</svg>`;
}

export function Timeline({
  points, height = 84, maxPoints = 240, strokeWidth = 1.6, showLoss = true, opaque = false, unit = 'ms',
  controls = true, defaultWindow = 'all',
}: {
  points: TimelinePoint[]; height?: number; maxPoints?: number; strokeWidth?: number;
  showLoss?: boolean; opaque?: boolean; unit?: string;
  controls?: boolean; defaultWindow?: WindowKey;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<number | null>(null);
  const [win, setWin] = useState<WindowKey>(defaultWindow);
  /* view 为 null = 跟随当前窗口；一旦滚轮缩放 / 拖拽平移就定住，直到重置或切窗口 */
  const [view, setView] = useState<{ lo: number; hi: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef<{ x0: number; lo: number; hi: number; width: number } | null>(null);

  const data = useMemo(() => points.slice(-maxPoints), [points, maxPoints]);
  const n = data.length;
  const w = 100;

  /* ---- 窗口：按时间戳过滤；无时间戳时按序号退化（1 点 ≈ 1 秒） ---- */
  const hasTime = useMemo(() => data.some((d) => typeof d.t === 'number'), [data]);
  const winRange = useMemo(() => {
    if (n === 0) return { lo: 0, hi: -1 };
    const spec = WINDOWS.find((x) => x.key === win) || WINDOWS[WINDOWS.length - 1];
    if (spec.seconds === null) return { lo: 0, hi: n - 1 };
    if (hasTime) {
      const end = data[n - 1].t as number;
      const start = end - spec.seconds * 1000;
      let lo = 0;
      while (lo < n && (data[lo].t as number) < start) lo++;
      return { lo: Math.min(lo, n - 1), hi: n - 1 };
    }
    return { lo: Math.max(0, n - 1 - spec.seconds), hi: n - 1 };
  }, [data, n, win, hasTime]);

  /* ---- 可见区间：view 被夹到窗口内，最少保留 5 个点 ---- */
  const MIN_SPAN = 5;
  const range = useMemo(() => {
    if (n === 0) return { lo: 0, hi: -1 };
    if (!view) return winRange;
    let lo = Math.max(winRange.lo, Math.min(view.lo, winRange.hi));
    let hi = Math.max(winRange.lo, Math.min(view.hi, winRange.hi));
    if (hi - lo < MIN_SPAN - 1) {
      const mid = Math.round((lo + hi) / 2);
      lo = Math.max(winRange.lo, mid - Math.floor((MIN_SPAN - 1) / 2));
      hi = Math.min(winRange.hi, lo + MIN_SPAN - 1);
      lo = Math.max(winRange.lo, hi - (MIN_SPAN - 1));
    }
    return { lo, hi };
  }, [view, winRange, n]);
  const { lo, hi } = range;
  const span = Math.max(1, hi - lo);
  /* 供滚轮监听（原生非被动监听，需读最新值又不想反复重绑） */
  const rangeRef = useRef(range);
  rangeRef.current = range;
  const winRangeRef = useRef(winRange);
  winRangeRef.current = winRange;

  const vis = useMemo(() => (n === 0 || hi < lo ? [] : data.slice(lo, hi + 1)), [data, lo, hi, n]);

  const rtts = vis.map((d) => d.rtt).filter((v): v is number => typeof v === 'number' && v >= 0);
  const max = Math.max(10, ...rtts) * 1.12;
  const avg = rtts.length ? rtts.reduce((s, v) => s + v, 0) / rtts.length : null;
  const sorted = [...rtts].sort((a, b) => a - b);
  const p95 = sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] : null;
  const xOf = (idx: number) => ((idx - lo) / span) * w;
  const yOf = (v: number) => height - 4 - (Math.min(v, max) / max) * (height - 10);
  const tierOf = (v: number | null | undefined) =>
    v === null || v === undefined ? 'bad' : v < 50 ? 'ok' : v <= 150 ? 'warn' : 'bad';

  let path = '';
  let pen = false;
  vis.forEach((d, k) => {
    const idx = lo + k;
    if (d.rtt === null || d.rtt === undefined) { pen = false; return; }
    path += `${pen ? ' L' : ' M'}${xOf(idx).toFixed(2)} ${yOf(d.rtt).toFixed(2)}`;
    pen = true;
  });

  const idxAtRatio = (ratio: number) =>
    Math.max(lo, Math.min(hi, lo + Math.round(ratio * span)));

  const onMove = (e: React.MouseEvent) => {
    const el = wrapRef.current;
    if (!el || span < 1) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    setHover(idxAtRatio(ratio));
  };

  /* ---- 滚轮缩放：以光标为中心；原生监听 + preventDefault，避免页面滚动 ---- */
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = rangeRef.current;
      const wr = winRangeRef.current;
      const curSpan = Math.max(1, r.hi - r.lo);
      if (curSpan < 1) return;
      const rect = el.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const center = r.lo + ratio * curSpan;
      const factor = e.deltaY < 0 ? 0.8 : 1.25;
      const nextSpan = Math.max(MIN_SPAN - 1, Math.min(wr.hi - wr.lo, Math.round(curSpan * factor)));
      let nlo = Math.round(center - ratio * nextSpan);
      let nhi = nlo + nextSpan;
      if (nlo < wr.lo) { nhi += wr.lo - nlo; nlo = wr.lo; }
      if (nhi > wr.hi) { nlo -= nhi - wr.hi; nhi = wr.hi; }
      nlo = Math.max(wr.lo, nlo);
      nhi = Math.min(wr.hi, nhi);
      setView({ lo: nlo, hi: nhi });
      setHover(null);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => { el.removeEventListener('wheel', onWheel); };
    /* 空数据时不渲染图表 div；数据到来后需重绑，因此依赖“有无数据” */
  }, [n === 0]);

  /* ---- 拖拽平移：按下拖动，松开结束；拖动期间不选中文字 ---- */
  const onMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const el = wrapRef.current;
    if (!el || span < 1) return;
    dragRef.current = { x0: e.clientX, lo, hi, width: el.getBoundingClientRect().width };
    setDragging(true);
  };
  useEffect(() => {
    if (!dragging) return;
    const onDragMove = (e: MouseEvent) => {
      const d = dragRef.current;
      const wr = winRangeRef.current;
      if (!d || !d.width) return;
      const curSpan = d.hi - d.lo;
      let shift = -Math.round(((e.clientX - d.x0) / d.width) * curSpan);
      let nlo = d.lo + shift;
      let nhi = d.hi + shift;
      if (nlo < wr.lo) { nhi += wr.lo - nlo; nlo = wr.lo; }
      if (nhi > wr.hi) { nlo -= nhi - wr.hi; nhi = wr.hi; }
      setView({ lo: Math.max(wr.lo, nlo), hi: Math.min(wr.hi, nhi) });
    };
    const onDragEnd = () => { dragRef.current = null; setDragging(false); };
    window.addEventListener('mousemove', onDragMove);
    window.addEventListener('mouseup', onDragEnd);
    return () => {
      window.removeEventListener('mousemove', onDragMove);
      window.removeEventListener('mouseup', onDragEnd);
    };
  }, [dragging]);

  const resetView = () => { setView(null); setHover(null); };
  const changeWindow = (k: WindowKey) => { setWin(k); setView(null); setHover(null); };

  const hoverPoint = hover !== null ? data[hover] : null;
  const hoverTier = hoverPoint ? tierOf(hoverPoint.rtt) : null;
  const fmtTime = (t?: number) =>
    typeof t === 'number' ? new Date(t).toLocaleTimeString('zh-CN', { hour12: false }) : null;
  const rangeLabel = hasTime && vis.length
    ? `${fmtTime(vis[0].t)} – ${fmtTime(vis[vis.length - 1].t)}`
    : `显示 ${vis.length} 点`;
  const zoomed = view !== null;

  if (!data.length) return null;

  return (
    <div className="flex h-full w-full flex-col">
      {controls && (
        <div className="mb-1 flex shrink-0 items-center gap-1">
          <div className="flex overflow-hidden rounded-md border"
            style={{ borderColor: 'var(--atkk-line, #e2e8f0)' }}>
            {WINDOWS.map((x) => (
              <button key={x.key} type="button" onClick={() => changeWindow(x.key)}
                className="px-2 py-0.5 text-[10.5px] font-medium leading-4"
                style={win === x.key
                  ? { background: 'var(--atkk-chart-line, #2563eb)', color: '#fff' }
                  : { background: 'transparent', color: 'var(--atkk-muted, #64748b)' }}>
                {x.label}
              </button>
            ))}
          </div>
          <button type="button" onClick={resetView} disabled={!zoomed}
            title={zoomed ? '回到当前窗口 / 跟随实时' : '已在跟随实时'}
            className="rounded-md border px-2 py-0.5 text-[10.5px] font-medium leading-4 disabled:opacity-40"
            style={{ borderColor: 'var(--atkk-line, #e2e8f0)', color: 'var(--atkk-muted, #64748b)' }}>
            重置
          </button>
          <span className="ml-auto truncate font-mono text-[10px]"
            style={{ color: 'var(--atkk-muted, #94a3b8)' }}>
            {rangeLabel}{zoomed ? ' · 已缩放' : ''}
          </span>
        </div>
      )}
      <div ref={wrapRef} className={`relative min-h-0 w-full flex-1 ${dragging ? 'cursor-grabbing select-none' : 'cursor-crosshair'}`}
        onMouseMove={onMove} onMouseLeave={() => setHover(null)} onMouseDown={onMouseDown}>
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
          {showLoss && vis.map((d, k) => (d.rtt === null || d.rtt === undefined)
            ? <line key={`l${lo + k}`} x1={xOf(lo + k)} x2={xOf(lo + k)} y1={2} y2={height - 2} stroke="var(--atkk-bad, #f43f5e)" strokeWidth={0.8} opacity={0.55} vectorEffect="non-scaling-stroke" />
            : null)}
          {avg !== null && (
            <line x1={0} x2={w} y1={yOf(avg)} y2={yOf(avg)} stroke="#8b5cf6" strokeWidth={0.8} strokeDasharray="3 3" opacity={0.65} vectorEffect="non-scaling-stroke" />
          )}
          {p95 !== null && (
            <line x1={0} x2={w} y1={yOf(p95)} y2={yOf(p95)} stroke="var(--atkk-warn, #d97706)" strokeWidth={0.8} strokeDasharray="5 3" opacity={0.7} vectorEffect="non-scaling-stroke" />
          )}
          {path && <path d={path.trim()} fill="none" stroke="var(--atkk-chart-line, #2563eb)" strokeWidth={strokeWidth} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />}
          {hover !== null && hover >= lo && hover <= hi && (
            <g>
              <line x1={xOf(hover)} x2={xOf(hover)} y1={2} y2={height - 2} stroke="rgba(100,116,139,0.5)" strokeWidth={0.7} vectorEffect="non-scaling-stroke" />
              {hoverPoint && hoverPoint.rtt !== null && hoverPoint.rtt !== undefined && (
                <circle cx={xOf(hover)} cy={yOf(hoverPoint.rtt)} r={1.6} fill="var(--atkk-chart-line, #2563eb)" stroke="#fff" strokeWidth={0.6} />
              )}
            </g>
          )}
        </svg>
        {hoverPoint && (
          <div className="pointer-events-none absolute top-1 z-10 whitespace-nowrap rounded-md border border-slate-200 bg-white/95 px-1.5 py-0.5 font-mono text-[10px] text-slate-700 shadow-sm"
            style={{ left: `${Math.min(78, Math.max(0, ((hover! - lo) / span) * 100))}%` }}>
            #{hoverPoint.i} · {hoverPoint.rtt === null || hoverPoint.rtt === undefined ? `超时` : `${hoverPoint.rtt}${unit} · ${hoverTier === 'ok' ? '正常' : hoverTier === 'warn' ? '偏高' : '异常'}`}{fmtTime(hoverPoint.t) ? ` · ${fmtTime(hoverPoint.t)}` : ''}
          </div>
        )}
      </div>
    </div>
  );
}
