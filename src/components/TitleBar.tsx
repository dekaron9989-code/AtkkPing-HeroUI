import React from 'react';
import { Chip } from '@heroui/react';
import {
  AlertTriangle, Bookmark, Download, FileText, FolderOpen, Gauge, Globe2, Info,
  Maximize2, Minimize2, Minus, Monitor, Moon, RefreshCw, RotateCcw, Save, ShieldAlert, SlidersHorizontal,
  Sparkles, Sun, Upload, X,
} from 'lucide-react';
import { atkk } from '../bridge';
import { resolveTheme, THEME_META, type MotionMode, type ResolvedTheme, type ThemeMode } from '../theme';
import type { Mode, chromeWebview } from '../types';
import appIcon from '../../assets/icon.png';

/* Window title bar: brand, run-status pill, mode tabs, IP lookup / mini
   panel buttons, options menu, window controls.
   Moved verbatim out of src/App.tsx (Phase 2 split). The tab status dot
   (ICMP tab, loss-aware) and the theme/motion menu rows are unchanged.
   Window drag (startDrag) and edge-resize handling stay in App. */

export function TitleBar({ status, mode, version, sent, loss,
  maximized, miniOn, menuOpen, menuRef,
  themeMode, resolvedTheme, motionMode,
  onStartDrag, onSelectMode, onIpLookup, onIpLookupBlank, onMiniToggle,
  onToggleMenu, onCloseMenu,
  onSaveSession, onLoadSession, onTestAlert, onAlertSettings, onPingLog, onPresetModal,
  onExportConfig, onImportConfig, onCheckUpdate, onReset,
  onCycleTheme, onToggleMotion, onNotice, onAbout,
  onMinimize, onToggleMaximize, onCloseWindow }: {
  status: 'idle' | 'running' | 'stopped';
  mode: Mode;
  version: string;
  sent: number;
  loss: number;
  maximized: boolean;
  miniOn: boolean;
  menuOpen: boolean;
  menuRef: React.RefObject<HTMLDivElement>;
  themeMode: ThemeMode;
  resolvedTheme: ResolvedTheme;
  motionMode: MotionMode;
  onStartDrag: (e: React.MouseEvent) => void;
  onSelectMode: (m: Mode) => void;
  onIpLookup: () => void;
  onIpLookupBlank: () => void;
  onMiniToggle: () => void;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onSaveSession: () => void;
  onLoadSession: () => void;
  onTestAlert: () => void;
  onAlertSettings: () => void;
  onPingLog: () => void;
  onPresetModal: () => void;
  onExportConfig: () => void;
  onImportConfig: () => void;
  onCheckUpdate: () => void;
  onReset: () => void;
  onCycleTheme: () => void;
  onToggleMotion: () => void;
  onNotice: () => void;
  onAbout: () => void;
  onMinimize: () => void;
  onToggleMaximize: () => void;
  onCloseWindow: () => void;
}) {
  return (
    <>
      {/* ============ Title bar ============ */}
      <div className="titlebar" onMouseDown={onStartDrag}
        onDoubleClick={() => { try { (window as chromeWebview).chrome?.webview?.postMessage('atkk-max'); } catch { } }}>
        <div className="flex items-center gap-2.5">
          <img src={appIcon} alt="AtkkPing" draggable={false} className="h-8 w-8 rounded-[9px] object-contain shadow-[0_4px_12px_-3px_rgba(22,119,255,0.55)]" />
          <span className="text-[16px] font-extrabold tracking-wide text-slate-900">ATKKPING</span>
          <Chip size="sm" variant="flat" classNames={{ base: 'h-[20px] border border-blue-200 bg-blue-50 px-1.5', content: 'text-[10.5px] font-bold tracking-wide text-blue-600' }}>
            HeroUI
          </Chip>
          <Chip size="sm" variant="flat" classNames={{ base: 'h-[20px] border border-slate-200 bg-slate-50 px-1.5', content: 'font-mono text-[10px] text-slate-500' }}>
            v{version}
          </Chip>
        </div>

        <div className="flex items-center gap-1.5">
          <div className={`mr-1.5 flex items-center gap-1.5 rounded-full border px-2.5 py-[3px] text-[11.5px] font-medium transition-colors ${
            status === 'running' ? 'border-blue-200 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500'}`}>
            <span className={`h-1.5 w-1.5 rounded-full ${status === 'running' ? 'bg-blue-500' : status === 'stopped' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
            {status === 'running' ? (mode === 'icmp' ? `探测中 #${sent}` : `探测中 · ${mode === 'http' ? 'HTTP' : mode.toUpperCase()}`) : status === 'stopped' ? '已停止' : '就绪'}
          </div>
          <div className="mr-1.5 flex items-center rounded-xl border border-slate-200/80 bg-white/80 p-0.5">
            {([['icmp', 'ICMP Ping'], ['mtr', 'Tracert'], ['multi', '多目标'], ['tcp', 'TCP'], ['http', 'HTTP(S)'], ['subnet', '网段'], ['batch', '批量']] as const).map(([k, label]) => (
              <button key={k} title={k === 'multi' ? '多目标并行 Ping（最多 64 个）' : k === 'mtr' ? 'Tracert 路由追踪' : k === 'subnet' ? '网段 Ping（254 台主机方格图）' : k === 'batch' ? '批量 Ping / 主机清单' : k === 'tcp' ? 'TCP 端口连通探测' : k === 'http' ? 'HTTP / HTTPS 探测' : 'ICMP 丢包测试'}
                onClick={() => onSelectMode(k)}
                className={`rounded-lg px-2.5 py-[5px] text-[11.5px] font-semibold transition ${mode === k ? 'bg-gradient-to-r from-blue-500 to-indigo-500 text-white shadow-sm' : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'}`}>
                {k === 'icmp' && (
                  <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${status === 'running' ? (loss > 0 ? 'bg-rose-500' : 'bg-emerald-500') : 'bg-slate-300'}`} />
                )}
                {label}
              </button>
            ))}
          </div>
          <button className="win-btn" aria-label="IP 归属地查询" onClick={onIpLookup} title="IP 归属地查询 (Ctrl+I)">
            <Globe2 size={16} />
          </button>
          <button className="win-btn" aria-label={miniOn ? '关闭迷你面板' : '打开迷你面板'} onClick={onMiniToggle} title={miniOn ? '关闭迷你面板' : '迷你面板（置顶小窗）'}>
            <Monitor size={16} className={miniOn ? 'text-blue-500' : ''} />
          </button>
          {/* 选项菜单：静态绝对定位浮层（HeroUI Dropdown 的 popover 在 WebView2 下会闪一帧） */}
          <div className="menu-anchor" ref={menuRef}>
            <button className="win-btn" aria-label="选项菜单" aria-expanded={menuOpen} title="选项" onClick={onToggleMenu}><SlidersHorizontal size={16} /></button>
            {menuOpen && (
                <div className="menu-pop">
                  {([
                    ['saveSession', <Save size={15} className="text-emerald-500" />, '保存会话(S)...', onSaveSession],
                    ['loadSession', <FolderOpen size={15} className="text-emerald-600" />, '载入会话(O)...', onLoadSession],
                    ['ipLookup', <Globe2 size={15} className="text-sky-500" />, 'IP 归属地查询(I)...', onIpLookupBlank],
                    ['testAlert', <AlertTriangle size={15} className="text-amber-500" />, '测试阈值通知', onTestAlert],
                    ['alertCfg', <ShieldAlert size={15} className="text-amber-500" />, '阈值告警设置...', onAlertSettings],
                    ['log', <FileText size={15} className="text-blue-500" />, 'Ping 日志(L)...', onPingLog],
                    ['preset', <Bookmark size={15} className="text-blue-500" />, '参数预设...', onPresetModal],
                    ['expCfg', <Upload size={15} className="text-slate-500" />, '导出同步文件...', onExportConfig],
                    ['impCfg', <Download size={15} className="text-slate-500" />, '导入同步文件...', onImportConfig],
                    ['update', <RefreshCw size={15} className="text-emerald-600" />, '检查更新', onCheckUpdate],
                    ['default', <RotateCcw size={15} className="text-indigo-500" />, '默认设置(D)', onReset],
                    ['theme', resolvedTheme === 'dark' ? <Moon size={15} className="text-indigo-400" /> : <Sun size={15} className="text-amber-500" />,
                      `主题：${themeMode === 'auto' ? '跟随系统' : THEME_META[resolveTheme(themeMode)].label}`, onCycleTheme],
                    ['motion', <Gauge size={15} className="text-violet-500" />,
                      `动效：${motionMode === 'light' ? '轻量' : '关闭'}`, onToggleMotion],
                    ['notice', <Info size={15} className="text-amber-500" />, '注意消息(M)', onNotice],
                    ['about', <Sparkles size={15} className="text-sky-500" />, '关于(A)...', onAbout],
                  ] as const).map(([key, icon, label, run]) => (
                    <button key={key} className="menu-item" type="button"
                      onClick={() => { onCloseMenu(); (run as () => void)(); }}>
                      <span className="flex h-4 w-4 shrink-0 items-center justify-center">{icon}</span>
                      <span className="text-[13px] text-slate-700">{label}</span>
                    </button>
                  ))}
                </div>
            )}
          </div>
        
          <button className="win-btn" aria-label="最小化" onClick={onMinimize} title="最小化"><Minus size={16} /></button>
          <button className="win-btn" aria-label={maximized ? '还原窗口' : '最大化'} onClick={onToggleMaximize} title={maximized ? '还原' : '最大化'}>
            {maximized ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
          <button className="win-btn close" aria-label="退出程序" onClick={onCloseWindow} title="退出"><X size={17} /></button>
        </div>
      </div>
    </>
  );
}
