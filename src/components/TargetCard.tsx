import React from 'react';
import { AnimatePresence, motion } from '../motion';
import { Input } from '@heroui/react';
import { Info, Play, RadioTower, Square, Star } from 'lucide-react';
import { fadeUp } from './ui';

/* Target host card: host input + Start/Stop, favourites + recent targets,
   quick-fill (gateway / 百度), local IP, Space shortcut hint.
   Moved verbatim out of src/App.tsx (Phase 2 split). */

export function TargetCard({ host, hostError, status, favHosts, recentHosts,
  gateway, localIp, onHostChange, onToggleFav, onStart, onStop }: {
  host: string;
  hostError: string;
  status: 'idle' | 'running' | 'stopped';
  favHosts: string[];
  recentHosts: string[];
  gateway: string;
  localIp: string;
  onHostChange: (v: string) => void;
  onToggleFav: (host: string) => void;
  onStart: () => void;
  onStop: () => void;
}) {
  return (
    <>
          {/* --- Target + Start --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={0} className="glass-card hero-card rounded-2xl px-3 py-2.5">
            <div className="flex items-start gap-2">
              <Input
                size="md" label="目标主机" labelPlacement="outside-top" placeholder="IP 或主机名"
                value={host} onValueChange={onHostChange}
                isInvalid={!!hostError && host.trim().length > 0}
                errorMessage={host.trim().length > 0 ? hostError || undefined : undefined}
                startContent={<RadioTower size={17} className="text-blue-500" />}
                classNames={{
                  base: 'flex-1 min-w-0',
                  mainWrapper: 'flex-1 min-w-0',
                  label: '!text-[12px] font-semibold text-slate-600 pb-1',
                  inputWrapper: 'h-9 min-h-9 rounded-xl border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500 group-data-[focus=true]:bg-white group-data-[focus=true]:shadow-[0_0_0_3px_rgba(22,119,255,0.12)]',
                  input: 'font-mono !text-[13.5px] text-slate-800 placeholder:text-slate-400',
                  errorMessage: 'text-[10.5px] text-rose-500 pt-0.5',
                }}
              />
              <motion.div whileHover={{ scale: 1.02 }} className={`action-stage mt-[22px] h-9 w-[96px] shrink-0 ${status === 'running' ? 'stop-mode' : ''}`}>
                <button className={`action-btn text-[13.5px] ${status === 'running' ? 'stop-mode' : ''}`} onClick={() => { status === 'running' ? onStop() : onStart(); }}>
                  <AnimatePresence mode="wait" initial={false}>
                    {status === 'running' ? (
                      <motion.span key="stop" className="flex items-center gap-1.5" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                        <Square size={12} className="fill-white" /> 停止
                      </motion.span>
                    ) : (
                      <motion.span key="start" className="flex items-center gap-1.5" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}>
                        <Play size={13} className="fill-white" /> 开始
                      </motion.span>
                    )}
                  </AnimatePresence>
                </button>
              </motion.div>
            </div>
            {(favHosts.length > 0 || recentHosts.length > 0) && (
              <div className="mt-1.5 flex flex-wrap items-center gap-1">
                <button type="button" onClick={() => onToggleFav(host)} title={favHosts.includes(host.trim()) ? '取消收藏当前目标' : '收藏当前目标'}
                  className="flex h-5 w-5 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-400 hover:text-amber-500">
                  <Star size={12} className={favHosts.includes(host.trim()) ? 'fill-amber-400 text-amber-400' : ''} />
                </button>
                {favHosts.map((h) => (
                  <button key={`f-${h}`} onClick={() => onHostChange(h)} title={`收藏：${h}`}
                    className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-[1px] font-mono text-[11px] text-amber-700 hover:border-amber-400">★ {h}</button>
                ))}
                {recentHosts.filter((h) => !favHosts.includes(h)).slice(0, 5).map((h) => (
                  <button key={`r-${h}`} onClick={() => onHostChange(h)} title={`最近：${h}`}
                    className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-[1px] font-mono text-[11px] text-slate-500 hover:border-blue-300 hover:text-blue-600">{h}</button>
                ))}
              </div>
            )}
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              <span className="whitespace-nowrap text-[10.5px] text-slate-400">快速填入</span>
              {([['网关', gateway], ['百度', 'www.baidu.com']] as const).map(([label, p]) => (
                <button key={label} onClick={() => onHostChange(p)} title={p}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-[2px] font-mono text-[11px] text-slate-500 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-600">
                  {label}
                </button>
              ))}
              <span className="ml-auto whitespace-nowrap font-mono text-[10.5px] text-slate-400">本机 {localIp}</span>
            </div>
            <div className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-400">
              <Info size={11} className="shrink-0" /> 快捷键 <span className="rounded bg-slate-100 px-1 font-mono text-[10px] text-slate-500">Space</span> 开始 / 停止
            </div>
          </motion.div>
    </>
  );
}
