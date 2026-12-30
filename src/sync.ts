/* ==========================================================================
   配置同步（Phase 3 · P2）——本地文件版，无云端、无服务器、无账号。
   --------------------------------------------------------------------------
   一个同步文件 = 一份 JSON，包含本机全部用户状态：
     settings（settings.json 里的 Config）、参数预设、收藏目标、最近目标、
     会话快照、主题 / 动效偏好。
   用户自己保存这个文件、自己带到另一台电脑上导入——这个文件就是同步方式。
   真正的云端同步需要服务器 + 账号，本版本不做（见 CHANGES.md）。

   密钥处理（关键）：
   - 默认导出时，告警密钥（通用 webhook、钉钉、企业微信、Telegram token +
     chat_id）一律剔除，导出的文件里不含任何密钥；
   - 只有用户在导出对话框里主动勾选「包含告警密钥」才会带上，且文件里是
     明文——对话框会明确提醒「请妥善保管，不要发给他人」；
   - 界面、toast、日志里永远不打印密钥原文（沿用 Modals.tsx 的脱敏约定）。
   ========================================================================== */

import { DEFAULT_CONFIG, FAV_KEY, RECENT_KEY, loadHostList, loadPresets, type Config, type Preset } from './types';
import { SNAPSHOT_KEY, loadSnapshots, type SessionSnapshot } from './Sessions';
import { MOTION_KEY, THEME_KEY, type MotionMode, type ThemeMode } from './theme';

export const SYNC_KIND = 'atkkping-sync';
export const SYNC_FORMAT_VERSION = 1;
export const SYNC_BACKUP_KEY = 'atkk_sync_backup_v1';

/* 告警密钥字段：导出时默认剔除；导入时缺失 = 保留本机原值（不清空）。 */
export const SECRET_ALERT_FIELDS = ['webhook', 'dingtalkUrl', 'dingtalkSecret', 'wecomUrl', 'telegramBotToken', 'telegramChatId'] as const;

export type SyncBundle = {
  kind: typeof SYNC_KIND;
  formatVersion: number;
  appVersion: string;
  exportedAt: string; // ISO 时间戳
  secretsIncluded: boolean; // true = 本文件含明文告警密钥，请妥善保管
  settings: Config;
  presets: Preset[];
  favourites: string[];
  recentHosts: string[];
  snapshots: SessionSnapshot[];
  theme?: ThemeMode;
  motion?: MotionMode;
};

export type SyncState = {
  config: Config;
  presets: Preset[];
  favourites: string[];
  recentHosts: string[];
  snapshots: SessionSnapshot[];
  themeMode: ThemeMode;
  motionMode: MotionMode;
  appVersion: string;
};

/** 从当前运行态收集一份完整状态（localStorage 部分直接读，和 App.tsx 同源）。 */
export function collectSyncState(config: Config, themeMode: ThemeMode, motionMode: MotionMode, appVersion: string): SyncState {
  return {
    config,
    presets: loadPresets(),
    favourites: loadHostList(FAV_KEY),
    recentHosts: loadHostList(RECENT_KEY),
    snapshots: loadSnapshots(),
    themeMode,
    motionMode,
    appVersion,
  };
}

function stripSecrets(cfg: Config): Config {
  const alert = { ...cfg.alert };
  SECRET_ALERT_FIELDS.forEach((k) => { (alert as any)[k] = ''; });
  return { ...cfg, alert };
}

/** 生成同步文件内容。includeSecrets=false（默认）时密钥字段为空字符串。 */
export function buildSyncBundle(state: SyncState, includeSecrets: boolean): SyncBundle {
  return {
    kind: SYNC_KIND,
    formatVersion: SYNC_FORMAT_VERSION,
    appVersion: state.appVersion || '',
    exportedAt: new Date().toISOString(),
    secretsIncluded: includeSecrets,
    settings: includeSecrets ? state.config : stripSecrets(state.config),
    presets: state.presets,
    favourites: state.favourites,
    recentHosts: state.recentHosts,
    snapshots: state.snapshots,
    theme: state.themeMode,
    motion: state.motionMode,
  };
}

export function serializeBundle(bundle: SyncBundle): string {
  return JSON.stringify(bundle, null, 2);
}

/* ---------------- 校验与导入 ---------------- */

export type ParseResult =
  | { ok: true; bundle: SyncBundle; legacy: false }
  | { ok: true; bundle: SyncBundle; legacy: true; legacyNote: string }
  | { ok: false; error: string };

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function isStrList(v: unknown): v is string[] {
  return Array.isArray(v) && v.every((x) => typeof x === 'string');
}

function isPresetList(v: unknown): v is Preset[] {
  return Array.isArray(v) && v.every((p) => isObj(p) && typeof p.name === 'string' && isObj(p.cfg));
}

function isSnapshotList(v: unknown): v is SessionSnapshot[] {
  return Array.isArray(v) && v.every((s) => isObj(s) && typeof s.id === 'string');
}

/**
 * 校验同步文件。拒绝：不是 JSON、不是同步文件、版本号未知/不兼容、结构损坏。
 * 兼容旧版：没有 kind 字段、但长得像 settings.json（纯 Config）的文件，按
 * 「旧版仅设置」导入，只含 settings，其余列表留空（不覆盖本机列表）。
 */
export function parseSyncBundle(text: string): ParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: '文件不是有效的 JSON，请确认选择的是 AtkkPing 同步文件（.json）。' };
  }
  if (!isObj(raw)) return { ok: false, error: '文件内容不是一个 JSON 对象，无法导入。' };

  // 旧版 settings.json：只有 Config 字段，没有 kind/formatVersion
  if (raw.kind === undefined && raw.formatVersion === undefined) {
    const cfg = sanitizeImportedConfig(raw);
    if (cfg === null) {
      return { ok: false, error: '这不是 AtkkPing 的配置文件：既不是同步文件，也不像旧版 settings.json。' };
    }
    const bundle: SyncBundle = {
      kind: SYNC_KIND,
      formatVersion: SYNC_FORMAT_VERSION,
      appVersion: '',
      exportedAt: '',
      secretsIncluded: false,
      settings: cfg,
      presets: [],
      favourites: [],
      recentHosts: [],
      snapshots: [],
    };
    return {
      ok: true, bundle, legacy: true,
      legacyNote: '这是旧版仅含设置的配置文件（settings.json），只会导入探测参数与告警设置；预设、收藏、最近目标与快照不受影响。',
    };
  }

  if (raw.kind !== SYNC_KIND) {
    return { ok: false, error: `这不是 AtkkPing 同步文件（kind=${typeof raw.kind === 'string' ? raw.kind : '缺失'}），请确认文件来源。` };
  }
  if (typeof raw.formatVersion !== 'number' || !Number.isInteger(raw.formatVersion)) {
    return { ok: false, error: '同步文件缺少有效的 formatVersion，无法判断版本，已拒绝导入。' };
  }
  if (raw.formatVersion > SYNC_FORMAT_VERSION) {
    return { ok: false, error: `同步文件版本为 v${raw.formatVersion}，比当前程序支持的 v${SYNC_FORMAT_VERSION} 更新。请先升级 AtkkPing 再导入。` };
  }
  if (raw.formatVersion < 1) {
    return { ok: false, error: `同步文件版本 v${raw.formatVersion} 未知，已拒绝导入。` };
  }
  if (!isObj(raw.settings)) return { ok: false, error: '同步文件损坏：settings 不是一个对象。' };
  const settings = sanitizeImportedConfig(raw.settings);
  if (settings === null) return { ok: false, error: '同步文件损坏：settings 无法识别为有效的探测配置。' };
  if (raw.presets !== undefined && !isPresetList(raw.presets)) return { ok: false, error: '同步文件损坏：presets 格式不正确。' };
  if (raw.favourites !== undefined && !isStrList(raw.favourites)) return { ok: false, error: '同步文件损坏：favourites 格式不正确。' };
  if (raw.recentHosts !== undefined && !isStrList(raw.recentHosts)) return { ok: false, error: '同步文件损坏：recentHosts 格式不正确。' };
  if (raw.snapshots !== undefined && !isSnapshotList(raw.snapshots)) return { ok: false, error: '同步文件损坏：snapshots 格式不正确。' };
  if (raw.theme !== undefined && !['amber', 'celadon', 'light', 'dark', 'auto'].includes(raw.theme as string)) {
    return { ok: false, error: '同步文件损坏：theme 取值不正确。' };
  }
  if (raw.motion !== undefined && !['off', 'light'].includes(raw.motion as string)) {
    return { ok: false, error: '同步文件损坏：motion 取值不正确。' };
  }

  return {
    ok: true,
    legacy: false,
    bundle: {
      kind: SYNC_KIND,
      formatVersion: raw.formatVersion,
      appVersion: typeof raw.appVersion === 'string' ? raw.appVersion : '',
      exportedAt: typeof raw.exportedAt === 'string' ? raw.exportedAt : '',
      secretsIncluded: raw.secretsIncluded === true,
      settings,
      presets: isPresetList(raw.presets) ? raw.presets : [],
      favourites: isStrList(raw.favourites) ? raw.favourites : [],
      recentHosts: isStrList(raw.recentHosts) ? raw.recentHosts : [],
      snapshots: isSnapshotList(raw.snapshots) ? raw.snapshots : [],
      theme: typeof raw.theme === 'string' ? (raw.theme as ThemeMode) : undefined,
      motion: typeof raw.motion === 'string' ? (raw.motion as MotionMode) : undefined,
    },
  };
}

/* ---------------- 导入清洗：只接受已知字段，类型不对就回退默认值 ---------------- */

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}
function str(v: unknown, fallback = ''): string {
  return typeof v === 'string' ? v : fallback;
}
function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

/**
 * 把任意对象清洗成合法 Config；无法识别时返回 null（调用方拒绝导入）。
 * 密钥字段缺失/为空时填 ''，调用方在应用时用本机原值补回，绝不因导入清空密钥。
 */
export function sanitizeImportedConfig(raw: unknown): Config | null {
  if (!isObj(raw)) return null;
  // 至少要有一个可识别的 Config 字段，否则当作「不是配置文件」
  const known = ['host', 'interval', 'count', 'ttl', 'dataSize', 'alert', 'logSettings'];
  if (!known.some((k) => k in raw)) return null;
  const d = DEFAULT_CONFIG;
  const alertRaw = isObj(raw.alert) ? raw.alert : {};
  const channel = alertRaw.channel;
  const stopOnRaw = isObj(raw.stopOn) ? raw.stopOn : {};
  const stopAfterRaw = isObj(raw.stopAfterSeconds) ? raw.stopAfterSeconds : {};
  const logRaw = isObj(raw.logSettings) ? raw.logSettings : {};
  const uiRaw = isObj(raw.ui) ? raw.ui : {};
  return {
    host: str(raw.host),
    sourceIp: str(raw.sourceIp),
    interval: num(raw.interval, d.interval),
    ignoreInterval: bool(raw.ignoreInterval, d.ignoreInterval),
    count: num(raw.count, d.count),
    forever: bool(raw.forever, d.forever),
    stopOn: {
      enabled: bool(stopOnRaw.enabled, d.stopOn.enabled),
      count: num(stopOnRaw.count, d.stopOn.count),
      mode: stopOnRaw.mode === 'consecutive' || stopOnRaw.mode === 'total' ? stopOnRaw.mode : d.stopOn.mode,
    },
    stopAfterSeconds: {
      enabled: bool(stopAfterRaw.enabled, d.stopAfterSeconds.enabled),
      seconds: num(stopAfterRaw.seconds, d.stopAfterSeconds.seconds),
    },
    stopOnError: bool(raw.stopOnError, d.stopOnError),
    alert: {
      enabled: bool(alertRaw.enabled, d.alert.enabled),
      lossPct: num(alertRaw.lossPct, d.alert.lossPct),
      rttMs: num(alertRaw.rttMs, d.alert.rttMs),
      cooldownSec: num(alertRaw.cooldownSec, d.alert.cooldownSec),
      webhook: str(alertRaw.webhook),
      channel: channel === 'generic' || channel === 'dingtalk' || channel === 'wecom' || channel === 'telegram' ? channel : d.alert.channel,
      dingtalkUrl: str(alertRaw.dingtalkUrl),
      dingtalkSecret: str(alertRaw.dingtalkSecret),
      wecomUrl: str(alertRaw.wecomUrl),
      telegramBotToken: str(alertRaw.telegramBotToken),
      telegramChatId: str(alertRaw.telegramChatId),
      exportLines: num(alertRaw.exportLines, d.alert.exportLines),
    },
    logEnabled: bool(raw.logEnabled, d.logEnabled),
    ttl: num(raw.ttl, d.ttl),
    dataSize: num(raw.dataSize, d.dataSize),
    df: bool(raw.df, d.df),
    dataSizeMode: raw.dataSizeMode === 'fixed' || raw.dataSizeMode === 'random' || raw.dataSizeMode === 'incremental' ? raw.dataSizeMode : d.dataSizeMode,
    rangeFrom: num(raw.rangeFrom, d.rangeFrom),
    rangeTo: num(raw.rangeTo, d.rangeTo),
    repeatPerSize: num(raw.repeatPerSize, d.repeatPerSize),
    logSettings: {
      enabled: bool(logRaw.enabled, d.logSettings.enabled),
      recordTooLate: bool(logRaw.recordTooLate, d.logSettings.recordTooLate),
      overAveragePct: num(logRaw.overAveragePct, d.logSettings.overAveragePct),
      mode: logRaw.mode === 'full' || logRaw.mode === 'small' || logRaw.mode === 'error' ? logRaw.mode : d.logSettings.mode,
      timestampFormat: str(logRaw.timestampFormat, d.logSettings.timestampFormat),
    },
    ui: {
      paramsOpen: bool(uiRaw.paramsOpen, d.ui.paramsOpen),
      stopOpen: bool(uiRaw.stopOpen, d.ui.stopOpen),
      alertOpen: bool(uiRaw.alertOpen, false),
      mode: typeof uiRaw.mode === 'string' ? uiRaw.mode : undefined,
    },
  };
}

export type ImportMode = 'replace' | 'merge';

function unionStr(a: string[], b: string[], limit = 8): string[] {
  const out: string[] = [];
  for (const x of [...a, ...b]) {
    const s = x.trim();
    if (s && !out.includes(s)) out.push(s);
    if (out.length >= limit) break;
  }
  return out;
}

/**
 * 把 bundle 合并进当前状态，返回应用后的新状态（调用方再写回各处持久化）。
 * - replace（默认）：设置与各列表全部以文件为准；
 * - merge：列表按并集合并（预设按 name 去重、文件优先），设置只覆盖文件中
 *   明确给出的字段（以清洗后的 bundle.settings 为准，但 host 为空时保留本机）。
 * - 两种模式下，文件中密钥字段为空时一律保留本机原值，绝不清空密钥。
 */
export function applyBundleToState(current: SyncState, bundle: SyncBundle, mode: ImportMode): SyncState {
  const keepSecrets = (incoming: Config): Config => {
    const alert = { ...incoming.alert };
    SECRET_ALERT_FIELDS.forEach((k) => {
      if (!((incoming.alert as any)[k] as string)) (alert as any)[k] = (current.config.alert as any)[k];
    });
    return { ...incoming, alert };
  };

  if (mode === 'merge') {
    const mergedPresets: Preset[] = [...bundle.presets];
    for (const p of current.presets) if (!mergedPresets.some((x) => x.name === p.name)) mergedPresets.push(p);
    return {
      ...current,
      config: keepSecrets({
        ...current.config,
        ...bundle.settings,
        stopOn: { ...current.config.stopOn, ...bundle.settings.stopOn },
        stopAfterSeconds: { ...current.config.stopAfterSeconds, ...bundle.settings.stopAfterSeconds },
        alert: { ...current.config.alert, ...bundle.settings.alert },
        logSettings: { ...current.config.logSettings, ...bundle.settings.logSettings },
        ui: { ...current.config.ui, ...bundle.settings.ui },
        // 合并时不让空 host 覆盖本机正在用的目标
        host: bundle.settings.host ? bundle.settings.host : current.config.host,
      }),
      presets: mergedPresets,
      favourites: unionStr(bundle.favourites, current.favourites),
      recentHosts: unionStr(bundle.recentHosts, current.recentHosts),
      snapshots: [...bundle.snapshots, ...current.snapshots.filter((s) => !bundle.snapshots.some((x) => x.id === s.id))].slice(0, 10),
      themeMode: bundle.theme || current.themeMode,
      motionMode: bundle.motion || current.motionMode,
    };
  }

  return {
    ...current,
    config: keepSecrets(bundle.settings),
    presets: bundle.presets,
    favourites: bundle.favourites.slice(0, 8),
    recentHosts: bundle.recentHosts.slice(0, 8),
    snapshots: bundle.snapshots.slice(0, 10),
    themeMode: bundle.theme || current.themeMode,
    motionMode: bundle.motion || current.motionMode,
  };
}

/* ---------------- 导入前备份 ---------------- */

/** 导入前把当前状态存为一份备份（localStorage + 可下载的文本），防误覆盖。 */
export function stashBackup(state: SyncState): string {
  const text = serializeBundle(buildSyncBundle(state, false));
  try { localStorage.setItem(SYNC_BACKUP_KEY, text); } catch {}
  return text;
}

export function loadBackupText(): string | null {
  try { return localStorage.getItem(SYNC_BACKUP_KEY); } catch { return null; }
}

export function readPersistedThemeMotion(): { themeMode: ThemeMode; motionMode: MotionMode } {
  let themeMode: ThemeMode = 'amber';
  let motionMode: MotionMode = 'light';
  try {
    const t = localStorage.getItem(THEME_KEY);
    if (t === 'amber' || t === 'celadon' || t === 'light' || t === 'dark' || t === 'auto') themeMode = t;
    const m = localStorage.getItem(MOTION_KEY);
    if (m === 'off' || m === 'light') motionMode = m;
  } catch {}
  return { themeMode, motionMode };
}
