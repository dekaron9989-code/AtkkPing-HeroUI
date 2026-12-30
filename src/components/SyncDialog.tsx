import React, { useRef, useState } from 'react';
import { addToast } from '@heroui/react';
import { Download, FileJson, RefreshCw, ShieldAlert, Upload } from 'lucide-react';
import { Chk, StaticModal } from './ui';
import {
  parseSyncBundle, type ImportMode, type SyncBundle,
} from '../sync';

/* ==========================================================================
   配置同步对话框（Phase 3 · P2）
   - 导出 / 导入 共用一个入口（选项菜单里的「导出同步文件…」「导入同步文件…」），
     不再另起一套导出；旧的宿主 ExportConfigAsync / ImportConfigAsync 不再使用。
   - 没有云端同步：对话框里明确写清——这个 JSON 文件就是同步方式，用户自己
     保存、自己带到另一台电脑上导入。
   - 密钥默认不导出；勾选「包含告警密钥」才会把 webhook / Token 明文写进文件，
     对话框会明确提醒妥善保管。
   ========================================================================== */

export type SyncCounts = {
  presets: number; favourites: number; recentHosts: number; snapshots: number;
  hasSecrets: boolean; // 本机是否配了任意告警密钥（只作「有/无」提示，不显示内容）
};

function downloadText(text: string, fileName: string) {
  const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = fileName;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function SyncDialog({ open, tab, onTab, counts, version,
  onExport, onApply, onClose }: {
  open: boolean;
  tab: 'export' | 'import';
  onTab: (t: 'export' | 'import') => void;
  counts: SyncCounts;
  version: string;
  /** 导出：由调用方写文件（宿主保存对话框优先，浏览器里走下载）；返回结果供提示。 */
  onExport: (includeSecrets: boolean) => Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>;
  /** 导入确认：调用方先备份当前状态再应用；返回备份文本（供「下载备份」）。 */
  onApply: (bundle: SyncBundle, mode: ImportMode) => Promise<{ ok: boolean; backupText?: string; error?: string }>;
  onClose: () => void;
}) {
  const [includeSecrets, setIncludeSecrets] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const [mode, setMode] = useState<ImportMode>('replace');
  const [fileName, setFileName] = useState('');
  const [parsed, setParsed] = useState<{ ok: true; bundle: SyncBundle; legacy: boolean; legacyNote?: string } | { ok: false; error: string } | null>(null);
  const [applied, setApplied] = useState(false);
  const [backupText, setBackupText] = useState<string | null>(null);
  const [applyBusy, setApplyBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const resetImport = () => { setParsed(null); setFileName(''); setApplied(false); setBackupText(null); };

  const doExport = async () => {
    setExportBusy(true);
    try {
      const r = await onExport(includeSecrets);
      if (r.canceled) return;
      addToast({
        title: r.ok ? '同步文件已导出' : '导出失败',
        description: r.ok ? (r.path || '已保存同步文件') : r.error,
        color: r.ok ? 'success' : 'danger', timeout: 4200,
      });
      if (r.ok) onClose();
    } finally { setExportBusy(false); }
  };

  const onPickFile = async (f: File | undefined) => {
    if (!f) return;
    setFileName(f.name);
    setApplied(false); setBackupText(null);
    let text = '';
    try { text = await f.text(); } catch { setParsed({ ok: false, error: '无法读取该文件，请重试。' }); return; }
    setParsed(parseSyncBundle(text));
  };

  const doApply = async () => {
    if (!parsed || !parsed.ok) return;
    setApplyBusy(true);
    try {
      const r = await onApply(parsed.bundle, mode);
      if (!r.ok) {
        addToast({ title: '导入失败', description: r.error, color: 'danger', timeout: 4200 });
        return;
      }
      setApplied(true);
      setBackupText(r.backupText || null);
      addToast({ title: '同步文件已导入', description: '设置与列表已更新', color: 'success', timeout: 3000 });
    } finally { setApplyBusy(false); }
  };

  const stamp = (iso: string) => {
    if (!iso) return '未知时间';
    try { return new Date(iso).toLocaleString(); } catch { return iso; }
  };

  return (
    <StaticModal open={open} onClose={onClose} width={520}
      title="配置同步（本地文件）"
      icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50"><FileJson size={15} className="text-sky-600" /></span>}
      footer={<>
        <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={onClose}>关闭</button>
        {tab === 'export' && (
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            disabled={exportBusy} onClick={doExport}>
            {exportBusy ? '导出中…' : '导出同步文件…'}
          </button>
        )}
        {tab === 'import' && parsed && parsed.ok && !applied && (
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700 disabled:opacity-50"
            disabled={applyBusy} onClick={doApply}>
            {applyBusy ? '导入中…' : `确认导入（${mode === 'replace' ? '替换' : '合并'}）`}
          </button>
        )}
      </>}>
      {/* 页签 */}
      <div className="mb-3 flex gap-1 rounded-lg bg-slate-100 p-1">
        {([['export', '导出'], ['import', '导入']] as const).map(([v, label]) => (
          <button key={v} type="button" onClick={() => { onTab(v); resetImport(); }}
            className={`h-7 flex-1 rounded-md text-[13px] font-medium ${tab === v ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}>
            {label}
          </button>
        ))}
      </div>

      {/* 没有云端同步：写在最显眼的位置 */}
      <div className="mb-3 rounded-xl border border-sky-200 bg-sky-50/70 p-2.5 text-[12.5px] leading-relaxed text-sky-900">
        <b>没有云端同步。</b>AtkkPing 不设服务器、不设账号、不上传任何数据。
        这个 JSON 文件就是同步方式：导出后自己保存（U盘 / 网盘 / 聊天发给自己），
        到另一台电脑上再导入，即可带走全部设置。
      </div>

      {tab === 'export' && (
        <div className="flex flex-col gap-3 text-[13px] text-slate-700">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
            <div className="mb-1.5 text-[11.5px] font-semibold text-slate-500">本次导出包含（当前 v{version}）</div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
              <span>探测设置（目标、间隔、告警…）</span><span className="text-right text-slate-500">1 份</span>
              <span>参数预设</span><span className="text-right text-slate-500">{counts.presets} 个</span>
              <span>收藏目标</span><span className="text-right text-slate-500">{counts.favourites} 个</span>
              <span>最近目标</span><span className="text-right text-slate-500">{counts.recentHosts} 个</span>
              <span>会话快照</span><span className="text-right text-slate-500">{counts.snapshots} 条</span>
              <span>主题 / 动效偏好</span><span className="text-right text-slate-500">已包含</span>
            </div>
            <div className="mt-1.5 text-[12px] text-slate-400">本版本没有「定时任务」功能，所以同步文件里没有日程这一项。</div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-2.5">
            <Chk checked={includeSecrets} onChange={setIncludeSecrets}>
              <span className="font-medium">包含告警密钥（webhook 地址 / Telegram Token）</span>
            </Chk>
            <div className="mt-1 pl-6 text-[12.5px] leading-relaxed text-amber-800">
              {includeSecrets
                ? '已勾选：导出的文件里会包含明文密钥。任何人拿到这个文件都能向你的群 / 对话发消息，请妥善保管，不要发给他人、不要公开分享。'
                : counts.hasSecrets
                  ? '默认不勾选：导出的文件里不含任何密钥，导入到新电脑后需要重新填写告警地址与 Token。'
                  : '默认不勾选：本机目前没有配置告警密钥，导出的文件里也不含密钥。'}
            </div>
          </div>
        </div>
      )}

      {tab === 'import' && (
        <div className="flex flex-col gap-3 text-[13px] text-slate-700">
          <input ref={fileRef} type="file" accept=".json,application/json" className="hidden"
            onChange={(e) => { onPickFile(e.target.files?.[0]); e.target.value = ''; }} />
          <button type="button" onClick={() => fileRef.current?.click()}
            className="flex h-10 items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50/70 text-[13px] font-medium text-slate-600 hover:border-blue-400 hover:text-blue-600">
            <Upload size={15} />{fileName ? `已选：${fileName}（点此重选）` : '选择同步文件（.json）…'}
          </button>

          {parsed && !parsed.ok && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-2.5 text-[12.5px] leading-relaxed text-rose-800">
              <b>导入被拒绝：</b>{parsed.error}<br />当前配置未做任何改动。
            </div>
          )}

          {parsed && parsed.ok && (
            <>
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
                <div className="mb-1.5 text-[11.5px] font-semibold text-slate-500">文件内容预览</div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[12.5px]">
                  <span>导出时间</span><span className="text-right text-slate-500">{stamp(parsed.bundle.exportedAt)}</span>
                  <span>来源版本</span><span className="text-right text-slate-500">{parsed.bundle.appVersion ? `v${parsed.bundle.appVersion}` : '未知'}</span>
                  <span>参数预设 / 收藏 / 最近</span><span className="text-right text-slate-500">{parsed.bundle.presets.length} / {parsed.bundle.favourites.length} / {parsed.bundle.recentHosts.length}</span>
                  <span>会话快照</span><span className="text-right text-slate-500">{parsed.bundle.snapshots.length} 条</span>
                  <span>含告警密钥</span><span className="text-right text-slate-500">{parsed.bundle.secretsIncluded ? '是（明文）' : '否'}</span>
                </div>
                {parsed.legacy && parsed.legacyNote && (
                  <div className="mt-1.5 text-[12px] leading-relaxed text-amber-700">{parsed.legacyNote}</div>
                )}
                {parsed.bundle.secretsIncluded && (
                  <div className="mt-1.5 flex items-start gap-1.5 text-[12px] leading-relaxed text-amber-700">
                    <ShieldAlert size={13} className="mt-0.5 shrink-0" />
                    <span>该文件含明文告警密钥，导入后密钥会写到本机设置里。请确认文件是你本人导出的。</span>
                  </div>
                )}
              </div>

              {!applied && (
                <div className="rounded-xl border border-slate-200 p-2.5">
                  <div className="mb-1.5 text-[11.5px] font-semibold text-slate-500">导入方式（默认替换）</div>
                  <div className="flex flex-col gap-1.5">
                    <label className="flex cursor-pointer items-start gap-2 text-[12.5px]">
                      <input type="radio" className="mt-0.5" checked={mode === 'replace'} onChange={() => setMode('replace')} />
                      <span><b>替换</b>：设置与各列表全部以文件为准（推荐跨机搬家）</span>
                    </label>
                    <label className="flex cursor-pointer items-start gap-2 text-[12.5px]">
                      <input type="radio" className="mt-0.5" checked={mode === 'merge'} onChange={() => setMode('merge')} />
                      <span><b>合并</b>：列表按并集合并（预设按名称去重），设置只覆盖文件里给出的项</span>
                    </label>
                  </div>
                  <div className="mt-2 text-[12px] leading-relaxed text-slate-500">
                    导入前会自动把当前配置存为一份备份；两种方式下，文件里没给密钥时都会保留本机原有密钥，不会清空。
                  </div>
                </div>
              )}

              {applied && (
                <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-2.5 text-[12.5px] leading-relaxed text-emerald-800">
                  已导入{mode === 'replace' ? '（替换）' : '（合并）'}。导入前的配置已保存为备份。
                  {backupText && (
                    <button type="button"
                      className="ml-2 inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 text-[12px] font-medium text-emerald-700 ring-1 ring-emerald-200 hover:bg-emerald-50"
                      onClick={() => downloadText(backupText, `AtkkPing-backup-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.json`)}>
                      <Download size={12} />下载导入前备份
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          <div className="flex items-start gap-1.5 text-[12px] leading-relaxed text-slate-400">
            <RefreshCw size={12} className="mt-0.5 shrink-0" />
            <span>导入只接受 AtkkPing 同步文件（或旧版 settings.json）；版本不符或文件损坏会被拒绝，当前配置不会被改动。</span>
          </div>
        </div>
      )}
    </StaticModal>
  );
}
