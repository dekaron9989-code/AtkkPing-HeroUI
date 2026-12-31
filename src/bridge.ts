export type BridgeApi = {
  start: (config: any) => Promise<{ ok: boolean; error?: string }>;
  stop: () => Promise<boolean>;
  onEvent: (cb: (payload: any) => void) => () => void;
  minimize: () => void;
  toggleMaximize: () => void;
  close: () => void;
  isMaximized: () => Promise<boolean>;
  onMaximizedChange: (cb: (v: boolean) => void) => () => void;
  loadConfig: () => Promise<any>;
  saveConfig: (config: any) => Promise<boolean>;
  exeDir: () => Promise<string>;
  openLogFolder: () => Promise<string>;
  getLocalIp: () => Promise<string>;
  getVersion: () => Promise<string>;
  getInterfaces: () => Promise<{ name: string; description: string; ip: string; index?: number }[]>;
  getGateway: () => Promise<string>;
  isAdmin: () => Promise<boolean>;
  relaunchAsAdmin: () => Promise<{ ok: boolean; error?: string }>;
  exportCsv: (tsFormat: string) => Promise<{ ok: boolean; path?: string; count?: number; error?: string; canceled?: boolean }>;
  exportText: (text: string, fileName: string) => Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>;
  exportAny: (text: string, fileName: string, filter: string) => Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>;
  probeMtu: (host: string, from: number, to: number, timeout: number) => { ok: boolean; payload?: number; mtu?: number; error?: string };
  saveSession: (meta: any) => Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>;
  loadSession: () => Promise<{ ok: boolean; records?: any[]; meta?: any; savedAt?: string; error?: string; canceled?: boolean }>;
  miniToggle: (show: boolean) => void;
  setMini: (host: string, lossText: string, rttText: string) => void;
  testAlert: () => void;
  /* 告警通道测试：按通道发一条测试消息，结果由宿主 alertTest 事件带 requestId 回执 */
  testAlertChannel: (channel: string, alertCfg: any) => Promise<{ ok: boolean; error?: string }>;
  lookupIp: (ip: string) => Promise<any>;
  exportConfig: () => Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>;
  importConfig: () => Promise<{ ok: boolean; path?: string; error?: string; canceled?: boolean }>;
  checkUpdate: () => Promise<{ ok: boolean; current?: string; latest?: string; hasNew?: boolean; url?: string; asset?: string; assetSize?: number; sha256?: string; verified?: boolean; notice?: string; error?: string }>;
  downloadUpdate: (url: string, sha256?: string, assetSize?: number) => Promise<{ ok: boolean; file?: string; size?: number; sha256?: string; error?: string }>;
  applyUpdate: (file: string, sha256?: string) => void;
  updTrace: (msg: string) => void;
};

declare global {
  interface Window {
    chrome?: any;
    atkk?: any;
  }
}

function createWebView2Bridge(): BridgeApi | null {
  const sync = window.chrome?.webview?.hostObjects?.sync?.atkk;
  if (!sync) return null;
  const listeners = new Set<(p: any) => void>();
  const pending = new Map<string, (r: any) => void>();
  const pendingSession = new Map<string, (r: any) => void>();
  const pendingGeo = new Map<string, (r: any) => void>();
  const pendingMisc = new Map<string, (r: any) => void>();
  const pendingAlertTest = new Map<string, (r: any) => void>();

  /* 事件按帧合并：网段 / 批量模式一轮会产生数百条消息，逐条回调会让每个面板
     各自 setState，一帧内重复渲染多次。攒到下一帧统一派发，交给 React 批量更新。 */
  const queue: any[] = [];
  let scheduled = false;
  const flush = () => {
    scheduled = false;
    const batch = queue.splice(0, queue.length);
    for (const data of batch) listeners.forEach((cb) => cb(data));
  };

  window.chrome.webview.addEventListener('message', (e: any) => {
    let data: any;
    try { data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
    if (!data || !data.type) return;
    // 异步导出的回执按 requestId 直接交给等待方，不进入业务事件流
    if (data.type === 'export' && data.requestId) {
      const done = pending.get(data.requestId);
      if (done) { pending.delete(data.requestId); done(data); return; }
    }
    if (data.type === 'geo' && data.requestId) {
      const done = pendingGeo.get(data.requestId);
      if (done) { pendingGeo.delete(data.requestId); done(data); return; }
    }
    if (data.type === 'update' && data.requestId) {
      const done = pendingMisc.get(data.requestId);
      if (done) { pendingMisc.delete(data.requestId); done(data); return; }
    }
    if (data.type === 'sessionFile' && data.requestId) {
      const done = pendingSession.get(data.requestId);
      if (done) { pendingSession.delete(data.requestId); done(data); return; }
    }
    if (data.type === 'alertTest' && data.requestId) {
      const done = pendingAlertTest.get(data.requestId);
      if (done) { pendingAlertTest.delete(data.requestId); done(data); return; }
    }
    queue.push(data);
    if (!scheduled) { scheduled = true; requestAnimationFrame(flush); }
  });

  let seq = 0;
  const callAsync = (method: string, args: any[]): Promise<any> => new Promise((resolve) => {
    const fn = (sync as any)[method];
    if (typeof fn !== 'function') { resolve({ ok: false, error: '当前宿主版本不支持该操作，请升级 exe' }); return; }
    const rid = 'x' + (++seq) + '-' + Date.now().toString(36);
    pending.set(rid, resolve);
    try { fn.apply(sync, args.concat([rid])); }
    catch (err: any) { pending.delete(rid); resolve({ ok: false, error: (err && err.message) || String(err) }); }
    setTimeout(() => {
      if (pending.has(rid)) { pending.delete(rid); resolve({ ok: false, error: '操作超时，请重试' }); }
    }, 120000);
  });

  const callJson = (method: string, args: any[]) => {
    const fn = (sync as any)[method];
    if (typeof fn !== 'function') return { ok: false, error: '当前宿主版本不支持该操作' };
    try { return JSON.parse(fn.apply(sync, args)); } catch { return { ok: false, error: '宿主返回内容无法解析' }; }
  };

  const hasAsyncExport = typeof (sync as any).ExportCsvAsync === 'function';

  return {
    start: async (config) => JSON.parse(sync.Start(JSON.stringify(config))),
    stop: async () => { sync.Stop(); return true; },
    onEvent: (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    minimize: () => sync.Minimize(),
    toggleMaximize: () => sync.ToggleMaximize(),
    close: () => sync.Close(),
    isMaximized: async () => !!sync.IsMaximized(),
    onMaximizedChange: (cb) => {
      const handler = (p: any) => { if (p?.type === 'maximized') cb(!!p.value); };
      listeners.add(handler);
      return () => listeners.delete(handler);
    },
    loadConfig: async () => JSON.parse(sync.LoadConfig() || '{}'),
    saveConfig: async (config) => { sync.SaveConfig(JSON.stringify(config)); return true; },
    exeDir: async () => sync.ExeDir(),
    openLogFolder: async () => { sync.OpenLogFolder(); return ''; },
    getLocalIp: async () => sync.LocalIp(),
    getVersion: async () => sync.Version(),
    getInterfaces: async () => JSON.parse(sync.GetInterfaces() || '[]'),
    getGateway: async () => sync.GetGateway(),
    isAdmin: async () => !!sync.Admin(),
    relaunchAsAdmin: async () => JSON.parse(sync.RelaunchAsAdmin()),
    exportCsv: async (tsFormat) => hasAsyncExport
      ? callAsync('ExportCsvAsync', [tsFormat || 'yyyy-MM-dd HH:mm:ss.fff'])
      : callJson('ExportCsv', [tsFormat || 'yyyy-MM-dd HH:mm:ss.fff']),
    exportText: async (text, fileName) => hasAsyncExport
      ? callAsync('ExportTextAsync', [text, fileName || 'AtkkPing-output.txt'])
      : callJson('ExportText', [text, fileName || 'AtkkPing-output.txt']),
    exportAny: async (text, fileName, filter) => typeof (sync as any).ExportAnyAsync === 'function'
      ? callAsync('ExportAnyAsync', [text, fileName || 'AtkkPing-output.txt', filter || ''])
      : callJson('ExportAny', [text, fileName || 'AtkkPing-output.txt', filter || '']),
    probeMtu: (host, from, to, timeout) => callJson('ProbeMtu', [host, from, to, timeout]),
    saveSession: async (meta) => callAsync('SaveSession', [JSON.stringify(meta || {})]),
    loadSession: () => new Promise((resolve) => {
      const fn = (sync as any).LoadSession;
      if (typeof fn !== 'function') { resolve({ ok: false, error: '当前宿主版本不支持载入会话' }); return; }
      const rid = 's' + (++seq) + '-' + Date.now().toString(36);
      pendingSession.set(rid, resolve);
      try { fn.call(sync, rid); }
      catch (err: any) { pendingSession.delete(rid); resolve({ ok: false, error: (err && err.message) || String(err) }); }
      setTimeout(() => {
        if (pendingSession.has(rid)) { pendingSession.delete(rid); resolve({ ok: false, error: '载入会话超时' }); }
      }, 300000);
    }),
    miniToggle: (show) => { try { sync.MiniToggle(!!show); } catch { } },
    setMini: (host, lossText, rttText) => { try { sync.SetMini(host || '', lossText || '', rttText || ''); } catch { } },
    testAlert: () => { try { sync.TestAlert(); } catch { } },
    testAlertChannel: (channel, alertCfg) => new Promise((resolve) => {
      const fn = (sync as any).TestAlertChannelAsync;
      if (typeof fn !== 'function') { resolve({ ok: false, error: '当前宿主版本不支持告警通道测试，请升级 exe' }); return; }
      const rid = 'a' + (++seq) + '-' + Date.now().toString(36);
      pendingAlertTest.set(rid, resolve);
      try { fn.call(sync, channel || '', JSON.stringify(alertCfg || {}), rid); }
      catch (err: any) { pendingAlertTest.delete(rid); resolve({ ok: false, error: (err && err.message) || String(err) }); }
      setTimeout(() => {
        if (pendingAlertTest.has(rid)) { pendingAlertTest.delete(rid); resolve({ ok: false, error: '测试发送超时，请检查网络或地址' }); }
      }, 30000);
    }),
    exportConfig: async () => callAsync('ExportConfigAsync', []),
    importConfig: async () => callAsync('ImportConfigAsync', []),
    downloadUpdate: (url, sha256, assetSize) => new Promise((resolve) => {
      const fn = (sync as any).DownloadUpdateAsync;
      if (typeof fn !== 'function') { resolve({ ok: false, file: '', error: '当前宿主不支持自动下载' }); return; }
      const rid = 'dl' + (++seq) + '-' + Date.now().toString(36);
      pendingMisc.set(rid, resolve);
      try { fn.call(sync, url, rid, sha256 || '', assetSize || 0); }
      catch (err: any) { pendingMisc.delete(rid); resolve({ ok: false, error: (err && err.message) || String(err) }); }
      setTimeout(() => {
        if (pendingMisc.has(rid)) { pendingMisc.delete(rid); resolve({ ok: false, error: '下载超时，请到 Releases 手动下载' }); }
      }, 300000);
    }),
    applyUpdate: (file, sha256) => { const fn = (sync as any).ApplyUpdate; if (typeof fn === 'function') fn.call(sync, file, sha256 || ''); },
    updTrace: (msg) => { try { const fn = (sync as any).UpdTrace; if (typeof fn === 'function') fn.call(sync, msg); } catch { } },
    checkUpdate: () => new Promise((resolve) => {
      const fn = (sync as any).CheckUpdateAsync;
      if (typeof fn !== 'function') { resolve({ ok: false, error: '当前宿主版本不支持版本检查' }); return; }
      const rid = 'u' + (++seq) + '-' + Date.now().toString(36);
      pendingMisc.set(rid, resolve);
      try { fn.call(sync, rid); }
      catch (err: any) { pendingMisc.delete(rid); resolve({ ok: false, error: (err && err.message) || String(err) }); }
      setTimeout(() => {
        if (pendingMisc.has(rid)) { pendingMisc.delete(rid); resolve({ ok: false, error: '检查更新超时，请检查网络或代理' }); }
      }, 30000);
    }),
    lookupIp: (ip) => new Promise((resolve) => {
      const fn = (sync as any).LookupIpAsync;
      if (typeof fn !== 'function') { resolve({ ok: false, error: '当前宿主版本不支持 IP 查询' }); return; }
      const rid = 'g' + (++seq) + '-' + Date.now().toString(36);
      pendingGeo.set(rid, resolve);
      try { fn.call(sync, ip || '', rid); }
      catch (err: any) { pendingGeo.delete(rid); resolve({ ok: false, error: (err && err.message) || String(err) }); }
      setTimeout(() => {
        if (pendingGeo.has(rid)) { pendingGeo.delete(rid); resolve({ ok: false, error: '查询超时，请检查网络' }); }
      }, 25000);
    }),
  };
}

export const atkk: BridgeApi = window.atkk || createWebView2Bridge() || ({
  start: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  stop: async () => false,
  onEvent: () => () => {},
  minimize: () => {},
  toggleMaximize: () => {},
  close: () => {},
  isMaximized: async () => false,
  onMaximizedChange: () => () => {},
  loadConfig: async () => ({}),
  saveConfig: async () => true,
  exeDir: async () => '',
  openLogFolder: async () => '',
  getLocalIp: async () => '127.0.0.1',
  getVersion: async () => '1.5.3',
  getInterfaces: async () => [],
  getGateway: async () => '192.168.1.1',
  isAdmin: async () => false,
  relaunchAsAdmin: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  exportCsv: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  exportText: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  exportAny: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  probeMtu: () => ({ ok: false, error: '未检测到宿主运行时' }),
  saveSession: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  loadSession: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  miniToggle: () => {},
  setMini: () => {},
  testAlert: () => {},
  testAlertChannel: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  lookupIp: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  exportConfig: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  importConfig: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  checkUpdate: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  updTrace: () => {},
  downloadUpdate: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  applyUpdate: () => {},
});
