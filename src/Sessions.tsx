import React, { useEffect, useState } from 'react';
import { Button, addToast } from '@heroui/react';
import { Camera, GitCompareArrows, Trash2 } from 'lucide-react';

/* ==========================================================================
   会话快照对比（P1-d，Phase 3 扩展到 MTR / 多目标 / HTTP / 批量）
   - 快照 = 一次探测结束时的关键指标（min / avg / P95 / 丢包率 / 目标 / 时间），
     存 localStorage（key 见下），最多 10 条，超了丢最旧的。
   - 勾选任意两条快照，并排对比，差值列 = B − A（延迟越低越好，丢包越低越好，
     用颜色标方向：改善绿 / 变差红）。
   - 与宿主无关：纯前端，不动 C# host；快照来自调用方传入的当前统计。
   - Phase 3：非 ICMP 标签页没有可比的 P95（MTR 逐跳只有 last/avg/best/worst；
     多目标 / HTTP / 批量的 Stats 也只有 min/max/avg），这类快照的 p95 记 null，
     并在 note 里写明；各面板自己的指标放 extra（两条快照同名 extra 才并排对比，
     数值型 extra 才算差值）。
   ========================================================================== */

export type SnapshotExtra = { k: string; v: string; num?: number | null };
export type SessionSnapshot = {
  id: string;
  savedAt: string; // ISO 时间戳
  target: string;
  mode: string; // 'icmp' | 'mtr' | 'multi' | 'http' | 'batch' | …
  min: number | null;
  avg: number | null;
  p95: number | null; // 非 ICMP 面板无 P95 时记 null，并在 note 里说明
  loss: number;
  sent: number;
  received: number;
  /** 各面板自己的指标（如 MTR 跳数 / 多目标数）；同名 extra 才并排对比 */
  extra?: SnapshotExtra[];
  /** 补充说明，如“无 P95 的原因” */
  note?: string;
};

export const SNAPSHOT_KEY = 'atkk_snapshots_v1';
export const MAX_SNAPSHOTS = 10;

export function loadSnapshots(): SessionSnapshot[] {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter((s) => s && typeof s.id === 'string') : [];
  } catch {
    return [];
  }
}

function persist(list: SessionSnapshot[]) {
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(list.slice(0, MAX_SNAPSHOTS)));
  } catch {}
}

/** 追加一条快照（最多 MAX_SNAPSHOTS 条，超了丢最旧的），返回新列表。 */
export function addSnapshot(s: SessionSnapshot): SessionSnapshot[] {
  const next = [s, ...loadSnapshots()].slice(0, MAX_SNAPSHOTS);
  persist(next);
  return next;
}

export function deleteSnapshot(id: string): SessionSnapshot[] {
  const next = loadSnapshots().filter((s) => s.id !== id);
  persist(next);
  return next;
}

/** 整列表写回（配置同步导入时用；Phase 3 · P2）。 */
export function saveSnapshots(list: SessionSnapshot[]) {
  persist(list);
}

export function clearSnapshots(): SessionSnapshot[] {
  persist([]);
  return [];
}

function fmt(v: number | null, digits = 1): string {
  return v === null || v === undefined ? '--' : Number(v).toFixed(digits);
}

function delta(a: number | null, b: number | null, lowerIsBetter = true): { text: string; tone: string } {
  if (a === null || b === null || a === undefined || b === undefined) return { text: '--', tone: 'text-slate-400' };
  const d = b - a;
  if (Math.abs(d) < 0.05) return { text: '±0', tone: 'text-slate-400' };
  const better = lowerIsBetter ? d < 0 : d > 0;
  return { text: `${d > 0 ? '+' : ''}${d.toFixed(1)}`, tone: better ? 'text-emerald-600' : 'text-rose-600' };
}

export function SessionsPanel({ current }: {
  /** 当前会话统计；为 null 或 sent===0 时「保存快照」不可用。 */
  current: Omit<SessionSnapshot, 'id' | 'savedAt'> | null;
}) {
  const [snaps, setSnaps] = useState<SessionSnapshot[]>(() => loadSnapshots());
  const [sel, setSel] = useState<string[]>([]);
  const [open, setOpen] = useState(false);

  /* 跨标签页同步：别的窗口改了快照也跟上。 */
  useEffect(() => {
    const onStorage = (e: StorageEvent) => { if (e.key === SNAPSHOT_KEY) setSnaps(loadSnapshots()); };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const canSave = !!current && current.sent > 0 && !!current.target;
  const save = () => {
    if (!canSave || !current) return;
    const s: SessionSnapshot = { ...current, id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, savedAt: new Date().toISOString() };
    setSnaps(addSnapshot(s));
    setOpen(true);
    addToast({ title: '快照已保存', description: `${s.target} · 丢包 ${s.loss.toFixed(1)}% · 平均 ${fmt(s.avg)}ms`, color: 'success', timeout: 2200 });
  };

  const toggleSel = (id: string) => {
    setSel((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const a = snaps.find((s) => s.id === sel[0]);
  const b = snaps.find((s) => s.id === sel[1]);

  const timeLabel = (iso: string) => {
    try { return new Date(iso).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }); }
    catch { return iso; }
  };

  const rows: { k: string; av: string; bv: string; d: { text: string; tone: string } }[] = a && b ? [
    { k: '最小延迟', av: `${fmt(a.min)}ms`, bv: `${fmt(b.min)}ms`, d: delta(a.min, b.min) },
    { k: '平均延迟', av: `${fmt(a.avg)}ms`, bv: `${fmt(b.avg)}ms`, d: delta(a.avg, b.avg) },
    { k: 'P95 延迟', av: `${fmt(a.p95)}ms`, bv: `${fmt(b.p95)}ms`, d: delta(a.p95, b.p95) },
    { k: '丢包率', av: `${a.loss.toFixed(1)}%`, bv: `${b.loss.toFixed(1)}%`, d: delta(a.loss, b.loss) },
    { k: '发送 / 接收', av: `${a.sent} / ${a.received}`, bv: `${b.sent} / ${b.received}`, d: { text: '--', tone: 'text-slate-400' } },
    /* Phase 3：两条快照都有的同名 extra 才并排对比；数值型才算差值 */
    ...(() => {
      const bm = new Map<string, SnapshotExtra>((b.extra || []).map((e): [string, SnapshotExtra] => [e.k, e]));
      return (a.extra || []).filter((e) => bm.has(e.k)).map((e) => {
        const be = bm.get(e.k)!;
        const numeric = e.num !== null && e.num !== undefined && be.num !== null && be.num !== undefined;
        return { k: e.k, av: e.v, bv: be.v, d: numeric ? delta(e.num ?? null, be.num ?? null) : { text: '--', tone: 'text-slate-400' } };
      });
    })(),
  ] : [];

  return (
    <div className="glass-card rounded-2xl px-3 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <button className="section-caption" onClick={() => setOpen((o) => !o)} type="button" aria-expanded={open}>
          <GitCompareArrows size={13} /> 会话快照对比
          <span className="ml-1 rounded bg-slate-100 px-1.5 font-mono text-[11px] font-bold text-slate-500">{snaps.length}/{MAX_SNAPSHOTS}</span>
        </button>
        <span className="text-[11px] text-slate-400">{open ? '勾选两条快照并排对比' : '保存当前探测结果，留待以后对比'}</span>
        <span className="ml-auto flex items-center gap-1.5">
          {snaps.length > 0 && (
            <Button size="sm" variant="flat" isDisabled={false}
              className="h-7 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-500 hover:text-rose-600"
              onPress={() => { setSnaps(clearSnapshots()); setSel([]); }}>
              <Trash2 size={11} /> 清空
            </Button>
          )}
          <Button size="sm" color="primary" isDisabled={!canSave}
            className="h-7 min-w-0 rounded-md px-2.5 text-[11.5px] font-semibold"
            onPress={save}>
            <Camera size={12} /> 保存当前会话快照
          </Button>
        </span>
      </div>

      {open && (
        <div className="mt-2">
          {snaps.length === 0 ? (
            <div className="py-3 text-center text-[12px] text-slate-400">
              还没有快照 —— 探测跑出数据后点「保存当前会话快照」。
            </div>
          ) : (
            <>
              <div className="tbl-scroll max-h-[180px] overflow-y-auto">
                <table className="w-full border-separate border-spacing-y-1 text-left text-[12px]" style={{ minWidth: 640 }}>
                  <thead className="text-[10.5px] uppercase tracking-wide text-slate-400">
                    <tr>
                      <th className="w-8 pl-1">对比</th><th>保存时间</th><th>目标</th>
                      <th className="text-right">最小</th><th className="text-right">平均</th><th className="text-right">P95</th>
                      <th className="text-right">丢包</th><th className="text-right">发送</th><th>附加</th><th className="w-8" />
                    </tr>
                  </thead>
                  <tbody>
                    {snaps.map((s) => (
                      <tr key={s.id} className={`bg-slate-50/70 ${sel.includes(s.id) ? 'outline outline-1 outline-blue-300' : ''}`}>
                        <td className="rounded-l-lg py-1 pl-1">
                          <input type="checkbox" checked={sel.includes(s.id)} onChange={() => toggleSel(s.id)}
                            className="h-3.5 w-3.5 accent-blue-600" aria-label={`选择快照 ${s.target}`} />
                        </td>
                        <td className="font-mono text-[11.5px] text-slate-600">{timeLabel(s.savedAt)}</td>
                        <td className="max-w-[180px] truncate font-mono text-[11.5px] text-slate-700" title={s.target}>{s.target}</td>
                        <td className="text-right font-mono text-slate-600">{fmt(s.min)}ms</td>
                        <td className="text-right font-mono text-slate-600">{fmt(s.avg)}ms</td>
                        <td className="text-right font-mono text-slate-600">{fmt(s.p95)}ms</td>
                        <td className={`text-right font-mono ${s.loss > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{s.loss.toFixed(1)}%</td>
                        <td className="text-right font-mono text-slate-500">{s.sent}</td>
                        <td className="max-w-[180px] truncate text-[11px] text-slate-400" title={s.note || (s.extra || []).map((e) => `${e.k} ${e.v}`).join(' · ')}>
                          {s.note || (s.extra || []).map((e) => `${e.k} ${e.v}`).join(' · ') || '--'}
                        </td>
                        <td className="rounded-r-lg pr-1 text-right">
                          <button onClick={() => { setSnaps(deleteSnapshot(s.id)); setSel((p) => p.filter((x) => x !== s.id)); }}
                            title="删除这条快照" className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                            <Trash2 size={12} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {a && b && (
                <div className="mt-2 rounded-xl border border-blue-200/70 bg-blue-50/50 p-2.5">
                  <div className="mb-1.5 text-[11.5px] font-semibold text-slate-600">
                    对比：<span className="font-mono">{a.target}</span>（{timeLabel(a.savedAt)}）→ <span className="font-mono">{b.target}</span>（{timeLabel(b.savedAt)}）
                    <span className="ml-2 font-normal text-slate-400">差值 = 后 − 前，延迟 / 丢包越低越好</span>
                  </div>
                  <table className="w-full text-left text-[12px]">
                    <thead className="text-[10.5px] uppercase tracking-wide text-slate-400">
                      <tr><th className="py-0.5">指标</th><th className="text-right">A（较早）</th><th className="text-right">B（较晚）</th><th className="text-right">差值 B−A</th></tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.k} className="border-t border-blue-100/70">
                          <td className="py-1 text-slate-600">{r.k}</td>
                          <td className="text-right font-mono text-slate-700">{r.av}</td>
                          <td className="text-right font-mono text-slate-700">{r.bv}</td>
                          <td className={`text-right font-mono font-semibold ${r.d.tone}`}>{r.d.text}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {a.target !== b.target && (
                    <div className="mt-1 text-[10.5px] text-amber-600">注意：两条快照的目标不同，对比仅供参考。</div>
                  )}
                  {(a.p95 === null || b.p95 === null) && (
                    <div className="mt-1 text-[10.5px] text-slate-400">P95 为 -- 的快照来自无 P95 的面板（MTR / 多目标 / HTTP / 批量），该行不参与对比；{a.note || b.note || ''}</div>
                  )}
                </div>
              )}
              {sel.length === 1 && (
                <div className="mt-2 text-[11px] text-slate-400">已选 1 条，再勾选一条即可对比。</div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
