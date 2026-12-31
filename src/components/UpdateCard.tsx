import React from 'react';
import { RefreshCw } from 'lucide-react';
import type { UpdateState } from '../types';

/* Self-update progress / error toast card (bottom-right).
   Moved verbatim out of src/App.tsx (Phase 2 split), including the
   updText derivation that used to live next to the return statement. */

export function UpdateCard({ upd, onClose }: {
  upd: UpdateState;
  onClose: () => void;
}) {
  const updSpeed = upd && upd.speed && upd.speed > 0 ? ` · ${Math.max(1, Math.round(upd.speed / 1024))} KB/s` : '';
  const updSrc = upd && upd.src ? ` · ${upd.src}` : '';
  const updText = !upd ? '' : upd.phase === 'check' ? '正在检查更新…'
    : upd.phase === 'down' ? `正在下载 v${upd.ver}${upd.pct > 0 ? '  ' + upd.pct + '%' : ''}${updSpeed}${updSrc}`
      : upd.phase === 'apply' ? '下载完成，正在替换并重启…' : '更新失败';

  return (
    <>
      {upd && (
        <div data-no-drag className="fixed bottom-4 right-4 z-[90] w-[312px] rounded-xl border border-slate-200 bg-white p-3 shadow-[0_18px_48px_-20px_rgba(15,23,42,0.45)]">
          <div className="flex items-center gap-2">
            <RefreshCw size={14} className={upd.phase === 'err' ? 'text-rose-500' : 'text-blue-600'} />
            <span className="text-[12.5px] font-medium text-slate-700">{updText}</span>
            {(upd.phase === 'err' || upd.phase === 'down') && (
              <button className="ml-auto text-[11px] text-slate-400 hover:text-slate-600" onClick={onClose}>关闭</button>
            )}
          </div>
          {upd.phase === 'down' && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div className="h-full rounded-full bg-blue-500" style={{ width: Math.max(2, Math.min(100, upd.pct)) + '%' }} />
            </div>
          )}
          {upd.phase === 'err' && upd.msg && (
            <div className="mt-1.5 text-[11px] leading-relaxed text-rose-600">{upd.msg}</div>
          )}
        </div>
      )}
    </>
  );
}
