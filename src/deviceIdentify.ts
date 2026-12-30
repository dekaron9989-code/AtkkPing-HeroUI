/* ======================= 子网主机设备类型推测 ======================= */
/* 明确声明：这里的结论永远是“推测”，不是识别结果。
   推测只用前端已有的信号，不发任何新请求、不阻塞扫描：
   - 网关地址（atkk.getGateway）：命中即高置信度判定为路由器/网关
   - 本机 IP：命中即本机
   - MAC 厂商（目前宿主不提供 MAC，字段为 null；宿主提供后自动生效）
   - 开放端口（用户在 TCP 面板扫出后可由调用方传入；不传入即不参与）
   - 主机名 / PTR（目前宿主不提供，字段为 null；提供后参与关键词匹配）
   - 末段地址：.1 / .254 只是弱信号，单独出现时只能给“可能”
   信号不足时返回 unknown，并如实说明缺了什么。 */

import { vendorHas } from './oui';

export type DeviceType = 'router' | 'pc' | 'phone' | 'printer' | 'iot' | 'vm' | 'unknown';

export const DEVICE_TYPE_LABEL: Record<DeviceType, string> = {
  router: '路由器 / 网关',
  pc: '电脑',
  phone: '手机 / 平板',
  printer: '打印机',
  iot: '智能设备 / IoT',
  vm: '虚拟机',
  unknown: '未知设备',
};

export type GuessSignals = {
  ip: string;
  octet: number;
  isGateway?: boolean;
  isLocal?: boolean;
  /** 宿主目前不提供，null = 未提供（不是“没有 MAC”）。 */
  mac?: string | null;
  vendor?: string | null;
  /** 宿主目前不提供 PTR，null = 未提供。 */
  hostname?: string | null;
  /** 用户在 TCP 面板扫出的开放端口；不传 = 未探测。 */
  openPorts?: number[] | null;
  /** 最近一次往返延迟（ms），仅作弱信号。 */
  rtt?: number | null;
};

export type DeviceGuess = {
  type: DeviceType;
  /** high = 几乎可确定（如命中网关/本机）；medium = 多信号一致；low = 单一弱信号 */
  confidence: 'high' | 'medium' | 'low';
  /** 每条理由都展示给用户，推测依据可审计。 */
  reasons: string[];
};

const CONFIDENCE_LABEL: Record<DeviceGuess['confidence'], string> = {
  high: '可信度高',
  medium: '可信度中等',
  low: '可信度低',
};

export function confidenceLabel(c: DeviceGuess['confidence']): string {
  return CONFIDENCE_LABEL[c];
}

function hostHas(hostname: string | null | undefined, ...keys: string[]): boolean {
  if (!hostname) return false;
  const h = hostname.toLowerCase();
  return keys.some((k) => h.includes(k.toLowerCase()));
}

/** 端口 → 设备类型提示（仅作推测信号，单个端口从不单独定论）。 */
function portsHint(ports: number[]): { type: DeviceType; reason: string } | null {
  const has = (...ps: number[]) => ps.some((p) => ports.includes(p));
  if (has(9100, 631, 515, 721, 9220)) return { type: 'printer', reason: '开放了打印端口（9100 / 631 / 515）' };
  if (has(3389, 5985, 5986)) return { type: 'pc', reason: '开放了远程桌面 / WinRM 端口（3389 / 5985）' };
  if (has(22) || has(5900)) return { type: 'pc', reason: '开放了 SSH / VNC 端口（22 / 5900）' };
  if (has(1883, 8883, 5683)) return { type: 'iot', reason: '开放了 MQTT / CoAP 物联网端口（1883 / 5683）' };
  if (has(1900, 5353, 554)) return { type: 'iot', reason: '开放了 SSDP / mDNS / RTSP 发现端口（1900 / 5353 / 554）' };
  if (has(80, 443) && has(53, 67)) return { type: 'router', reason: '同时开放 DNS / DHCP 服务端口（53 / 67），常见于网关' };
  if (has(5555)) return { type: 'phone', reason: '开放了 ADB 端口（5555），常见于安卓设备' };
  return null;
}

export function guessDeviceType(s: GuessSignals): DeviceGuess {
  const reasons: string[] = [];

  /* 强信号：网关 / 本机（宿主直接给出，不是猜出来的）。 */
  if (s.isGateway) {
    return { type: 'router', confidence: 'high', reasons: ['该 IP 是系统默认网关'] };
  }
  if (s.isLocal) {
    return { type: 'pc', confidence: 'high', reasons: ['该 IP 是本机地址'] };
  }

  const vendor = s.vendor || null;
  const name = s.hostname || null;
  const ports = s.openPorts || null;

  /* 厂商信号：路由器/打印机/手机厂商的 OUI 比较有区分度；
     Intel / Realtek 只是网卡芯片，不能定设备类型。 */
  if (vendor) {
    if (vendorHas(vendor, 'TP-Link', 'D-Link', 'Netgear', 'Ubiquiti', 'Cisco', 'H3C', 'Synology')) {
      reasons.push(`MAC 厂商为 ${vendor}（路由器 / 网络设备厂商）`);
      return { type: 'router', confidence: 'medium', reasons };
    }
    if (vendorHas(vendor, 'Brother', 'Canon', 'Epson', 'Xerox', '打印机')) {
      reasons.push(`MAC 厂商为 ${vendor}（打印机厂商）`);
      return { type: 'printer', confidence: 'medium', reasons };
    }
    if (vendorHas(vendor, 'QEMU', 'VMware', 'VirtualBox', 'Parallels', 'Xen')) {
      reasons.push(`MAC 前缀属于虚拟网卡（${vendor}）`);
      return { type: 'vm', confidence: 'medium', reasons };
    }
    if (vendorHas(vendor, 'Sonos', 'Amazon', 'Nest', 'Philips Hue', 'Roku')) {
      reasons.push(`MAC 厂商为 ${vendor}（智能家居厂商）`);
      return { type: 'iot', confidence: 'medium', reasons };
    }
    if (vendorHas(vendor, 'Apple')) {
      reasons.push(`MAC 厂商为 ${vendor}，但苹果同时生产手机与电脑，无法区分`);
      return { type: 'unknown', confidence: 'low', reasons };
    }
    if (vendorHas(vendor, 'Samsung', '华为', 'HUAWEI', '小米', 'Xiaomi', 'OnePlus', 'OPPO', 'vivo', 'Google')) {
      reasons.push(`MAC 厂商为 ${vendor}（手机厂商，电脑也可能用同品牌网卡）`);
      return { type: 'phone', confidence: 'low', reasons };
    }
    if (vendorHas(vendor, 'Intel', 'Realtek', 'MediaTek')) {
      reasons.push(`MAC 厂商 ${vendor} 只是网卡芯片厂商，不能推断设备类型`);
    } else if (vendor) {
      reasons.push(`MAC 厂商为 ${vendor}，未见明确设备类型指向`);
    }
  }

  /* 主机名关键词（PTR 命中后才有信号）。 */
  if (name) {
    if (hostHas(name, 'router', 'gateway', 'gateway.', 'gw-', 'rt-', 'ap-', '路由', '网关')) {
      reasons.push(`主机名 ${name} 含路由器/网关关键词`);
      return { type: 'router', confidence: 'medium', reasons };
    }
    if (hostHas(name, 'printer', 'print', 'hp-', 'canon', 'epson', 'brother', '打印')) {
      reasons.push(`主机名 ${name} 含打印机关键词`);
      return { type: 'printer', confidence: 'medium', reasons };
    }
    if (hostHas(name, 'iphone', 'ipad', 'android', 'galaxy', 'pixel', 'mi-', 'redmi', 'huawei', 'phone', '手机')) {
      reasons.push(`主机名 ${name} 含手机关键词`);
      return { type: 'phone', confidence: 'medium', reasons };
    }
    if (hostHas(name, 'camera', 'cam-', 'doorbell', 'bulb', 'plug', 'switch', 'tv-', '电视', '摄像头')) {
      reasons.push(`主机名 ${name} 含智能家居关键词`);
      return { type: 'iot', confidence: 'medium', reasons };
    }
    if (hostHas(name, 'desktop', 'laptop', 'pc-', 'macbook', 'imac', 'workstation', '电脑')) {
      reasons.push(`主机名 ${name} 含电脑关键词`);
      return { type: 'pc', confidence: 'medium', reasons };
    }
    reasons.push(`主机名 ${name} 未见明确设备类型关键词`);
  }

  /* 开放端口信号（需要用户先在 TCP 面板扫过该主机）。 */
  if (ports && ports.length > 0) {
    const hint = portsHint(ports);
    if (hint) {
      reasons.push(hint.reason);
      return { type: hint.type, confidence: 'low', reasons };
    }
    reasons.push(`开放端口 ${ports.slice(0, 8).join(', ')}${ports.length > 8 ? '…' : ''} 未见明确设备类型指向`);
  }

  /* 弱信号：.1 / .254 往往是网关，但绝不能单独定论。 */
  if (s.octet === 1 || s.octet === 254) {
    reasons.push(`地址末段为 .${s.octet}，该位置常作网关，但未获网关地址确认`);
    return { type: 'router', confidence: 'low', reasons };
  }

  /* 信号不足：如实说明缺了什么，而不是硬猜一个类型。 */
  const missing: string[] = [];
  if (!vendor) missing.push('MAC 厂商（宿主未提供 MAC）');
  if (!name) missing.push('主机名 / PTR（宿主未提供）');
  if (!ports || ports.length === 0) missing.push('开放端口（未在 TCP 面板探测）');
  if (missing.length > 0) reasons.push(`仅凭 ICMP 存活无法判断类型，缺少：${missing.join('、')}`);
  else reasons.push('仅凭 ICMP 存活无法判断类型');
  return { type: 'unknown', confidence: 'low', reasons };
}
