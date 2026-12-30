/* ==========================================================================
   定时任务（Phase 3 · P2）
   - 纯逻辑，与 React / 桥接无关，可在 node 里单测（见 CHANGES.md 的 smoke 办法）。
   - 调度只在 GUI/WebView2 应用打开时生效：靠应用内的 setInterval 计时器触发。
     应用关闭（或 --cli 模式）时不运行任何定时任务 —— CLI 入口在 host/Program.cs
     的 Main() 里直接走 RunCli，根本不加载前端，所以定时逻辑碰不到它。
   - 持久化：主存 localStorage（与预设 atkk_presets_v1 / 快照 atkk_snapshots_v1
     同一做法，即时可用、离线可用）；App 在保存配置时把同一份 schedules 塞进
     传给 atkk.saveConfig 的对象，宿主原样合并进 %APPDATA%\AtkkPingHeroUI\
     settings.json（LoadConfig 读回时再带回来）。不改宿主，不新增存储位置。
   ========================================================================== */

import type { Config } from './types';
import { validateHost } from './types';

export type ScheduleKind = 'icmp' | 'multi' | 'http';
export type ScheduleTrigger =
  | { type: 'daily'; time: string } /* 'HH:MM' 本地时间，每天一次 */
  | { type: 'interval'; minutes: number }; /* 每 N 分钟一次 */

export type ScheduleLastRun = {
  at: string; /* ISO */
  ok: boolean;
  skipped?: boolean;
  reason?: string;
  loss?: number;
  avg?: number | null;
  sent?: number;
  received?: number;
  target?: string;
  snapshotId?: string;
};

export type Schedule = {
  id: string;
  name: string;
  kind: ScheduleKind;
  enabled: boolean;
  trigger: ScheduleTrigger;
  /** icmp/http：单个目标（http 可带端口与路径，见 httpPort/httpPath）；multi：多个目标 */
  targets: string[];
  count: number; /* 每轮探测次数（有限轮次，定时任务永不设 forever） */
  intervalMs: number;
  timeoutMs: number;
  httpProtocol: 'http' | 'https';
  httpPort: number;
  httpPath: string;
  /** 失败时走现有告警通道（icmp/multi 由宿主 MaybeAlert 发；http 见 engine 注释） */
  alertOnFailure: boolean;
  createdAt: string; /* ISO */
  lastRunAt?: string; /* ISO */
  lastRun?: ScheduleLastRun;
};

export const SCHEDULE_KEY = 'atkk_schedules_v1';
export const MAX_SCHEDULES = 20;
export const MIN_INTERVAL_MINUTES = 1;
export const MAX_INTERVAL_MINUTES = 60 * 24 * 7; /* 1 周 */
export const MAX_TARGETS_MULTI = 64; /* 与 MultiPanel 上限一致 */
export const DEFAULT_COUNT = 4;

export function newScheduleId(): string {
  return `sch${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function blankSchedule(kind: ScheduleKind = 'icmp', host = ''): Schedule {
  return {
    id: newScheduleId(),
    name: '',
    kind,
    enabled: true,
    trigger: { type: 'daily', time: '08:00' },
    targets: host ? [host] : [''],
    count: DEFAULT_COUNT,
    intervalMs: 1000,
    timeoutMs: 1000,
    httpProtocol: 'https',
    httpPort: 443,
    httpPath: '/',
    alertOnFailure: false,
    createdAt: new Date().toISOString(),
  };
}

/* ---------------- 校验 ---------------- */

export function validateSchedule(s: Schedule): string {
  if (!s.name.trim() && s.targets.every((t) => !t.trim())) return '请填写任务名称或目标';
  const targets = s.targets.map((t) => t.trim()).filter(Boolean);
  if (!targets.length) return '请填写至少一个目标主机';
  if (s.kind === 'multi' && targets.length > MAX_TARGETS_MULTI) return `多目标最多 ${MAX_TARGETS_MULTI} 个`;
  if (s.kind !== 'multi' && targets.length > 1) return '单目标任务只能填一个主机';
  for (const t of targets) {
    const err = validateHost(t);
    if (err) return `目标「${t}」无效：${err}`;
  }
  if (!(s.count >= 1 && s.count <= 9999)) return '探测次数需在 1 ~ 9999 之间';
  if (!(s.intervalMs >= 50 && s.intervalMs <= 60000)) return '探测间隔需在 50 ~ 60000 ms 之间';
  if (!(s.timeoutMs >= 100 && s.timeoutMs <= 60000)) return '超时需在 100 ~ 60000 ms 之间';
  if (s.trigger.type === 'daily') {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.trigger.time)) return '每天执行时间需为 HH:MM（00:00 ~ 23:59）';
  } else {
    if (!(s.trigger.minutes >= MIN_INTERVAL_MINUTES && s.trigger.minutes <= MAX_INTERVAL_MINUTES))
      return `间隔需在 ${MIN_INTERVAL_MINUTES} ~ ${MAX_INTERVAL_MINUTES} 分钟之间`;
  }
  if (s.kind === 'http') {
    if (!(s.httpPort >= 1 && s.httpPort <= 65535)) return 'HTTP 端口需在 1 ~ 65535 之间';
    if (!s.httpPath.startsWith('/')) return 'HTTP 路径需以 / 开头';
  }
  return '';
}

/* ---------------- 下次执行时间（纯函数，本地时区） ---------------- */

/** 每天 HH:MM 的下一次出现时刻；若今天该时刻已过，则明天同一时刻。 */
export function nextDaily(time: string, from: Date): Date {
  const [h, m] = time.split(':').map(Number);
  const d = new Date(from);
  d.setHours(h, m, 0, 0);
  if (d.getTime() <= from.getTime()) d.setDate(d.getDate() + 1);
  return d;
}

/**
 * 下次执行时间。
 * - daily：下一次 HH:MM。
 * - interval：以上次执行（lastRunAt）+ 间隔为准；从未跑过则从现在起 + 间隔；
 *   若已过期（应用关了一阵子刚打开），返回现在 —— 计时器下一轮即触发，不补跑
 *   中间错过的轮次（避免开机后连发 N 次）。
 */
export function computeNextRun(s: Schedule, from: Date = new Date()): Date | null {
  if (!s.enabled) return null;
  if (s.trigger.type === 'daily') return nextDaily(s.trigger.time, from);
  const intervalMs = s.trigger.minutes * 60 * 1000;
  if (!s.lastRunAt) return new Date(from.getTime() + intervalMs);
  const due = new Date(new Date(s.lastRunAt).getTime() + intervalMs);
  return due.getTime() <= from.getTime() ? new Date(from.getTime()) : due;
}

export function isDue(s: Schedule, now: Date = new Date()): boolean {
  if (!s.enabled) return false;
  const next = computeNextRun(s, now);
  return !!next && next.getTime() <= now.getTime();
}

/* ---------------- 展示 ---------------- */

export function scheduleLabel(s: Schedule): string {
  return s.name.trim() || `${kindLabel(s.kind)} · ${s.targets.filter(Boolean).join(', ') || '未填目标'}`;
}

export function kindLabel(kind: ScheduleKind): string {
  return kind === 'icmp' ? 'ICMP' : kind === 'multi' ? '多目标' : 'HTTP(S)';
}

export function triggerLabel(s: Schedule): string {
  return s.trigger.type === 'daily' ? `每天 ${s.trigger.time}` : `每 ${s.trigger.minutes} 分钟`;
}

export function formatNextRun(d: Date | null): string {
  if (!d) return '已停用';
  try {
    return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  } catch { return d.toISOString(); }
}

/* ---------------- 持久化（localStorage 为主） ---------------- */

export function loadSchedules(): Schedule[] {
  try {
    const arr = JSON.parse(localStorage.getItem(SCHEDULE_KEY) || '[]');
    if (!Array.isArray(arr)) return [];
    return arr.filter((s) => s && typeof s.id === 'string' && typeof s.kind === 'string').map((s) => ({
      ...blankSchedule('icmp'),
      ...s,
      targets: Array.isArray(s.targets) && s.targets.length ? s.targets : [''],
    }));
  } catch { return []; }
}

export function saveSchedules(list: Schedule[]): void {
  try { localStorage.setItem(SCHEDULE_KEY, JSON.stringify(list.slice(0, MAX_SCHEDULES))); } catch {}
}

/** 从 settings.json 读回的原始对象里提取 schedules（App 的 loadConfig 分支用）。 */
export function parseSchedulesFromSettings(saved: any): Schedule[] {
  try {
    const arr = saved && Array.isArray(saved.schedules) ? saved.schedules : [];
    if (!arr.length) return [];
    return arr.filter((s: any) => s && typeof s.id === 'string').map((s: any) => ({
      ...blankSchedule('icmp'),
      ...s,
      targets: Array.isArray(s.targets) && s.targets.length ? s.targets : [''],
    }));
  } catch { return []; }
}

/* ---------------- 探测配置（复用各面板传给 atkk.start 的形状） ---------------- */

/**
 * 把一条定时任务翻译成 atkk.start(cfg) 的参数。
 * - icmp：复用当前 Config（TTL/数据量/源网卡等都跟主界面一致），只覆盖目标与次数，
 *   且强制 forever=false、stopOn/stopAfterSeconds 不启用（定时轮次必须自己结束，
 *   否则下一轮永远等不到；告警阈值仍走 config.alert，宿主 MaybeAlert 照常发）。
 * - multi：与 MultiPanel.go 相同的形状。
 * - http：与 HttpPanel.go 相同的形状；alert 字段宿主 RunHttp 目前不消费（见
 *   CHANGES.md），前端 engine 在收尾时按阈值自行 toast/记失败，不假装已推送。
 */
export function buildProbeConfig(s: Schedule, base: Config): any {
  const target = (s.targets[0] || '').trim();
  if (s.kind === 'multi') {
    return {
      mode: 'multi',
      targets: s.targets.map((t) => t.trim()).filter(Boolean),
      interval: s.intervalMs,
      timeout: s.timeoutMs,
      forever: false,
      count: s.count,
      alert: s.alertOnFailure
        ? { enabled: true, lossPct: base.alert.lossPct, rttMs: base.alert.rttMs, cooldownSec: base.alert.cooldownSec }
        : { enabled: false },
    };
  }
  if (s.kind === 'http') {
    return {
      mode: s.httpProtocol,
      host: target,
      port: s.httpPort,
      path: s.httpPath || '/',
      interval: s.intervalMs,
      timeout: Math.max(s.timeoutMs, 300),
      count: s.count,
      forever: false,
      sourceIp: base.sourceIp,
      tlsInsecure: false,
      alert: s.alertOnFailure
        ? { enabled: true, lossPct: base.alert.lossPct, rttMs: base.alert.rttMs, cooldownSec: base.alert.cooldownSec }
        : { enabled: false },
    };
  }
  return {
    ...base,
    host: target,
    count: s.count,
    forever: false,
    stopOn: { ...base.stopOn, enabled: false },
    stopAfterSeconds: { ...base.stopAfterSeconds, enabled: false },
    alert: s.alertOnFailure ? base.alert : { ...base.alert, enabled: false },
  };
}

/** 按全局告警阈值判定一次收尾统计是否算“失败”（供 http 等宿主不发告警的模式用）。 */
export function isFailureResult(loss: number, avg: number | null, alert: Config['alert']): boolean {
  if (loss >= alert.lossPct) return true;
  if (avg !== null && avg >= alert.rttMs) return true;
  return false;
}
