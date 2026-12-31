import React from 'react';
import { AnimatePresence, motion } from '../motion';
import { Activity, Copy, FileText, RadioTower, Trash2 } from 'lucide-react';
import type { CtxState, LineItem } from '../types';

/* Right-click menu over the log console: copy line / target / all / summary,
   clear results. Moved verbatim out of src/App.tsx (Phase 2 split). */

export function ContextMenu({ ctx, ctxPos, ctxRef, host,
  copyText, exportText, summaryText, onClear, onClose }: {
  ctx: CtxState;
  ctxPos: { left: number; top: number };
  ctxRef: React.RefObject<HTMLDivElement>;
  host: string;
  copyText: (text: string, tip?: string) => Promise<void>;
  exportText: () => string;
  summaryText: () => string;
  onClear: () => void;
  onClose: () => void;
}) {
  return (
    <>
      {/* ============ Context Menu ============ */}
      <AnimatePresence>
        {ctx && (
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: 0.12 }}
            ref={ctxRef}
            style={{ left: ctxPos.left, top: ctxPos.top }}
            className="ctx-menu"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <button className="ctx-item" disabled={!ctx.line}
              onClick={() => { if (ctx.line) copyText(ctx.line.line, '已复制本条记录'); onClose(); }}>
              <Copy size={13} /> 复制本条记录
            </button>
            <button className="ctx-item" onClick={() => { copyText(host, '已复制目标地址'); onClose(); }}>
              <RadioTower size={13} /> 复制目标地址
            </button>
            <button className="ctx-item" onClick={() => { copyText(exportText(), '已复制全部结果'); onClose(); }}>
              <FileText size={13} /> 复制全部结果
            </button>
            <button className="ctx-item" onClick={() => { copyText(summaryText(), '已复制统计摘要'); onClose(); }}>
              <Activity size={13} /> 复制统计摘要
            </button>
            <div className="my-1 h-px bg-slate-100" />
            <button className="ctx-item danger" onClick={() => { onClear(); onClose(); }}>
              <Trash2 size={13} /> 清空结果
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
