import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Input, addToast } from '@heroui/react';
import { CalendarClock, Play, Plus, Trash2, X } from 'lucide-react';
import { atkk } from '../bridge';
import { addSnapshot } from '../Sessions';
import type { Config } from '../types';
import {
  SCHEDULE_KEY, MAX_SCHEDULES, blankSchedule, buildProbeConfig, computeNextRun,
  formatNextRun, isDue, kindLabel, loadSchedules, saveSchedules, scheduleLabel,
  triggerLabel, validateSchedule, isFailureResult,
  type Schedule, type ScheduleKind,
} from '../scheduler';

/* ==========================================================================
   定时任务面板 + 引擎（Phase 3 · P2）
   - 位置：主界面（ICMP 模式）工作区下方，紧贴「会话快照对比」—— 已有的面板位置，
     不改布局、不新增顶栏入口。其它模式（TCP/HTTP/多目标…）不重复挂载，避免
     两个计时器同时触发同一任务。
   - 引擎：应用内 setInterval（15s 一轮）检查到期任务。应用关闭后不运行，
     --cli 模式不加载前端，两者都不会触发 —— 见 src/scheduler.ts 头注释。
   - 并发守卫：同一时间只跑一个探测。手动探测进行中（App 的全局 status 为
     running，覆盖所有模式）时跳过本次，记 lastRun.skipped + reason
     'skipped, manual run in progress'，并把 lastRunAt 记为本次尝试时刻，
     使 interval 任务顺延到下一个间隔、daily 任务等明天，不会每 15s 刷屏。
     宿主 Start() 本身也有 runLock + 等旧线程退出，属第二道防线。
   - 收尾：监听桥接事件收齐本轮统计，写入 Phase 2 快照 atkk_snapshots_v1
     （与 SessionsPanel 同一格式/同一上限 10 条）。icmp/multi 的失败告警由宿主
     MaybeAlert 按 payload 里的 alert 配置发出；HTTP 宿主 RunHttp 目前不调
     MaybeAlert（host/Program.cs 仅 mtr/multi/icmp 三处调用），故 HTTP 失败只
     做界面 toast + 记入 lastRun，不假装已推送。
   ========================================================================== */

const TICK_MS = 15000;
const inputCls = { inputWrapper: 'h-8 min-h-8 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12.5px] !text-slate-800' };

type ActiveRun = {
  scheduleId: string;
  kind: ScheduleKind;
  modeKey: string; /* 事件 mode 匹配键：icmp / multi / http（http 与 https 同族） */
  startedAt: string;
  seenRunning: boolean;
  stats: { sent: number; received: number; loss: number; min: number | null; avg: number | null; p95: number | null } | null;
  multiRows: Record<string, { sent: number; recv: number; loss: number; avg: number | null }>;
  finishTimer: ReturnType<typeof setTimeout> | null;
};

function modeOf(kind: ScheduleKind): string {
  return kind === 'http' ? 'http' : kind;
}

export function SchedulesPanel({ schedules, setSchedules, isRunning, config, onStartProbe }: {
  schedules: Schedule[];
  setSchedules: (next: Schedule[]) => void;
  /** App 的全局探测状态（所有模式共用）：running 时定时任务一律跳过。 */
  isRunning: boolean;
  config: Config;
  /** App 提供的启动入口：icmp 会同步进主界面，multi/http 直接 atkk.start。 */
  onStartProbe: (s: Schedule) => Promise<{ ok: boolean; error?: string }>;
}) {
  const [open, setOpen] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const [draft, setDraft] = useState<Schedule>(() => blankSchedule('icmp'));
  const [activeId, setActiveId] = useState<string | null>(null);

  const schedulesRef = useRef(schedules);
  schedulesRef.current = schedules;
  const isRunningRef = useRef(isRunning);
  isRunningRef.current = isRunning;
  const activeRef = useRef<ActiveRun | null>(null);
  const onStartRef = useRef(onStartProbe);
  onStartRef.current = onStartProbe;
  const configRef = useRef(config);
  configRef.current = config;

  /* 跨标签页同步：别的窗口改了定时任务也跟上（与快照面板同一做法）。 */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === SCHEDULE_KEY) setSchedules(loadSchedules()); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [setSchedules]);

  /* 时钟：只为刷新「下次执行」显示与到期检查，不做其它事。 */
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), TICK_MS);
    return () => clearInterval(t);
  }, []);

  const updateSchedule = useCallback((id: string, patch: Partial<Schedule> | ((s: Schedule) => Schedule)) => {
    const next = schedulesRef.current.map((s) => (s.id === id ? (typeof patch === 'function' ? patch(s) : { ...s, ...patch }) : s));
    saveSchedules(next);
    setSchedules(next);
  }, [setSchedules]);

  const finalizeRun = useCallback((run: ActiveRun, finishedOk: boolean, note?: string) => {
    if (run.finishTimer) clearTimeout(run.finishTimer);
    if (activeRef.current === run) { activeRef.current = null; setActiveId(null); }
    const s = schedulesRef.current.find((x) => x.id === run.scheduleId);
    if (!s) return;
    const st = run.stats;
    const multiList = Object.values(run.multiRows);
    const sent = st ? st.sent : multiList.reduce((a, r) => a + r.sent, 0);
    const received = st ? st.received : multiList.reduce((a, r) => a + r.recv, 0);
    const loss = st ? st.loss : (multiList.length ? multiList.reduce((a, r) => a + r.loss, 0) / multiList.length : 0);
    const avg = st ? st.avg : (multiList.length ? (() => {
      const av = multiList.map((r) => r.avg).filter((v): v is number => typeof v === 'number');
      return av.length ? av.reduce((a, b) => a + b, 0) / av.length : null;
    })() : null);
    const targetLabel = s.kind === 'multi' ? s.targets.filter(Boolean).join(', ') : (s.targets[0] || '').trim();
    const at = new Date().toISOString();
    let snapshotId: string | undefined;
    if (finishedOk && sent > 0) {
      const snap = addSnapshot({
        id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        savedAt: at,
        target: targetLabel,
        mode: s.kind === 'http' ? s.httpProtocol : s.kind,
        min: st ? st.min : null,
        avg,
        p95: st ? st.p95 : null,
        loss,
        sent,
        received,
      });
      void snap;
      snapshotId = snap[0]?.id;
    }
    const failed = finishedOk && sent > 0 && isFailureResult(loss, avg, configRef.current.alert);
    updateSchedule(s.id, {
      lastRunAt: at,
      lastRun: {
        at, ok: finishedOk && sent > 0, reason: note,
        loss, avg, sent, received, target: targetLabel, snapshotId,
      },
    });
    if (!finishedOk) {
      addToast({ title: `定时任务「${scheduleLabel(s)}」未完成`, description: note || '探测未能正常结束', color: 'warning', timeout: 4000 });
    } else if (sent <= 0) {
      addToast({ title: `定时任务「${scheduleLabel(s)}」无数据`, description: '本轮没有收到任何探测结果，未保存快照', color: 'warning', timeout: 4000 });
    } else if (s.alertOnFailure && failed && s.kind === 'http') {
      /* HTTP：宿主不发推送，这里只做界面提示（见文件头注释），不谎称已推送。 */
      addToast({
        title: `定时任务「${scheduleLabel(s)}」结果超阈值`,
        description: `丢包 ${loss.toFixed(1)}% / 平均 ${avg === null ? '--' : avg.toFixed(1)}ms（HTTP 模式宿主暂不推送告警，仅界面提示）`,
        color: 'danger', timeout: 8000,
      });
    } else if (s.alertOnFailure && failed) {
      addToast({
        title: `定时任务「${scheduleLabel(s)}」结果超阈值`,
        description: `丢包 ${loss.toFixed(1)}% / 平均 ${avg === null ? '--' : avg.toFixed(1)}ms，已按告警通道推送`,
        color: 'warning', timeout: 6000,
      });
    }
  }, [updateSchedule]);

  /* 收尾监听：只认当前 activeRun 对应模式的 stats/multi/status 事件。 */
  useEffect(() => {
    const off = atkk.onEvent((ev: any) => {
      const run = activeRef.current;
      if (!run || !ev || !ev.type) return;
      const modeMatches = (m?: string) => {
        if (run.kind === 'icmp') return !m || m === 'icmp';
        if (run.kind === 'http') return m === 'http' || m === 'https';
        return m === 'multi';
      };
      if (ev.type === 'stats' && modeMatches(ev.mode)) {
        const st = ev.stats || {};
        run.stats = {
          sent: Number(st.sent) || 0, received: Number(st.received) || 0, loss: Number(st.loss) || 0,
          min: typeof st.min === 'number' ? st.min : null,
          avg: typeof st.avg === 'number' ? st.avg : null,
          p95: typeof st.p95 === 'number' ? st.p95 : null,
        };
      } else if (ev.type === 'multi' && run.kind === 'multi') {
        const key = String(ev.host || '');
        if (key) {
          run.multiRows[key] = {
            sent: Number(ev.sent) || 0, recv: Number(ev.recv ?? ev.received) || 0,
            loss: Number(ev.loss) || 0, avg: typeof ev.avg === 'number' ? ev.avg : null,
          };
        }
      } else if (ev.type === 'status') {
        if (ev.status === 'running') run.seenRunning = true;
        else if (run.seenRunning) finalizeRun(run, true);
      }
    });
    return () => { off(); };
    // finalizeRun 稳定（依赖 updateSchedule 稳定），只挂载一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fireSchedule = useCallback(async (s: Schedule) => {
    if (activeRef.current) return; /* 已有定时轮次在跑：等它结束，不并行 */
    if (isRunningRef.current) {
      /* 并发守卫：手动探测进行中 —— 跳过并记日志，不排队、不抢跑。 */
      const at = new Date().toISOString();
      const reason = 'skipped, manual run in progress';
      // eslint-disable-next-line no-console
      console.warn(`[scheduler] ${reason} (schedule=${s.id} ${scheduleLabel(s)})`);
      updateSchedule(s.id, {
        lastRunAt: at, /* 顺延到下一个间隔，避免每 15s 重复跳过刷屏 */
        lastRun: { at, ok: false, skipped: true, reason, target: (s.targets[0] || '').trim() },
      });
      addToast({ title: '定时任务已跳过', description: `「${scheduleLabel(s)}」：手动探测进行中`, color: 'warning', timeout: 3500 });
      return;
    }
    const run: ActiveRun = {
      scheduleId: s.id, kind: s.kind, modeKey: modeOf(s.kind), startedAt: new Date().toISOString(),
      seenRunning: false, stats: null, multiRows: {}, finishTimer: null,
    };
    activeRef.current = run;
    setActiveId(s.id);
    /* 兜底超时：轮次次数 × 间隔 + 120s 内没收到结束状态，强制收尾，避免卡住后续轮次。 */
    const budgetMs = Math.max(30000, s.count * Math.max(s.intervalMs, 1) + 120000);
    run.finishTimer = setTimeout(() => {
      const cur = activeRef.current;
      if (cur === run) finalizeRun(run, false, '轮次超时未结束，已强制收尾');
    }, budgetMs);
    const res = await onStartRef.current(s);
    if (!res || !res.ok) {
      if (run.finishTimer) clearTimeout(run.finishTimer);
      activeRef.current = null;
      setActiveId(null);
      const at = new Date().toISOString();
      updateSchedule(s.id, {
        lastRunAt: at,
        lastRun: { at, ok: false, reason: res?.error || '启动失败', target: (s.targets[0] || '').trim() },
      });
      addToast({ title: `定时任务「${scheduleLabel(s)}」启动失败`, description: res?.error || '未知错误', color: 'danger', timeout: 4000 });
    }
  }, [updateSchedule, finalizeRun]);

  /* 到期检查：每 15s 一轮；一次只触发一条（其余等下一轮，避免并发）。 */
  useEffect(() => {
    if (activeRef.current) return;
    const due = schedulesRef.current.find((s) => isDue(s, now));
    if (due) void fireSchedule(due);
  }, [now, fireSchedule]);

  const removeSchedule = (id: string) => {
    const next = schedulesRef.current.filter((s) => s.id !== id);
    saveSchedules(next);
    setSchedules(next);
  };

  const createSchedule = () => {
    const err = validateSchedule(draft);
    if (err) { addToast({ title: '定时任务无效', description: err, color: 'danger', timeout: 4000 }); return; }
    if (schedulesRef.current.length >= MAX_SCHEDULES) {
      addToast({ title: `最多 ${MAX_SCHEDULES} 条定时任务`, color: 'warning', timeout: 3000 });
      return;
    }
    const s: Schedule = { ...draft, targets: draft.targets.map((t) => t.trim()).filter(Boolean) };
    const next = [...schedulesRef.current, s];
    saveSchedules(next);
    setSchedules(next);
    setDraft(blankSchedule(s.kind));
    setFormOpen(false);
    addToast({ title: `定时任务「${scheduleLabel(s)}」已创建`, description: `下次执行：${formatNextRun(computeNextRun(s))}`, color: 'success', timeout: 3000 });
  };

  const timeLabel = (iso?: string) => {
    if (!iso) return '—';
    try { return new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }); }
    catch { return iso; }
  };

  const setDraftTargets = (text: string) => {
    const list = draft.kind === 'multi' ? text.split(/[\n,;，、\s]+/).filter(Boolean) : [text];
    setDraft((d) => ({ ...d, targets: list.length ? list : [''] }));
  };

  return (
    <div className="glass-card rounded-2xl px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button className="section-caption" onClick={() => setOpen((o) => !o)} type="button" aria-expanded={open}>
          <CalendarClock size={13} /> 定时任务
          <span className="ml-1 rounded bg-slate-100 px-1.5 font-mono text-[11px] font-bold text-slate-500">
            {schedules.filter((s) => s.enabled).length}/{schedules.length}
          </span>
        </button>
        <span className="text-[11px] text-slate-400">
          {open ? '到期自动探测并保存快照；手动探测进行中会自动跳过' : '按时间自动跑探测并保存快照'}
        </span>
        <span className="ml-auto flex items-center gap-1.5">
          <Button size="sm" variant="flat"
            className="h-7 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600"
            onPress={() => { setDraft(blankSchedule('icmp', config.host.trim())); setFormOpen((v) => !v); }}>
            <Plus size={11} /> 新建任务
          </Button>
        </span>
      </div>

      {open && (
        <div className="mt-2">
          <div className="mb-2 rounded-lg border border-amber-200/70 bg-amber-50/70 px-2.5 py-1.5 text-[11px] leading-relaxed text-amber-800/90">
            仅在应用打开时运行 —— 应用关闭或 --cli 模式下定时任务不会执行；错过的轮次不补跑，下次按原规则继续。
          </div>
          {schedules.length === 0 ? (
            <div className="py-3 text-center text-[12px] text-slate-400">
              还没有定时任务 —— 点「新建任务」，每天固定时间或每隔 N 分钟自动探测一次。
            </div>
          ) : (
            <div className="tbl-scroll max-h-[220px] overflow-y-auto">
              <table className="w-full border-separate border-spacing-y-1 text-left text-[12px]" style={{ minWidth: 640 }}>
                <thead className="text-[10.5px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="w-10 pl-1">启用</th><th>任务</th><th>类型</th><th>周期</th>
                    <th>下次执行</th><th>上次结果</th><th className="w-[104px] text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {schedules.map((s) => {
                    const next = computeNextRun(s, now);
                    const lr = s.lastRun;
                    return (
                      <tr key={s.id} className="bg-slate-50/70">
                        <td className="rounded-l-lg py-1 pl-1">
                          <input type="checkbox" checked={s.enabled}
                            onChange={(e) => updateSchedule(s.id, { enabled: e.target.checked })}
                            className="h-3.5 w-3.5 accent-blue-600" aria-label={`启用定时任务 ${scheduleLabel(s)}`} />
                        </td>
                        <td className="max-w-[200px]">
                          <div className="truncate font-medium text-slate-700" title={scheduleLabel(s)}>{scheduleLabel(s)}</div>
                          <div className="truncate font-mono text-[10.5px] text-slate-400" title={s.targets.join(', ')}>
                            {s.kind === 'http' ? `${s.httpProtocol}://${s.targets[0] || ''}:${s.httpPort}${s.httpPath}` : s.targets.join(', ')}
                            {` · ${s.count} 次`}
                          </div>
                        </td>
                        <td className="text-slate-600">{kindLabel(s.kind)}</td>
                        <td className="text-slate-600">{triggerLabel(s)}</td>
                        <td className="font-mono text-[11.5px] text-slate-600">{formatNextRun(next)}</td>
                        <td className="text-[11.5px]">
                          {!lr ? <span className="text-slate-400">未执行</span> : lr.skipped ? (
                            <span className="text-amber-600" title={lr.reason}>跳过 · {timeLabel(lr.at)}</span>
                          ) : lr.ok ? (
                            <span className="text-emerald-600">
                              成功 · {timeLabel(lr.at)}
                              {typeof lr.loss === 'number' ? ` · 丢包 ${lr.loss.toFixed(1)}%` : ''}
                            </span>
                          ) : (
                            <span className="text-rose-600" title={lr.reason}>失败 · {timeLabel(lr.at)}</span>
                          )}
                        </td>
                        <td className="rounded-r-lg pr-1 text-right">
                          <button
                            onClick={() => void fireSchedule(s)}
                            disabled={!!activeId || isRunning}
                            title={activeId || isRunning ? '有探测正在进行，无法立即执行' : '立即执行一次'}
                            className="mr-1 rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-40">
                            <Play size={13} />
                          </button>
                          <button onClick={() => removeSchedule(s.id)} title="删除这条定时任务"
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                            <Trash2 size={12} />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {formOpen && (
            <div className="mt-2 rounded-xl border border-blue-200/70 bg-blue-50/40 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-[12.5px] font-semibold text-slate-700">新建定时任务</span>
                <button onClick={() => setFormOpen(false)} className="rounded p-1 text-slate-400 hover:text-slate-600" title="关闭">
                  <X size={14} />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 md:grid-cols-3">
                <div>
                  <div className="mb-1.5 text-[12px] text-slate-500">探测类型</div>
                  <select value={draft.kind}
                    onChange={(e) => {
                      const kind = e.target.value as ScheduleKind;
                      setDraft((d) => ({
                        ...d, kind,
                        targets: [''],
                        httpProtocol: 'https', httpPort: kind === 'http' ? 443 : d.httpPort,
                      }));
                    }}
                    className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] text-slate-700 outline-none focus:border-blue-500">
                    <option value="icmp">ICMP 丢包探测</option>
                    <option value="multi">多目标 ICMP</option>
                    <option value="http">HTTP(S) 探测</option>
                  </select>
                </div>
                <div>
                  <div className="mb-1.5 text-[12px] text-slate-500">任务名称（可选）</div>
                  <Input size="sm" value={draft.name} onValueChange={(v) => setDraft((d) => ({ ...d, name: v }))}
                    placeholder="如：每天早 8 点测网关" classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full` }} />
                </div>
                <div>
                  <div className="mb-1.5 text-[12px] text-slate-500">执行周期</div>
                  <div className="flex items-center gap-1.5">
                    <select value={draft.trigger.type}
                      onChange={(e) => setDraft((d) => (e.target.value === 'daily'
                        ? { ...d, trigger: { type: 'daily', time: '08:00' } }
                        : { ...d, trigger: { type: 'interval', minutes: 60 } }))}
                      className="h-8 shrink-0 rounded-lg border border-slate-200 bg-white px-2 text-[12px] text-slate-700 outline-none focus:border-blue-500">
                      <option value="daily">每天</option>
                      <option value="interval">每 N 分钟</option>
                    </select>
                    {draft.trigger.type === 'daily' ? (
                      <input type="time" value={draft.trigger.time}
                        onChange={(e) => setDraft((d) => ({ ...d, trigger: { type: 'daily', time: e.target.value || '08:00' } }))}
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 font-mono text-[12px] text-slate-700 outline-none focus:border-blue-500" />
                    ) : (
                      <span className="flex items-center gap-1">
                        <Input type="number" size="sm" min={1} max={10080} value={String(draft.trigger.minutes)}
                          onValueChange={(v) => { const n = Number(v); setDraft((d) => ({ ...d, trigger: { type: 'interval', minutes: Number.isFinite(n) ? n : 60 } })); }}
                          classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-[76px] !px-2`, input: `${inputCls.input} text-center` }} />
                        <span className="text-[11.5px] text-slate-400">分钟</span>
                      </span>
                    )}
                  </div>
                </div>
                <div className={draft.kind === 'multi' ? 'col-span-2 md:col-span-3' : 'col-span-2'}>
                  <div className="mb-1.5 text-[12px] text-slate-500">
                    {draft.kind === 'multi' ? '目标（每行 / 逗号分隔一个，最多 64 个）' : '目标主机'}
                  </div>
                  {draft.kind === 'multi' ? (
                    <textarea value={draft.targets.join('\n')} rows={2}
                      onChange={(e) => setDraftTargets(e.target.value)}
                      placeholder={'8.8.8.8\n223.5.5.5\nwww.example.com'}
                      className="w-full rounded-lg border border-slate-200 bg-white px-2 py-1.5 font-mono text-[12px] text-slate-700 outline-none focus:border-blue-500" />
                  ) : (
                    <Input size="sm" value={draft.targets[0] || ''} onValueChange={(v) => setDraftTargets(v)}
                      placeholder={draft.kind === 'http' ? 'www.example.com' : '192.168.1.1 或域名'}
                      classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full` }} />
                  )}
                </div>
                {draft.kind === 'http' && (
                  <>
                    <div>
                      <div className="mb-1.5 text-[12px] text-slate-500">协议</div>
                      <select value={draft.httpProtocol}
                        onChange={(e) => {
                          const p = e.target.value as 'http' | 'https';
                          setDraft((d) => ({ ...d, httpProtocol: p, httpPort: p === 'https' ? 443 : 80 }));
                        }}
                        className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] text-slate-700 outline-none focus:border-blue-500">
                        <option value="https">HTTPS</option>
                        <option value="http">HTTP</option>
                      </select>
                    </div>
                    <div>
                      <div className="mb-1.5 text-[12px] text-slate-500">端口</div>
                      <Input type="number" size="sm" min={1} max={65535} value={String(draft.httpPort)}
                        onValueChange={(v) => { const n = Number(v); setDraft((d) => ({ ...d, httpPort: Number.isFinite(n) ? n : 443 })); }}
                        classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full !px-2`, input: `${inputCls.input} text-center` }} />
                    </div>
                    <div>
                      <div className="mb-1.5 text-[12px] text-slate-500">路径</div>
                      <Input size="sm" value={draft.httpPath} onValueChange={(v) => setDraft((d) => ({ ...d, httpPath: v }))}
                        placeholder="/" classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full` }} />
                    </div>
                  </>
                )}
                <div>
                  <div className="mb-1.5 text-[12px] text-slate-500">每轮次数</div>
                  <Input type="number" size="sm" min={1} max={9999} value={String(draft.count)}
                    onValueChange={(v) => { const n = Number(v); setDraft((d) => ({ ...d, count: Number.isFinite(n) ? n : 4 })); }}
                    classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full !px-2`, input: `${inputCls.input} text-center` }} />
                </div>
                <div>
                  <div className="mb-1.5 text-[12px] text-slate-500">探测间隔（ms）</div>
                  <Input type="number" size="sm" min={50} max={60000} value={String(draft.intervalMs)}
                    onValueChange={(v) => { const n = Number(v); setDraft((d) => ({ ...d, intervalMs: Number.isFinite(n) ? n : 1000 })); }}
                    classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full !px-2`, input: `${inputCls.input} text-center` }} />
                </div>
                <div>
                  <div className="mb-1.5 text-[12px] text-slate-500">超时（ms）</div>
                  <Input type="number" size="sm" min={100} max={60000} value={String(draft.timeoutMs)}
                    onValueChange={(v) => { const n = Number(v); setDraft((d) => ({ ...d, timeoutMs: Number.isFinite(n) ? n : 1000 })); }}
                    classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full !px-2`, input: `${inputCls.input} text-center` }} />
                </div>
              </div>
              <label className="mt-2.5 flex items-center gap-2 text-[12.5px] text-slate-600">
                <input type="checkbox" checked={draft.alertOnFailure}
                  onChange={(e) => setDraft((d) => ({ ...d, alertOnFailure: e.target.checked }))}
                  className="h-4 w-4 accent-blue-600" />
                结果超阈值时告警（用全局告警阈值与通道；HTTP 模式宿主暂不推送，仅界面提示）
              </label>
              <div className="mt-2.5 flex justify-end gap-2">
                <Button size="sm" variant="flat" className="h-8 rounded-lg border border-slate-200 bg-white px-3 text-[12px]"
                  onPress={() => setFormOpen(false)}>取消</Button>
                <Button size="sm" color="primary" className="h-8 rounded-lg px-3 text-[12px] font-semibold"
                  onPress={createSchedule}>保存定时任务</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
