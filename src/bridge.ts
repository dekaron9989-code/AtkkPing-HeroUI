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
  getVersion: async () => '1.0.0',
});
