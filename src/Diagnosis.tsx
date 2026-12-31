import React from 'react';
import { Lightbulb } from 'lucide-react';

/* ==========================================================================
   智能诊断提示（P1-a）
   - 纯函数 diagnoseRoute：把 MTR 各跳的丢包 / 延迟放在一起看，给一句带证据的
     提示，措辞一律用「可能」「建议」，绝不断言故障位置。
   - 只依赖各跳的公开统计（hop / address / loss / sent / recv / last / avg /
     reached），不读宿主私有字段；网关地址由调用方传入（atkk.getGateway）。
   - 判定口径（保守）：
       · 显著丢包 = 丢包率 >= 10% 且已发 >= 3 个包；低于此只当作「轻微波动」。
       · 首个显著丢包的跳 = 怀疑起点；若之后各跳（含目标）持续丢包，怀疑点在
         该跳及之后；若之后恢复干净，该跳多半只是限速 ICMP 回应。
       · 只有目标跳丢包、之前全干净 → 目标侧可能丢包 / 对 ICMP 限速。
       · 第 1 跳丢包（且第 1 跳就是网关）→ 本地 / 网关附近。
       · 延迟跃升：某跳平均延迟比上一跳高 100ms 以上，单独提一句。
   ========================================================================== */

/** 诊断输入的最小结构：与 Probes.tsx 的 Hop 结构兼容（结构类型，无循环引用）。 */
export type DiagHop = {
  hop: number;
  address: string;
  name?: string;
  last: number | null;
  avg: number | null;
  loss: number;
  sent: number;
  recv: number;
  reached?: boolean;
};

export type DiagLevel = 'ok' | 'local' | 'middle' | 'target' | 'rate-limit' | 'unknown';

export type Diagnosis = {
  level: DiagLevel;
  /** 一句话提示（已含「可能」等 hedged 措辞）。 */
  title: string;
  /** 支撑证据：首个丢包跳、丢包率、样本数等。 */
  evidence: string[];
  /** 建议下一步。 */
  advice: string;
};

const SIGNIFICANT_LOSS = 10; // 丢包率 >= 10% 才算显著
const MIN_SENT = 3; // 样本太少时不下判断
const LATENCY_JUMP_MS = 100;

function isSignificant(h: DiagHop): boolean {
  return h.sent >= MIN_SENT && h.loss >= SIGNIFICANT_LOSS;
}

function hopLabel(h: DiagHop, gatewayIp?: string): string {
  const addr = h.address || '???';
  if (h.hop === 1 && gatewayIp && addr === gatewayIp) return `第 1 跳（网关 ${addr}）`;
  return `第 ${h.hop} 跳${addr ? `（${addr}）` : ''}`;
}

export function diagnoseRoute(hops: DiagHop[], gatewayIp?: string): Diagnosis | null {
  const list = [...hops].sort((a, b) => a.hop - b.hop).filter((h) => h.sent > 0 || h.address);
  if (list.length === 0) return null;

  const measured = list.filter((h) => h.sent >= MIN_SENT);
  if (measured.length === 0) {
    return {
      level: 'unknown',
      title: '样本还太少，暂时无法判断',
      evidence: [`已探测 ${list.length} 跳，但每跳样本不足 ${MIN_SENT} 个`],
      advice: '建议多跑几轮再看。',
    };
  }

  const lossy = measured.filter(isSignificant);
  const targetHop = list.find((h) => h.reached) || list[list.length - 1];

  /* 延迟跃升：只作为补充证据，不单独定性。 */
  let jump: { hop: DiagHop; delta: number } | null = null;
  for (let i = 1; i < measured.length; i++) {
    const prev = measured[i - 1];
    const cur = measured[i];
    if (prev.avg !== null && cur.avg !== null && cur.avg - prev.avg >= LATENCY_JUMP_MS) {
      if (!jump || cur.avg - prev.avg > jump.delta) jump = { hop: cur, delta: cur.avg - prev.avg };
    }
  }
  const jumpEvidence = jump
    ? [`${hopLabel(jump.hop, gatewayIp)}平均延迟比上一跳高约 ${Math.round(jump.delta)}ms`]
    : [];

  if (lossy.length === 0) {
    const maxLoss = Math.max(...measured.map((h) => h.loss));
    return {
      level: 'ok',
      title: '链路暂未见明显丢包',
      evidence: [
        `共 ${measured.length} 跳有有效样本，最高丢包 ${maxLoss.toFixed(1)}%（< ${SIGNIFICANT_LOSS}%）`,
        ...jumpEvidence,
      ],
      advice: '如果问题偶发，建议在故障时段再跑一次对比。',
    };
  }

  const first = lossy[0];
  const firstIdx = measured.indexOf(first);
  const downstream = measured.slice(firstIdx + 1);
  /* 之后各跳是否持续丢包：目标跳丢包即算持续（目标即终点）。 */
  const persists = downstream.length === 0 || downstream.some((h) => h.loss >= SIGNIFICANT_LOSS / 2);
  const laterClean = downstream.length > 0 && downstream.every((h) => h.loss < SIGNIFICANT_LOSS / 2);

  if (first.hop === 1) {
    return {
      level: 'local',
      title: '可能在本地网络或网关附近丢包',
      evidence: [
        `${hopLabel(first, gatewayIp)}丢包 ${first.loss.toFixed(1)}%（丢失 ${first.sent - first.recv}/${first.sent}）`,
        ...(persists ? ['之后各跳也持续丢包'] : []),
        ...jumpEvidence,
      ],
      advice: '建议先检查网线 / Wi-Fi 信号与网关，再跑一次确认。',
    };
  }

  if (laterClean) {
    return {
      level: 'rate-limit',
      title: `第 ${first.hop} 跳可能只是限速 ICMP 回应，未必是真实丢包`,
      evidence: [
        `${hopLabel(first, gatewayIp)}丢包 ${first.loss.toFixed(1)}%（丢失 ${first.sent - first.recv}/${first.sent}）`,
        `但之后各跳（含目标）基本干净，最高丢包 ${Math.max(...downstream.map((h) => h.loss)).toFixed(1)}%`,
        ...jumpEvidence,
      ],
      advice: '中间设备常对 traceroute 报文限速；建议结合目标丢包率判断，再跑一次确认。',
    };
  }

  if (first === targetHop || (lossy.length === 1 && first.hop === targetHop.hop)) {
    return {
      level: 'target',
      title: '可能在目标侧丢包，或目标对 ICMP 限速',
      evidence: [
        `${hopLabel(first, gatewayIp)}丢包 ${first.loss.toFixed(1)}%（丢失 ${first.sent - first.recv}/${first.sent}）`,
        '之前各跳基本干净',
        ...jumpEvidence,
      ],
      advice: '建议换个时段再跑一次，或用 TCP/HTTP 探测同一目标交叉验证。',
    };
  }

  return {
    level: 'middle',
    title: `可能在第 ${first.hop} 跳附近的链路丢包`,
    evidence: [
      `${hopLabel(first, gatewayIp)}起丢包 ${first.loss.toFixed(1)}%（丢失 ${first.sent - first.recv}/${first.sent}）`,
      ...(persists ? ['之后各跳（含目标）持续丢包'] : []),
      ...jumpEvidence,
    ],
    advice: '建议再跑一次确认；若持续出现，可把这份结果提供给宽带运营商。',
  };
}

const LEVEL_STYLE: Record<DiagLevel, { border: string; bg: string; title: string }> = {
  ok: { border: 'border-emerald-200', bg: 'bg-emerald-50/70', title: 'text-emerald-700' },
  local: { border: 'border-amber-200', bg: 'bg-amber-50/70', title: 'text-amber-800' },
  middle: { border: 'border-amber-200', bg: 'bg-amber-50/70', title: 'text-amber-800' },
  target: { border: 'border-rose-200', bg: 'bg-rose-50/70', title: 'text-rose-700' },
  'rate-limit': { border: 'border-sky-200', bg: 'bg-sky-50/70', title: 'text-sky-700' },
  unknown: { border: 'border-slate-200', bg: 'bg-slate-50/70', title: 'text-slate-600' },
};

/** 诊断提示卡：小卡片 + 证据 + 建议，措辞全部 hedged，末尾固定免责行。 */
export function DiagnosisHint({ hops, gatewayIp }: { hops: DiagHop[]; gatewayIp?: string }) {
  const d = diagnoseRoute(hops, gatewayIp);
  if (!d) return null;
  const s = LEVEL_STYLE[d.level];
  return (
    <div className={`mb-2 rounded-lg border ${s.border} ${s.bg} px-3 py-2`}>
      <div className={`flex items-start gap-1.5 text-[12px] font-semibold leading-relaxed ${s.title}`}>
        <Lightbulb size={13} className="mt-[2px] shrink-0" />
        <span>智能诊断提示：{d.title}</span>
      </div>
      <ul className="ml-[19px] mt-1 list-disc space-y-0.5 text-[11.5px] leading-relaxed text-slate-600">
        {d.evidence.map((e, i) => <li key={i}>{e}</li>)}
        <li>{d.advice}</li>
      </ul>
      <div className="ml-[19px] mt-1 text-[10.5px] text-slate-400">
        仅为参考提示，非确诊结论；ICMP 限速、间歇抖动都可能造成误判。
      </div>
    </div>
  );
}
