import React from 'react';
import { Input, RadioGroup, addToast } from '@heroui/react';
import { AlertTriangle, Bookmark, Database, FileText, Info, Radar, Send, ShieldAlert, Sparkles, Trash2 } from 'lucide-react';
import { IpLookupModal } from '../IpLookup';
import { TS_FORMATS, type Config, type Preset } from '../types';
import { Chk, Rad, StaticModal, TinyNum } from './ui';

/* All overlay (non-HeroUI-Modal) dialogs: data size, Ping log, notice,
   permission, presets, about — plus the IP lookup modal in its original
   position between Data Size and Ping Log.
   Moved verbatim out of src/App.tsx (Phase 2 split). */

/* 展示用脱敏：URL 只显示 scheme://host，token 只显示前 4 位；界面、toast、日志里绝不出现完整地址或 token。 */
function maskEndpoint(v: string) {
  const s = (v || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    return `${u.protocol}//${u.host}/***`;
  } catch { return s.length <= 4 ? '***' : `${s.slice(0, 4)}***`; }
}

export function Modals({ modal, onClose, config, patch, patchNested,
  presets, presetName, setPresetName, commitPreset, applyPreset, savePresets,
  permissionMsg, onRelaunchAdmin, version,
  ipLookup, onCloseIpLookup, onUseIpAsTarget, alertTest, testAlertChannel }: {
  modal: null | 'dataSize' | 'pingLog' | 'notice' | 'about' | 'permission' | 'preset' | 'alert';
  onClose: () => void;
  config: Config;
  patch: (p: Partial<Config>) => void;
  patchNested: <K extends 'stopOn' | 'stopAfterSeconds' | 'logSettings' | 'ui' | 'alert'>(key: K, p: Partial<Config[K]>) => void;
  presets: Preset[];
  presetName: string;
  setPresetName: (v: string) => void;
  commitPreset: () => void;
  applyPreset: (p: Preset) => void;
  savePresets: (next: Preset[]) => void;
  permissionMsg: string;
  onRelaunchAdmin: () => void;
  version: string;
  ipLookup: { open: boolean; ip: string };
  onCloseIpLookup: () => void;
  onUseIpAsTarget: (v: string) => void;
  alertTest: { ch: string; busy: boolean; msg: string; ok?: boolean } | null;
  testAlertChannel: (ch: string) => Promise<void>;
}) {
  return (
    <>
      {/* ============ Data Size Modal ============ */}
      <StaticModal open={modal === 'dataSize'} onClose={onClose} width={460}
        title="数据量 (Data Size) 选项"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-50"><Database size={15} className="text-indigo-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={onClose}>取消</button>
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => {
            if (config.dataSizeMode !== 'fixed') {
              if (config.rangeFrom < 1 || config.rangeTo > 1472) { addToast({ title: '范围需在 1 ~ 1472 字节之间', color: 'warning', timeout: 2200 }); return; }
              if (config.rangeFrom >= config.rangeTo) { addToast({ title: '起始字节必须小于结束字节', color: 'warning', timeout: 2200 }); return; }
            }
            onClose();
          }}>确定</button>
        </>}>
        <div className="flex gap-3">
          <RadioGroup value={config.dataSizeMode} onValueChange={(v) => patch({ dataSizeMode: v as any })} classNames={{ base: 'w-[104px] shrink-0', wrapper: 'flex-col gap-2' }}>
            {([['fixed', '固定(F)'], ['random', '随机(R)'], ['incremental', '递增(I)']] as const).map(([v, t]) => (
              <Rad key={v} value={v}>{t}</Rad>
            ))}
          </RadioGroup>
          <div className="flex-1 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
            <div className="mb-2 text-[11.5px] font-semibold text-slate-500">随机 &amp; 递增范围</div>
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-1 text-[12.5px] text-slate-600">
                <span>从</span>
                <TinyNum value={config.rangeFrom} onChange={(v) => patch({ rangeFrom: v })} min={1} max={1472} disabled={config.dataSizeMode === 'fixed'} w="w-[64px]" />
                <span>字节 到</span>
                <TinyNum value={config.rangeTo} onChange={(v) => patch({ rangeTo: v })} min={1} max={1472} disabled={config.dataSizeMode === 'fixed'} w="w-[64px]" />
                <span>字节</span>
              </div>
              <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
                <span>每档 Ping</span>
                <TinyNum value={config.repeatPerSize} onChange={(v) => patch({ repeatPerSize: v })} min={1} max={999999} disabled={config.dataSizeMode === 'fixed'} w="w-[60px]" />
                <span>次</span>
              </div>
            </div>
          </div>
        </div>
        <div className="mt-2 rounded-lg border border-amber-200/70 bg-amber-50/70 px-2.5 py-2 font-mono text-[11px] leading-[1.65] text-amber-800/80">
          0~18 字节 = 60 字节 MTU；1472 字节 = 1514 字节 MTU。<br />
          以太网中超过 1472 字节的数据量会被分段。
        </div>
      </StaticModal>

      {/* ============ IP 归属地查询 ============ */}
      <IpLookupModal open={ipLookup.open} initialIp={ipLookup.ip}
        onClose={onCloseIpLookup}
        onUseAsTarget={onUseIpAsTarget} />

      {/* ============ Ping Log Modal ============ */}
      <StaticModal open={modal === 'pingLog'} onClose={onClose} width={460}
        title="Ping 日志设置"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50"><FileText size={15} className="text-emerald-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={onClose}>取消</button>
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => {
            if (config.logSettings.enabled) patch({ logEnabled: true });
            onClose();
            addToast({ title: 'Ping 日志设置已保存', color: 'success', timeout: 1600 });
          }}>确定</button>
        </>}>
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium text-slate-700">启用 Ping 日志</span>
          <Chk checked={config.logSettings.enabled} onChange={(v) => patchNested('logSettings', { enabled: v })}>写入 %LOCALAPPDATA%\AtkkPingHeroUI\logs</Chk>
        </div>
        <div className="my-2 h-px bg-slate-100" />
        <div className="flex items-center gap-1.5 text-[12.5px] text-slate-600">
          <Chk checked={config.logSettings.recordTooLate} onChange={(v) => patchNested('logSettings', { recordTooLate: v })}>记录过迟响应（超过平均值的</Chk>
          <TinyNum value={config.logSettings.overAveragePct} onChange={(v) => patchNested('logSettings', { overAveragePct: v })} min={1} max={10000} w="w-[58px]" />
          <span className="text-[12.5px]">%）</span>
        </div>
        <RadioGroup value={config.logSettings.mode} onValueChange={(v) => patchNested('logSettings', { mode: v as any })} classNames={{ base: 'mt-2', wrapper: 'flex-col gap-2' }}>
          {([['small', '小型日志：仅最小 / 最大 / 错误'], ['full', '完整日志：所有 Ping 信息'], ['error', '错误日志：仅记录超时与过迟']] as const).map(([v, t]) => (
            <Rad key={v} value={v}>{t}</Rad>
          ))}
        </RadioGroup>
        <div className="my-2 h-px bg-slate-100" />
        <div>
          <div className="mb-1.5 text-[11.5px] font-semibold text-slate-500">时间戳格式（日志 / CSV 导出）</div>
          <div className="flex flex-wrap gap-1.5">
            {TS_FORMATS.map((f) => (
              <button key={f.value}
                onClick={() => patchNested('logSettings', { timestampFormat: f.value })}
                className={`rounded-lg border px-2 py-1 font-mono text-[10.5px] ${config.logSettings.timestampFormat === f.value
                  ? 'border-blue-400 bg-blue-50 text-blue-600' : 'border-slate-200 bg-white text-slate-500 hover:border-blue-300'}`}>
                {f.label}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-2 rounded-lg border border-sky-200/70 bg-sky-50/60 px-2.5 py-2 font-mono text-[10.5px] leading-[1.65] text-sky-800/80">
          日志文件名示例：<br />2026Dec23.143000.123from192.168.1.2to127.0.0.1.txt
        </div>
      </StaticModal>

      {/* ============ 阈值告警设置（Phase 2） ============ */}
      <StaticModal open={modal === 'alert'} onClose={() => onClose()} width={520}
        title="阈值告警设置"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-amber-50"><AlertTriangle size={15} className="text-amber-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={() => onClose()}>取消</button>
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => {
            onClose();
            addToast({ title: '告警设置已保存', color: 'success', timeout: 1600 });
          }}>确定</button>
        </>}>
        <div className="flex items-center justify-between">
          <span className="text-[13px] font-medium text-slate-700">启用阈值告警</span>
          <Chk checked={config.alert.enabled} onChange={(v) => patchNested('alert', { enabled: v })}>超阈值时提示音 + 托盘 + 通道推送</Chk>
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-2 text-[12.5px] text-slate-600">
          <span>丢包 ≥</span>
          <TinyNum value={config.alert.lossPct} onChange={(v) => patchNested('alert', { lossPct: v })} min={0} max={100} w="w-[64px]" suffix="%" />
          <span>平均延迟 ≥</span>
          <TinyNum value={config.alert.rttMs} onChange={(v) => patchNested('alert', { rttMs: v })} min={0} max={100000} w="w-[76px]" suffix="ms" />
          <span>冷却</span>
          <TinyNum value={config.alert.cooldownSec} onChange={(v) => patchNested('alert', { cooldownSec: v })} min={10} max={3600} w="w-[64px]" suffix="秒" />
          <span className="text-[11px] text-slate-400">（0 = 该项不触发）</span>
        </div>
        <div className="my-2 h-px bg-slate-100" />
        <div className="mb-1.5 text-[11.5px] font-semibold text-slate-500">推送通道（通用 Webhook 配了就总发；钉钉 / 企业微信 / Telegram 只发选中项）</div>
        <RadioGroup value={config.alert.channel} onValueChange={(v) => patchNested('alert', { channel: v as any })}
          classNames={{ base: 'w-full', wrapper: 'flex flex-row flex-wrap gap-x-4 gap-y-2' }}>
          <Rad value="generic">通用 Webhook</Rad>
          <Rad value="dingtalk">钉钉</Rad>
          <Rad value="wecom">企业微信</Rad>
          <Rad value="telegram">Telegram</Rad>
        </RadioGroup>

        {/* ---- 通用 Webhook ---- */}
        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-semibold text-slate-600">通用 Webhook
              {config.alert.channel === 'generic' && <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">生效中</span>}
            </span>
            <button type="button" disabled={alertTest?.busy}
              className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11.5px] font-medium text-slate-600 hover:border-blue-300 hover:text-blue-600 disabled:opacity-50"
              onClick={() => testAlertChannel('generic')}>
              <Send size={12} />{alertTest?.ch === 'generic' && alertTest.busy ? '发送中…' : '测试发送'}
            </button>
          </div>
          <Input size="sm" value={config.alert.webhook} onValueChange={(v) => patchNested('alert', { webhook: v })}
            placeholder="https://…（收到 JSON：title / message / mode / host / loss / avg / time）"
            classNames={{ inputWrapper: 'h-9 min-h-9 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12px] text-slate-800 placeholder:text-slate-400' }} />
          {config.alert.webhook.trim() && <div className="mt-1 font-mono text-[10.5px] text-slate-400">已填：{maskEndpoint(config.alert.webhook)}</div>}
          {alertTest?.ch === 'generic' && !alertTest.busy && <div className={`mt-1 text-[11.5px] ${alertTest.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{alertTest.msg}</div>}
        </div>

        {/* ---- 钉钉 ---- */}
        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-semibold text-slate-600">钉钉自定义机器人
              {config.alert.channel === 'dingtalk' && <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">生效中</span>}
            </span>
            <button type="button" disabled={alertTest?.busy}
              className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11.5px] font-medium text-slate-600 hover:border-blue-300 hover:text-blue-600 disabled:opacity-50"
              onClick={() => testAlertChannel('dingtalk')}>
              <Send size={12} />{alertTest?.ch === 'dingtalk' && alertTest.busy ? '发送中…' : '测试发送'}
            </button>
          </div>
          <Input size="sm" value={config.alert.dingtalkUrl} onValueChange={(v) => patchNested('alert', { dingtalkUrl: v })}
            placeholder="https://oapi.dingtalk.com/robot/send?access_token=…"
            classNames={{ inputWrapper: 'h-9 min-h-9 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12px] text-slate-800 placeholder:text-slate-400' }} />
          {config.alert.dingtalkUrl.trim() && <div className="mt-1 font-mono text-[10.5px] text-slate-400">已填：{maskEndpoint(config.alert.dingtalkUrl)}</div>}
          <Input size="sm" type="password" value={config.alert.dingtalkSecret || ''} onValueChange={(v) => patchNested('alert', { dingtalkSecret: v })}
            placeholder="加签 Secret（可选；机器人开启“加签”时填，留空则不加签）"
            classNames={{ inputWrapper: 'mt-2 h-9 min-h-9 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12px] text-slate-800 placeholder:text-slate-400' }} />
          {config.alert.dingtalkSecret && config.alert.dingtalkSecret.trim() && <div className="mt-1 font-mono text-[10.5px] text-slate-400">加签 Secret 已填（只存本机 settings.json，不显示、不记日志；签名由宿主计算）</div>}
          {alertTest?.ch === 'dingtalk' && !alertTest.busy && <div className={`mt-1 text-[11.5px] ${alertTest.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{alertTest.msg}</div>}
        </div>

        {/* ---- 企业微信 ---- */}
        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-semibold text-slate-600">企业微信群机器人
              {config.alert.channel === 'wecom' && <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">生效中</span>}
            </span>
            <button type="button" disabled={alertTest?.busy}
              className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11.5px] font-medium text-slate-600 hover:border-blue-300 hover:text-blue-600 disabled:opacity-50"
              onClick={() => testAlertChannel('wecom')}>
              <Send size={12} />{alertTest?.ch === 'wecom' && alertTest.busy ? '发送中…' : '测试发送'}
            </button>
          </div>
          <Input size="sm" value={config.alert.wecomUrl} onValueChange={(v) => patchNested('alert', { wecomUrl: v })}
            placeholder="https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=…"
            classNames={{ inputWrapper: 'h-9 min-h-9 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12px] text-slate-800 placeholder:text-slate-400' }} />
          {config.alert.wecomUrl.trim() && <div className="mt-1 font-mono text-[10.5px] text-slate-400">已填：{maskEndpoint(config.alert.wecomUrl)}</div>}
          {alertTest?.ch === 'wecom' && !alertTest.busy && <div className={`mt-1 text-[11.5px] ${alertTest.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{alertTest.msg}</div>}
        </div>

        {/* ---- Telegram ---- */}
        <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
          <div className="mb-1.5 flex items-center justify-between">
            <span className="text-[12px] font-semibold text-slate-600">Telegram 机器人
              {config.alert.channel === 'telegram' && <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-600">生效中</span>}
            </span>
            <button type="button" disabled={alertTest?.busy}
              className="flex h-7 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-[11.5px] font-medium text-slate-600 hover:border-blue-300 hover:text-blue-600 disabled:opacity-50"
              onClick={() => testAlertChannel('telegram')}>
              <Send size={12} />{alertTest?.ch === 'telegram' && alertTest.busy ? '发送中…' : '测试发送'}
            </button>
          </div>
          <div className="flex flex-col gap-2">
            <Input size="sm" type="password" value={config.alert.telegramBotToken} onValueChange={(v) => patchNested('alert', { telegramBotToken: v })}
              placeholder="Bot Token（@BotFather 创建机器人后得到，如 123456:ABC-…）"
              classNames={{ inputWrapper: 'h-9 min-h-9 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12px] text-slate-800 placeholder:text-slate-400' }} />
            <Input size="sm" value={config.alert.telegramChatId} onValueChange={(v) => patchNested('alert', { telegramChatId: v })}
              placeholder="chat_id（群组 / 频道 / 用户 ID，如 -1001234567890）"
              classNames={{ inputWrapper: 'h-9 min-h-9 rounded-lg border border-slate-200 bg-white shadow-none data-[hover=true]:border-blue-300 group-data-[focus=true]:border-blue-500', input: 'font-mono !text-[12px] text-slate-800 placeholder:text-slate-400' }} />
          </div>
          {config.alert.telegramBotToken.trim() && <div className="mt-1 font-mono text-[10.5px] text-slate-400">Token 已填：{maskEndpoint(config.alert.telegramBotToken)}</div>}
          {alertTest?.ch === 'telegram' && !alertTest.busy && <div className={`mt-1 text-[11.5px] ${alertTest.ok ? 'text-emerald-600' : 'text-rose-600'}`}>{alertTest.msg}</div>}
        </div>

        <div className="my-2 h-px bg-slate-100" />
        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-2 text-[12.5px] text-slate-600">
          <span>告警时自动导出最近</span>
          <TinyNum value={config.alert.exportLines} onChange={(v) => patchNested('alert', { exportLines: v })} min={0} max={1000} w="w-[64px]" />
          <span>行日志到 %LOCALAPPDATA%\AtkkPingHeroUI\logs（0 = 关闭，冷却期内不重复导出）</span>
        </div>
        <div className="mt-2 rounded-lg border border-slate-200/70 bg-slate-50/70 px-2.5 py-2 text-[11px] leading-[1.65] text-slate-500">
          地址与 Token 只保存在本机 %APPDATA%\AtkkPingHeroUI\settings.json，不上传、不记日志；界面与提示里只显示脱敏后的地址。
          <br />Telegram 需先在 @BotFather 创建机器人拿到 Token，再把机器人拉进群（或私聊它）拿到 chat_id；chat_id 也可以是 @频道名。
          <br />钉钉机器人若开启“关键词”安全设置，正文需含关键词（默认标题含“告警”）；开启“加签”时在上方填 Secret，签名由宿主在 C# 内计算，不经过前端。
        </div>
      </StaticModal>

      
      {/* ============ Notice ============ */}
      <StaticModal open={modal === 'notice'} onClose={onClose} width={460}
        title="注意消息"
        icon={<Info size={16} className="text-amber-500" />}
        footer={<button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={onClose}>知道了</button>}>
        <div className="space-y-1.5 text-[12.5px] leading-relaxed text-slate-600">
          <p>选中「最快 Ping（忽略间隔）」时，间隔时间仅作为超时使用，不再作为发送间隔，此时 Ping 速度最快。</p>
          <p>数据量超过 MTU 时数据包会被分段，以太网最大数据量为 1472 字节。</p>
          <p>抖动、标准差与 P50~P99 百分位基于最近 5000 个成功回包计算，适合长时间巡检。</p>
          <p>部分 ICMP 模式需要管理员权限，权限不足时程序会给出提示，不会静默失败。</p>
        </div>
      </StaticModal>

      {/* ============ Permission ============ */}
      <StaticModal open={modal === 'permission'} onClose={onClose} width={440}
        title="需要管理员权限"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-50"><ShieldAlert size={15} className="text-rose-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={onClose}>知道了</button>
          <button className="h-8 rounded-lg bg-blue-600 px-4 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={() => { onClose(); onRelaunchAdmin(); }}>
            重新以管理员启动
          </button>
        </>}>
        <div className="space-y-1.5 text-[12.5px] leading-relaxed text-slate-600">
          <p>{permissionMsg || 'ICMP 探测需要管理员权限。'}</p>
          <p className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 font-mono text-[11px] text-slate-500">
            也可以手动右键程序 → 以管理员身份运行
          </p>
        </div>
      </StaticModal>

      {/* ============ 参数预设 ============ */}
      <StaticModal open={modal === 'preset'} onClose={onClose} width={460}
        title="参数预设"
        icon={<span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-50"><Bookmark size={14} className="text-blue-600" /></span>}
        footer={<>
          <button className="h-8 rounded-lg px-4 text-[13px] text-slate-500 hover:bg-slate-100" onClick={onClose}>取消</button>
          <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={commitPreset}>保存预设</button>
        </>}>
        <div className="text-[12.5px] leading-relaxed text-slate-600">
          把当前「间隔 / 次数 / TTL / 数据量 / 不分割数据包 / 停止条件 / 源网卡」存成一条预设，下次在左栏「预设」下拉里一键套用。
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="shrink-0 text-[12.5px] text-slate-500">名称</span>
          <Input size="sm" value={presetName} onValueChange={setPresetName} placeholder="例如 内网网关 1s×100"
            classNames={{ inputWrapper: 'h-8 min-h-8 rounded-lg border border-slate-200 bg-white !px-2 shadow-none', input: '!text-[12.5px] text-slate-800' }} />
        </div>
        {presets.length > 0 && (
          <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50/70 p-2">
            <div className="mb-1 text-[11.5px] font-semibold text-slate-500">已有预设（{presets.length}）</div>
            <div className="max-h-[190px] space-y-1 overflow-y-auto">
              {presets.map((p) => (
                <div key={p.id} className="flex items-center gap-2 rounded-md bg-white px-2 py-1">
                  <button className="min-w-0 flex-1 truncate text-left text-[12px] text-slate-700 hover:text-blue-600"
                    title="点击套用该预设" onClick={() => { applyPreset(p); onClose(); }}>{p.name}</button>
                  <button className="shrink-0 text-slate-400 hover:text-rose-600" title="删除该预设" aria-label={`删除预设 ${p.name}`}
                    onClick={() => savePresets(presets.filter((x) => x.id !== p.id))}><Trash2 size={12} /></button>
                </div>
              ))}
            </div>
          </div>
        )}
      </StaticModal>

      {/* ============ About ============ */}
      {/* 关于：不用 HeroUI Modal（它的 presence/measure 在 WebView2 下会闪一帧），
          直接静态遮罩 + 固定宽度卡片，打开即成型，零动画零重绘。 */}
      {modal === 'about' && (
        <div className="about-mask" onClick={onClose}>
          <div className="about-card" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 flex items-center gap-2 text-[14.5px] font-bold text-slate-900">
              <Sparkles size={15} className="text-blue-500" /> 关于 ATKKPING
              <button className="ml-auto rounded-md px-1.5 text-[15px] leading-none text-slate-400 hover:text-slate-600" aria-label="关闭关于" onClick={onClose}>×</button>
            </div>
            <div className="flex items-center gap-2.5">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500 to-indigo-600"><Radar size={22} className="text-white" /></div>
              <div>
                <div className="text-[16px] font-extrabold text-slate-900">ATKKPING <span className="text-blue-600">HeroUI</span></div>
                <div className="font-mono text-[11px] text-slate-400">v{version} · Ping Tool for Network Devices</div>
              </div>
            </div>
            <div className="my-2 h-px bg-slate-100" />
            <div className="space-y-1.5 text-[12.5px] leading-relaxed text-slate-600">
              <p className="text-slate-700">本软件基于 <span className="font-semibold text-slate-900">ATKKPING</span> 修改：保留其 ICMP 探测思路与界面信息布局，界面用 React + HeroUI 重做，宿主改为 C# WinForms + WebView2，并新增 TCP / HTTP(S) / Tracert / 网段 / 多目标等模式。</p>
              <p>v1.4.5 · 界面整理：表头吸顶与横向滚动 / 键盘焦点环 / 左栏可拖拽 / 深色主题 / 参数预设 / 结果区暂停跟随与虚拟滚动 / 表格排序与列显隐 / 三档字号</p>
              <p>v1.4.4 · HTTPS 证书真实校验（可忽略）并显示到期天数 / 网段自定义扫描范围与并发 / 静默失败留痕 host.log</p>
              <p className="text-slate-500">原版 Copyright (C) 2000 by Tomoyoshi Tsuchiya · Allied Telesis, K.K. Systems Engineerings</p>
              <p className="text-[11.5px] text-slate-400">开源地址：github.com/dekaron9989-code/AtkkPing-HeroUI</p>
            </div>
            <div className="mt-3 flex justify-end">
              <button className="h-8 rounded-lg bg-blue-600 px-5 text-[13px] font-semibold text-white hover:bg-blue-700" onClick={onClose}>确定</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
