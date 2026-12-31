import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Input, addToast } from '@heroui/react';
import { Activity, Download, Layers, Play, RotateCcw, SlidersHorizontal, Square, Trash2, WifiOff } from 'lucide-react';
import { atkk } from './bridge';
import { Timeline, type TimelinePoint } from './Timeline';
import { addSnapshot } from './Sessions';
import { PaneGrip, useSideWidth, useSort, SortTh, sortList, useColumns } from './pane';

const cardCls = 'glass-card rounded-2xl';
const inputCls = { inputWrapper: 'h-8 min-h-8 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12.5px] !text-slate-800' };
const STORE = 'atkk_multi_targets_v1';

/* 多目标表的列定义：host 固定显示，其余可开关（记忆在 localStorage） */
const COL_DEF: { k: string; label: string }[] = [
  { k: 'address', label: '地址' },
  { k: 'round', label: '轮次' },
  { k: 'rtt', label: '最新' },
  { k: 'avg', label: '平均' },
  { k: 'min', label: '最小' },
  { k: 'max', label: '最大' },
  { k: 'loss', label: '丢包' },
  { k: 'sent', label: '发送' },
  { k: 'recv', label: '接收' },
  { k: 'series', label: '走势' },
];
const ALL_COLS = ['host', ...COL_DEF.map((c) => c.k)];

type Row = {
  host: string; address: string; round: number; ok: boolean; rtt: number | null;
  sent: number; recv: number; loss: number;
  avg: number | null; min: number | null; max: number | null;
  error?: string; series: TimelinePoint[];
};

function Num({ value, onChange, min = 1, max = 999999, w = 'w-[92px]', suffix }: { value: number; onChange: (n: number) => void; min?: number; max?: number; w?: string; suffix?: string }) {
  return (
    <div className="flex items-center gap-1">
      <Input type="number" size="sm" min={min} max={max} value={String(value)}
        onValueChange={(v) => { const n = Number(v); onChange(Number.isFinite(n) ? n : 0); }}
        classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} ${w} !px-2`, input: `${inputCls.input} text-center` }} />
      {suffix && <span className="text-[11.5px] text-slate-400">{suffix}</span>}
    </div>
  );
}

export function MultiPanel() {
  const [text, setText] = useState(() => { try { return localStorage.getItem(STORE) || ''; } catch { return ''; } });
  const [interval, setInterval_] = useState(1000);
  const [timeout, setTimeout_] = useState(1000);
  const [rounds, setRounds] = useState(10);        // 0 = 一直跑；默认 10 轮
  const [running, setRunning] = useState(false);
  const [rows, setRows] = useState<Record<string, Row>>({});
  const [finished, setFinished] = useState<{ rounds: number; at: string } | null>(null);
  const [alertOn, setAlertOn] = useState(false);
  const [alertLoss, setAlertLoss] = useState(20);
  const [alertRtt, setAlertRtt] = useState(300);
  const [ptrs, setPtrs] = useState<Record<string, string>>({});
  const ptrAsked = useRef<Set<string>>(new Set());
  const [colsOpen, setColsOpen] = useState(false);
  const side = useSideWidth('multi', 248);
  const { sort, toggle } = useSort('multi', { key: 'loss', dir: -1 });
  const cols = useColumns('multi', ALL_COLS);

  const targets = useMemo(() => Array.from(new Set(
    text.split(/[\n,;、\s]+/).map((s) => s.trim()).filter(Boolean)
  )), [text]);

  useEffect(() => { try { localStorage.setItem(STORE, text); } catch { } }, [text]);

  useEffect(() => {
    const off = atkk.onEvent((ev) => {
      if (ev.type === 'status') {
        setRunning(ev.status === 'running');
        if (ev.status !== 'running') setFinished((f) => f);
      } else if (ev.type === 'multi') {
        const key = String(ev.host || '');
        setRows((prev) => {
          const old = prev[key];
          const series = (old?.series || []).concat([{ i: Number(ev.round) || 0, rtt: ev.ok ? Number(ev.rtt) : null }]).slice(-180);
          return {
            ...prev,
            [key]: {
              host: key, address: ev.address || old?.address || '', round: Number(ev.round) || 0,
              ok: !!ev.ok, rtt: ev.ok ? Number(ev.rtt) : null,
              sent: Number(ev.sent) || 0, recv: Number(ev.recv ?? ev.received) || 0, loss: Number(ev.loss) || 0,
              avg: ev.avg ?? null, min: ev.min ?? null, max: ev.max ?? null,
              error: ev.error || ev.message || '', series,
            },
          };
        });
        const addr = ev.address || '';
        if (addr && !ptrAsked.current.has(addr)) {
          ptrAsked.current.add(addr);
          // 主机名不在 multi 事件里带（避免每轮都做 DNS），这里只显示地址；地址反查交给 Tracert 面板
        }
      } else if (ev.type === 'multiRound') {
        setFinished({ rounds: Number(ev.round) || 0, at: new Date().toLocaleTimeString('zh-CN', { hour12: false }) });
      }
    });
    return () => off();
  }, []);

  const go = async () => {
    if (!targets.length) { addToast({ title: '请先填写目标', description: '每行一个域名或 IP，最多 64 个', color: 'warning', timeout: 2200 }); return; }
    if (targets.length > 64) { addToast({ title: '目标过多', description: `当前 ${targets.length} 个，最多 64 个`, color: 'warning', timeout: 2200 }); return; }
    setRows({}); setFinished(null); setPtrs({}); ptrAsked.current.clear();
    const alert = alertOn ? { enabled: true, lossPct: alertLoss, rttMs: alertRtt } : { enabled: false };
    const res = await atkk.start({ mode: 'multi', targets, interval, timeout, forever: rounds === 0, count: rounds || 1, alert });
    if (res && !res.ok && res.error) addToast({ title: '启动失败', description: res.error, color: 'danger', timeout: 4000 });
  };
  const stop = async () => { await atkk.stop(); setRunning(false); };

  /* Phase 3 · 多目标快照：min 取各目标最小，avg/loss 取各目标均值，sent/recv 求和；
     每目标只有 min/avg/max/loss，无 P95（记 null，见 note）。 */
  const saveSnapshot = () => {
    if (!list.length) { addToast({ title: '暂无可保存的快照', description: '等探测跑出数据后再保存', color: 'warning', timeout: 2200 }); return; }
    const avgs = list.map((r) => r.avg).filter((v): v is number => typeof v === 'number');
    const mins = list.map((r) => r.min).filter((v): v is number => typeof v === 'number');
    const sent = list.reduce((a, r) => a + r.sent, 0);
    const recv = list.reduce((a, r) => a + r.recv, 0);
    const loss = list.reduce((a, r) => a + r.loss, 0) / list.length;
    addSnapshot({
      id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      savedAt: new Date().toISOString(), target: `${list.length} 个目标（多目标）`, mode: 'multi',
      min: mins.length ? Math.min(...mins) : null,
      avg: avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null,
      p95: null, loss, sent, received: recv,
      extra: [
        { k: '目标数', v: String(list.length), num: list.length },
        { k: '最稳', v: summary?.best?.host || '--' },
        { k: '最差', v: summary?.worst?.host || '--' },
      ],
      note: '多目标无 P95（每目标只有 min/avg/max/loss）；avg/loss 为各目标均值',
    });
    addToast({ title: '快照已保存', description: `${list.length} 个目标 · 平均丢包 ${loss.toFixed(1)}%`, color: 'success', timeout: 2200 });
  };

  const list = useMemo(() => Object.values(rows), [rows]);
  const sorted = useMemo(() => sortList(list, sort, (r, k) => (r as any)[k]), [list, sort]);
  const summary = useMemo(() => {
    if (!list.length) return null;
    const loss = list.reduce((s, r) => s + r.loss, 0) / list.length;
    const avgs = list.map((r) => r.avg).filter((v): v is number => typeof v === 'number');
    const best = list.slice().sort((a, b) => a.loss - b.loss || (a.avg ?? 1e9) - (b.avg ?? 1e9))[0];
    const worst = list.slice().sort((a, b) => b.loss - a.loss || (b.avg ?? 0) - (a.avg ?? 0))[0];
    return { loss, avg: avgs.length ? avgs.reduce((s, v) => s + v, 0) / avgs.length : null, best, worst };
  }, [list]);

  const exportText = () => {
    const head = ['目标', '地址', '轮次', '发送', '接收', '丢包%', '最新ms', '平均ms', '最小ms', '最大ms'].join('\t');
    const body = sorted.map((r) => [r.host, r.address, r.round, r.sent, r.recv, r.loss.toFixed(2), r.rtt ?? '', r.avg ?? '', r.min ?? '', r.max ?? ''].join('\t')).join('\n');
    atkk.exportAny(`${head}\n${body}`, `AtkkPing-multi-${Date.now()}.txt`, '文本文件|*.txt|CSV 文件|*.csv|所有文件|*.*')
      .then((r) => addToast({ title: r.ok ? '已导出' : '导出失败', description: r.ok ? r.path : r.error, color: r.ok ? 'success' : 'danger', timeout: 2600 }));
  };

  return (
    <div className="flex min-h-0 flex-1 gap-3">
      <aside className="flex shrink-0 flex-col gap-3" style={{ width: side.width }}>
        <div className={`${cardCls} flex flex-col gap-2.5 p-3`}>
          <div className="section-caption"><Layers size={13} /> 多目标并行</div>
          <div>
            <div className="mb-1.5 text-[11.5px] text-slate-500">目标列表（每行一个，最多 64）</div>
            <textarea value={text} onChange={(e) => setText(e.target.value)} spellCheck={false}
              placeholder={'223.5.5.5\nwww.baidu.com\n192.168.1.1'}
              className="console-scroll h-[132px] w-full resize-none rounded-lg border border-slate-200 bg-white p-2 font-mono text-[12px] leading-relaxed text-slate-700 outline-none focus:border-blue-500" />
            <div className="mt-1 flex items-center justify-between text-[10.5px] text-slate-400">
              <span>已识别 {targets.length} 个目标</span>
              <button className="text-slate-400 hover:text-rose-500" onClick={() => setText('')}>清空</button>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div><div className="mb-1.5 text-[11.5px] text-slate-500">轮询间隔</div><Num value={interval} onChange={setInterval_} min={200} max={60000} w="w-full" suffix="ms" /></div>
            <div><div className="mb-1.5 text-[11.5px] text-slate-500">超时</div><Num value={timeout} onChange={setTimeout_} min={300} max={5000} w="w-full" suffix="ms" /></div>
          </div>
          <div>
            <div className="mb-1.5 text-[11.5px] text-slate-500">轮次上限（0 = 一直运行）</div>
            <Num value={rounds} onChange={setRounds} min={0} max={99999} w="w-full" suffix="轮" />
          </div>
          <div className="flex gap-2">
            <Button size="md" className={`h-9 flex-1 rounded-lg text-[12.5px] font-semibold ${running ? 'bg-rose-500 text-white' : 'bg-blue-600 text-white'}`}
              onPress={() => (running ? stop() : go())}>
              {running ? <><Square size={12} /> 停止</> : <><Play size={12} /> 开始</>}
            </Button>
            <Button size="md" variant="flat" className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-[12px] text-slate-600" onPress={exportText} isDisabled={!list.length}>
              <Download size={12} /> 导出
            </Button>
            <Button size="md" variant="flat" className="h-9 rounded-lg border border-slate-200 bg-white px-2 text-[12px] text-slate-600" onPress={saveSnapshot} isDisabled={!list.length}>
              保存快照
            </Button>
          </div>
        </div>

        <div className={`${cardCls} flex flex-col gap-2 p-3`}>
          <div className="section-caption"><WifiOff size={13} /> 丢包告警</div>
          <label className="flex items-center gap-2 text-[12px] text-slate-600">
            <input type="checkbox" checked={alertOn} onChange={(e) => setAlertOn(e.target.checked)} /> 任一目标超阈值时提醒
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div><div className="mb-1 text-[10.5px] text-slate-500">丢包 ≥</div><Num value={alertLoss} onChange={setAlertLoss} min={1} max={100} w="w-full" suffix="%" /></div>
            <div><div className="mb-1 text-[10.5px] text-slate-500">平均 ≥</div><Num value={alertRtt} onChange={setAlertRtt} min={1} max={10000} w="w-full" suffix="ms" /></div>
          </div>
          <button className="text-left text-[10.5px] text-blue-600 hover:underline" onClick={() => atkk.testAlert()}>发送一条测试通知</button>
        </div>

        {summary && (
          <div className={`${cardCls} grid grid-cols-2 gap-2 p-3`}>
            <div className="stat-tile"><div className="text-[10.5px] text-slate-500">平均丢包</div><div className={`mt-1 font-mono text-[16px] font-bold ${summary.loss > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{summary.loss.toFixed(1)}%</div></div>
            <div className="stat-tile"><div className="text-[10.5px] text-slate-500">平均延迟</div><div className="mt-1 font-mono text-[16px] font-bold text-indigo-600">{summary.avg !== null ? `${summary.avg.toFixed(1)}ms` : '--'}</div></div>
            <div className="col-span-2 text-[10.5px] leading-relaxed text-slate-500">
              最稳：{summary.best?.host || '--'}（{summary.best ? summary.best.loss.toFixed(0) : '--'}%）<br />
              最差：{summary.worst?.host || '--'}（{summary.worst ? summary.worst.loss.toFixed(0) : '--'}%）
            </div>
          </div>
        )}
      </aside>

      <PaneGrip onDown={side.onDown} onReset={side.reset} />

      <main className="flex min-w-0 flex-1 flex-col gap-3">
        <div className={`${cardCls} flex min-h-0 flex-1 flex-col p-3`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="section-caption"><Activity size={13} /> 各目标实时状态 <span className="font-normal text-slate-400">{list.length}/{targets.length}</span></div>
            <div className="flex items-center gap-2">
              {/* 列显隐：复用标题栏菜单的静态浮层样式，打开即定型不闪 */}
              <div className="menu-anchor">
                <button type="button" aria-label="选择显示列" aria-expanded={colsOpen}
                  onClick={() => setColsOpen((v) => !v)}
                  className="rounded-md border border-slate-200 bg-white px-2 py-[3px] text-[11px] text-slate-600 hover:border-blue-300 hover:text-blue-600">
                  <SlidersHorizontal size={11} className="mr-1 inline" />列
                </button>
                {colsOpen && (
                  <>
                    <div className="menu-scrim" onClick={() => setColsOpen(false)} />
                    <div className="menu-pop" style={{ minWidth: 172 }}>
                      <div className="px-2 py-1 text-[11px] font-semibold text-slate-500">显示列（点表头可排序）</div>
                      {COL_DEF.map((c) => (
                        <button key={c.k} type="button" className="menu-item" role="menuitemcheckbox" aria-checked={cols.has(c.k)}
                          onClick={() => cols.toggle(c.k)}>
                          <span className={`flex h-3.5 w-3.5 items-center justify-center rounded border text-[9px] leading-none ${cols.has(c.k) ? 'border-blue-500 bg-blue-500 text-white' : 'border-slate-300 text-transparent'}`}>✓</span>
                          <span className="text-[12px] text-slate-700">{c.label}</span>
                        </button>
                      ))}
                      <div className="my-1 h-px bg-slate-100" />
                      <button type="button" className="menu-item" onClick={() => { cols.reset(); setColsOpen(false); }}>
                        <RotateCcw size={12} className="text-slate-400" />
                        <span className="text-[12px] text-slate-500">恢复默认列</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
              <div className="font-mono text-[11px] text-slate-500">
                {running ? '监控中' : finished ? `已停止 · ${finished.rounds} 轮` : '待启动'}
              </div>
            </div>
          </div>
          <div className="tbl-scroll min-h-0 flex-1">
            {list.length === 0 ? (
              <div className="flex h-[280px] flex-col items-center justify-center gap-2 text-slate-400">
                <Layers size={22} className="opacity-50" />
                <span className="text-[12.5px]">左侧填入多个目标后点击「开始」，所有目标并行探测</span>
              </div>
            ) : (
              <table className="tbl-sticky w-full border-separate border-spacing-y-1 text-left text-[12px]" style={{ minWidth: 880 }}>
                <thead className="text-[10.5px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <SortTh k="host" sort={sort} onToggle={toggle} className="w-[190px] pl-2">目标</SortTh>
                    {cols.has('address') && <SortTh k="address" sort={sort} onToggle={toggle} className="w-[124px]">地址</SortTh>}
                    {cols.has('round') && <SortTh k="round" sort={sort} onToggle={toggle} className="w-14 text-right">轮次</SortTh>}
                    {cols.has('rtt') && <SortTh k="rtt" sort={sort} onToggle={toggle} className="w-16 text-right">最新</SortTh>}
                    {cols.has('avg') && <SortTh k="avg" sort={sort} onToggle={toggle} className="w-16 text-right">平均</SortTh>}
                    {cols.has('min') && <SortTh k="min" sort={sort} onToggle={toggle} className="w-16 text-right">最小</SortTh>}
                    {cols.has('max') && <SortTh k="max" sort={sort} onToggle={toggle} className="w-16 text-right">最大</SortTh>}
                    {cols.has('loss') && <SortTh k="loss" sort={sort} onToggle={toggle} className="w-[92px] text-right">丢包</SortTh>}
                    {cols.has('sent') && <SortTh k="sent" sort={sort} onToggle={toggle} className="w-12 text-right">发送</SortTh>}
                    {cols.has('recv') && <SortTh k="recv" sort={sort} onToggle={toggle} className="w-12 text-right">接收</SortTh>}
                    {cols.has('series') && <th className="w-[84px] pr-2 text-right">走势</th>}
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((r) => (
                    <tr key={r.host} className="bg-slate-50/70">
                      <td className="rounded-l-lg py-1.5 pl-2 font-mono text-[12px] text-slate-700">
                        <span className={`mr-1.5 inline-block h-2 w-2 rounded-full ${r.ok ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                        {r.host}
                      </td>
                      {cols.has('address') && <td className="font-mono text-[11.5px] text-slate-500">{r.address || '--'}</td>}
                      {cols.has('round') && <td className="text-right font-mono text-slate-500">{r.round}</td>}
                      {cols.has('rtt') && <td className="text-right font-mono text-slate-700">{r.rtt !== null ? `${r.rtt}ms` : '*'}</td>}
                      {cols.has('avg') && <td className="text-right font-mono text-slate-600">{r.avg !== null ? `${Number(r.avg).toFixed(1)}ms` : '--'}</td>}
                      {cols.has('min') && <td className="text-right font-mono text-emerald-600">{r.min !== null ? `${r.min}ms` : '--'}</td>}
                      {cols.has('max') && <td className="text-right font-mono text-amber-600">{r.max !== null ? `${r.max}ms` : '--'}</td>}
                      {cols.has('loss') && <td className={`text-right font-mono ${r.loss > 0 ? 'text-rose-600' : 'text-emerald-600'}`}>{r.loss.toFixed(1)}%</td>}
                      {cols.has('sent') && <td className="text-right font-mono text-slate-500">{r.sent}</td>}
                      {cols.has('recv') && <td className={`text-right font-mono ${r.recv > 0 ? 'text-emerald-600' : 'text-slate-400'}`}>{r.recv}</td>}
                      {cols.has('series') && (
                        <td className="rounded-r-lg pr-2">
                          <div className="h-6 w-[80px]">
                            <Timeline points={r.series} height={24} strokeWidth={0.8} showLoss={false} opaque />
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
