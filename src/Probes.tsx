import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Chip, Input, addToast } from '@heroui/react';
import {
  Activity, AlertTriangle, CheckCircle2, Copy, Database, Download, FileText, FolderOpen,
  Bell, Camera, Gauge, Globe, ListPlus, Network, Play, Radar, Route, Save, Server, ShieldCheck,
  Square, Timer, Trash2, Upload, Wifi, WifiOff, XCircle,
} from 'lucide-react';
import { atkk } from './bridge';
import { PaneGrip, useSideWidth, useSort, SortTh, sortList } from './pane';
import { DiagnosisHint, diagnoseRoute } from './Diagnosis';
import { addSnapshot } from './Sessions';
import { TopologyGraph, topologySvg } from './Topology';
import { SubnetHostCard, type HostIdentity } from './SubnetDetail';
import { guessDeviceType } from './deviceIdentify';
import { lookupVendor } from './oui';

type Iface = { name: string; description: string; ip: string };
type Line = { id: number; line: string; level: string; rtt?: number | null; certDays?: number | null; certIssuer?: string };
type Stats = { sent: number; received: number; timeouts: number; errors: number; loss: number; min: number | null; max: number | null; avg: number | null };

const EMPTY: Stats = { sent: 0, received: 0, timeouts: 0, errors: 0, loss: 0, min: null, max: null, avg: null };
const inputCls = { inputWrapper: 'h-9 min-h-9 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[13.5px] !text-slate-800' };
const cardCls = 'glass-card rounded-2xl';

function Num({ value, onChange, min = 1, max = 999999, w = 'w-[86px]', suffix, disabled }: { value: number; onChange: (n: number) => void; min?: number; max?: number; w?: string; suffix?: string; disabled?: boolean }) {
  return (
    <div className="flex items-center gap-1">
      <Input type="number" size="sm" min={min} max={max} isDisabled={disabled} value={String(value)} onValueChange={(v) => { const n = Number(v); onChange(Number.isFinite(n) ? n : 0); }}
        classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} ${w} !px-2`, input: `${inputCls.input} text-center` }} />
      {suffix && <span className="text-[11.5px] text-slate-400">{suffix}</span>}
    </div>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 text-[12px] text-slate-500">{children}</div>;
}

export function SourceSelect({ ifaces, value, onChange }: { ifaces: Iface[]; value: string; onChange: (v: string) => void }) {
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}
      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] text-slate-700 outline-none focus:border-blue-500">
      <option value="">自动（系统默认路由）</option>
      {ifaces.map((n) => <option key={n.ip + n.name} value={n.ip}>{n.name} — {n.ip}</option>)}
    </select>
  );
}

function StatGrid({ stats, labels }: { stats: Stats; labels?: { sent?: string; avg?: string; ok?: string; loss?: string; lossText?: string } }) {
  const items = [
    { k: labels?.sent || '发送', v: stats.sent, c: 'text-blue-600' },
    { k: labels?.ok || '成功', v: stats.received, c: 'text-emerald-600' },
    { k: labels?.loss || '丢失 / 失败', v: labels?.lossText ?? `${stats.loss.toFixed(1)}%`, c: labels?.lossText ? 'text-slate-600' : stats.loss > 0 ? 'text-rose-600' : 'text-emerald-600' },
    { k: '最小耗时', v: stats.min !== null ? `${stats.min}ms` : '--', c: 'text-emerald-600' },
    { k: '最大耗时', v: stats.max !== null ? `${stats.max}ms` : '--', c: 'text-amber-600' },
    { k: labels?.avg || '平均耗时', v: stats.avg !== null ? `${stats.avg.toFixed(1)}ms` : '--', c: 'text-indigo-600' },
  ];
  return (
    <div className="grid grid-cols-3 gap-2">
      {items.map((x) => (
        <div key={x.k} className="stat-tile">
          <div className="text-[10.5px] text-slate-500">{x.k}</div>
          <div className={`mt-1.5 font-mono text-[16px] font-bold leading-none ${x.c}`}>{x.v}</div>
        </div>
      ))}
    </div>
  );
}

function Console({ lines, clear }: { lines: Line[]; clear: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { const el = ref.current; if (!el) return; const id = requestAnimationFrame(() => el.scrollTo({ top: el.scrollHeight })); return () => cancelAnimationFrame(id); }, [lines]);
  const color = (lv: string) => lv === 'summary' ? 'text-slate-700 font-semibold' : lv === 'timeout' ? 'text-rose-600' : lv === 'error' ? 'text-red-600' : lv === 'header' ? 'text-sky-700' : 'text-emerald-700';
  const text = () => lines.map((l) => l.line).join('\r\n');
  const copy = async () => { try { await navigator.clipboard.writeText(text()); addToast({ title: '已复制输出', color: 'success', timeout: 1500 }); } catch {} };
  const save = async () => { try { const r = await atkk.exportText(text(), 'AtkkPing-probe-output.txt'); if (r && r.ok) addToast({ title: '输出已保存', description: r.path, color: 'success', timeout: 1800 }); } catch {} };
  return (
    <div className="console-panel flex min-h-0 flex-1 flex-col rounded-2xl">
      <div className="flex items-center justify-between border-b border-slate-100 bg-white/70 px-3 py-1.5">
        <div className="flex items-center gap-2 text-[12px] font-bold text-slate-600"><FileText size={14} className="text-blue-500" /> 探测输出 <span className="font-normal text-[10.5px] text-slate-400">{lines.length} 行</span></div>
        <div className="flex items-center gap-1">
          <button onClick={copy} className="rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-blue-50 hover:text-blue-600"><Copy size={12} className="mr-1 inline" />复制</button>
          <button onClick={save} className="rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-blue-50 hover:text-blue-600"><Download size={12} className="mr-1 inline" />保存日志</button>
          <button onClick={clear} className="rounded-md px-2 py-1 text-[11px] text-slate-500 hover:bg-rose-50 hover:text-rose-600"><Trash2 size={12} className="mr-1 inline" />清空</button>
        </div>
      </div>
      <div ref={ref} className="console-scroll min-h-0 flex-1">
        <div className="px-3 pb-3 pt-2 font-mono text-[12px] leading-[1.7]">
          {lines.length === 0 ? <div className="flex h-[180px] flex-col items-center justify-center gap-2 text-slate-400"><Radar size={20} className="opacity-50" /><span className="text-[11.5px]">设置目标后点击「开始」</span></div>
            : lines.map((l) => <div key={l.id} className={`flex items-start gap-2 whitespace-pre-wrap break-words ${color(l.level)}`}><span className="min-w-0 flex-1">{l.line}</span>{typeof l.rtt === 'number' && <span className="shrink-0 rounded bg-slate-100 px-1.5 text-[10px] text-slate-500">{l.rtt}ms</span>}</div>)}
        </div>
      </div>
    </div>
  );
}

function useProbe(mode?: string) {
  const [lines, setLines] = useState<Line[]>([]);
  const [stats, setStats] = useState<Stats>(EMPTY);
  const [running, setRunning] = useState(false);
  const idRef = useRef(0);
  useEffect(() => {
    /* 只接收本面板模式的输出：http / https 视为同一族 */
    const mine = (m?: string) => {
      if (!mode || !m) return true;
      if (mode === 'http') return m === 'http' || m === 'https';
      return m === mode;
    };
    const off = atkk.onEvent((ev) => {
      if (!mine(ev.mode)) return;
      if (ev.type === 'line') setLines((p) => [...p.slice(-600), { id: ++idRef.current, line: ev.line, level: ev.level, rtt: ev.rtt, certDays: typeof ev.certDays === 'number' ? ev.certDays : null, certIssuer: typeof ev.certIssuer === 'string' ? ev.certIssuer : '' }]);
      else if (ev.type === 'stats') setStats(ev.stats || EMPTY);
      else if (ev.type === 'status') setRunning(ev.status === 'running');
    });
    return () => { off(); };
  }, [mode]);
  const start = async (cfg: any) => {
    setLines([]); setStats(EMPTY);
    try { const r = await atkk.start(cfg); if (r && !r.ok) addToast({ title: '无法开始', description: r.error, color: 'danger', timeout: 4000 }); }
    catch (e: any) { addToast({ title: '启动失败', description: e.message, color: 'danger' }); }
  };
  const stop = async () => { await atkk.stop(); };
  return { lines, setLines, stats, running, start, stop };
}

function ProbeAction({ running, onStart, onStop }: { running: boolean; onStart: () => void; onStop: () => void }) {
  return (
    <div className={`action-stage h-9 w-full ${running ? 'stop-mode' : ''}`}>
      <button className={`action-btn text-[14px] ${running ? 'stop-mode' : ''}`} onClick={running ? onStop : onStart}>
        {running ? <><Square size={13} className="fill-white" /> 停止</> : <><Play size={14} className="fill-white" /> 开始</>}
      </button>
    </div>
  );
}

/* ======================= TCP Ping ======================= */
/* TCP / HTTP 端口：自由输入 1-65535。数字输入框清空再输会先变成 0（"0" + "6" = "06"），
   这里用文本态自己管：只收数字、最多 5 位，失焦或回车时夹到 1-65535。 */
const COMMON_PORTS = [80, 443, 22, 3389, 3306, 8080];

/* 端口 → 服务名。TCP 面板把「连通」的端口画成方块，方块里显示这里查到的服务名。 */
const PORT_SERVICE: Record<number, string> = {
  20: 'FTP-DATA', 21: 'FTP', 22: 'SSH', 23: 'TELNET', 25: 'SMTP', 53: 'DNS',
  67: 'DHCP', 68: 'DHCP', 69: 'TFTP', 80: 'HTTP', 81: 'HTTP-ALT', 88: 'KERBEROS',
  110: 'POP3', 111: 'RPCBIND', 123: 'NTP', 135: 'RPC', 137: 'NETBIOS', 138: 'NETBIOS',
  139: 'NETBIOS', 143: 'IMAP', 161: 'SNMP', 162: 'SNMP-TRAP', 179: 'BGP', 389: 'LDAP',
  443: 'HTTPS', 445: 'SMB', 464: 'KERBEROS', 465: 'SMTPS', 500: 'IKE', 512: 'REXEC',
  513: 'RLOGIN', 514: 'SYSLOG', 515: 'LPD', 548: 'AFP', 554: 'RTSP', 587: 'SMTP',
  623: 'IPMI', 631: 'IPP', 636: 'LDAPS', 873: 'RSYNC', 902: 'VMWARE', 989: 'FTPS',
  990: 'FTPS', 993: 'IMAPS', 995: 'POP3S', 1025: 'NFS', 1080: 'SOCKS', 1099: 'RMI',
  1194: 'OPENVPN', 1433: 'MSSQL', 1434: 'MSSQL-MON', 1521: 'ORACLE', 1701: 'L2TP',
  1723: 'PPTP', 1883: 'MQTT', 1900: 'SSDP', 2049: 'NFS', 2082: 'CPANEL', 2083: 'CPANEL',
  2181: 'ZOOKEEPER', 2222: 'SSH-ALT', 2375: 'DOCKER', 2376: 'DOCKER-TLS', 3000: 'GRAFANA',
  3128: 'SQUID', 3260: 'ISCSI', 3306: 'MYSQL', 3389: 'RDP', 3690: 'SVN', 4369: 'EPMD',
  4443: 'HTTPS-ALT', 5000: 'HTTP-ALT', 5432: 'POSTGRES', 5555: 'ADB', 5601: 'KIBANA',
  5672: 'AMQP', 5900: 'VNC', 5985: 'WINRM', 5986: 'WINRM-TLS', 6000: 'X11',
  6379: 'REDIS', 6443: 'KUBERNETES', 7001: 'WEBLOGIC', 8000: 'HTTP-ALT', 8006: 'PROXMOX',
  8080: 'HTTP-ALT', 8081: 'HTTP-ALT', 8086: 'INFLUXDB', 8088: 'HTTP-ALT', 8443: 'HTTPS-ALT',
  8888: 'HTTP-ALT', 9000: 'PORTTAINER', 9042: 'CASSANDRA', 9090: 'PROMETHEUS',
  9092: 'KAFKA', 9200: 'ELASTICSEARCH', 9300: 'ELASTICSEARCH', 9418: 'GIT', 9443: 'HTTPS-ALT',
  10000: 'WEBMIN', 11211: 'MEMCACHED', 15672: 'RABBITMQ', 27017: 'MONGODB', 27018: 'MONGODB',
  50000: 'DB2', 50070: 'HADOOP',
};
const serviceOf = (port: number) => PORT_SERVICE[port] || '未知服务';
function PortInput({ value, onChange, showPresets = true, placeholder = '1-65535' }: { value: number; onChange: (n: number) => void; showPresets?: boolean; placeholder?: string }) {
  const [text, setText] = useState(value ? String(value) : '');
  useEffect(() => { setText(value ? String(value) : ''); }, [value]);
  const commit = () => {
    const digits = text.replace(/\D/g, '').slice(0, 5);
    if (!digits) { setText(''); onChange(0); return; }
    const n = Math.min(65535, Math.max(1, Number(digits)));
    setText(String(n));
    onChange(n);
  };
  return (
    <div className="flex flex-col gap-1">
      <Input size="sm" value={text} inputMode="numeric" placeholder={placeholder}
        onValueChange={(v) => { const d = v.replace(/\D/g, '').slice(0, 5); setText(d); if (d) onChange(Math.min(65535, Number(d))); }}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
        classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full !px-2`, input: `${inputCls.input} text-center` }} />
      {showPresets && <div className="flex flex-wrap gap-1">
        {COMMON_PORTS.map((pt) => (
          <button key={pt} onClick={() => { setText(String(pt)); onChange(pt); }}
            className={`rounded border px-1 py-[1px] font-mono text-[10px] ${value === pt ? 'border-blue-300 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500 hover:border-blue-300 hover:text-blue-600'}`}>
            {pt}
          </button>
        ))}
      </div>}
    </div>
  );
}

/* 子网面板“查端口”跳转用的预填：App 在用户点选某主机时传入，含 nonce 以便
   同一 IP 可重复触发。只在 prefill 变化时应用一次，不接管后续手工输入。 */
export type TcpPrefill = { host: string; portFrom?: number; portTo?: number; nonce: number } | null;

export function TcpPanel({ ifaces, prefill }: { ifaces: Iface[]; prefill?: TcpPrefill }) {
  const [host, setHost] = useState('127.0.0.1');
  const [portFrom, setPortFrom] = useState(80);
  const [portTo, setPortTo] = useState(80);
  const [interval, setInterval_] = useState(1000);
  const [timeout, setTimeout_] = useState(1000);
  const [count, setCount] = useState(1);
  const [fast, setFast] = useState(true);
  const [conc, setConc] = useState(128);
  const [forever, setForever] = useState(false);
  const [sourceIp, setSourceIp] = useState('');
  const { lines, setLines, stats, running, start, stop } = useProbe('tcp');
  const side = useSideWidth('tcp', 330);
  /* 只记「握手成功」的端口：port → 握手耗时。失败的端口不进入这张表，也就不会显示。 */
  const [opens, setOpens] = useState<Record<number, number | null>>({});
  const [view, setView] = useState<'ports' | 'log'>('ports');
  /* 子网面板跳转预填：nonce 变化即应用一次（ host + 常用端口段 ）。 */
  useEffect(() => {
    if (!prefill) return;
    setHost(prefill.host);
    setPortFrom(prefill.portFrom ?? 80);
    setPortTo(prefill.portTo ?? 443);
    setOpens({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill?.nonce]);
  useEffect(() => {
    const off = atkk.onEvent((ev: any) => {
      if (!ev || !ev.type) return;
      if (ev.type === 'line' && ev.mode === 'tcp' && ev.level === 'reply' && typeof ev.port === 'number') {
        setOpens((prev) => (prev[ev.port] !== undefined ? prev : { ...prev, [ev.port]: typeof ev.rtt === 'number' ? ev.rtt : null }));
      } else if (ev.type === 'status' && ev.status === 'running') {
        setOpens({});
      }
    });
    return () => { off(); };
  }, []);
  const openPorts = useMemo(() => Object.keys(opens).map(Number).sort((a, b) => a - b), [opens]);
  const span = portTo >= portFrom ? portTo - portFrom + 1 : 0;
  const go = () => {
    if (!(portFrom >= 1 && portFrom <= 65535) || !(portTo >= 1 && portTo <= 65535)) {
      addToast({ title: '端口需在 1 ~ 65535 之间', color: 'warning', timeout: 2200 }); return;
    }
    if (portTo < portFrom) { addToast({ title: '结束端口不能小于起始端口', color: 'warning', timeout: 2200 }); return; }
    if (span > 1024) { addToast({ title: `一次最多扫 1024 个端口，当前 ${span} 个`, color: 'warning', timeout: 2600 }); return; }
    setOpens({});
    start({ mode: 'tcp', host: host.trim(), portFrom, portTo, interval, timeout: Math.max(timeout, 100), count: forever ? 1 : count, forever, sourceIp, concurrency: fast ? conc : 1 });
  };
  return (
    <div className="flex h-[calc(100vh-48px)] min-h-0 gap-3 p-3">
      <aside className={`${cardCls} flex shrink-0 flex-col gap-3 p-4`} style={{ width: side.width }}>
        <div className="section-caption"><Server size={14} /> TCP 端口连通探测</div>
        <div><Label>目标主机</Label><Input size="sm" value={host} onValueChange={setHost} placeholder="IP 或域名，如 example.com" startContent={<Globe size={15} className="text-blue-500" />} classNames={{ inputWrapper: `${inputCls.inputWrapper} h-9 min-h-9 !px-3`, input: 'font-mono !text-[13px] !text-slate-800' }} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <Label>TCP 端口范围（1-65535）</Label>
            <div className="flex items-center gap-1.5">
              <PortInput value={portFrom} onChange={setPortFrom} showPresets={false} placeholder="1" />
              <span className="text-[12px] text-slate-500">到</span>
              <PortInput value={portTo} onChange={setPortTo} showPresets={false} placeholder="10" />
              <span className="ml-0.5 shrink-0 font-mono text-[10.5px] text-slate-400">{span > 0 ? `${span} 个` : '范围无效'}</span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-1">
              {COMMON_PORTS.map((pt) => (
                <button key={pt} onClick={() => { setPortFrom(pt); setPortTo(pt); }}
                  className={`rounded border px-1.5 py-[1px] font-mono text-[10px] ${portFrom === pt && portTo === pt ? 'border-blue-300 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500 hover:border-blue-300 hover:text-blue-600'}`}>
                  {pt}
                </button>
              ))}
              <span className="ml-1 text-[10px] text-slate-400">点预设=单端口，起始≠结束 则整段扫描</span>
            </div>
          </div>
          <div><Label>探测间隔（每轮）</Label><Num value={interval} onChange={setInterval_} min={50} max={60000} w="w-full" suffix="ms" /></div>
          <div><Label>连接超时</Label><Num value={timeout} onChange={setTimeout_} min={100} max={60000} w="w-full" suffix="ms" /></div>
          <div><Label>探测次数{forever ? '（永远）' : ''}</Label><Num value={count} onChange={setCount} min={1} max={999999} w="w-full" /></div>
          <div className="col-span-2 flex items-center gap-2">
            <label className="flex items-center gap-2 text-[12.5px] text-slate-600">
              <input type="checkbox" checked={fast} onChange={(e) => setFast(e.target.checked)} className="h-4 w-4 accent-blue-600" /> 快速探测
            </label>
            <div className="flex items-center gap-1.5">
              <Num value={conc} onChange={setConc} min={2} max={256} w="w-[72px]" />
              <span className="text-[11px] text-slate-400">并发</span>
            </div>
            <span className="text-[10.5px] text-slate-400">{fast ? '耗时 ≈ 端口数 ÷ 并发 × 超时' : '逐个端口顺序握手，慢但报文最干净'}</span>
          </div>
        </div>
        <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={forever} onChange={(e) => setForever(e.target.checked)} className="h-4 w-4 accent-blue-600" /> 永远探测直到手动停止</label>
        <div><Label>源网卡 / 源 IP（多网卡出口选择）</Label><SourceSelect ifaces={ifaces} value={sourceIp} onChange={setSourceIp} /></div>
        <div className="rounded-xl border border-sky-200/70 bg-sky-50/60 px-3 py-2 text-[11px] leading-relaxed text-sky-800/80">适用于服务器封禁 ICMP 的场景：对指定端口发起 TCP 三次握手并统计连接耗时。</div>
        <div className="mt-auto"><ProbeAction running={running} onStart={go} onStop={stop} /></div>
      </aside>
      <PaneGrip onDown={side.onDown} onReset={side.reset} />
      <main className="flex min-w-0 flex-1 flex-col gap-3">
        <div className={`${cardCls} p-3`}>
          <div className="mb-2 flex items-center justify-between">
            <div className="section-caption"><Activity size={13} /> TCP 探测统计</div>
            <div className="flex items-center gap-1">
              <button onClick={() => setView('ports')} className={`rounded-md px-2 py-1 text-[11px] ${view === 'ports' ? 'bg-blue-50 font-semibold text-blue-600' : 'text-slate-500 hover:bg-blue-50 hover:text-blue-600'}`}>开放端口方块</button>
              <button onClick={() => setView('log')} className={`rounded-md px-2 py-1 text-[11px] ${view === 'log' ? 'bg-blue-50 font-semibold text-blue-600' : 'text-slate-500 hover:bg-blue-50 hover:text-blue-600'}`}>原始日志 {lines.length}</button>
            </div>
          </div>
          <StatGrid stats={stats} labels={view === 'ports'
            ? { sent: '已探测', ok: '连通端口', loss: '未连通端口', lossText: String(Math.max(0, stats.sent - stats.received)), avg: '平均握手' }
            : { sent: 'TCP 发送', avg: '平均握手' }} />
        </div>
        {view === 'log' ? <Console lines={lines} clear={() => { setLines([]); }} /> : (
          <div className={`${cardCls} flex min-h-0 flex-1 flex-col p-4`}>
            <div className="mb-3 flex items-center justify-between">
              <div className="section-caption">
                <Server size={13} /> 开放端口（仅显示握手成功的端口）
                <span className="ml-1 rounded bg-emerald-50 px-1.5 font-mono text-[11px] font-bold text-emerald-600">{openPorts.length}</span>
              </div>
              <div className="font-mono text-[11px] text-slate-500">扫描 {span > 0 ? span : 0} 个端口 · 连通 {openPorts.length} 个</div>
            </div>
            <div className="console-scroll min-h-0 flex-1">
              {openPorts.length === 0 ? (
                <div className="flex h-[180px] flex-col items-center justify-center gap-2 text-slate-400">
                  <Radar size={20} className="opacity-50" />
                  <span className="text-[11.5px]">{running ? '正在逐个端口握手，只有连通成功的端口才会出现在这里…' : '暂无连通端口 —— 设置目标与端口范围后点「开始」'}</span>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(104px, 1fr))', gap: '6px' }}>
                  {openPorts.map((port) => {
                    const rtt = opens[port];
                    return (
                      <div key={port} title={`${host}:${port} · ${serviceOf(port)} · 握手 ${rtt ?? '--'}ms`}
                        className="flex flex-col items-center justify-center rounded-lg border border-emerald-300/70 bg-emerald-50/80 px-1.5 py-1.5 leading-none">
                        <span className="font-mono text-[14px] font-bold text-emerald-700">{port}</span>
                        <span className="mt-1 max-w-full truncate text-[9.5px] font-semibold tracking-wide text-emerald-600/90">{serviceOf(port)}</span>
                        <span className="mt-0.5 font-mono text-[9px] text-emerald-500/80">{rtt ?? '--'}ms</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

/* ======================= Subnet Ping (254 hosts grid) ======================= */
type Cell = { ok: boolean; rtt: number | null; sent?: number; recv?: number; last?: number | null };
/* onCheckPorts 由 App 传入：点识别卡里的“查端口”时，停止网段扫描并跳转到
   TCP 面板、预填该主机 IP。 */
export function SubnetPanel({ localIp, onCheckPorts }: { localIp: string; onCheckPorts?: (ip: string) => void }) {
  const defaultBase = useMemo(() => { const p = localIp.split('.'); return p.length === 4 ? p.slice(0, 3).join('.') : '192.168.1'; }, [localIp]);
  const [base, setBase] = useState(defaultBase);
  const [timeout, setTimeout_] = useState(500);
  const [interval, setInterval_] = useState(5000);
  const [roundsLimit, setRoundsLimit] = useState(3);
  /* 扫描范围与并发可调：原来写死 1–254 / 并发 32，小段扫不了，小路由器还会被判离线 */
  const [fromHost, setFromHost] = useState(1);
  const [toHost, setToHost] = useState(254);
  const [conc, setConc] = useState(32);
  const [running, setRunning] = useState(false);
  const [cells, setCells] = useState<Record<number, Cell>>({});
  const [lastRound, setLastRound] = useState('');
  const [rounds, setRounds] = useState(0);
  /* ---- Phase 3 P2 设备识别（惰性 + 缓存，不进扫描循环） ----
     宿主的网段事件只带 ip / ok / rtt：没有主机名、没有 MAC，所以识别信号
     目前只有：网关地址（atkk.getGateway，一次性取）、本机 IP、末段地址。
     主机名 / MAC / 开放端口字段已预留（null = 未提供），宿主一旦在事件里
     附带即可直接参与推测，见 SubnetDetail 卡片内的说明与 CHANGES.md。
     识别只在用户点中某格时算一次（纯本地函数，毫秒级，useMemo 缓存），
     新一轮扫描开始即清空；扫描循环本身零新增开销。 */
  const [gatewayIp, setGatewayIp] = useState('');
  const [selected, setSelected] = useState<number | null>(null);
  useEffect(() => { atkk.getGateway().then((g) => { if (g) setGatewayIp(g); }).catch(() => {}); }, []);
  const side = useSideWidth('subnet', 310);
  useEffect(() => { setBase(defaultBase); }, [defaultBase]);
  useEffect(() => {
    const off = atkk.onEvent((ev) => {
      if (ev.type === 'status') setRunning(ev.status === 'running');
      else if (ev.type === 'subnet') {
        setCells((prev) => {
          const old = prev[ev.octet] || { ok: false, rtt: null, sent: 0, recv: 0, last: null };
          return { ...prev, [ev.octet]: { ok: !!ev.ok, rtt: ev.ok ? ev.rtt : null, sent: (old.sent || 0) + 1, recv: (old.recv || 0) + (ev.ok ? 1 : 0), last: ev.ok ? ev.rtt :null } };
        });
      } else if (ev.type === 'subnetBatch' && Array.isArray(ev.cells)) {
        setCells((prev) => {
          const next = { ...prev };
          for (const c of ev.cells) {
            const old = prev[c.octet] || { ok: false, rtt: null, sent: 0, recv: 0, last: null };
            next[c.octet] = { ok: !!c.ok, rtt: c.ok ? c.rtt : null, sent: (old.sent || 0) + 1, recv: (old.recv || 0) + (c.ok ? 1 : 0), last: c.ok ? c.rtt : null };
          }
          return next;
        });
      } else if (ev.type === 'subnetCycle') { setLastRound(ev.time || new Date().toLocaleTimeString('zh-CN', { hour12: false })); setRounds((n) => n + 1); }
    });
    return () => { off(); };
  }, []);
  const cleanBase = () => base.trim().replace(/\.0(\/24)?$/, '').replace(/\/24$/, '');
  const go = async () => {
    const b = cleanBase();
    if (b.split('.').length !== 3) { addToast({ title: '网段格式示例：192.168.1', color: 'warning', timeout: 2500 }); return; }
    setCells({}); setRounds(0); setLastRound('');
    setSelected(null);
    const r = await atkk.start({
      mode: 'subnet', base: b, timeout, interval, count: roundsLimit,
      from: Math.min(fromHost, toHost), to: Math.max(fromHost, toHost), concurrency: conc,
    });
    if (r && !r.ok) addToast({ title: '无法开始', description: r.error, color: 'danger', timeout: 3000 });
  };
  const stop = async () => { await atkk.stop(); };
  const lo = Math.min(fromHost, toHost), hi = Math.max(fromHost, toHost);
  const nodeCount = hi - lo + 1;
  const list = Object.keys(cells).map(Number).filter((n) => n >= lo && n <= hi).map((n) => cells[n]);
  const online = list.filter((c) => c.ok).length;
  const probed = list.length;
  const offline = probed - online;
  const rtts = list.filter((c) => c.rtt !== null).map((c) => c.rtt as number);
  const avg = rtts.length ? (rtts.reduce((a, b) => a + b, 0) / rtts.length).toFixed(1) : '--';
  /* 惰性识别：只在用户点中某格后才算（useMemo，依赖选中格与该格数据，
     其余格子不算；纯本地函数，毫秒级）。宿主事件日后带上 hostname / mac
     后，这里直接取用，无需改推测逻辑。 */
  const selectedIdent: HostIdentity | null = useMemo(() => {
    if (selected === null) return null;
    const c = cells[selected];
    if (!c) return null;
    const ip = `${cleanBase()}.${selected}`;
    const hostname: string | null = (c as any).hostname || null;
    const mac: string | null = (c as any).mac || null;
    const vendor = lookupVendor(mac);
    return {
      ip, octet: selected, ok: c.ok, rtt: c.rtt, sent: c.sent || 0, recv: c.recv || 0,
      hostname, mac, vendor,
      guess: guessDeviceType({
        ip, octet: selected,
        isGateway: !!gatewayIp && ip === gatewayIp,
        isLocal: ip === localIp,
        mac, vendor, hostname,
        openPorts: null, /* TCP 面板扫出的端口目前不回流到这里，见 CHANGES.md */
        rtt: c.rtt,
      }),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, cells, gatewayIp, localIp]);
  return (
    <div className="flex h-[calc(100vh-48px)] min-h-0 gap-3 p-3">
      <aside className={`${cardCls} flex shrink-0 flex-col gap-3 p-4`} style={{ width: side.width }}>
        <div className="section-caption"><Network size={14} /> 网段 Ping（/24 · 自定义范围）</div>
        <div><Label>网段前缀</Label><Input size="sm" value={base} onValueChange={setBase} placeholder="例如 192.168.1" classNames={{ inputWrapper: `${inputCls.inputWrapper} h-9 min-h-9 !px-3`, input: 'font-mono !text-[13px] !text-slate-800' }} /></div>
        <div className="grid grid-cols-3 gap-2">
          <div><Label>起始</Label><Num value={fromHost} onChange={setFromHost} min={1} max={254} w="w-full" /></div>
          <div><Label>结束</Label><Num value={toHost} onChange={setToHost} min={1} max={254} w="w-full" /></div>
          <div><Label>并发</Label><Num value={conc} onChange={setConc} min={1} max={128} w="w-full" /></div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>单机超时</Label><Num value={timeout} onChange={setTimeout_} min={100} max={10000} w="w-full" suffix="ms" /></div>
          <div><Label>轮询间隔</Label><Num value={interval} onChange={setInterval_} min={500} max={60000} w="w-full" suffix="ms" /></div>
          <div className="col-span-2"><Label>轮次（0 = 一直扫）</Label><Num value={roundsLimit} onChange={setRoundsLimit} min={0} max={999} w="w-full" suffix="轮" /></div>
        </div>
        <ProbeAction running={running} onStart={go} onStop={stop} />
        <div className="grid grid-cols-2 gap-2">
          <div className="stat-tile"><div className="text-[10.5px] text-slate-500">在线主机</div><div className="mt-1 font-mono text-[18px] font-bold text-emerald-600">{online}</div></div>
          <div className="stat-tile"><div className="text-[10.5px] text-slate-500">未响应</div><div className="mt-1 font-mono text-[18px] font-bold text-rose-600">{offline}</div></div>
          <div className="stat-tile"><div className="text-[10.5px] text-slate-500">平均延迟</div><div className="mt-1 font-mono text-[18px] font-bold text-indigo-600">{avg}<span className="ml-0.5 text-[10px] font-normal text-slate-400">ms</span></div></div>
          <div className="stat-tile"><div className="text-[10.5px] text-slate-500">已扫描 / 轮次</div><div className="mt-1 font-mono text-[18px] font-bold text-blue-600">{probed}<span className="ml-1 text-[11px] font-normal text-slate-400">/ {rounds}</span></div></div>
        </div>
        <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-[11.5px] leading-relaxed text-slate-600">
          <div className="flex items-center gap-2"><i className="h-3 w-3 rounded-[4px] bg-emerald-500" /> 在线（显示延迟）</div>
          <div className="flex items-center gap-2"><i className="h-3 w-3 rounded-[4px] bg-rose-500" /> 无响应 / 超时</div>
          <div className="flex items-center gap-2"><i className="h-3 w-3 rounded-[4px] bg-slate-200" /> 待探测</div>
          <div className="pt-1 text-[11px] text-slate-400">每格对应一个 IP 的最后一段（{lo}–{hi}），悬停可查看完整 IP、延迟与丢包率；点在线主机可查看识别卡片（类型推测 / 主机名 / 厂商 / 查端口）。{lastRound && <><br />最近完成：{lastRound}</>}</div>
        </div>
      </aside>
      <PaneGrip onDown={side.onDown} onReset={side.reset} />
      <main className="flex min-w-0 flex-1 flex-col gap-3">
        <div className={`${cardCls} flex min-h-0 flex-1 flex-col p-4`}>
          <div className="mb-3 flex items-center justify-between">
            <div className="section-caption"><Activity size={13} /> {cleanBase() || '网段'} .{lo} – .{hi} 主机存活方格图</div>
            <div className="font-mono text-[11.5px] text-slate-500">在线 {online} · 未响应 {offline} · 待探测 {Math.max(0, nodeCount - probed)}</div>
          </div>
          <div className="console-scroll min-h-0 flex-1">
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(46px, 1fr))', gap: '5px' }}>
              {Array.from({ length: nodeCount }, (_, idx) => {
                const n = lo + idx; const c = cells[n];
                const tip = `${cleanBase()}.${n} · ` + (!c ? '待探测' : `${c.ok ? '在线' : '无响应'} · 最后延迟 ${c.last ?? '--'}ms · 成功 ${c.recv || 0}/${c.sent || 0}`) + (c && c.ok ? ' · 点击查看识别' : '');
                const style = !c ? 'border-slate-200 bg-slate-100/80 text-slate-400' : c.ok ? (c.rtt !== null && c.rtt < 10 ? 'border-emerald-500/50 bg-emerald-500 text-white' : c.rtt !== null && c.rtt < 50 ? 'border-emerald-400/50 bg-emerald-400 text-white' : 'border-amber-400/60 bg-amber-400 text-white') : 'border-rose-400/60 bg-rose-500 text-white';
                const sel = selected === n ? 'ring-2 ring-blue-500 ring-offset-1' : '';
                return (
                  <div key={n} title={tip} role={c && c.ok ? 'button' : undefined} tabIndex={c && c.ok ? 0 : undefined}
                    onClick={() => { if (c && c.ok) setSelected(selected === n ? null : n); }}
                    onKeyDown={(e) => { if ((e.key === 'Enter' || e.key === ' ') && c && c.ok) { e.preventDefault(); setSelected(selected === n ? null : n); } }}
                    className={`flex aspect-square min-h-[26px] flex-col items-center justify-center rounded-md border font-mono leading-none ${style} ${sel} ${c && c.ok ? 'cursor-pointer' : ''}`}>
                    <span className="text-[11.5px] font-bold">{n}</span>
                    {c && c.ok && c.rtt !== null && <span className="mt-0.5 text-[9px] opacity-90">{c.rtt}ms</span>}
                    {c && !c.ok && <span className="mt-0.5 text-[9px] opacity-90">×</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
        {selectedIdent && (
          <SubnetHostCard host={selectedIdent} onCheckPorts={onCheckPorts} onClose={() => setSelected(null)} />
        )}
      </main>
    </div>
  );
}

/* ======================= SSL 证书到期提醒 ======================= */
/* Phase 3 · 证书剩余天数优先读宿主下发的结构化字段（line 事件的 certDays /
   certIssuer，host/Program.cs 的 TLS 回调在 certText 之外另算一份）；
   旧宿主 / 旧日志行没有这两个字段时，才回退到从结果行文本正则解析：
   " | 证书 <颁发者> · 剩余 N 天" / " | 证书 <颁发者> · 已过期 N 天"。
   分级与 Phase 1 的延迟分级同色系：>30 天正常 emerald /
   8–30 天提醒 amber / 2–7 天紧急 orange / ≤1 天与已过期严重 rose。
   跨阈值提醒：监控中剩余天数首次跌破 30 / 7 / 1 天时各弹一次 toast
   （同一目标同一阈值只弹一次，换目标或重启探测后重新记）。 */
type CertTier = 'ok' | 'warn' | 'urgent' | 'critical' | 'expired';
type CertInfo = { days: number; issuer: string };
/* 正则 fallback：只在旧宿主 / 旧日志行没有 certDays 结构化字段时用。
   导出供冒烟测试直接验证（UI 里仍优先读结构化字段）。 */
export function parseCertDays(line: string): CertInfo | null {
  const m = line.match(/证书\s+(.+?)\s*·\s*(剩余\s*(-?\d+)\s*天|已过期\s*(\d+)\s*天)/);
  if (!m) return null;
  const days = m[3] !== undefined ? Number(m[3]) : -Number(m[4]);
  if (!Number.isFinite(days)) return null;
  return { days, issuer: m[1].trim() };
}
function certTier(days: number): CertTier {
  if (days < 0) return 'expired';
  if (days <= 1) return 'critical';
  if (days <= 7) return 'urgent';
  if (days <= 30) return 'warn';
  return 'ok';
}
function certReminder(c: CertInfo): string {
  const t = certTier(c.days);
  if (t === 'expired') return `证书已过期 ${-c.days} 天，请立即更换`;
  if (t === 'critical') return c.days === 0 ? '证书今天到期，请立即续期' : `证书 ${c.days} 天后到期，请立即续期`;
  if (t === 'urgent') return `证书 ${c.days} 天后到期，请尽快续期`;
  if (t === 'warn') return `证书 ${c.days} 天后到期，请安排续期`;
  return `证书有效，剩余 ${c.days} 天`;
}
const CERT_TIER_CLS: Record<CertTier, string> = {
  ok: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  warn: 'border-amber-200 bg-amber-50 text-amber-700',
  urgent: 'border-orange-200 bg-orange-50 text-orange-700',
  critical: 'border-rose-200 bg-rose-50 text-rose-700',
  expired: 'border-rose-200 bg-rose-50 text-rose-700',
};
const CERT_TIER_DOT: Record<CertTier, string> = {
  ok: 'bg-emerald-500',
  warn: 'bg-amber-500',
  urgent: 'bg-orange-500',
  critical: 'bg-rose-500',
  expired: 'bg-rose-500',
};

/* ======================= HTTP / HTTPS ======================= */
export function HttpPanel({ ifaces }: { ifaces: Iface[] }) {
  const [protocol, setProtocol] = useState<'http' | 'https'>('https');
  const [host, setHost] = useState('www.baidu.com');
  const [port, setPort] = useState(443);
  const [path, setPath] = useState('/');
  const [interval, setInterval_] = useState(1000);
  const [timeout, setTimeout_] = useState(3000);
  const [count, setCount] = useState(4);
  const [forever, setForever] = useState(false);
  const [sourceIp, setSourceIp] = useState('');
  const [ignoreCert, setIgnoreCert] = useState(false);
  const { lines, setLines, stats, running, start, stop } = useProbe();
  /* 证书到期提醒：取最新一行的证书剩余天数——优先结构化字段，正则只作 fallback */
  const cert = useMemo(() => {
    for (let k = lines.length - 1; k >= 0; k--) {
      const l = lines[k];
      if (typeof l.certDays === 'number') return { days: l.certDays, issuer: l.certIssuer || '' };
      const p = parseCertDays(l.line);
      if (p) return p;
    }
    return null;
  }, [lines]);
  /* 跨阈值弹窗：剩余天数首次跌破 30 / 7 / 1 天时各弹一次（每目标每阈值一次） */
  const certFiredRef = useRef<Set<string>>(new Set());
  const certTargetRef = useRef('');
  useEffect(() => {
    if (!cert || protocol !== 'https' || !running) return;
    const target = `${host.trim()}:${port}`;
    if (certTargetRef.current !== target) { certTargetRef.current = target; certFiredRef.current.clear(); }
    for (const th of [30, 7, 1]) {
      if (cert.days > th) continue;
      const key = `${target}:${th}`;
      if (certFiredRef.current.has(key)) continue;
      certFiredRef.current.add(key);
      addToast({
        title: `证书到期提醒（${th} 天阈值）`,
        description: `${host.trim()}：${certReminder(cert)}`,
        color: th <= 1 ? 'danger' : 'warning', timeout: 9000,
      });
    }
  }, [cert, host, port, protocol, running]);
  const certTierNow = cert ? certTier(cert.days) : null;
  const side = useSideWidth('http', 350);
  const switchProto = (p: 'http' | 'https') => { setProtocol(p); if (p === 'https' && port === 80) setPort(443); if (p === 'http' && port === 443) setPort(80); };
  const go = () => start({ mode: protocol, host: host.trim(), port, path: path || '/', interval, timeout: Math.max(timeout, 300), count: forever ? 1 : count, forever, sourceIp, tlsInsecure: ignoreCert });
  return (
    <div className="flex h-[calc(100vh-48px)] min-h-0 gap-3 p-3">
      <aside className={`${cardCls} flex shrink-0 flex-col gap-3 p-4`} style={{ width: side.width }}>
        <div className="section-caption"><ShieldCheck size={14} /> HTTP / HTTPS 探测</div>
        <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100/80 p-1">
          {(['http', 'https'] as const).map((p) => <button key={p} onClick={() => switchProto(p)} className={`rounded-lg py-1.5 text-[12.5px] font-semibold transition ${protocol === p ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500'}`}>{p === 'http' ? 'HTTP' : 'HTTPS'}</button>)}
        </div>
        <div><Label>目标主机 / 域名</Label><Input size="sm" value={host} onValueChange={setHost} placeholder="example.com" classNames={{ inputWrapper: `${inputCls.inputWrapper} h-9 min-h-9 !px-3`, input: 'font-mono !text-[13px] !text-slate-800' }} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>端口（1-65535）</Label><PortInput value={port} onChange={setPort} /></div>
          <div><Label>路径 / Path</Label><Input size="sm" value={path} onValueChange={setPath} classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full` }} /></div>
          <div><Label>探测间隔</Label><Num value={interval} onChange={setInterval_} min={50} max={60000} w="w-full" suffix="ms" /></div>
          <div><Label>超时</Label><Num value={timeout} onChange={setTimeout_} min={300} max={60000} w="w-full" suffix="ms" /></div>
          <div><Label>探测次数{forever ? '（永远）' : ''}</Label><Num value={count} onChange={setCount} min={1} max={999999} w="w-full" /></div>
          <div><Label>源网卡 / 源 IP</Label><SourceSelect ifaces={ifaces} value={sourceIp} onChange={setSourceIp} /></div>
        </div>
        <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={forever} onChange={(e) => setForever(e.target.checked)} className="h-4 w-4 accent-blue-600" /> 永远探测直到手动停止</label>
        {protocol === 'https' && (
          <label className="flex items-center gap-2 text-[12.5px] text-slate-600"><input type="checkbox" checked={ignoreCert} onChange={(e) => setIgnoreCert(e.target.checked)} className="h-4 w-4 accent-blue-600" /> 忽略证书错误（自签 / 过期也判连通）</label>
        )}
        <div className="rounded-xl border border-indigo-200/70 bg-indigo-50/60 px-3 py-2 text-[11px] leading-relaxed text-indigo-800/80">每轮记录 DNS/建连、TLS 握手（HTTPS）、首字节 TTFB、响应状态码与总耗时。HTTPS 默认校验证书，自签 / 过期 / 域名不符判失败；结果行会带协商协议与证书剩余天数。</div>
        <div className="mt-auto"><ProbeAction running={running} onStart={go} onStop={stop} /></div>
      </aside>
      <PaneGrip onDown={side.onDown} onReset={side.reset} />
      <main className="flex min-w-0 flex-1 flex-col gap-3">
        <div className={`${cardCls} p-3`}>
          <div className="mb-2 flex items-center justify-between">
            <div className="section-caption"><Activity size={13} /> HTTP 探测统计</div>
            <button type="button" disabled={!stats.sent}
              className="rounded-md border border-slate-200 bg-white px-2 py-1 text-[11px] text-slate-600 hover:border-blue-300 hover:text-blue-600 disabled:opacity-40"
              onClick={() => {
                /* Phase 3 · HTTP 快照：Stats 只有 min/max/avg，无 P95（记 null，见 note） */
                addSnapshot({
                  id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
                  savedAt: new Date().toISOString(), target: `${protocol}://${host}:${port}${path}`, mode: 'http',
                  min: stats.min, avg: stats.avg, p95: null, loss: stats.loss, sent: stats.sent, received: stats.received,
                  extra: [{ k: '协议', v: protocol.toUpperCase() }, { k: '目标', v: host }],
                  note: 'HTTP 无 P95（Stats 只有 min/max/avg）',
                });
                addToast({ title: '快照已保存', description: `${host} · 丢包 ${stats.loss.toFixed(1)}% · 平均 ${stats.avg !== null ? stats.avg.toFixed(1) : '--'}ms`, color: 'success', timeout: 2200 });
              }}>
              保存快照
            </button>
          </div>
          <StatGrid stats={stats} labels={{ sent: '探测请求', avg: '平均总耗时' }} />
        </div>
        {protocol === 'https' && cert && certTierNow && (
          <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[12px] leading-relaxed ${CERT_TIER_CLS[certTierNow]}`}
            title="证书到期提醒阈值：30 天 / 7 天 / 1 天；分级与延迟分级同色（正常 emerald / 提醒 amber / 紧急 orange / 严重 rose）">
            <ShieldCheck size={14} className="shrink-0" />
            <span className="font-semibold">证书到期提醒</span>
            <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${CERT_TIER_DOT[certTierNow]}`} />
            <span className="min-w-0 truncate">{cert.issuer ? `${cert.issuer} · ` : ''}{certReminder(cert)}</span>
            <span className="ml-auto shrink-0 font-mono text-[11px] opacity-75">{cert.days < 0 ? `已过期 ${-cert.days} 天` : `剩余 ${cert.days} 天`}</span>
          </div>
        )}
        <Console lines={lines} clear={() => { setLines([]); }} />
      </main>
    </div>
  );
}

/* ======================= 路由追踪（原生 ICMP 逐跳） ======================= */
type Hop = {
  hop: number; address: string; name: string;
  last: number | null; avg: number | null; best: number | null; worst: number | null; stdev: number | null;
  loss: number; lost: number; sent: number; recv: number; reached: boolean; changed: boolean;
};

function mtrTable(list: Hop[], meta: { host: string; target: string; cycle: number }): string {
  const head = ['跳', '节点', '地址', '丢包%', '发送', '接收', '丢失', '最新', '平均', '最好', '最差', '偏差'];
  const rows = list.map((h) => [
    String(h.hop), h.name || '???', h.address || '???',
    h.sent ? h.loss.toFixed(1) : '100.0', String(h.sent), String(h.recv), String(h.lost),
    h.last === null ? '-' : String(h.last), h.avg === null ? '-' : h.avg.toFixed(1),
    h.best === null ? '-' : String(h.best), h.worst === null ? '-' : String(h.worst),
    h.stdev === null ? '-' : h.stdev.toFixed(1),
  ]);
  return [head, ...rows].map((r) => r.join('\t')).join('\n')
    + `\n\n# ATKKPING ${meta.host} → ${meta.target} 轮次 ${meta.cycle} 导出 ${new Date().toLocaleString('zh-CN')}`;
}

/* 逐跳趋势迷你图（P1-b）：最近若干轮的 last 延迟折线，超时断点。 */
function HopSpark({ entries }: { entries: { last: number | null }[] }) {
  if (!entries || entries.length < 2) return <span className="text-slate-300">—</span>;
  const w = 64, h = 20;
  const vals = entries.map((e) => e.last).filter((v): v is number => typeof v === 'number');
  const max = Math.max(10, ...vals);
  const step = entries.length > 1 ? w / (entries.length - 1) : w;
  const yOf = (v: number) => h - 2 - (Math.min(v, max) / max) * (h - 4);
  let path = '';
  let pen = false;
  entries.forEach((e, i) => {
    if (e.last === null) { pen = false; return; }
    path += `${pen ? ' L' : ' M'}${(i * step).toFixed(1)} ${yOf(e.last).toFixed(1)}`;
    pen = true;
  });
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="inline-block align-middle" role="img"
      aria-label={`最近 ${entries.length} 轮延迟趋势`}>
      {path && <path d={path.trim()} fill="none" stroke="var(--atkk-chart-line, #2563eb)" strokeWidth={1.2} strokeLinejoin="round" strokeLinecap="round" />}
    </svg>
  );
}

export function MtrPanel({ onLookupIp }: { onLookupIp?: (ip: string) => void } = {}) {
  const [host, setHost] = useState('223.5.5.5');
  const [maxHops, setMaxHops] = useState(30);
  const [timeout, setTimeout_] = useState(1000);
  const [interval, setInterval_] = useState(1000);
  const [probes, setProbes] = useState(1);
  const [cyclesLimit, setCyclesLimit] = useState(3);
  const [proto, setProto] = useState<'icmp' | 'tcp' | 'udp'>('icmp');
  const [port, setPort] = useState(443);
  const [names, setNames] = useState(true);
  const [alertOn, setAlertOn] = useState(false);
  const [alertLoss, setAlertLoss] = useState(20);
  const [alertRtt, setAlertRtt] = useState(300);
  const [running, setRunning] = useState(false);
  const [cycle, setCycle] = useState(0);
  const cycleRef = useRef(0);
  const [target, setTarget] = useState('');
  const [hops, setHops] = useState<Record<number, Hop>>({});
  const [errorMsg, setErrorMsg] = useState('');
  const [routeNote, setRouteNote] = useState('');
  /* P1-a/c：诊断用的网关地址；P1-c：表格 / 拓扑视图切换（默认表格）；
     P1-b：逐跳多轮趋势（每跳最近 30 轮的 last / loss 快照）。 */
  const [gatewayIp, setGatewayIp] = useState('');
  const [view, setView] = useState<'table' | 'graph'>('table');
  const [trend, setTrend] = useState<Record<number, { cycle: number; last: number | null; loss: number; sent: number }[]>>({});
  useEffect(() => { atkk.getGateway().then((g) => { if (g) setGatewayIp(g); }).catch(() => {}); }, []);
  const side = useSideWidth('mtr', 336);
  const { sort, toggle } = useSort('mtr', { key: 'hop', dir: 1 });
  useEffect(() => {
    const off = atkk.onEvent((ev) => {
      if (ev.type === 'status') { setRunning(ev.status === 'running'); if (ev.status === 'running') { setErrorMsg(''); setRouteNote(''); } }
      else if (ev.type === 'mtrError') setErrorMsg(String(ev.message || '路由追踪失败'));
      else if (ev.type === 'mtrNotice') setRouteNote(String(ev.message || ''));
      else if (ev.type === 'mtrTarget') setTarget(String(ev.ip || ''));
      else if (ev.type === 'mtrCycle') { cycleRef.current = ev.cycle; setCycle(ev.cycle); }
      else if (ev.type === 'routeChanged') {
        setRouteNote(`第 ${ev.cycle} 轮检测到路由变化：${Array.isArray(ev.previous) ? ev.previous.length : 0} 跳 → ${Array.isArray(ev.current) ? ev.current.length : 0} 跳`);
      }
      else if (ev.type === 'mtrCycleDone' && ev.routeChanged) {
        setRouteNote((prev) => prev || `第 ${ev.cycle} 轮检测到路由变化`);
      }
      else if (ev.type === 'mtr') {
        setHops((prev) => {
          const old = prev[ev.hop];
          const n: Hop = {
            hop: ev.hop,
            address: ev.address || old?.address || '',
            name: ev.name || old?.name || '',
            last: typeof ev.last === 'number' ? ev.last : null,
            avg: typeof ev.avg === 'number' ? ev.avg : null,
            best: typeof ev.best === 'number' ? ev.best : null,
            worst: typeof ev.worst === 'number' ? ev.worst : null,
            stdev: typeof ev.stdev === 'number' ? ev.stdev : null,
            loss: typeof ev.loss === 'number' ? ev.loss : 0,
            sent: typeof ev.sent === 'number' ? ev.sent : 0,
            recv: typeof ev.recv === 'number' ? ev.recv : 0,
            lost: typeof ev.lost === 'number' ? ev.lost : (Number(ev.sent || 0) - Number(ev.recv || 0)),
            reached: !!ev.reached,
            changed: !!ev.changed,
          };
          /* P1-b：逐跳趋势快照——同一跳的 (last, loss, sent) 三元组变了才记一轮，
             避免同一轮的重复事件刷出多个点；每跳最多留 30 轮。 */
          setTrend((tprev) => {
            const arr = tprev[ev.hop] || [];
            const lastEntry = arr[arr.length - 1];
            if (lastEntry && lastEntry.last === n.last && lastEntry.loss === n.loss && lastEntry.sent === n.sent) return tprev;
            return { ...tprev, [ev.hop]: [...arr.slice(-29), { cycle: cycleRef.current, last: n.last, loss: n.loss, sent: n.sent }] };
          });
          return { ...prev, [ev.hop]: n };
        });
      }
    });
    return () => { off(); };
  }, []);
  const go = async () => {
    setHops({}); setCycle(0); cycleRef.current = 0; setTrend({}); setErrorMsg(''); setTarget(''); setRouteNote('');
    const alert = alertOn ? { enabled: true, lossPct: alertLoss, rttMs: alertRtt } : { enabled: false };
    const r = await atkk.start({ mode: 'mtr', host: host.trim(), maxHops, timeout, interval, probesPerHop: probes, resolveNames: names, alert, count: cyclesLimit, proto, port });
    if (r && !r.ok) addToast({ title: '无法开始', description: r.error, color: 'danger', timeout: 4000 });
  };
  const stop = async () => { await atkk.stop(); };
  /* Object.values 在 Record<number, Hop> 上推断为 unknown[]（TS 库签名原因，
     基线已有同类报错），这里显式断言为 Hop[]：仅类型层面，无运行时变化。 */
  const list: Hop[] = (Object.values(hops) as Hop[]).sort((a, b) => a.hop - b.hop);
  const rows = sortList(list, sort, (h, k) => (h as any)[k]);
  const reached = list.find((h) => h.reached);
  const maxRtt = Math.max(50, ...list.map((h) => h.last || 0));

  const doCopy = async () => {
    const txt = mtrTable(list, { host, target: target || host, cycle });
    try { await navigator.clipboard.writeText(txt); addToast({ title: '已复制到剪贴板', color: 'success', timeout: 1600 }); }
    catch { addToast({ title: '复制失败', description: '剪贴板不可用', color: 'danger', timeout: 2000 }); }
  };
  const doExportTxt = () => {
    const txt = mtrTable(list, { host, target: target || host, cycle });
    atkk.exportAny(txt, `mtr-${(target || host).replace(/[^\w.-]/g, '_')}-${Date.now()}.txt`, '文本文件|*.txt|所有文件|*.*')
      .then((r) => addToast({ title: r.ok ? '已导出文本' : '导出失败', description: r.ok ? r.path : r.error, color: r.ok ? 'success' : 'danger', timeout: 2800 }));
  };
  const doExportHtml = () => {
    const esc = (s: any) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const safeTarget = esc(target || host);
    /* P1-a/c：导出里附上同一份诊断提示（纯文本）与拓扑图（内联 SVG）。 */
    const diag = diagnoseRoute(list, gatewayIp);
    const diagHtml = diag
      ? `<h2>诊断提示（仅供参考，非确诊）</h2><p>${esc(diag.title)}</p><ul>${diag.evidence.map((e) => `<li>${esc(e)}</li>`).join('')}<li>${esc(diag.advice)}</li></ul>`
      : '';
    const topoHtml = list.length ? `<h2>路由拓扑</h2>${topologySvg(list)}` : '';
    const html = `<!doctype html><meta charset="utf-8"><title>MTR ${safeTarget}</title>`
      + `<style>body{font:13px/1.6 -apple-system,Segoe UI,sans-serif;padding:20px;color:#0f172a}h1{font-size:16px}h2{font-size:13px;margin:18px 0 6px;color:#334155}table{border-collapse:collapse;width:100%;font-family:ui-monospace,Consolas,monospace;font-size:12px}th,td{border:1px solid #dbeafe;padding:4px 8px;text-align:right}th{background:#eff6ff}td:nth-child(2),td:nth-child(3){text-align:left}.x{color:#e11d48}</style>`
      + `<h1>ATKKPING 路由追踪 · ${esc(host)} → ${safeTarget}</h1><p>轮次 ${cycle} · ${new Date().toLocaleString('zh-CN')}</p>${diagHtml}${topoHtml}<h2>逐跳明细</h2><table><thead><tr>`
      + ['跳', '节点', '地址', '丢包%', '发送', '接收', '丢失', '最新', '平均', '最好', '最差', '偏差'].map((h) => `<th>${h}</th>`).join('')
      + '</tr></thead><tbody>'
      + list.map((h) => `<tr><td>${h.hop}</td><td>${esc(h.name || '???')}</td><td>${esc(h.address || '???')}</td>`
        + `<td class="${h.loss > 0 ? 'x' : ''}">${h.sent ? h.loss.toFixed(1) : '100.0'}</td><td>${h.sent}</td><td>${h.recv}</td><td>${h.lost}</td>`
        + `<td>${h.last ?? '-'}</td><td>${h.avg !== null ? h.avg.toFixed(1) : '-'}</td><td>${h.best ?? '-'}</td><td>${h.worst ?? '-'}</td><td>${h.stdev !== null ? h.stdev.toFixed(1) : '-'}</td></tr>`).join('')
      + '</tbody></table>';
    atkk.exportAny(html, `mtr-${(target || host).replace(/[^\w.-]/g, '_')}-${Date.now()}.html`, 'HTML 文件|*.html|所有文件|*.*')
      .then((r) => addToast({ title: r.ok ? '已导出 HTML' : '导出失败', description: r.ok ? r.path : r.error, color: r.ok ? 'success' : 'danger', timeout: 2800 }));
  };
  const doSaveSession = () => {
    atkk.saveSession({ mode: 'mtr', host, target, maxHops, timeout, interval, probesPerHop: probes, cycle, hops: list })
      .then((r) => addToast({ title: r.ok ? '会话已保存' : r.canceled ? '已取消' : '保存失败', description: r.ok ? r.path : r.error, color: r.ok ? 'success' : 'danger', timeout: 2800 }));
  };
  /* Phase 3 · MTR 快照：以到达跳（未到达则取最远有数据的一跳）的累计指标为准；
     逐跳只有 last/avg/best/worst，无 P95（记 null，见 note）；跳数/轮次放 extra。 */
  const doSaveSnapshot = () => {
    const hop = reached || (list.length ? list[list.length - 1] : null);
    if (!hop || !hop.sent) { addToast({ title: '暂无可保存的快照', description: '等追踪跑出数据后再保存', color: 'warning', timeout: 2200 }); return; }
    addSnapshot({
      id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      savedAt: new Date().toISOString(), target: target || host, mode: 'mtr',
      min: hop.best, avg: hop.avg, p95: null, loss: hop.loss, sent: hop.sent, received: hop.recv,
      extra: [
        { k: '跳数', v: String(list.length), num: list.length },
        { k: '轮次', v: String(cycle), num: cycle },
        { k: '到达跳', v: reached ? String(reached.hop) : '未到达', num: reached ? reached.hop : null },
      ],
      note: 'MTR 无 P95（逐跳只有 last/avg/best/worst）；min 取到达跳 best',
    });
    addToast({ title: '快照已保存', description: `${target || host} · 到达跳丢包 ${hop.loss.toFixed(1)}% · 平均 ${hop.avg !== null ? hop.avg.toFixed(1) : '--'}ms`, color: 'success', timeout: 2200 });
  };

  return (
    <div className="flex h-[calc(100vh-48px)] min-h-0 gap-3 p-3">
      <aside className={`${cardCls} flex shrink-0 flex-col overflow-hidden p-0`} style={{ width: side.width }}>
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-3.5">
        <div className="section-caption"><Route size={14} /> 路由追踪（逐跳 · ICMP/TCP/UDP）</div>
        <div><Label>目标主机</Label><Input size="sm" value={host} onValueChange={setHost} placeholder="IP 或域名" startContent={<Route size={15} className="text-blue-500" />} classNames={{ inputWrapper: `${inputCls.inputWrapper} h-9 min-h-9 !px-3`, input: 'font-mono !text-[13px] !text-slate-800' }} /></div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>探测协议</Label>
            <div className="grid h-9 grid-cols-3 gap-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
              {(['icmp', 'tcp', 'udp'] as const).map((k) => (
                <button key={k} type="button" disabled={running} onClick={() => setProto(k)}
                  className={`flex h-9 min-w-0 items-center justify-center whitespace-nowrap font-mono text-[12px] ${proto === k ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'}`}>
                  {k.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
          <div><Label>{proto === 'icmp' ? '端口（ICMP 不用）' : '目标端口'}</Label><Num value={port} onChange={setPort} min={1} max={65535} disabled={proto === 'icmp'} w="w-full" /></div>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] leading-relaxed text-slate-500">
          {proto === 'icmp'
            ? 'ICMP：标准逐跳追踪，任何权限可用。'
            : `${proto.toUpperCase()}：用 SYN/数据报试探 + 原始套接字抓 ICMP 差错反查跳，可穿过封禁 ICMP 的网络，需要以管理员身份运行。`}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>最大跳数</Label><Num value={maxHops} onChange={setMaxHops} min={1} max={64} w="w-full" /></div>
          <div><Label>超时</Label><Num value={timeout} onChange={setTimeout_} min={200} max={10000} w="w-full" suffix="ms" /></div>
          <div><Label>每跳采样</Label><Num value={probes} onChange={setProbes} min={1} max={5} w="w-full" suffix="次" /></div>
          <div><Label>轮询间隔</Label><Num value={interval} onChange={setInterval_} min={200} max={60000} w="w-full" suffix="ms" /></div>
          <div className="col-span-2">
            <Label>轮次（0 = 一直跑 · 连续模式）</Label>
            <div className="flex items-center gap-2">
              <Num value={cyclesLimit} onChange={setCyclesLimit} min={0} max={999} w="w-full" suffix="轮" />
              <button type="button" disabled={running} onClick={() => setCyclesLimit(0)}
                className="shrink-0 rounded-md border border-blue-200 bg-blue-50 px-2 py-1 text-[11px] text-blue-600 hover:bg-blue-100 disabled:opacity-50">
                设为连续
              </button>
            </div>
          </div>
        </div>
        <label className="flex items-center gap-2 text-[12px] text-slate-600">
          <input type="checkbox" checked={names} onChange={(e) => setNames(e.target.checked)} /> 反向解析主机名（PTR）
        </label>
        <div className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2">
          <div className="mb-1.5 flex items-center gap-1 text-[11.5px] font-medium text-slate-600"><Bell size={11} /> 丢包 / 延迟告警</div>
          <label className="flex items-center gap-2 text-[11.5px] text-slate-600">
            <input type="checkbox" checked={alertOn} onChange={(e) => setAlertOn(e.target.checked)} /> 到达跳超阈值时提醒
          </label>
          <div className="mt-1.5 grid grid-cols-2 gap-2">
            <div><div className="mb-1 text-[10.5px] text-slate-500">丢包 ≥</div><Num value={alertLoss} onChange={setAlertLoss} min={1} max={100} w="w-full" suffix="%" /></div>
            <div><div className="mb-1 text-[10.5px] text-slate-500">平均 ≥</div><Num value={alertRtt} onChange={setAlertRtt} min={1} max={10000} w="w-full" suffix="ms" /></div>
          </div>
          <button className="mt-1.5 text-[10.5px] text-blue-600 hover:underline" onClick={() => atkk.testAlert()}>发送测试通知</button>
        </div>
        <div className="space-y-1 text-[11px] text-slate-500">
          <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" /> 已到达目标</div>
          <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-blue-500" /> 中间路由</div>
          <div className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-slate-300" /> 无响应（* * *）</div>
        </div>
        </div>
        <div className="pane-actions">
          <ProbeAction running={running} onStart={go} onStop={stop} />
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="stat-tile"><div className="text-[10.5px] text-slate-500">已完成轮次</div><div className="mt-1 font-mono text-[18px] font-bold text-blue-600">{cycle}</div></div>
            <div className="stat-tile"><div className="text-[10.5px] text-slate-500">到达跳数</div><div className="mt-1 font-mono text-[18px] font-bold text-emerald-600">{reached ? reached.hop : '--'}</div></div>
          </div>
        </div>
      </aside>
      <PaneGrip onDown={side.onDown} onReset={side.reset} />
      <main className="flex min-w-0 flex-1 flex-col gap-3">
        <div className={`${cardCls} flex min-h-0 flex-1 flex-col p-3`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="section-caption"><Network size={13} /> 路由链路 <span className="font-normal text-slate-400">{list.length} 跳</span></div>
            <div className="flex items-center gap-1.5">
              <span className="mr-1 font-mono text-[11px] text-slate-500">{target ? `目标 ${target}` : '—'} · 第 {cycle} 轮</span>
              {/* P1-c：表格 / 拓扑视图切换，默认表格 */}
              <span className="flex items-center overflow-hidden rounded-md border border-slate-200">
                <button onClick={() => setView('table')} className={`px-2 py-1 text-[11px] ${view === 'table' ? 'bg-blue-600 font-semibold text-white' : 'bg-white text-slate-500 hover:text-blue-600'}`}>表格</button>
                <button onClick={() => setView('graph')} className={`px-2 py-1 text-[11px] ${view === 'graph' ? 'bg-blue-600 font-semibold text-white' : 'bg-white text-slate-500 hover:text-blue-600'}`}>拓扑图</button>
              </span>
              <Button size="sm" variant="flat" isDisabled={!list.length} className="h-7 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600" onPress={doCopy}><Copy size={11} /> 复制</Button>
              <Button size="sm" variant="flat" isDisabled={!list.length} className="h-7 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600" onPress={doExportTxt}><FileText size={11} /> TXT</Button>
              <Button size="sm" variant="flat" isDisabled={!list.length} className="h-7 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600" onPress={doExportHtml}><Download size={11} /> HTML</Button>
              <Button size="sm" variant="flat" isDisabled={!list.length} className="h-7 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600" onPress={doSaveSession}><Save size={11} /> 会话</Button>
              <Button size="sm" variant="flat" isDisabled={!list.length} className="h-7 min-w-0 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-600" onPress={doSaveSnapshot}><Camera size={11} /> 快照</Button>
            </div>
          </div>
          {errorMsg && <div className="mb-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] leading-relaxed text-rose-700"><b>追踪失败：</b>{errorMsg}</div>}
          {routeNote && (
            <div className="mb-2 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-[11.5px] text-amber-800">
              <AlertTriangle size={12} /> {routeNote}
              <button className="ml-auto text-amber-600/70 hover:text-amber-800" onClick={() => setRouteNote('')}>知道了</button>
            </div>
          )}
          {/* P1-a：智能诊断提示（带证据的 hedged 提示，非确诊） */}
          <DiagnosisHint hops={list} gatewayIp={gatewayIp} />
          {list.length === 0 ? (
            <div className="flex h-[260px] flex-col items-center justify-center gap-2 text-slate-400">
              <Route size={22} className="opacity-50" />
              <span className="text-[12.5px]">{running ? '正在逐跳探测，第 1 跳结果稍后出现…' : errorMsg ? '请检查目标地址或网络环境后重试' : '点击「开始」进行逐跳路由追踪'}</span>
            </div>
          ) : view === 'graph' ? (
            <TopologyGraph hops={list} onLookupIp={onLookupIp} />
          ) : (
            <div className="tbl-scroll min-h-0 flex-1">
              <table className="tbl-sticky w-full border-separate border-spacing-y-1 text-left text-[12px]" style={{ minWidth: 900 }}>
                <thead className="text-[10.5px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <SortTh k="hop" sort={sort} onToggle={toggle} className="w-11 pl-2">跳</SortTh>
                    <SortTh k="name" sort={sort} onToggle={toggle} className="w-[150px]">节点</SortTh>
                    <SortTh k="address" sort={sort} onToggle={toggle} className="w-[124px]">地址</SortTh>
                    <th className="w-[92px]">延迟</th>
                    <th className="w-[72px]" title="最近多轮的最后延迟趋势">趋势</th>
                    <SortTh k="last" sort={sort} onToggle={toggle} className="w-[46px] text-right">最后</SortTh>
                    <SortTh k="avg" sort={sort} onToggle={toggle} className="w-[46px] text-right">平均</SortTh>
                    <SortTh k="best" sort={sort} onToggle={toggle} className="w-[46px] text-right">最好</SortTh>
                    <SortTh k="worst" sort={sort} onToggle={toggle} className="w-[46px] text-right">最差</SortTh>
                    <SortTh k="stdev" sort={sort} onToggle={toggle} className="w-[44px] text-right">偏差</SortTh>
                    <SortTh k="loss" sort={sort} onToggle={toggle} className="w-[84px] text-right">丢包</SortTh>
                    <SortTh k="sent" sort={sort} onToggle={toggle} className="w-[46px] pr-2 text-right">发送</SortTh>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((h) => {
                    const w = h.last !== null ? Math.max(4, Math.min(100, (h.last / maxRtt) * 100)) : 0;
                    const dot = h.reached ? 'bg-emerald-500' : h.recv > 0 ? 'bg-blue-500' : 'bg-slate-300';
                    return (
                      <tr key={h.hop} className={`bg-slate-50/70 ${h.changed ? 'outline outline-1 outline-amber-300' : ''}`}>
                        <td className="rounded-l-lg py-1.5 pl-2"><span className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold text-white ${dot}`}>{h.hop}</span></td>
                        <td className="truncate font-mono text-[11.5px] text-slate-600" title={h.name || ''}>{h.name || <span className="text-slate-300">???</span>}</td>
                        <td className="font-mono text-[11.5px] text-slate-700">
                          {h.address
                            ? <button className="underline decoration-dotted decoration-slate-300 underline-offset-2 hover:text-blue-600 hover:decoration-blue-400"
                                title="点击查询该 IP 归属地" onClick={() => onLookupIp && onLookupIp(h.address)}>{h.address}</button>
                            : '* * *'}
                        </td>
                        <td><div className="h-2 w-full max-w-[88px] overflow-hidden rounded-full bg-slate-200/70"><div className={`h-full rounded-full ${h.reached ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${w}%` }} /></div></td>
                        <td title={trend[h.hop] ? `最近 ${trend[h.hop].length} 轮延迟趋势` : ''}><HopSpark entries={trend[h.hop]} /></td>
                        <td className="text-right font-mono text-slate-700">{h.last !== null ? `${h.last}` : '--'}</td>
                        <td className="text-right font-mono text-slate-600">{h.avg !== null ? h.avg.toFixed(1) : '--'}</td>
                        <td className="text-right font-mono text-emerald-600">{h.best !== null ? h.best : '--'}</td>
                        <td className="text-right font-mono text-amber-600">{h.worst !== null ? h.worst : '--'}</td>
                        <td className="text-right font-mono text-violet-600">{h.stdev !== null ? h.stdev.toFixed(1) : '--'}</td>
                        <td className={`text-right font-mono ${h.loss > 0 ? 'text-rose-600' : 'text-emerald-600'}`} title={h.sent ? `丢失 ${h.lost} / 发送 ${h.sent}` : ''}>
                          {h.sent > 0 ? `${h.loss.toFixed(1)}%` : '--'}<span className="ml-1 text-[10px] text-slate-400">({h.lost})</span>
                        </td>
                        <td className="rounded-r-lg pr-2 text-right font-mono text-slate-500">{h.sent}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            )}
        </div>
      </main>
    </div>
  );
}

/* ======================= Batch Ping ======================= */
type Target = { key: string; id: string; host: string; note: string; group: string; enabled: boolean };
type BatchRow = { ok?: boolean; rtt?: number | null; sent?: number; received?: number; loss?: number; min?: number | null; max?: number | null; avg?: number | null; last?: number | null; error?: string; time?: string };
const STORE_KEY = 'atkk_batch_targets_v2';

function parseImport(text: string): Target[] {
  const out: Target[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let start = 0;
  if (lines[0] && /host|ip|hostname|主机|目标/i.test(lines[0])) start = 1;
  for (let i = start; i < lines.length; i++) {
    const raw = lines[i].trim(); if (!raw || raw.startsWith('#')) continue;
    let parts: string[];
    if (raw.includes(',')) parts = raw.split(',').map((s) => s.trim().replace(/^"|"$/g, ''));
    else parts = raw.split(/\s+/);
    const host = (parts[0] || '').trim(); if (!host) continue;
    const id = `t${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`;
    out.push({ key: id, id, host, note: parts[1] || '', group: parts[2] || '默认分组', enabled: true });
  }
  return out;
}

export function BatchPanel() {
  const [targets, setTargets] = useState<Target[]>(() => { try { const s = localStorage.getItem(STORE_KEY); const arr = s ? JSON.parse(s) : []; return arr.map((t: any, i: number) => ({ ...t, id: t.id || `t${i}_${t.host}_${t.group || ''}`, key: t.key || t.id || `t${i}_${t.host}` })); } catch { return []; } });
  const [rows, setRows] = useState<Record<string, BatchRow>>({});
  const [running, setRunning] = useState(false);
  const [groupFilter, setGroupFilter] = useState('全部');
  const [interval, setInterval_] = useState(1000);
  const [timeout, setTimeout_] = useState(1000);
  const [newHost, setNewHost] = useState(''); const [newNote, setNewNote] = useState(''); const [newGroup, setNewGroup] = useState('默认分组');
  const fileRef = useRef<HTMLInputElement>(null);
  const side = useSideWidth('batch', 300);
  const startTimeRef = useRef<Record<string, number>>({});
  useEffect(() => { try { localStorage.setItem(STORE_KEY, JSON.stringify(targets)); } catch {} }, [targets]);
  useEffect(() => {
    const off = atkk.onEvent((ev) => {
      if (ev.type === 'status') setRunning(ev.status === 'running');
      else if (ev.type === 'batch') {
        const rid = String(ev.id || ev.host);
        setRows((p) => ({ ...p, [rid]: { ok: ev.ok, rtt: ev.rtt, sent: ev.sent, received: ev.received, loss: ev.loss, min: ev.min, max: ev.max, avg: ev.avg, last: ev.last, error: ev.error, time: new Date().toLocaleTimeString('zh-CN', { hour12: false }) } }));
      }
    });
    return () => { off(); };
  }, []);
  const groups = useMemo(() => ['全部', ...Array.from(new Set(targets.map((t) => t.group || '默认分组')))], [targets]);
  const visible = useMemo(() => targets.filter((t) => groupFilter === '全部' || (t.group || '默认分组') === groupFilter), [targets, groupFilter]);
  const update = (key: string, p: Partial<Target>) => setTargets((ts) => ts.map((t) => t.key === key ? { ...t, ...p } : t));
  const addTarget = () => { const h = newHost.trim(); if (!h) return; const id = `t${Date.now()}_${Math.random().toString(36).slice(2, 7)}`; setTargets((ts) => [...ts, { key: id, id, host: h, note: newNote.trim(), group: newGroup.trim() || '默认分组', enabled: true }]); setNewHost(''); setNewNote(''); };
  const onFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; if (!f) return;
    const txt = await f.text(); const incoming = parseImport(txt);
    setTargets((ts) => { const seen = new Set(ts.map((t) => `${t.host}|${t.group}`)); const add = incoming.filter((t) => !seen.has(`${t.host}|${t.group}`)); return [...ts, ...add]; });
    addToast({ title: `已导入 ${incoming.length} 条主机记录`, color: 'success', timeout: 2000 }); e.target.value = '';
  };
  const go = async () => {
    const list = targets.filter((t) => t.enabled && t.host.trim()).map((t) => ({ id: t.id, host: t.host.trim(), note: t.note, group: t.group || '默认分组' }));
    if (!list.length) { addToast({ title: '请先添加或导入主机', color: 'warning', timeout: 2000 }); return; }
    setRows({});
    const r = await atkk.start({ mode: 'batch', targets: list, interval, timeout, forever: true, count: 1, ttl: 32, dataSize: 32 });
    if (r && !r.ok) addToast({ title: '无法开始', description: r.error, color: 'danger', timeout: 4000 });
  };
  const stop = async () => { await atkk.stop(); };
  /* Phase 3 · 批量快照：汇总已有结果的主机（min 取各主机最小，avg/loss 取均值）；
     每主机只有 min/max/avg/loss，无 P95（记 null，见 note）。 */
  const saveSnapshot = () => {
    const done = targets.filter((t) => (rows[t.id]?.sent || 0) > 0);
    if (!done.length) { addToast({ title: '暂无可保存的快照', description: '等批量探测跑出数据后再保存', color: 'warning', timeout: 2200 }); return; }
    const avgs = done.map((t) => rows[t.id].avg).filter((v): v is number => typeof v === 'number');
    const mins = done.map((t) => rows[t.id].min).filter((v): v is number => typeof v === 'number' && v !== null);
    const sent = done.reduce((a, t) => a + (rows[t.id].sent || 0), 0);
    const recv = done.reduce((a, t) => a + (rows[t.id].received || 0), 0);
    const loss = done.reduce((a, t) => a + (rows[t.id].loss || 0), 0) / done.length;
    addSnapshot({
      id: `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
      savedAt: new Date().toISOString(), target: `${done.length} 台主机（批量）`, mode: 'batch',
      min: mins.length ? Math.min(...mins) : null,
      avg: avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null,
      p95: null, loss, sent, received: recv,
      extra: [{ k: '主机数', v: String(done.length), num: done.length }],
      note: '批量无 P95（每主机只有 min/max/avg/loss）；avg/loss 为各主机均值',
    });
    addToast({ title: '快照已保存', description: `${done.length} 台主机 · 平均丢包 ${loss.toFixed(1)}%`, color: 'success', timeout: 2200 });
  };
  const templateDownload = () => { const blob = new Blob(['host,note,group\r\nexample.com,官网,DNS\r\n223.5.5.5,阿里DNS,公共DNS\r\n192.168.1.1,网关,内网\r\n'], { type: 'text/csv;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'atkkping-hosts-template.csv'; a.click(); URL.revokeObjectURL(a.href); };
  return (
    <div className="flex h-[calc(100vh-48px)] min-h-0 gap-3 p-3">
      <aside className={`${cardCls} flex shrink-0 flex-col gap-3 p-4`} style={{ width: side.width }}>
        <div className="section-caption"><Database size={14} /> 批量 Ping / 主机清单</div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>批量间隔</Label><Num value={interval} onChange={setInterval_} min={200} max={60000} w="w-full" suffix="ms" /></div>
          <div><Label>单目标超时</Label><Num value={timeout} onChange={setTimeout_} min={100} max={60000} w="w-full" suffix="ms" /></div>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="mb-2 text-[12px] font-semibold text-slate-600">添加主机</div>
          <div className="flex flex-col gap-2">
            <Input size="sm" placeholder="IP / 域名 *" value={newHost} onValueChange={setNewHost} classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full` }} />
            <div className="grid grid-cols-2 gap-2">
              <Input size="sm" placeholder="备注" value={newNote} onValueChange={setNewNote} classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full` }} />
              <Input size="sm" placeholder="分组" value={newGroup} onValueChange={setNewGroup} classNames={{ ...inputCls, inputWrapper: `${inputCls.inputWrapper} w-full` }} />
            </div>
            <Button size="sm" color="primary" className="h-8 text-[12.5px]" onPress={addTarget}><ListPlus size={14} /> 添加到清单</Button>
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <input ref={fileRef} type="file" accept=".txt,.csv,text/plain,text/csv" className="hidden" onChange={onFile} />
          <Button size="sm" variant="flat" className="h-8 border border-blue-200 bg-blue-50 text-[12.5px] text-blue-600" onPress={() => fileRef.current?.click()}><Upload size={14} /> 导入 txt / csv 主机清单</Button>
          <div className="grid grid-cols-2 gap-2">
            <Button size="sm" variant="flat" className="h-8 border border-slate-200 bg-white text-[12px] text-slate-600" onPress={templateDownload}><Download size={13} /> CSV 模板</Button>
            <Button size="sm" variant="flat" className="h-8 border border-rose-200 bg-rose-50 text-[12px] text-rose-600" onPress={() => { setTargets([]); setRows({}); }}><Trash2 size={13} /> 清空清单</Button>
          </div>
        </div>
        <div className="rounded-xl border border-sky-200/70 bg-sky-50/60 px-3 py-2 text-[11px] leading-relaxed text-sky-800/80">txt 每行一个主机（可写 <span className="font-mono">host 备注 分组</span> 或逗号分隔）；csv 列：<span className="font-mono">host,note,group</span>。清单保存在本地。</div>
        <div className="mt-auto"><ProbeAction running={running} onStart={go} onStop={stop} /></div>
      </aside>
      <PaneGrip onDown={side.onDown} onReset={side.reset} />
      <main className="flex min-w-0 flex-1 flex-col gap-3">
        <div className={`${cardCls} flex min-h-0 flex-1 flex-col p-3`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="section-caption"><Activity size={13} /> 多目标监控 <span className="font-normal text-slate-400">({visible.length} / {targets.length})</span></div>
            <div className="flex flex-wrap items-center gap-1">
              <button onClick={saveSnapshot} disabled={!targets.some((t) => (rows[t.id]?.sent || 0) > 0)} className="rounded-md border border-slate-200 bg-white px-2 py-[2px] text-[11px] text-slate-600 hover:border-blue-300 hover:text-blue-600 disabled:opacity-40"><Camera size={11} className="mr-1 inline" />保存快照</button>
              <button onClick={() => { const head = 'host,note,group,status,sent,received,loss%,min_ms,max_ms,avg_ms,last_ms\r\n'; const body = targets.map((t) => { const r = rows[t.id] || {}; return [t.host, t.note, t.group || '默认分组', r.sent ? (r.ok ? '正常' : '异常') : '待探测', r.sent ?? 0, r.received ?? 0, r.loss ?? 0, r.min ?? '', r.max ?? '', r.avg ?? '', r.last ?? ''].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(','); }).join('\r\n'); const blob = new Blob(['\uFEFF' + head + body], { type: 'text/csv;charset=utf-8' }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'AtkkPing-batch-result.csv'; a.click(); URL.revokeObjectURL(a.href); }} className="rounded-md border border-emerald-200 bg-emerald-50 px-2 py-[2px] text-[11px] text-emerald-600 hover:bg-emerald-100"><Download size={11} className="mr-1 inline" />导出结果</button>
              {groups.map((g) => <button key={g} onClick={() => setGroupFilter(g)} className={`rounded-full border px-2.5 py-[2px] text-[11px] transition ${groupFilter === g ? 'border-blue-300 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500 hover:text-slate-700'}`}>{g}</button>)}
            </div>
          </div>
          <div className="tbl-scroll min-h-0 flex-1">
            {targets.length === 0 ? <div className="flex h-[300px] flex-col items-center justify-center gap-2 text-slate-400"><Network size={24} className="opacity-40" /><span className="text-[12px]">导入主机清单或手动添加主机后开始批量监控</span></div> : (
              <table className="tbl-sticky w-full border-separate border-spacing-y-1 text-left text-[12px]" style={{ minWidth: 900 }}>
                <thead className="text-[10.5px] uppercase tracking-wide text-slate-400"><tr><th className="w-8 pl-2">启用</th><th className="w-44">主机</th><th className="w-28">备注</th><th className="w-24">分组</th><th className="w-20">状态</th><th className="w-14 text-right">发送</th><th className="w-16 text-right">丢包</th><th className="w-16 text-right">平均</th><th className="w-28 text-right">最小 / 最大</th><th className="w-20 text-right">最后</th><th className="w-8"></th></tr></thead>
                <tbody>
                  {visible.map((t) => { const r = rows[t.id] || {}; const loss = r.loss ?? 0; return (
                    <tr key={t.key} className="bg-slate-50/70 hover:bg-blue-50/40">
                      <td className="rounded-l-lg py-1 pl-2"><input type="checkbox" checked={t.enabled} onChange={(e) => update(t.key, { enabled: e.target.checked })} className="h-3.5 w-3.5 accent-blue-600" /></td>
                      <td className="font-mono text-[12px] text-slate-800">{t.host}</td>
                      <td><input value={t.note} onChange={(e) => update(t.key, { note: e.target.value })} placeholder="备注" className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-[11.5px] text-slate-600 outline-none hover:border-slate-200 focus:border-blue-400 focus:bg-white" /></td>
                      <td><input value={t.group} onChange={(e) => update(t.key, { group: e.target.value })} placeholder="分组" className="w-full rounded border border-transparent bg-transparent px-1 py-0.5 text-[11.5px] text-slate-600 outline-none hover:border-slate-200 focus:border-blue-400 focus:bg-white" /></td>
                      <td>{r.sent ? (r.ok ? <span className="inline-flex items-center gap-1 text-emerald-600"><span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />正常</span> : <span className="inline-flex items-center gap-1 text-rose-600"><span className="h-1.5 w-1.5 rounded-full bg-rose-500" />异常</span>) : <span className="text-slate-400">待探测</span>}</td>
                      <td className="text-right font-mono text-slate-600">{r.sent ?? 0}</td>
                      <td className={`text-right font-mono ${loss > 0 ? 'text-rose-600' : r.sent ? 'text-emerald-600' : 'text-slate-400'}`}>{r.sent ? `${loss.toFixed(1)}%` : '--'}</td>
                      <td className="text-right font-mono text-indigo-600">{r.avg !== null && r.avg !== undefined ? `${r.avg.toFixed(1)}ms` : '--'}</td>
                      <td className="text-right font-mono text-slate-500">{r.min !== null && r.min !== undefined ? `${r.min} / ${r.max}ms` : '--'}</td>
                      <td className="text-right font-mono text-slate-700">{r.last !== null && r.last !== undefined ? `${r.last}ms` : '--'}</td>
                      <td className="rounded-r-lg pr-1 text-right"><button onClick={() => setTargets((ts) => ts.filter((x) => x.key !== t.key))} title="移除" className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"><XCircle size={13} /></button></td>
                    </tr>
                  ); })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
