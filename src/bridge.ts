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
  window.chrome.webview.addEventListener('message', (e: any) => {
    try {
      const data = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
      if (!data || !data.type) return;
      listeners.forEach((cb) => cb(data));
    } catch {}
  });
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
    exportCsv: async (tsFormat) => JSON.parse(sync.ExportCsv(tsFormat || 'yyyy-MM-dd HH:mm:ss.fff')),
    exportText: async (text, fileName) => JSON.parse(sync.ExportText(text, fileName || 'AtkkPing-output.txt')),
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
  getVersion: async () => '1.1.0',
  getInterfaces: async () => [],
  getGateway: async () => '192.168.1.1',
  isAdmin: async () => false,
  relaunchAsAdmin: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  exportCsv: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  exportText: async () => ({ ok: false, error: '未检测到宿主运行时' }),
});
