import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, addToast } from '@heroui/react';
import { Copy, Globe2, MapPin, RadioTower, Search, Server, Timer } from 'lucide-react';
import { atkk } from './bridge';

type Geo = {
  ok: boolean; ip?: string; version?: string; cnip?: boolean;
  country?: string; province?: string; city?: string; district?: string;
  isp?: string; org?: string; asn?: string;
  lat?: string; lon?: string; timezone?: string; conn?: string; source?: string;
  error?: string;
};

const RECENT_KEY = 'atkk_ip_recent_v1';

function chip(label: string, tone: string) {
  return `rounded-md border px-1.5 py-[1px] font-mono text-[10.5px] ${tone}`;
}

export function IpLookupModal({
  open, initialIp, onClose, onUseAsTarget,
}: {
  open: boolean; initialIp?: string; onClose: () => void; onUseAsTarget?: (ip: string) => void;
}) {
  const [ip, setIp] = useState('');
  const [loading, setLoading] = useState(false);
  const [geo, setGeo] = useState<Geo | null>(null);
  const [recent, setRecent] = useState<string[]>(() => {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; }
  });
  const lastReq = useRef(0);

  const query = useCallback(async (target: string) => {
    const seq = ++lastReq.current;
    setLoading(true);
    const res: Geo = await atkk.lookupIp(target.trim());
    if (seq !== lastReq.current) return; // 只认最后一次请求的结果
    setLoading(false);
    setGeo(res);
    if (res && res.ok) {
      const key = (res.ip || target.trim()) as string;
      setRecent((prev) => {
        const next = [key, ...prev.filter((x) => x !== key)].slice(0, 6);
        try { localStorage.setItem(RECENT_KEY, JSON.stringify(next)); } catch { }
        return next;
      });
    }
  }, []);

  /* 每次打开：有传入 IP 就查它，没有就查本机公网 IP */
  useEffect(() => {
    if (!open) return;
    const t = (initialIp || '').trim();
    setIp(t);
    setGeo(null);
    query(t);
  }, [open, initialIp, query]);

  const place = geo && geo.ok
    ? [geo.country, geo.province, geo.city, geo.district].filter(Boolean).join(' · ')
    : '';
  const summary = geo && geo.ok
    ? `${geo.ip}｜${place || '未知地区'}｜${geo.isp || geo.org || '未知运营商'}${geo.asn ? '｜' + geo.asn : ''}`
    : '';

  const copy = async (text: string) => {
    try { await navigator.clipboard.writeText(text); addToast({ title: '已复制', color: 'success', timeout: 1400 }); }
    catch { addToast({ title: '复制失败', color: 'danger', timeout: 1600 }); }
  };

  return (
    <Modal isOpen={open} onOpenChange={(o) => !o && onClose()} size="sm" placement="center" backdrop="blur"
      classNames={{ base: 'max-w-[460px]', backdrop: 'bg-slate-900/25 backdrop-blur-[2px]' }}>
      <ModalContent className="rounded-2xl border border-slate-200 bg-white shadow-2xl">
        <ModalHeader className="flex items-center gap-2 pb-1.5 text-[15px] font-bold text-slate-900">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-50"><Globe2 size={15} className="text-sky-600" /></span>
          IP 归属地查询
          <span className="ml-auto text-[10.5px] font-normal text-slate-400">vore.top / ip-api / ip.sb</span>
        </ModalHeader>

        <ModalBody className="gap-2.5 py-1.5">
          <div className="flex items-center gap-2">
            <Input size="sm" value={ip} onValueChange={setIp} placeholder="留空查本机公网 IP，或填 IP / 域名"
              onKeyDown={(e) => { if (e.key === 'Enter') query(ip); }}
              startContent={<MapPin size={14} className="text-sky-500" />}
              classNames={{ inputWrapper: 'h-9 min-h-9 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12.5px] !text-slate-800' }} />
            <Button size="sm" className="h-9 min-w-[68px] rounded-lg bg-blue-600 px-3 text-[12.5px] font-semibold text-white"
              isLoading={loading} onPress={() => query(ip)}>
              {loading ? '查询' : <><Search size={12} /> 查询</>}
            </Button>
          </div>

          {recent.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-[10.5px] text-slate-400">最近</span>
              {recent.map((r) => (
                <button key={r} onClick={() => { setIp(r); query(r); }}
                  className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-[1px] font-mono text-[10.5px] text-slate-600 hover:border-blue-300 hover:text-blue-600">
                  {r}
                </button>
              ))}
            </div>
          )}

          {geo && !geo.ok && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] leading-relaxed text-rose-700">
              <b>查询失败：</b>{geo.error || '未知错误'}
            </div>
          )}

          {geo && geo.ok && (
            <div className="rounded-xl border border-sky-200/70 bg-sky-50/50 p-3">
              <div className="flex items-center gap-2">
                <span className="truncate font-mono text-[15px] font-bold text-slate-900">{geo.ip}</span>
                {geo.cnip && <span className={chip('中国 IP', 'border-emerald-200 bg-emerald-50 text-emerald-600')}>中国 IP</span>}
                {geo.version && <span className={chip(geo.version.toUpperCase(), 'border-slate-200 bg-white text-slate-500')}>{geo.version.toUpperCase()}</span>}
              </div>
              <div className="mt-1.5 text-[13.5px] font-semibold text-slate-800">{place || '未知地区'}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-slate-600">
                {geo.isp && <span className="flex items-center gap-1"><RadioTower size={11} className="text-blue-500" />{geo.isp}</span>}
                {geo.asn && <span className="font-mono text-slate-500">{geo.asn}</span>}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 border-t border-sky-200/60 pt-2 font-mono text-[11px] text-slate-500">
                <span className="flex items-center gap-1"><Server size={10} />组织 {geo.org || '--'}</span>
                <span className="flex items-center gap-1"><MapPin size={10} />经纬 {geo.lat ? `${geo.lat}, ${geo.lon}` : '--'}</span>
                <span className="flex items-center gap-1"><Timer size={10} />时区 {geo.timezone || '--'}</span>
                <span className="truncate">来源 {geo.source || '--'}</span>
              </div>
            </div>
          )}

          {!geo && loading && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-6 text-center text-[12px] text-slate-400">
              正在解析归属地…
            </div>
          )}
        </ModalBody>

        <ModalFooter className="gap-2 pt-1">
          <Button size="sm" variant="light" className="h-8 px-3 text-[12.5px] text-slate-500" onPress={() => copy(summary)}
            isDisabled={!geo || !geo.ok}>
            <Copy size={12} /> 复制结果
          </Button>
          {onUseAsTarget && (
            <Button size="sm" variant="flat" className="h-8 px-3 text-[12.5px] text-blue-600" isDisabled={!geo || !geo.ok}
              onPress={() => { if (geo && geo.ip) { onUseAsTarget(geo.ip); onClose(); } }}>
              设为目标主机
            </Button>
          )}
          <Button size="sm" color="primary" className="h-8 px-4 text-[12.5px] font-semibold" onPress={onClose}>关闭</Button>
        </ModalFooter>
      </ModalContent>
    </Modal>
  );
}
