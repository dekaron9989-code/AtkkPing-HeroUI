import React from 'react';
import { Button } from '@heroui/react';
import { HelpCircle, Network, Router, Monitor, Smartphone, Printer, Cpu, Server, X } from 'lucide-react';
import type { DeviceGuess, DeviceType } from './deviceIdentify';
import { DEVICE_TYPE_LABEL, confidenceLabel } from './deviceIdentify';

/* ======================= 子网主机识别卡片 ======================= */
/* 点方格图里的在线主机后，在图下方展开这张卡片。
   识别是惰性的：只有被点中的主机才计算推测（纯本地函数，毫秒级），
   结果按 IP 缓存在 SubnetPanel 里，一轮扫描内重复点开不重复算；
   新一轮扫描开始即清空缓存。扫描循环本身完全不受影响。 */

export type HostIdentity = {
  ip: string;
  octet: number;
  ok: boolean;
  rtt: number | null;
  sent: number;
  recv: number;
  /** 宿主目前不提供 PTR：null = 未提供，不是“没有主机名”。 */
  hostname: string | null;
  /** 宿主目前不提供 MAC：null = 未提供，不是“没有 MAC”。 */
  mac: string | null;
  vendor: string | null;
  guess: DeviceGuess;
};

const TYPE_ICON: Record<DeviceType, React.ReactNode> = {
  router: <Router size={14} />,
  pc: <Monitor size={14} />,
  phone: <Smartphone size={14} />,
  printer: <Printer size={14} />,
  iot: <Cpu size={14} />,
  vm: <Server size={14} />,
  unknown: <HelpCircle size={14} />,
};

const TYPE_CLS: Record<DeviceType, string> = {
  router: 'border-sky-200 bg-sky-50 text-sky-700',
  pc: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  phone: 'border-violet-200 bg-violet-50 text-violet-700',
  printer: 'border-amber-200 bg-amber-50 text-amber-700',
  iot: 'border-teal-200 bg-teal-50 text-teal-700',
  vm: 'border-slate-200 bg-slate-50 text-slate-600',
  unknown: 'border-slate-200 bg-slate-50 text-slate-500',
};

function Row({ k, v, hint }: { k: string; v: React.ReactNode; hint?: string }) {
  return (
    <div className="flex items-start gap-2 py-1">
      <span className="w-[74px] shrink-0 text-[11.5px] text-slate-500">{k}</span>
      <span className="min-w-0 flex-1 break-words font-mono text-[12px] text-slate-700">{v}</span>
      {hint && <span className="max-w-[46%] shrink-0 text-right text-[10.5px] leading-snug text-slate-400">{hint}</span>}
    </div>
  );
}

export function SubnetHostCard({ host, onCheckPorts, onClose }: {
  host: HostIdentity;
  onCheckPorts?: (ip: string) => void;
  onClose: () => void;
}) {
  const loss = host.sent > 0 ? ((1 - host.recv / host.sent) * 100).toFixed(1) : '--';
  return (
    <div className="glass-card rounded-2xl p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="section-caption"><Network size={13} /> 主机识别 · <span className="font-mono">{host.ip}</span></div>
        <button onClick={onClose} className="rounded-md px-1.5 py-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" title="关闭">
          <X size={14} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 md:grid-cols-3">
        <Row k="状态" v={host.ok ? <span className="font-semibold text-emerald-600">在线</span> : <span className="font-semibold text-rose-600">无响应</span>} />
        <Row k="延迟" v={host.rtt !== null ? `${host.rtt}ms` : '--'} />
        <Row k="丢包率" v={`${loss}%（${host.recv}/${host.sent}）`} />
        <Row k="主机名 / PTR" v={host.hostname || '未提供'} hint={host.hostname ? '宿主反查结果' : '宿主网段扫描不带 PTR，见下方说明'} />
        <Row k="MAC / 厂商" v={host.mac ? `${host.mac} · ${host.vendor || '未知厂商'}` : (host.vendor || '未提供')} hint={host.mac ? '本地 OUI 表查得' : '宿主网段扫描不带 MAC，见下方说明'} />
      </div>

      <div className="mt-2 border-t border-slate-100 pt-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[12px] font-semibold ${TYPE_CLS[host.guess.type]}`}>
            {TYPE_ICON[host.guess.type]} 推测类型：{DEVICE_TYPE_LABEL[host.guess.type]}
          </span>
          <span className="text-[11px] text-slate-400">{confidenceLabel(host.guess.confidence)} · 仅供参考，不是确定结论</span>
        </div>
        <ul className="mt-1.5 space-y-0.5">
          {host.guess.reasons.map((r, i) => (
            <li key={i} className="flex items-start gap-1.5 text-[11.5px] leading-relaxed text-slate-600">
              <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-slate-300" />{r}
            </li>
          ))}
        </ul>
      </div>

      {onCheckPorts && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="sm" color="primary" variant="flat" className="h-8 rounded-lg text-[12px]"
            onPress={() => onCheckPorts(host.ip)}>
            查端口 → 跳转 TCP 面板（已填 {host.ip}）
          </Button>
          <span className="text-[10.5px] leading-snug text-slate-400">
            跳转会停止当前网段扫描；TCP 面板将预填该 IP 与端口段 80–443，可在面板里改范围（如加 22 / 3389）再扫。
          </span>
        </div>
      )}

      {(!host.hostname || !host.mac) && (
        <div className="mt-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10.5px] leading-relaxed text-slate-400">
          主机名与 MAC 目前缺失的原因：宿主的网段扫描事件只下发 IP / 在线 / 延迟，未附带 PTR 反查与 ARP 表 MAC。
          本地已备好 OUI 厂商表（src/oui.ts，120 条）与推测逻辑，宿主一旦在事件里附带 hostname / mac 即可直接显示，无需改前端逻辑。
        </div>
      )}
    </div>
  );
}
