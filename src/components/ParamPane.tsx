import React from 'react';
import { Button, RadioGroup, addToast } from '@heroui/react';
import { Bookmark, Database, Gauge, Info, SlidersHorizontal, Timer } from 'lucide-react';
import { atkk } from '../bridge';
import { SourceSelect } from '../Probes';
import type { Config, Preset } from '../types';
import { Chk, Rad, Section, TinyNum } from './ui';

/* Left parameter pane: preset picker, interval/count, fast-ping / forever /
   log / DF, NIC selector, TTL / data size (+ MTU probe), auto-stop rules.
   Moved verbatim out of src/App.tsx (Phase 2 split). */

export function ParamPane({ config, patch, patchNested, presets, presetSel,
  setPresetSel, applyPreset, onOpenPresetModal, onOpenDataSizeModal, ifaces }: {
  config: Config;
  patch: (p: Partial<Config>) => void;
  patchNested: <K extends 'stopOn' | 'stopAfterSeconds' | 'logSettings' | 'ui' | 'alert'>(key: K, p: Partial<Config[K]>) => void;
  presets: Preset[];
  presetSel: string;
  setPresetSel: (v: string) => void;
  applyPreset: (p: Preset) => void;
  onOpenPresetModal: () => void;
  onOpenDataSizeModal: () => void;
  ifaces: { name: string; description: string; ip: string }[];
}) {
  return (
    <>
          {/* --- Parameters --- */}
          <Section title="探测参数" icon={<SlidersHorizontal size={13} />} open={config.ui.paramsOpen}
            onToggle={() => patchNested('ui', { paramsOpen: !config.ui.paramsOpen })} custom={1}>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 text-[12px] text-slate-500">预设</span>
                <select
                  aria-label="参数预设"
                  value={presetSel}
                  onChange={(e) => {
                    const v = e.target.value;
                    setPresetSel(v);
                    const p = presets.find((x) => x.name === v);
                    if (p) applyPreset(p);
                  }}
                  className="h-7 min-w-0 flex-1 rounded-lg border border-slate-200 bg-white px-1.5 text-[12px] text-slate-700 outline-none focus:border-blue-500">
                  <option value="">未选择（当前参数）</option>
                  {presets.map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
                </select>
                <button type="button" title="把当前探测参数存成预设" aria-label="保存为预设"
                  onClick={onOpenPresetModal}
                  className="shrink-0 rounded-lg border border-blue-200 bg-blue-50 px-1.5 py-[3px] text-[11px] font-medium text-blue-600 hover:bg-blue-100">
                  <Bookmark size={11} className="mr-0.5 inline" />保存
                </button>
              </div>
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
              <div className="flex items-center gap-2">
                <span className="w-[30px] shrink-0 text-[12px] text-slate-500" title="多网卡机器可以指定出口网卡，指定后走 Raw ICMP 发包（需管理员）">网卡</span>
                <div className="min-w-0 flex-1">
                  <SourceSelect ifaces={ifaces} value={config.sourceIp || ''} onChange={(v) => patch({ sourceIp: v })} />
                </div>
              </div>
              {!!config.sourceIp && <div className="text-[10px] leading-relaxed text-amber-600">已指定源地址：走 Raw ICMP 发包，需要管理员权限。</div>}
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
                <Button size="md" variant="flat" className="glow-btn h-7 min-w-0 flex-1 rounded-lg border border-blue-200 bg-blue-50 px-2 text-[11px] font-medium text-blue-600"
                  onPress={() => { patch({ dataSize: 1472 }); addToast({ title: '已设置最大 MTU', description: '数据量 1472 字节（以太网）', color: 'success', timeout: 1500 }); }}>
                  <Gauge size={11} /> 最大 MTU
                </Button>
                <Button size="md" variant="flat" className="glow-btn h-7 min-w-0 flex-1 rounded-lg border border-indigo-200 bg-indigo-50 px-2 text-[11px] font-medium text-indigo-600" onPress={onOpenDataSizeModal}>
                  <Database size={11} /> 数据量选项
                </Button>
              </div>
            </div>
          </Section>

          {/* --- Auto stop --- */}
          <Section title="停止条件" icon={<Timer size={13} />} open={config.ui.stopOpen}
            onToggle={() => patchNested('ui', { stopOpen: !config.ui.stopOpen })} custom={2}>
            <div className="flex flex-col gap-1.5">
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
              <div className="flex items-center gap-2">
                <Chk checked={config.stopOnError} onChange={(v) => patch({ stopOnError: v })}>出现除超时外的错误时停止</Chk>
                <span className="ml-auto flex shrink-0 items-center gap-1 text-[10px] text-slate-400" title="多个条件都勾选时，任意一条命中就停止"><Info size={10} /> 任一命中即停</span>
              </div>
            </div>
          </Section>
    </>
  );
}
