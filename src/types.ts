/* Shared types, defaults and pure helpers for the App shell.
   Split out of src/App.tsx (Phase 2) with no behaviour change.
   localStorage keys are unchanged: atkk_presets_v1, atkk_fav_hosts_v1,
   atkk_recent_hosts_v1 (theme/motion keys live in src/theme.ts). */

export type UiState = { paramsOpen: boolean; stopOpen: boolean; alertOpen?: boolean; mode?: string };

export type Config = {
  host: string;
  sourceIp: string;
  interval: number;
  ignoreInterval: boolean;
  count: number;
  forever: boolean;
  stopOn: { enabled: boolean; count: number; mode: 'consecutive' | 'total' };
  stopAfterSeconds: { enabled: boolean; seconds: number };
  stopOnError: boolean;
  alert: {
    enabled: boolean; lossPct: number; rttMs: number; cooldownSec: number; webhook: string;
    /* Phase 2 alert channels: only the selected dingtalk/wecom/telegram fires; generic webhook always fires when set. Telegram needs token + chat_id, not a URL. */
    channel: 'generic' | 'dingtalk' | 'wecom' | 'telegram';
    dingtalkUrl: string; dingtalkSecret: string; wecomUrl: string; telegramBotToken: string; telegramChatId: string;
    /* Phase 3 · 钉钉加签 secret：只存本地 settings.json，UI 密码框、不显示、不记日志；
       签名由宿主（host/Program.cs DingTalkSign）在 C# 内算，不进前端 JS。 */
    exportLines: number;
  };
  logEnabled: boolean;
  ttl: number;
  dataSize: number;
  df: boolean;
  dataSizeMode: 'fixed' | 'random' | 'incremental';
  rangeFrom: number;
  rangeTo: number;
  repeatPerSize: number;
  logSettings: {
    enabled: boolean;
    recordTooLate: boolean;
    overAveragePct: number;
    mode: 'full' | 'small' | 'error';
    timestampFormat: string;
  };
  ui: UiState;
};

export type ErrorBuckets = {
  timeouts: number; unreachable: number; ttl: number;
  filtered: number; resolve: number; permission: number; other: number;
};

export type Stat = {
  sent: number; received: number; timeouts: number; errors: number;
  loss: number; min: number | null; max: number | null; avg: number | null;
  jitter: number | null; stddev: number | null;
  p50: number | null; p90: number | null; p95: number | null; p99: number | null;
  categories?: ErrorBuckets;
  start: string; elapsed: string; stop: string; sampleWindow?: number;
};

export type LineItem = { id: number; line: string; level: string; category?: string; seq?: number; rtt?: number; size?: number; tooLate?: boolean };

/* v1.4.5 · 参数预设：只存「探测参数」，站点/界面状态不进来 */
export type Preset = { id: string; name: string; cfg: Partial<Config> };
export const PRESET_KEY = 'atkk_presets_v1';
export const PRESET_FIELDS: (keyof Config)[] = [
  'interval', 'ignoreInterval', 'count', 'forever', 'ttl', 'dataSize', 'df',
  'dataSizeMode', 'rangeFrom', 'rangeTo', 'repeatPerSize', 'sourceIp',
  'stopOn', 'stopAfterSeconds', 'stopOnError',
];
export function loadPresets(): Preset[] {
  try {
    const j = JSON.parse(localStorage.getItem(PRESET_KEY) || '[]');
    return Array.isArray(j) ? j.filter((p) => p && typeof p.name === 'string') : [];
  } catch { return []; }
}

/* v2 · 常用目标收藏 + 最近目标（P0）：只存主机名/IP，不存探测参数 */
export const FAV_KEY = 'atkk_fav_hosts_v1';
export const RECENT_KEY = 'atkk_recent_hosts_v1';
export function loadHostList(key: string): string[] {
  try {
    const j = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(j) ? j.filter((x) => typeof x === 'string' && x.trim()) : [];
  } catch { return []; }
}
export function saveHostList(key: string, list: string[]) {
  try { localStorage.setItem(key, JSON.stringify(list.slice(0, 8))); } catch {}
}

export type HistoryPoint = { seq: number; rtt: number | null; size: number; t?: number }; /* Phase 2: t = Date.now() at reply, for Timeline time windows */

export const DEFAULT_CONFIG: Config = {
  host: '',
  sourceIp: '',
  interval: 1000,
  ignoreInterval: false,
  count: 4,
  forever: false,
  stopOn: { enabled: false, count: 1, mode: 'total' },
  stopAfterSeconds: { enabled: false, seconds: 4 },
  stopOnError: false,
  alert: { enabled: false, lossPct: 50, rttMs: 500, cooldownSec: 60, webhook: '', channel: 'generic', dingtalkUrl: '', dingtalkSecret: '', wecomUrl: '', telegramBotToken: '', telegramChatId: '', exportLines: 50 },
  logEnabled: false,
  ttl: 32,
  dataSize: 32,
  df: false,
  dataSizeMode: 'fixed',
  rangeFrom: 0,
  rangeTo: 1472,
  repeatPerSize: 1,
  logSettings: { enabled: true, recordTooLate: false, overAveragePct: 50, mode: 'small', timestampFormat: 'yyyy-MM-dd HH:mm:ss.fff' },
  ui: { paramsOpen: true, stopOpen: true },
};

export const EMPTY_STATS: Stat = {
  sent: 0, received: 0, timeouts: 0, errors: 0, loss: 0,
  min: null, max: null, avg: null, jitter: null, stddev: null,
  p50: null, p90: null, p95: null, p99: null,
  categories: { timeouts: 0, unreachable: 0, ttl: 0, filtered: 0, resolve: 0, permission: 0, other: 0 },
  start: '--', elapsed: '--', stop: '--',
};

export const TS_FORMATS: { value: string; label: string }[] = [
  { value: 'yyyy-MM-dd HH:mm:ss.fff', label: '2026-12-23 14:30:00.123' },
  { value: 'yyyy/MM/dd HH:mm:ss', label: '2026/12/23 14:30:00' },
  { value: 'HH:mm:ss.fff', label: '14:30:00.123' },
  { value: 'yyyyMMdd-HHmmss', label: '20261223-143000' },
];

export function num(v: string, fallback = 0) {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function ms2(v: number | null | undefined) {
  if (v === null || v === undefined) return '--';
  return Number(v).toFixed(2);
}
export function ms0(v: number | null | undefined) {
  if (v === null || v === undefined) return '--';
  return String(Math.round(Number(v)));
}

export function validateHost(raw: string) {
  const h = raw.trim();
  if (!h) return '请输入目标主机 IP 地址或主机名';
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (m) {
    const bad = [m[1], m[2], m[3], m[4]].some((seg) => Number(seg) > 255);
    return bad ? 'IPv4 每段需在 0~255 之间' : '';
  }
  if (h.includes(':')) {
    if (/^[0-9a-fA-F:]+$/.test(h) && h.split(':').length >= 3) return '';
    return 'IPv6 地址格式不正确';
  }
  const hostnameRe = /^(?=.{1,253}$)([a-zA-Z0-9_](?:[a-zA-Z0-9_-]{0,61}[a-zA-Z0-9])?\.)*[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/;
  if (!hostnameRe.test(h)) return '主机名格式不正确（示例：192.168.1.1 或 www.example.com）';
  return '';
}

export type CtxState = { x: number; y: number; line?: LineItem } | null;

export type Mode = 'icmp' | 'tcp' | 'http' | 'mtr' | 'batch' | 'subnet' | 'multi';

export type UpdateState = { phase: 'check' | 'down' | 'apply' | 'err'; pct: number; ver: string; msg?: string; speed?: number; src?: string } | null;

export type chromeWebview = { chrome?: any };
