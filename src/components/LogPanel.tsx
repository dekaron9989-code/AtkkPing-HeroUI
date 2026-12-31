import React, { memo } from 'react';
import { motion } from '../motion';
import { Button, Tooltip } from '@heroui/react';
import {
  ArrowDownToLine, Copy, Download, FileBarChart, FileSpreadsheet, Radar, Terminal, Trash2,
} from 'lucide-react';
import { atkk } from '../bridge';
import type { LineItem } from '../types';
import { fadeUp } from './ui';

/* Result console: filter tabs, virtual-scrolling log list, export buttons.
   Moved verbatim out of src/App.tsx (Phase 2 split). The windowing math
   (winStart / winEnd / ROW_H) still lives in App and arrives as props,
   exactly as before. */

export const LogRow = memo(function LogRow({ l, tone, onCtx, dense }: {
  l: LineItem; tone: string; onCtx: (e: React.MouseEvent, l: LineItem) => void; dense?: boolean;
}) {
  return (
    <div onContextMenu={(e) => onCtx(e, l)} title={dense ? l.line : undefined}
      className={`flex items-start gap-1.5 ${tone} ${dense ? 'h-[23px] overflow-hidden' : ''}`}>
      {l.seq !== undefined && <span className="mt-[2px] shrink-0 rounded bg-slate-100 px-1 text-[10px] text-slate-500">#{l.seq}</span>}
      <span className={`min-w-0 flex-1 ${dense ? 'truncate whitespace-nowrap' : 'whitespace-pre-wrap break-words'}`}>{l.line}</span>
      {typeof l.rtt === 'number' && (
        <span className={`mt-[1px] shrink-0 rounded px-1.5 text-[10px] ${l.tooLate ? 'bg-amber-100 text-amber-700' : 'bg-emerald-50 text-emerald-600'}`}>
          {l.rtt < 1 ? '<1ms' : `${l.rtt}ms`}
        </span>
      )}
    </div>
  );
});

  const lineColor = (l: LineItem) => {
    switch (l.level) {
      case 'header': return 'text-sky-700';
      /* 摘要原来是 amber，与「超时」撞色；改成中性深色，告警色只留给异常 */
      case 'summary': return 'text-slate-700 font-semibold';
      case 'timeout': return 'text-amber-600';
      case 'error':
        switch (l.category) {
          case 'ttl': return 'text-orange-600';
          case 'filtered': return 'text-fuchsia-600';
          case 'permission': return 'text-rose-600 font-semibold';
          default: return 'text-red-600';
        }
      case 'latelate': return 'text-amber-600';
      default: return 'text-emerald-700';
    }
  };


export function LogPanel({ consoleRef, onLogScroll, openCtx, rowCtx,
  shownLines, visibleLines, windowLines, virtual, winStart, rowH,
  filter, setFilter, follow, setFollow,
  exportText, onClear, copyText, saveTxt, saveCsv, saveReport, logPath }: {
  consoleRef: React.RefObject<HTMLDivElement>;
  onLogScroll: () => void;
  openCtx: (e: React.MouseEvent, line?: LineItem) => void;
  rowCtx: (e: React.MouseEvent, l: LineItem) => void;
  shownLines: LineItem[];
  visibleLines: LineItem[];
  windowLines: LineItem[];
  virtual: boolean;
  winStart: number;
  rowH: number;
  filter: 'all' | 'reply' | 'timeout' | 'error';
  setFilter: (f: 'all' | 'reply' | 'timeout' | 'error') => void;
  follow: boolean;
  setFollow: (f: boolean | ((v: boolean) => boolean)) => void;
  exportText: () => string;
  onClear: () => void;
  copyText: (text: string, tip?: string) => Promise<void>;
  saveTxt: () => Promise<void>;
  saveCsv: () => Promise<void>;
  saveReport: () => Promise<void>;
  logPath: string;
}) {
  return (
    <>
          {/* --- Console --- */}
          <motion.div variants={fadeUp} initial="hidden" animate="show" custom={4} className="console-panel flex min-h-[170px] flex-1 flex-col rounded-2xl">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-white/70 px-3 py-1.5">
              <div className="flex items-center gap-2">
                <Terminal size={14} className="text-blue-500" />
                <span className="text-[12px] font-bold tracking-wide text-slate-600">结果输出</span>
                <div className="ml-1 flex items-center rounded-lg bg-slate-100/80 p-0.5">
                  {([['all', '全部'], ['reply', '回复'], ['timeout', '超时'], ['error', '异常']] as const).map(([key, label]) => (
                    <button key={key} onClick={() => setFilter(key)}
                      className={`rounded-md px-2 py-[2px] text-[11px] transition ${filter === key ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
                      {label}
                    </button>
                  ))}
                </div>
                <span className="font-mono text-[10.5px] text-slate-400">{shownLines.length}{visibleLines.length > shownLines.length ? ` / 共 ${visibleLines.length}` : ''} 条</span>
              </div>
              <div className="flex items-center gap-0.5">
                <Tooltip content={follow ? '结果区跟随最新（点击暂停）' : '已暂停滚动（点击恢复）'} placement="top">
                  <Button isIconOnly size="sm" variant="light" aria-label={follow ? '暂停跟随最新' : '恢复跟随最新'}
                    className={`h-7 w-7 min-w-7 hover:bg-slate-100 ${follow ? 'text-blue-600' : 'text-slate-400 hover:text-slate-600'}`}
                    onPress={() => setFollow((f) => !f)}><ArrowDownToLine size={14} /></Button>
                </Tooltip>
                <Tooltip content="复制全部" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="复制全部结果" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-blue-600" onPress={() => copyText(exportText(), '已复制输出')}><Copy size={14} /></Button></Tooltip>
                <Tooltip content="另存 TXT" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="另存为 TXT" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-blue-600" onPress={saveTxt}><Download size={14} /></Button></Tooltip>
                <Tooltip content="导出 CSV" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="导出 CSV" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-emerald-600" onPress={saveCsv}><FileSpreadsheet size={14} /></Button></Tooltip>
                <Tooltip content="生成 HTML 报告" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="生成 HTML 报告" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-indigo-600" onPress={saveReport}><FileBarChart size={14} /></Button></Tooltip>
                <Tooltip content="清空" placement="top"><Button isIconOnly size="sm" variant="light" aria-label="清空结果" className="h-7 w-7 min-w-7 text-slate-400 hover:bg-slate-100 hover:text-rose-500" onPress={onClear}><Trash2 size={14} /></Button></Tooltip>
              </div>
            </div>
            <div ref={consoleRef} onScroll={onLogScroll} className="console-scroll min-h-0 flex-1" onContextMenu={(e) => openCtx(e)}>
              {shownLines.length === 0 ? (
                <div className="flex h-[110px] flex-col items-center justify-center gap-1.5 text-slate-400">
                  <Radar size={20} className="opacity-50" />
                  <span className="text-[11.5px]">输入目标主机并点击「开始」启动 ICMP 丢包探测</span>
                </div>
              ) : (
                <div
                  className="px-3 pb-3 pt-2 font-mono text-[13px] leading-[23px]"
                  style={virtual ? { height: shownLines.length * rowH, position: 'relative' } : undefined}>
                  <div style={virtual ? { transform: `translateY(${winStart * rowH}px)` } : undefined}>
                    {windowLines.map((l) => (
                      <LogRow key={l.id} l={l} tone={lineColor(l)} onCtx={rowCtx} dense={virtual} />
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-blue-50/40 px-3 py-1">
              <span className="truncate font-mono text-[10px] text-blue-600/80">{logPath ? `日志：${logPath}` : '右键结果可复制单条 / 统计摘要'}</span>
              {logPath && <button className="ml-2 shrink-0 text-[10px] text-blue-600/80 underline hover:text-blue-700" onClick={() => atkk.openLogFolder()}>打开目录</button>}
            </div>
          </motion.div>
    </>
  );
}
