import React from 'react';

/* ==========================================================================
   Tracert 拓扑图（P1-c）
   - 线性链式 SVG：每跳一个节点，节点颜色按丢包率分级（--atkk-ok / warn /
     bad，缺失时回退固定色）；无响应跳为灰色。
   - 点节点 → 调用 onLookupIp(address) 打开已有 IP 归属地查询；键盘可达
     （tab 聚焦 + Enter/Space 触发）。
   - topologySvg(hops)：同一链路的纯字符串版，供 HTML 导出复用，不依赖 DOM。
   ========================================================================== */

export type TopoHop = {
  hop: number;
  address: string;
  name?: string;
  loss: number;
  sent: number;
  recv: number;
  reached?: boolean;
};

export function hopTone(h: TopoHop): 'ok' | 'warn' | 'bad' | 'idle' {
  if (!h.address || h.sent === 0) return 'idle';
  if (h.loss >= 10) return 'bad';
  if (h.loss > 0) return 'warn';
  return 'ok';
}

const TONE_FILL: Record<string, string> = {
  ok: 'var(--atkk-ok, #16a34a)',
  warn: 'var(--atkk-warn, #d97706)',
  bad: 'var(--atkk-bad, #e11d48)',
  idle: '#94a3b8',
};

/** 导出用的固定色（独立 HTML 文件里没有 --atkk-* 变量）。 */
const TONE_HEX: Record<string, string> = {
  ok: '#16a34a',
  warn: '#d97706',
  bad: '#e11d48',
  idle: '#94a3b8',
};

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** 纯字符串版拓扑 SVG（导出 HTML 用）：与下方交互版同布局、同配色语义。 */
export function topologySvg(hops: TopoHop[], width?: number): string {
  const list = [...hops].sort((a, b) => a.hop - b.hop);
  if (!list.length) return '';
  const step = 110;
  const w = width || Math.max(320, list.length * step + 40);
  const cy = 34;
  const nodes = list.map((h, i) => {
    const x = 30 + i * step;
    const tone = hopTone(h);
    const label = esc(h.name || h.address || '???');
    const addr = esc(h.address || '* * *');
    const loss = h.sent > 0 ? `${h.loss.toFixed(1)}%` : '--';
    return `<g>`
      + `<circle cx="${x}" cy="${cy}" r="15" fill="${TONE_HEX[tone]}" />`
      + `<text x="${x}" y="${cy + 4}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff" font-family="ui-monospace,Consolas,monospace">${h.hop}</text>`
      + `<text x="${x}" y="${cy + 32}" text-anchor="middle" font-size="10.5" fill="#334155" font-family="ui-monospace,Consolas,monospace">${label.slice(0, 18)}</text>`
      + `<text x="${x}" y="${cy + 46}" text-anchor="middle" font-size="10" fill="#64748b" font-family="ui-monospace,Consolas,monospace">${addr}</text>`
      + `<text x="${x}" y="${cy + 60}" text-anchor="middle" font-size="10" fill="${TONE_HEX[tone]}" font-family="ui-monospace,Consolas,monospace">丢包 ${loss}</text></g>`;
  }).join('');
  const lastX = 30 + (list.length - 1) * step;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="86" viewBox="0 0 ${w} 86" role="img" aria-label="路由拓扑图">`
    + `<line x1="30" y1="${cy}" x2="${lastX}" y2="${cy}" stroke="#cbd5e1" stroke-width="2" />`
    + nodes + `</svg>`;
}

export function TopologyGraph({ hops, onLookupIp }: { hops: TopoHop[]; onLookupIp?: (ip: string) => void }) {
  const list = [...hops].sort((a, b) => a.hop - b.hop);
  if (!list.length) return null;
  const step = 112;
  const w = Math.max(320, list.length * step + 48);
  const cy = 36;
  return (
    <div className="console-scroll overflow-x-auto pb-1" role="group" aria-label="路由拓扑图">
      <svg width={w} height={92} viewBox={`0 0 ${w} 92`} role="img" aria-label={`路由拓扑图，共 ${list.length} 跳`}>
        <line x1={30} y1={cy} x2={30 + (list.length - 1) * step} y2={cy} stroke="var(--atkk-line2, #cbd5e1)" strokeWidth={2} />
        {list.map((h, i) => {
          const x = 30 + i * step;
          const tone = hopTone(h);
          const clickable = !!h.address && !!onLookupIp;
          return (
            <g key={h.hop}
              onClick={clickable ? () => onLookupIp!(h.address) : undefined}
              onKeyDown={clickable ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onLookupIp!(h.address); } } : undefined}
              tabIndex={clickable ? 0 : undefined}
              role={clickable ? 'button' : undefined}
              aria-label={clickable ? `第 ${h.hop} 跳 ${h.address}，丢包 ${h.loss.toFixed(1)}%，点击查询归属地` : `第 ${h.hop} 跳 ${h.address || '无响应'}`}
              style={clickable ? { cursor: 'pointer', outline: 'none' } : undefined}>
              <title>{`第 ${h.hop} 跳 · ${h.name || h.address || '???'} · 丢包 ${h.sent > 0 ? h.loss.toFixed(1) + '%' : '--'}${clickable ? '（点击查询归属地）' : ''}`}</title>
              <circle cx={x} cy={cy} r={15} fill={TONE_FILL[tone]} stroke={h.reached ? 'var(--atkk-ok, #16a34a)' : 'none'} strokeWidth={h.reached ? 2 : 0} />
              {h.reached && <circle cx={x} cy={cy} r={19} fill="none" stroke="var(--atkk-ok, #16a34a)" strokeWidth={1.2} opacity={0.5} />}
              <text x={x} y={cy + 4} textAnchor="middle" fontSize={11} fontWeight={700} fill="#fff" fontFamily="ui-monospace, Consolas, monospace">{h.hop}</text>
              <text x={x} y={cy + 32} textAnchor="middle" fontSize={10.5} fill="var(--atkk-ink, #334155)" fontFamily="ui-monospace, Consolas, monospace">
                {(h.name || h.address || '???').slice(0, 18)}
              </text>
              <text x={x} y={cy + 46} textAnchor="middle" fontSize={10} fill="var(--atkk-muted, #64748b)" fontFamily="ui-monospace, Consolas, monospace">
                {h.address || '* * *'}
              </text>
              <text x={x} y={cy + 60} textAnchor="middle" fontSize={10} fill={TONE_FILL[tone]} fontFamily="ui-monospace, Consolas, monospace">
                丢包 {h.sent > 0 ? `${h.loss.toFixed(1)}%` : '--'}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex items-center gap-3 px-1 text-[10.5px] text-slate-400">
        <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: TONE_FILL.ok }} /> 正常</span>
        <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: TONE_FILL.warn }} /> 轻微丢包</span>
        <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: TONE_FILL.bad }} /> 丢包 ≥10%</span>
        <span className="flex items-center gap-1"><i className="inline-block h-2.5 w-2.5 rounded-full bg-slate-400" /> 无响应</span>
        <span className="ml-auto">点击节点查询 IP 归属地</span>
      </div>
    </div>
  );
}
