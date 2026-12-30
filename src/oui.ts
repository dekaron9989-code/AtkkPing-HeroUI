/* ======================= MAC 厂商（OUI）速查 ======================= */
/* 本地精选 OUI 表：只含常见厂商的前 3 字节（6 位十六进制），约 90 条。
   纯本地查表，不发任何网络请求、不捆绑完整 OUI 数据库（完整库上万条，
   对一个局域网小工具没有必要）。
   注意：目前宿主的网段扫描事件只带 ip / octet / ok / rtt，不带 MAC，
   所以这里的查表是“就绪”状态——一旦宿主通过 ARP 表提供 MAC（见
   CHANGES.md 里的宿主侧建议），SubnetDetail 会直接用上；在此之前
   厂商一栏显示“未提供”。 */

export const OUI: Record<string, string> = {
  /* 路由器 / 网络设备 */
  '001A2B': 'TP-Link',
  '50C7BF': 'TP-Link',
  '14CC20': 'TP-Link',
  'B09575': 'TP-Link',
  'C0A0BB': 'D-Link',
  '1CBDB9': 'D-Link',
  '28BE9B': 'D-Link',
  'C8D3A3': 'D-Link',
  '001132': 'Synology',
  '001517': 'Cisco',
  '0021A0': 'Cisco',
  'F872EA': 'Cisco',
  '843D38': 'Cisco',
  'F0B2E5': 'Cisco Meraki',
  'E0CBBC': 'Cisco Meraki',
  '001DD8': 'Netgear',
  'A040A0': 'Netgear',
  'E4F42A': 'Netgear',
  '9C3D7F': 'Netgear',
  '744401': 'Ubiquiti',
  '802AA8': 'Ubiquiti',
  '0418D6': 'Ubiquiti',
  '001E2A': 'H3C / 新华三',
  '586AB1': 'H3C / 新华三',
  '0026B8': 'H3C / 新华三',
  '000C43': 'MediaTek',
  '7C2F80': 'MediaTek',
  /* 芯片 / 网卡厂商（厂商名只能说明网卡，不能定设备类型） */
  '001B21': 'Intel',
  '001E67': 'Intel',
  '3C970E': 'Intel',
  'A0369F': 'Intel',
  '001CC0': 'Intel',
  'F8F21E': 'Intel',
  '000BDB': 'Realtek',
  'E0D55E': 'Realtek',
  '001E8C': 'Realtek',
  /* 虚拟机（MAC 前缀即可认出虚拟网卡） */
  '525400': 'QEMU / KVM 虚拟机',
  '00163E': 'Xen 虚拟机',
  '000C29': 'VMware',
  '005056': 'VMware',
  '000569': 'VMware',
  '001C42': 'Parallels',
  '080027': 'VirtualBox',
  /* 手机 / 终端厂商 */
  '0021D8': '华为 / HUAWEI',
  '04F938': '华为 / HUAWEI',
  '48D35D': '华为 / HUAWEI',
  '5C3C27': '华为 / HUAWEI',
  '78F5FD': '华为 / HUAWEI',
  '34CDBE': '华为 / HUAWEI',
  'E468A3': '华为 / HUAWEI',
  '70F396': '华为 / HUAWEI',
  '0024B8': '小米 / Xiaomi',
  '64CC2E': '小米 / Xiaomi',
  'F0B429': '小米 / Xiaomi',
  'A0D7D1': '小米 / Xiaomi',
  '14F65A': '小米 / Xiaomi',
  'D4F0B2': '小米 / Xiaomi',
  '8CBE24': '小米 / Xiaomi',
  '001632': 'Samsung / 三星',
  '18AF8E': 'Samsung / 三星',
  '34BE00': 'Samsung / 三星',
  '78F7BE': 'Samsung / 三星',
  '8C77E8': 'Samsung / 三星',
  'C0BD42': 'Samsung / 三星',
  'D0176A': 'Samsung / 三星',
  'E4E0C5': 'Samsung / 三星',
  'F4D9FB': 'Samsung / 三星',
  'F4F5D8': 'Google',
  '3C5AB4': 'Google',
  '6C2F2C': 'OnePlus / 一加',
  '78D99F': 'OnePlus / 一加',
  '5C51D8': 'OPPO',
  '2C5BAA': 'OPPO',
  '7C7D25': 'vivo',
  '68ED43': 'vivo',
  /* 电脑厂商 */
  '001E37': 'HP / 惠普',
  '002264': 'HP / 惠普',
  '3C3556': 'HP / 惠普',
  'A0B3CC': 'HP / 惠普',
  'D4C9EF': 'HP / 惠普',
  '00219B': 'Dell / 戴尔',
  '002564': 'Dell / 戴尔',
  '001E4F': 'Dell / 戴尔',
  'F8BC12': 'Dell / 戴尔',
  '34E6D7': 'Dell / 戴尔',
  'B8CA3A': 'Dell / 戴尔',
  '28CFDA': 'Apple / 苹果',
  '28E02C': 'Apple / 苹果',
  '3C0754': 'Apple / 苹果',
  '40A6D9': 'Apple / 苹果',
  '48D705': 'Apple / 苹果',
  '4C8D79': 'Apple / 苹果',
  '78CA39': 'Apple / 苹果',
  '7C6D62': 'Apple / 苹果',
  '88E9FE': 'Apple / 苹果',
  'A4B197': 'Apple / 苹果',
  'AC87A3': 'Apple / 苹果',
  'B8E856': 'Apple / 苹果',
  'D0C5D3': 'Apple / 苹果',
  'F0D1A9': 'Apple / 苹果',
  'F4F15A': 'Apple / 苹果',
  /* 打印机 */
  '001E8F': 'Canon / 佳能',
  '000085': 'Canon / 佳能',
  '001438': 'HP / 惠普打印机',
  '0001E6': 'HP / 惠普打印机',
  '00036D': 'Brother / 兄弟',
  '001BA9': 'Brother / 兄弟',
  '00306E': 'Epson / 爱普生',
  '0000AA': 'Xerox / 施乐',
  /* IoT / 智能家居 */
  '001788': 'Philips Hue',
  '0017B0': 'Sonos',
  '7828CA': 'Sonos',
  'B8E937': 'Sonos',
  '001E06': 'Amazon',
  'F0D2F1': 'Amazon',
  '74C246': 'Amazon',
  'D80D17': 'Amazon',
  '18B430': 'Nest / Google',
  '641666': 'Nest / Google',
  '000D4B': 'Roku',
};

/* 归一化 MAC：接受 "aa:bb:cc:dd:ee:ff" / "aa-bb-cc-dd-ee-ff" / "aabbccddeeff"，
   返回大写无分隔的 12 位十六进制；非法返回 ''。 */
export function normalizeMac(mac: string | null | undefined): string {
  if (!mac) return '';
  const hex = mac.toUpperCase().replace(/[^0-9A-F]/g, '');
  return hex.length === 12 ? hex : '';
}

/* 查厂商：取 MAC 前 3 字节（OUI）。未知返回 null（调用方显示“未知厂商”）。 */
export function lookupVendor(mac: string | null | undefined): string | null {
  const norm = normalizeMac(mac);
  if (!norm) return null;
  return OUI[norm.slice(0, 6)] || null;
}

/* 厂商名里是否包含某关键词（设备推测用，不区分大小写）。 */
export function vendorHas(vendor: string | null | undefined, ...keys: string[]): boolean {
  if (!vendor) return false;
  const v = vendor.toLowerCase();
  return keys.some((k) => v.includes(k.toLowerCase()));
}
