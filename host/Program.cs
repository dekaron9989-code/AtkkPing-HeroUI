using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Security;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Security.Principal;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AtkkPingHeroUI
{
    /* .NET Framework 4.x 的 ServicePointManager 默认只协商到 TLS1.0，GitHub 早已停用；
       另外 WebRequest.DefaultWebProxy 在本机解析为空（等于直连），而直连 GitHub 只有几 KB/s。
       这里补 TLS1.2 + 读 WinINET 代理，并且只对 GitHub 域名走代理，不影响其它网络功能。 */
    internal sealed class GithubProxy : IWebProxy
    {
        private readonly Uri proxy;
        public GithubProxy(string url) { proxy = new Uri(url); }
        public ICredentials Credentials { get; set; }
        public Uri GetProxy(Uri dest)
        {
            try
            {
                string hst = dest == null ? "" : dest.Host;
                if (hst.IndexOf("github", StringComparison.OrdinalIgnoreCase) >= 0) return proxy;
            }
            catch { }
            return dest;
        }
        public bool IsBypassed(Uri host)
        {
            try { return host != null && GetProxy(host) == host; }
            catch { return true; }
        }
    }

    internal static class NetBootstrap
    {
        internal static string ProxyServer { get; private set; }

        internal static void EnableModernTls()
        {
            /* 只启用 TLS 1.2/1.3：TLS 1.0/1.1 已被 GitHub 停用，保留只会增加降级面。 */
            try { ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12; } catch { }
            try { ServicePointManager.SecurityProtocol |= (SecurityProtocolType)12288; } catch { }
            try { ServicePointManager.Expect100Continue = false; }
            catch { }
            try { ServicePointManager.DefaultConnectionLimit = 16; }
            catch { }
            ProxyServer = ReadWinInetProxy();
            if (!string.IsNullOrEmpty(ProxyServer))
            {
                try
                {
                    var gp = new GithubProxy(ProxyServer);
                    gp.Credentials = CredentialCache.DefaultCredentials;
                    WebRequest.DefaultWebProxy = gp;
                }
                catch { }
            }
        }

        internal static string ReadWinInetProxy()
        {
            try
            {
                using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings"))
                {
                    if (k == null) return "";
                    object en = k.GetValue("ProxyEnable");
                    object sv = k.GetValue("ProxyServer");
                    if (en == null || Convert.ToInt32(en) == 0 || sv == null) return "";
                    string s = Convert.ToString(sv).Trim();
                    if (s.Length == 0) return "";
                    if (s.IndexOf('=') >= 0)
                    {
                        string https = "";
                        foreach (string part in s.Split(';'))
                        {
                            int eq = part.IndexOf('=');
                            if (eq <= 0) continue;
                            string proto = part.Substring(0, eq).Trim();
                            string host = part.Substring(eq + 1).Trim();
                            if (proto.Equals("https", StringComparison.OrdinalIgnoreCase)) { https = host; break; }
                            if (proto.Equals("http", StringComparison.OrdinalIgnoreCase)) https = host;
                        }
                        if (https.Length == 0) return "";
                        s = https;
                    }
                    if (s.IndexOf("://") < 0) s = "http://" + s;
                    return s;
                }
            }
            catch { return ""; }
        }
    }


    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    public struct IP_OPTION_INFORMATION
    {
        public byte Ttl, Tos, Flags, OptionsSize;
        public IntPtr OptionsData;
    }

    [StructLayout(LayoutKind.Sequential, Pack = 8)]
    public struct ICMP_ECHO_REPLY
    {
        public uint Address, Status, RoundTripTime;
        public ushort DataSize, Reserved;
        public IntPtr Data;
        public IP_OPTION_INFORMATION Options;
    }

    internal static class IcmpNative
    {
        [DllImport("ICMP.dll", SetLastError = true)] internal static extern IntPtr IcmpCreateFile();
        [DllImport("ICMP.dll", SetLastError = true)] internal static extern bool IcmpCloseHandle(IntPtr handle);
        [DllImport("ICMP.dll", SetLastError = true)]
        internal static extern uint IcmpSendEcho(IntPtr h, uint dest, IntPtr req, ushort size,
            ref IP_OPTION_INFORMATION opt, IntPtr reply, uint replySize, uint timeout);
    }

    internal static class DragNative
    {
        [DllImport("user32.dll")] internal static extern bool ReleaseCapture();
        [DllImport("user32.dll")] internal static extern IntPtr SendMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);
        [DllImport("dwmapi.dll")] internal static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int attrValue, int attrSize);
    }

    /// <summary>单次探测任务的统计累加器（v1.1 增加抖动、标准差、百分位与错误分类计数）</summary>
    internal sealed class RunState
    {
        public const int SampleWindow = 5000; // 抖动/百分位仅统计最近 N 个样本，避免长跑内存膨胀

        public int Sent, Received, Timeouts, Errors;
        public int ErrUnreachable, ErrTtl, ErrFiltered, ErrResolve, ErrPermission, ErrOther;
        public int Min = int.MaxValue, Max;
        public long Sum;
        public double Avg;

        public readonly List<int> Window = new List<int>();
        private int lastRtt = -1;
        public double JitterSum;
        public int JitterCount;
        public double? StdDev;
        public object P50, P90, P95, P99;

        public DateTime StartedAt;

        public void Reset(DateTime startedAt)
        {
            Sent = 0; Received = 0; Timeouts = 0; Errors = 0;
            ErrUnreachable = 0; ErrTtl = 0; ErrFiltered = 0; ErrResolve = 0; ErrPermission = 0; ErrOther = 0;
            Min = int.MaxValue; Max = 0; Sum = 0; Avg = 0;
            Window.Clear(); lastRtt = -1; JitterSum = 0; JitterCount = 0;
            StdDev = null; P50 = null; P90 = null; P95 = null; P99 = null;
            StartedAt = startedAt;
        }

        public void AddSample(int rtt)
        {
            Received++;
            Sum += rtt;
            if (rtt < Min) Min = rtt;
            if (rtt > Max) Max = rtt;
            Avg = (double)Sum / Received;

            if (lastRtt >= 0) { JitterSum += Math.Abs(rtt - lastRtt); JitterCount++; }
            lastRtt = rtt;

            Window.Add(rtt);
            if (Window.Count > SampleWindow) Window.RemoveRange(0, Window.Count - SampleWindow);
        }
    }

    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.AutoDispatch)]
    public class PingBridge
    {
        private const int RecordCap = 50000; // 结果记录上限（CSV 导出用），超出滚动丢弃最旧记录
        private readonly MainForm form;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private readonly List<Dictionary<string, object>> records = new List<Dictionary<string, object>>();
        private readonly object recordsLock = new object();
        private readonly object helperLock = new object();
        private Process helperProc;
        private Thread worker;
        private readonly object runLock = new object();
        private volatile bool stopRequested;
        private readonly Dictionary<string, string> ptrCache = new Dictionary<string, string>();
        private readonly object ptrLock = new object();
        private readonly HashSet<string> ptrPending = new HashSet<string>();
        private readonly object geoLock = new object();
        private DateTime lastAlertAt = DateTime.MinValue;

        /* 告警自动导出用的最近日志行环形缓冲：Emit("line") 经过这里时顺手记一笔，
           告警触发后取最后 N 行写文件。容量 1000 行，只存文本 + 时间，不含任何
           webhook 地址 / token（日志行本身也不含）。 */
        private readonly List<KeyValuePair<DateTime, string>> recentLogLines = new List<KeyValuePair<DateTime, string>>();
        private readonly object recentLogLock = new object();
        private const int RecentLogCap = 1000;

        public PingBridge(MainForm form)
        {
            NetBootstrap.EnableModernTls();
            this.form = form;
        }

        public void Dispose()
        {
            stopRequested = true;
            lock (helperLock)
            {
                if (helperProc != null)
                {
                    try { helperProc.StandardInput.WriteLine("{\"cmd\":\"exit\"}"); helperProc.StandardInput.Flush(); } catch { }
                    try { helperProc.Kill(); } catch { }
                    helperProc = null;
                }
            }
        }

        public static string SettingsFile()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "AtkkPingHeroUI", "settings.json");
        }

        public static Dictionary<string, object> ReadSettingsFile()
        {
            try
            {
                var path = SettingsFile();
                if (File.Exists(path))
                {
                    var parsed = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(File.ReadAllText(path, Encoding.UTF8));
                    if (parsed != null) return parsed;
                }
            }
            catch (Exception ex) { Note("ReadSettingsFile", ex); }
            return new Dictionary<string, object>();
        }

        public static bool WriteSettingsFile(Dictionary<string, object> root)
        {
            try
            {
                var path = SettingsFile();
                var dir = Path.GetDirectoryName(path);
                if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                File.WriteAllText(path, new JavaScriptSerializer().Serialize(root), new UTF8Encoding(false));
                return true;
            }
            catch (Exception ex)
            {
                Note("WriteSettingsFile", ex);
                return false;
            }
        }

        public static string RuntimeDir()
        {
            var env = Environment.GetEnvironmentVariable("ATKKPING_ROOT");
            return string.IsNullOrEmpty(env) ? Path.GetDirectoryName(Application.ExecutablePath) : env;
        }

        public string ExeDir()
        {
            return RuntimeDir();
        }

        /* 日志不能写进运行时目录（%TEMP%\AtkkPingHeroUI_<hash>）：单文件引导每次启动
           会清理其它版本目录，升级即丢日志。固定写到 %LOCALAPPDATA%\AtkkPingHeroUI\logs。 */
        public static string LogDir()
        {
            string fallback = Path.GetDirectoryName(Application.ExecutablePath);
            try
            {
                string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AtkkPingHeroUI", "logs");
                if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                return dir;
            }
            catch { return fallback; }
        }

        /* 诊断日志：以前 40+ 处 catch 是空吞，写日志/存设置/存会话失败都无声无息，
           用户只看到"点了没反应"，我们也拿不到现场。现在统一落到 host.log（超过 512KB 轮转一次）。 */
        public static string HostLogFile()
        {
            try
            {
                string dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AtkkPingHeroUI");
                if (!Directory.Exists(dir)) Directory.CreateDirectory(dir);
                return Path.Combine(dir, "host.log");
            }
            catch { return null; }
        }

        public static void Note(string what, Exception ex)
        {
            Note(what, ex == null ? "" : ex.GetType().Name + ": " + ex.Message + (ex.StackTrace == null ? "" : " | " + ex.StackTrace.Split('\n')[0]));
        }

        public static void Note(string what, string detail)
        {
            try
            {
                string path = HostLogFile();
                if (path == null) return;
                try
                {
                    var fi = new FileInfo(path);
                    if (fi.Exists && fi.Length > 512 * 1024)
                    {
                        string old = path + ".1";
                        try { if (File.Exists(old)) File.Delete(old); } catch { }
                        try { File.Move(path, old); } catch { }
                    }
                }
                catch { }
                File.AppendAllText(path, string.Format("{0} [{1}] {2}\r\n", DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff"), what, detail), new UTF8Encoding(false));
            }
            catch { }
        }

        public string Version() { return "1.5.3"; }
        /* ---------------- PTR 反查（带缓存 + 400ms 超时，逐跳不卡主线） ---------------- */
        private string PtrOf(string ip)
        {
            if (string.IsNullOrEmpty(ip)) return "";
            lock (ptrLock)
            {
                string cached;
                if (ptrCache.TryGetValue(ip, out cached)) return cached;
                /* 已有人在查：本轮先返回空，解析完下一轮自然补上，避免每跳阻塞 1 秒拖慢探测。 */
                if (ptrPending.Contains(ip)) return "";
                ptrPending.Add(ip);
            }
            try
            {
                System.Threading.Tasks.Task.Factory.StartNew(delegate
                {
                    string n = "";
                    try
                    {
                        var he = Dns.GetHostEntry(ip);
                        n = he != null && he.HostName != null ? he.HostName : "";
                    }
                    catch { n = ""; }
                    if (n == ip) n = "";
                    lock (ptrLock)
                    {
                        ptrCache[ip] = n;
                        ptrPending.Remove(ip);
                        if (ptrCache.Count > 2000) ptrCache.Clear();
                    }
                });
            }
            catch
            {
                lock (ptrLock) ptrPending.Remove(ip);
            }
            return "";
        }

        private readonly Dictionary<string, int> alertStreak = new Dictionary<string, int>();

        /* Phase 3 · 在途告警发送：SendAlertChannels 是 fire-and-forget，GUI 进程常驻所以
           不用等；CLI 模式进程跑完就退出，必须在返回退出码前等未完成的发送（有界超时）。
           见 FlushAlertSends / RunCli。 */
        private static readonly List<System.Threading.Tasks.Task> alertSendTasks = new List<System.Threading.Tasks.Task>();
        private static readonly object alertSendLock = new object();

        /* Phase 3 · MTR / 多目标面板只传 {enabled, lossPct, rttMs} 这样的小 alert 对象，
           通道配置（webhook / dingtalk / wecom / telegram / secret / cooldownSec /
           exportLines）都在全局 settings.json 的 alert 里。这里以全局 alert 为底，
           面板的小对象覆盖同名字段（阈值以面板为准），再交给 MaybeAlert ——
           于是 MTR / 多目标告警走同一套全局通道配置，不再是“最小告警对象”。
           settings.json 读不到 / 没有 alert 时就只用面板对象（老行为）。 */
        private Dictionary<string, object> ResolveAlertConfig(Dictionary<string, object> panelAlert)
        {
            var merged = new Dictionary<string, object>();
            try
            {
                var saved = ReadSettingsFile();
                object g;
                if (saved != null && saved.TryGetValue("alert", out g))
                {
                    var gd = g as Dictionary<string, object>;
                    if (gd != null) foreach (var kv in gd) merged[kv.Key] = kv.Value;
                }
            }
            catch { }
            if (panelAlert != null) foreach (var kv in panelAlert) merged[kv.Key] = kv.Value;
            return merged;
        }

        private void MaybeAlert(Dictionary<string, object> alertCfg, string mode, string host, double lossPct, double avgMs, int sent)
        {
            if (alertCfg == null || alertCfg.Count == 0 || !GetBool(alertCfg, "enabled", false)) return;
            if (sent < 3) return;
            double lossLimit = GetInt(alertCfg, "lossPct", 5);
            double rttLimit = GetInt(alertCfg, "rttMs", 200);
            int cooldown = Math.Max(10, GetInt(alertCfg, "cooldownSec", 60));
            bool lossHit = lossLimit > 0 && lossPct >= lossLimit;
            bool rttHit = rttLimit > 0 && avgMs >= rttLimit;
            string streakKey = mode + "|" + host;
            if (!lossHit && !rttHit)
            {
                lock (alertStreak) alertStreak.Remove(streakKey);
                return;
            }
            /* 连续命中 N 次才告警：偶发一次抖动不刷屏 */
            int need = Math.Max(1, Math.Min(10, GetInt(alertCfg, "consecutive", 1)));
            int streak;
            lock (alertStreak)
            {
                alertStreak.TryGetValue(streakKey, out streak);
                streak++;
                alertStreak[streakKey] = streak;
            }
            if (streak < need) return;
            if ((DateTime.Now - lastAlertAt).TotalSeconds < cooldown) return;
            lastAlertAt = DateTime.Now;
            lock (alertStreak) alertStreak[streakKey] = 0;
            try { System.Media.SystemSounds.Exclamation.Play(); } catch { }

            string title = "AtkkPing 告警 · " + host;
            var parts = new List<string>();
            if (lossHit) parts.Add("丢包 " + lossPct.ToString("F1") + "%（阈值 " + lossLimit.ToString("F0") + "%）");
            if (rttHit) parts.Add("平均延迟 " + avgMs.ToString("F0") + "ms（阈值 " + rttLimit.ToString("F0") + "ms）");
            string msg = string.Join("，", parts.ToArray());

            /* 告警自动导出：这里已过连续命中 + 冷却两道关，只在真正发告警时导出一次，
               不会因频繁触发而刷文件。exportLines <= 0 时关闭导出。 */
            string logFile = ExportAlertLogSlice(alertCfg, title, msg, host);

            Emit("alert", new Dictionary<string, object>
            {
                { "title", title }, { "message", msg }, { "mode", mode }, { "host", host },
                { "loss", Math.Round(lossPct, 1) }, { "avg", Math.Round(avgMs, 1) }, { "time", Ts(DateTime.Now) },
                { "logFile", logFile }
            });
            if (form != null) form.NotifyAlert(title, msg);

            /* 通用 webhook（原有行为）+ 所选通道（钉钉 / 企业微信 / Telegram），
               均在后台线程发，不阻塞探测循环；失败只记 host.log（地址已脱敏）。 */
            SendAlertChannels(alertCfg, title, msg, mode, host, lossPct, avgMs, logFile);
        }

        private static void PostJson(string url, string payload)
        {
            string ignored;
            PostJsonOk(url, payload, out ignored);
        }

        /* 告警通道的 URL / token 绝不能进日志：URL 只留 scheme://host，
           token 只留前 4 个字符，其余打码。 */
        private static string MaskSecret(string s)
        {
            if (string.IsNullOrEmpty(s)) return "";
            try
            {
                Uri u;
                if (Uri.TryCreate(s, UriKind.Absolute, out u) && (u.Scheme == "http" || u.Scheme == "https"))
                    return u.Scheme + "://" + u.Host + "/***";
            }
            catch { }
            return s.Length <= 4 ? "***" : s.Substring(0, 4) + "***";
        }

        /* 返回 true = 收到 2xx；false 时 error 为不含 URL 的错误摘要，供测试发送回显。 */
        private static bool PostJsonOk(string url, string payload, out string error)
        {
            error = null;
            try
            {
                var req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(url);
                req.Method = "POST";
                req.ContentType = "application/json; charset=utf-8";
                req.Timeout = 6000;
                byte[] bytes = Encoding.UTF8.GetBytes(payload);
                req.ContentLength = bytes.Length;
                using (var s = req.GetRequestStream()) s.Write(bytes, 0, bytes.Length);
                using (var resp = (System.Net.HttpWebResponse)req.GetResponse())
                {
                    int code = (int)resp.StatusCode;
                    if (code < 200 || code >= 300) { error = "HTTP " + code; return false; }
                }
                return true;
            }
            catch (System.Net.WebException wex)
            {
                var hresp = wex.Response as System.Net.HttpWebResponse;
                if (hresp != null)
                {
                    try { hresp.Close(); } catch { }
                    error = "HTTP " + (int)hresp.StatusCode;
                }
                else if (wex.Status == System.Net.WebExceptionStatus.Timeout) error = "连接超时（6s）";
                else error = wex.Message;
                return false;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                return false;
            }
        }

        /* ---------------- 告警通道：通用 Webhook / 钉钉 / 企业微信 / Telegram ----------------
           配置全部落在 Config.alert（settings.json），不硬编码、不打日志原文。
           - generic:  原有行为，POST JSON {title,message,mode,host,loss,avg,time[,logFile]} 到 alert.webhook。
           - dingtalk: POST markdown 到 alert.dingtalkUrl（钉钉自定义机器人 webhook）。
           - wecom:    POST markdown 到 alert.wecomUrl（企业微信群机器人 webhook）。
           - telegram: POST 到 https://api.telegram.org/bot<token>/sendMessage，
                       用 alert.telegramBotToken + alert.telegramChatId（不是单个 URL，
                       因为 Bot API 的地址里就含 token，且收件方 chat_id 必须单独给）。
           发送规则：alert.webhook 配了就总发（保持老行为）；dingtalk/wecom/telegram
           三者只发 alert.channel 选中的那一个，三个地址可以都存着，随时切换。
           注意：钉钉机器人若开启了“关键词”安全设置，消息正文必须含关键词
           （默认标题含“告警”二字）。加签（secret，Phase 3）：alert.dingtalkSecret
           配了就在宿主内算 HMAC-SHA256 签名拼到 URL 上（见 TryBuildChannelRequest），
           secret 只存 settings.json、不进前端 JS、不打日志；没配 secret 时不加签，
           需把机器人安全设置改成“关键词 / IP 白名单”才能收到。
           UNTESTED：以下四个通道均未用真实 webhook 实测（无可用地址，不伪造发送），
           仅按各平台公开文档的 payload 格式实现；拿到真实地址后用前端“测试发送”验证。 */
        private void SendAlertChannels(Dictionary<string, object> alertCfg, string title, string msg, string mode, string host, double lossPct, double avgMs, string logFile)
        {
            string channel = GetStr(alertCfg, "channel", "generic").Trim().ToLowerInvariant();
            string[] targets = channel == "generic"
                ? new string[] { "generic" }
                : new string[] { "generic", channel };
            foreach (string ch in targets)
            {
                string url, body, buildError;
                if (!TryBuildChannelRequest(ch, alertCfg, title, msg, mode, host, lossPct, avgMs, logFile, false, out url, out body, out buildError)) continue;
                string u = url, b = body, c = ch;
                var sendTask = System.Threading.Tasks.Task.Factory.StartNew(delegate
                {
                    string err;
                    if (!PostJsonOk(u, b, out err)) Note("AlertWebhook", c + " " + MaskSecret(u) + " -> " + err);
                });
                lock (alertSendLock) alertSendTasks.Add(sendTask);
            }
        }

        /* 钉钉加签：HMAC-SHA256(secret, timestamp + "\n" + secret)，Base64 编码。
           失败返回 null（调用方当作发送失败，不静默降级为不加签）。 */
        private static string DingTalkSign(string secret, long timestamp)
        {
            try
            {
                using (var hmac = new System.Security.Cryptography.HMACSHA256(Encoding.UTF8.GetBytes(secret)))
                {
                    byte[] hash = hmac.ComputeHash(Encoding.UTF8.GetBytes(
                        timestamp.ToString(CultureInfo.InvariantCulture) + "\n" + secret));
                    return Convert.ToBase64String(hash);
                }
            }
            catch { return null; }
        }

        /* 按通道拼出 (url, body)。mode == "test" 时不带丢包/延迟明细，只发测试文案。
           返回 false = 该通道没配地址 / token（buildError 说明缺什么），调用方直接跳过。 */
        private bool TryBuildChannelRequest(string channel, Dictionary<string, object> alertCfg, string title, string msg, string mode, string host, double lossPct, double avgMs, string logFile, bool test, out string url, out string body, out string error)
        {
            url = ""; body = ""; error = null;
            string timeText = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss");
            string detail = msg;
            if (!test)
            {
                detail += "\n模式：" + mode + "　目标：" + host
                    + "\n丢包：" + lossPct.ToString("F1") + "%　平均延迟：" + avgMs.ToString("F0") + " ms"
                    + "\n时间：" + timeText;
                if (!string.IsNullOrEmpty(logFile)) detail += "\n日志切片：" + logFile;
            }
            else detail += "\n时间：" + timeText;

            if (channel == "generic")
            {
                string hook = GetStr(alertCfg, "webhook", "").Trim();
                if (hook.Length <= 8) { error = "未配置通用 Webhook 地址"; return false; }
                var payload = new Dictionary<string, object>
                {
                    { "title", title }, { "message", msg }, { "mode", mode }, { "host", host },
                    { "loss", Math.Round(lossPct, 1) }, { "avg", Math.Round(avgMs, 1) },
                    { "time", DateTime.Now.ToString("s") }
                };
                if (!string.IsNullOrEmpty(logFile)) payload["logFile"] = logFile;
                url = hook;
                body = json.Serialize(payload);
                return true;
            }
            if (channel == "dingtalk")
            {
                string hook = GetStr(alertCfg, "dingtalkUrl", "").Trim();
                if (hook.Length <= 8) { error = "未配置钉钉机器人 Webhook 地址"; return false; }
                /* Phase 3 · 钉钉加签：secret（alert.dingtalkSecret）只存 settings.json，
                   签名在宿主内算，不进前端 JS、不打日志。timestamp 取当前毫秒，
                   sign = Base64(HMAC-SHA256(secret, timestamp + "\n" + secret)) 再 URL 编码。
                   没配 secret 时不加签（机器人需用关键词 / IP 白名单）。 */
                string secret = GetStr(alertCfg, "dingtalkSecret", "").Trim();
                if (secret.Length > 0)
                {
                    long ts = (long)(DateTime.UtcNow - new DateTime(1970, 1, 1, 0, 0, 0, DateTimeKind.Utc)).TotalMilliseconds;
                    string sign = DingTalkSign(secret, ts);
                    if (sign == null) { error = "钉钉加签计算失败"; return false; }
                    hook += (hook.IndexOf('?') >= 0 ? "&" : "?") + "timestamp=" + ts.ToString(CultureInfo.InvariantCulture) + "&sign=" + Uri.EscapeDataString(sign);
                }
                string text = "### " + title + "\n\n" + detail.Replace("\n", "\n\n");
                url = hook;
                body = json.Serialize(new Dictionary<string, object>
                {
                    { "msgtype", "markdown" },
                    { "markdown", new Dictionary<string, object> { { "title", title }, { "text", text } } }
                });
                return true;
            }
            if (channel == "wecom")
            {
                string hook = GetStr(alertCfg, "wecomUrl", "").Trim();
                if (hook.Length <= 8) { error = "未配置企业微信机器人 Webhook 地址"; return false; }
                string content = "**" + title + "**\n> " + detail.Replace("\n", "\n> ");
                url = hook;
                body = json.Serialize(new Dictionary<string, object>
                {
                    { "msgtype", "markdown" },
                    { "markdown", new Dictionary<string, object> { { "content", content } } }
                });
                return true;
            }
            if (channel == "telegram")
            {
                string token = GetStr(alertCfg, "telegramBotToken", "").Trim();
                string chatId = GetStr(alertCfg, "telegramChatId", "").Trim();
                if (token.Length <= 8) { error = "未配置 Telegram Bot Token"; return false; }
                if (chatId.Length == 0) { error = "未配置 Telegram chat_id"; return false; }
                url = "https://api.telegram.org/bot" + token + "/sendMessage";
                body = json.Serialize(new Dictionary<string, object>
                {
                    { "chat_id", chatId }, { "text", title + "\n" + detail }
                });
                return true;
            }
            error = "未知通道：" + channel;
            return false;
        }

        /* Phase 3 · 等待在途告警发送完成（最多 timeoutMs 毫秒），供 CLI 退出前调用。
           GUI 不需要：进程常驻，发送在后台完成。返回 false = 超时后仍有发送未完成
           （调用方只记日志，不改变退出码：告警发送失败不该反噬探测结果）。 */
        internal static bool FlushAlertSends(int timeoutMs)
        {
            System.Threading.Tasks.Task[] pending;
            lock (alertSendLock)
            {
                pending = alertSendTasks.Where(t => !t.IsCompleted).ToArray();
                alertSendTasks.Clear();
            }
            if (pending.Length == 0) return true;
            try { return System.Threading.Tasks.Task.WaitAll(pending, Math.Max(0, timeoutMs)); }
            catch { return false; }
        }

        /* 告警自动导出：取最近日志行（默认 50 行，alert.exportLines，0 = 关闭）写到
           %LOCALAPPDATA%\AtkkPingHeroUI\logs\alert-*.log，返回完整路径（失败返回 ""）。
           只在 MaybeAlert 冷却放行后调用，不会因频繁触发而刷文件。 */
        private string ExportAlertLogSlice(Dictionary<string, object> alertCfg, string title, string msg, string host)
        {
            try
            {
                int lines = GetInt(alertCfg, "exportLines", 50);
                if (lines <= 0) return "";
                List<KeyValuePair<DateTime, string>> snap;
                lock (recentLogLock) snap = new List<KeyValuePair<DateTime, string>>(recentLogLines);
                if (snap.Count == 0) return "";
                if (snap.Count > lines) snap = snap.GetRange(snap.Count - lines, lines);
                string file = Path.Combine(LogDir(), "alert-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + "-" + SafeName(host) + ".log");
                var sb = new StringBuilder();
                sb.AppendLine(title);
                sb.AppendLine(msg);
                sb.AppendLine("时间：" + DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss"));
                sb.AppendLine("---- 最近 " + snap.Count + " 行日志 ----");
                foreach (var kv in snap) sb.AppendLine(kv.Key.ToString("HH:mm:ss.fff") + " " + kv.Value);
                File.WriteAllText(file, sb.ToString(), new UTF8Encoding(false));
                return file;
            }
            catch (Exception ex)
            {
                Note("AlertExport", ex);
                return "";
            }
        }

        /* ---------------- IP 归属地查询（多源回退） ----------------
           vore.top 给中文省市区 + 运营商 + ASN；失败再退 ip-api.com；两者都挂时退 ip.sb。
           查询不阻塞 WebView2 消息泵：后台线程跑，结果用 geo 事件带 requestId 回执。 */
        private readonly Dictionary<string, Dictionary<string, object>> geoCache = new Dictionary<string, Dictionary<string, object>>();

        private static string HttpGetText(string url, int timeoutMs)
        {
            var req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(url);
            req.Method = "GET";
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.UserAgent = "AtkkPing-HeroUI/1.5.3";
            req.Accept = "application/json";
            /* 走系统代理（用户机器上 git/浏览器都是这条），没有代理自然直连 */
            try
            {
                var px = System.Net.WebRequest.DefaultWebProxy;
                if (px != null) { req.Proxy = px; req.Proxy.Credentials = System.Net.CredentialCache.DefaultCredentials; }
            }
            catch { }
            using (var resp = (System.Net.HttpWebResponse)req.GetResponse())
            using (var rs = resp.GetResponseStream())
            using (var sr = new System.IO.StreamReader(rs, Encoding.UTF8))
                return sr.ReadToEnd();
        }

        public void LookupIpAsync(string ip, string requestId)
        {
            string want = (ip ?? "").Trim();
            System.Threading.ThreadPool.QueueUserWorkItem(delegate
            {
                Dictionary<string, object> res;
                try
                {
                    res = LookupIpSync(want);
                }
                catch (Exception ex)
                {
                    res = new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } };
                }
                res["requestId"] = requestId;
                Emit("geo", res);
            });
        }

        private Dictionary<string, object> LookupIpSync(string want)
        {
            if (want.Length > 0)
            {
                lock (geoLock)
                {
                    Dictionary<string, object> hit;
                    if (geoCache.TryGetValue(want, out hit)) return new Dictionary<string, object>(hit);
                }
            }

            var errors = new List<string>();

            /* 1) vore.top：中文地区 + ASN，无参数时返回本机公网 IP */
            try
            {
                string url = want.Length > 0
                    ? "https://api.vore.top/api/IPdata?ip=" + Uri.EscapeDataString(want)
                    : "https://api.vore.top/api/IPdata";
                var raw = HttpGetText(url, 7000);
                var o = json.Deserialize<Dictionary<string, object>>(raw);
                var ipdata = GetObj(o, "ipdata");
                var detail = GetObj(o, "detail");
                var ipinfo = GetObj(o, "ipinfo");
                string own = GetStr(ipinfo, "text", "");
                if (ipdata.Count > 0 || detail.Count > 0)
                {
                    var r = new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "ip", own.Length > 0 ? own : want },
                        { "version", GetStr(ipinfo, "type", "") },
                        { "cnip", GetBool(ipinfo, "cnip", false) },
                        { "country", GetStr(detail, "country", "中国") },
                        { "province", GetStr(detail, "state", GetStr(ipdata, "info1", "")) },
                        { "city", GetStr(detail, "city", GetStr(ipdata, "info2", "")) },
                        { "district", GetStr(ipdata, "info3", GetStr(detail, "district", "")) },
                        { "isp", GetStr(detail, "isp", GetStr(ipdata, "isp", "")) },
                        { "org", GetStr(detail, "org", "") },
                        { "asn", GetStr(detail, "asn", "") },
                        { "lat", GetStr(detail, "latitude", "") },
                        { "lon", GetStr(detail, "longitude", "") },
                        { "timezone", GetStr(detail, "time_zone", "") },
                        { "conn", GetStr(detail, "connection_type", "") },
                        { "source", "vore.top" }
                    };
                    CacheGeo(want, own, r);
                    return r;
                }
                errors.Add("vore.top 无数据");
            }
            catch (Exception ex) { errors.Add("vore.top: " + ex.Message); }

            /* 2) ip-api.com（中文返回，http 免费接口，带 ASN） */
            try
            {
                string url = want.Length > 0
                    ? "http://ip-api.com/json/" + Uri.EscapeDataString(want) + "?lang=zh-CN&fields=status,message,country,regionName,city,isp,org,as,lat,lon,timezone,query"
                    : "http://ip-api.com/json/?lang=zh-CN&fields=status,message,country,regionName,city,isp,org,as,lat,lon,timezone,query";
                var o = json.Deserialize<Dictionary<string, object>>(HttpGetText(url, 7000));
                if (GetStr(o, "status", "") == "success")
                {
                    string asField = GetStr(o, "as", "");
                    var r = new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "ip", GetStr(o, "query", want) },
                        { "version", "" },
                        { "cnip", false },
                        { "country", GetStr(o, "country", "") },
                        { "province", GetStr(o, "regionName", "") },
                        { "city", GetStr(o, "city", "") },
                        { "district", "" },
                        { "isp", GetStr(o, "isp", "") },
                        { "org", GetStr(o, "org", "") },
                        { "asn", asField.Length > 0 ? asField.Split(' ')[0] : "" },
                        { "lat", GetStr(o, "lat", "") },
                        { "lon", GetStr(o, "lon", "") },
                        { "timezone", GetStr(o, "timezone", "") },
                        { "conn", "" },
                        { "source", "ip-api.com" }
                    };
                    CacheGeo(want, GetStr(o, "query", ""), r);
                    return r;
                }
                errors.Add("ip-api: " + GetStr(o, "message", "无结果"));
            }
            catch (Exception ex) { errors.Add("ip-api: " + ex.Message); }

            /* 3) ip.sb 兜底（英文，给 ASN） */
            try
            {
                string url = want.Length > 0
                    ? "https://api.ip.sb/geoip/" + Uri.EscapeDataString(want)
                    : "https://api.ip.sb/geoip";
                var o = json.Deserialize<Dictionary<string, object>>(HttpGetText(url, 7000));
                if (o != null && o.ContainsKey("ip"))
                {
                    var r = new Dictionary<string, object>
                    {
                        { "ok", true },
                        { "ip", GetStr(o, "ip", want) },
                        { "version", "" },
                        { "cnip", false },
                        { "country", GetStr(o, "country", "") },
                        { "province", GetStr(o, "region", "") },
                        { "city", GetStr(o, "city", "") },
                        { "district", "" },
                        { "isp", GetStr(o, "isp", GetStr(o, "organization", "")) },
                        { "org", GetStr(o, "organization", "") },
                        { "asn", GetStr(o, "asn", "").Length > 0 ? "AS" + GetStr(o, "asn", "") : "" },
                        { "lat", GetStr(o, "latitude", "") },
                        { "lon", GetStr(o, "longitude", "") },
                        { "timezone", "" },
                        { "conn", "" },
                        { "source", "ip.sb" }
                    };
                    CacheGeo(want, GetStr(o, "ip", ""), r);
                    return r;
                }
                errors.Add("ip.sb 无数据");
            }
            catch (Exception ex) { errors.Add("ip.sb: " + ex.Message); }

            return new Dictionary<string, object>
            {
                { "ok", false },
                { "error", "查询失败：" + string.Join("；", errors.ToArray()) }
            };
        }

        private void CacheGeo(string want, string resolved, Dictionary<string, object> r)
        {
            lock (geoLock)
            {
                if (want.Length > 0) geoCache[want] = new Dictionary<string, object>(r);
                if (!string.IsNullOrEmpty(resolved)) geoCache[resolved] = new Dictionary<string, object>(r);
                if (geoCache.Count > 500) geoCache.Clear();
            }
        }

        /* ---------------- 路径 MTU 探测（DF + 二分） ---------------- */
        public string ProbeMtu(string host, int from, int to, int timeout)
        {
            int lo = Math.Max(0, Math.Min(1472, from));
            int hi = Math.Max(lo, Math.Min(1472, to));
            int best = -1;
            string lastError = "";
            uint status; uint rtt; int rt, rb; string addr, err;
            while (lo <= hi)
            {
                int mid = (lo + hi) / 2;
                Echo(host, Math.Max(300, timeout), 128, true, mid, out status, out rtt, out rt, out rb, out addr, out err);
                if (status == 0u) { best = mid; lo = mid + 1; }
                else if (status == 11009u) { hi = mid - 1; }
                else
                {
                    lastError = string.IsNullOrEmpty(err) ? "探测失败" : err;
                    return json.Serialize(new Dictionary<string, object> { { "ok", false }, { "error", lastError }, { "payload", best } });
                }
            }
            return json.Serialize(new Dictionary<string, object>
            {
                { "ok", best >= 0 }, { "payload", best }, { "mtu", best >= 0 ? best + 28 : 0 },
                { "error", best >= 0 ? "" : "在给定范围内未找到可用值" }
            });
        }

        /* ---------------- 会话保存 / 载入 ---------------- */
        public void SaveSession(string metaJson, string requestId)
        {
            RunExportAsync(requestId, delegate
            {
                string path = AskSavePath("AtkkPing 会话 (*.atkk)|*.atkk|JSON 文件 (*.json)|*.json|所有文件 (*.*)|*.*",
                    "AtkkPing-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".atkk");
                if (string.IsNullOrEmpty(path)) return null;
                var root = new Dictionary<string, object>
                {
                    { "app", "AtkkPing HeroUI" }, { "version", Version() }, { "savedAt", Ts(DateTime.Now) }
                };
                try { root["meta"] = json.Deserialize<Dictionary<string, object>>(metaJson ?? "{}"); } catch { }
                List<Dictionary<string, object>> snapshot;
                lock (recordsLock) snapshot = new List<Dictionary<string, object>>(records);
                root["records"] = snapshot.ToArray();
                File.WriteAllText(path, json.Serialize(root), new UTF8Encoding(false));
                return path;
            });
        }

        public void LoadSession(string requestId)
        {
            var dlg = new OpenFileDialog();
            dlg.Filter = "AtkkPing 会话 (*.atkk)|*.atkk|JSON 文件 (*.json)|*.json|所有文件 (*.*)|*.*";
            dlg.Title = "载入会话（用于复盘）";
            string path = null;
            try { if (dlg.ShowDialog() == DialogResult.OK) path = dlg.FileName; } catch { }
            string final = path;
            ThreadPool.QueueUserWorkItem(delegate
            {
                if (string.IsNullOrEmpty(final))
                {
                    Emit("sessionFile", new Dictionary<string, object> { { "requestId", requestId }, { "ok", false }, { "canceled", true } });
                    return;
                }
                try
                {
                    var root = json.Deserialize<Dictionary<string, object>>(File.ReadAllText(final, Encoding.UTF8));
                    object recs, meta, savedAt;
                    root.TryGetValue("records", out recs);
                    root.TryGetValue("meta", out meta);
                    root.TryGetValue("savedAt", out savedAt);
                    Emit("sessionFile", new Dictionary<string, object>
                    {
                        { "requestId", requestId }, { "ok", true }, { "path", final },
                        { "records", recs == null ? new object[0] : recs },
                        { "meta", meta }, { "savedAt", savedAt }
                    });
                }
                catch (Exception ex)
                {
                    Emit("sessionFile", new Dictionary<string, object> { { "requestId", requestId }, { "ok", false }, { "error", ex.Message } });
                }
            });
        }

        /* ---------------- 通用导出（HTML 报告等） ---------------- */
        public void ExportAnyAsync(string text, string defaultName, string filter, string requestId)
        {
            RunExportAsync(requestId, delegate
            {
                if (string.IsNullOrEmpty(text)) return null;
                string path = AskSavePath(string.IsNullOrEmpty(filter) ? "所有文件 (*.*)|*.*" : filter,
                    string.IsNullOrEmpty(defaultName) ? "AtkkPing-output.txt" : defaultName);
                if (string.IsNullOrEmpty(path)) return null;
                File.WriteAllText(path, text, new UTF8Encoding(true));
                return path;
            });
        }

        public string ExportAny(string text, string defaultName, string filter)
        {
            try
            {
                if (string.IsNullOrEmpty(text)) return Json(new Dictionary<string, object> { { "ok", false }, { "error", "没有可导出的内容。" } });
                string path = AskSavePath(string.IsNullOrEmpty(filter) ? "所有文件 (*.*)|*.*" : filter,
                    string.IsNullOrEmpty(defaultName) ? "AtkkPing-output.txt" : defaultName);
                if (string.IsNullOrEmpty(path)) return Json(new Dictionary<string, object> { { "ok", false }, { "canceled", true } });
                File.WriteAllText(path, text, new UTF8Encoding(true));
                return Json(new Dictionary<string, object> { { "ok", true }, { "path", path } });
            }
            catch (Exception ex)
            {
                return Json(new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
            }
        }

        /* ---------------- 配置导入 / 导出 / 版本检查 ---------------- */
        private static string ConfigPath()
        {
            return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "AtkkPingHeroUI", "settings.json");
        }

        public void ExportConfigAsync(string requestId)
        {
            RunExportAsync(requestId, delegate
            {
                string srcPath = ConfigPath();
                if (!File.Exists(srcPath)) return Json(new Dictionary<string, object> { { "ok", false }, { "error", "还没有可导出的配置（先改一次参数即可生成）。" } });
                string path = AskSavePath("AtkkPing 配置 (*.json)|*.json|所有文件 (*.*)|*.*",
                    "AtkkPing-settings-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".json");
                if (string.IsNullOrEmpty(path)) return Json(new Dictionary<string, object> { { "ok", false }, { "canceled", true } });
                File.Copy(srcPath, path, true);
                return Json(new Dictionary<string, object> { { "ok", true }, { "path", path } });
            });
        }

        /* 预设与多目标清单都落在 settings.json 里，导出这一份就等于把「搬家包」拿走了。 */
        public void ImportConfigAsync(string requestId)
        {
            RunExportAsync(requestId, delegate
            {
                string path = AskOpenPath("AtkkPing 配置 (*.json)|*.json|所有文件 (*.*)|*.*");
                if (string.IsNullOrEmpty(path)) return Json(new Dictionary<string, object> { { "ok", false }, { "canceled", true } });
                string text = File.ReadAllText(path, Encoding.UTF8);
                var incoming = json.Deserialize<Dictionary<string, object>>(text);
                if (incoming == null || incoming.Count == 0) throw new Exception("这不是有效的配置文件。");
                var root = ReadSettingsFile();
                foreach (var kv in incoming) root[kv.Key] = kv.Value;
                WriteSettingsFile(root);
                return Json(new Dictionary<string, object> { { "ok", true }, { "path", path }, { "config", json.Serialize(root) } });
            });
        }

        private static int CompareVersion(string a, string b)
        {
            try
            {
                string[] x = (a ?? "").Split('.'), y = (b ?? "").Split('.');
                for (int i = 0; i < Math.Max(x.Length, y.Length); i++)
                {
                    int xi = i < x.Length ? Convert.ToInt32(new string(x[i].Where(char.IsDigit).ToArray())) : 0;
                    int yi = i < y.Length ? Convert.ToInt32(new string(y[i].Where(char.IsDigit).ToArray())) : 0;
                    if (xi != yi) return xi.CompareTo(yi);
                }
            }
            catch { }
            return 0;
        }

        /* 更新链路诊断：写到 %TEMP%\atkk_upd.log，用户反馈「检查更新没反应」时看这里 */
        private static void UpdLog(string s)
        {
            try
            {
                string f = Path.Combine(Path.GetTempPath(), "atkk_upd.log");
                var fi = new FileInfo(f);
                if (fi.Exists && fi.Length > 262144) fi.Delete();
                File.AppendAllText(f, DateTime.Now.ToString("MM-dd HH:mm:ss.fff ", CultureInfo.InvariantCulture) + s + "\r\n", new UTF8Encoding(false));
            }
            catch { }
        }

        /* 前端更新流程打点，和宿主日志落同一个文件，排查“点了没反应”时一眼看出卡在哪 */
        public void UpdTrace(string msg)
        {
            UpdLog("FE " + (msg ?? ""));
        }

        /* 走 releases/latest 的 302 Location 取 tag：不依赖 api.github.com，
           避开匿名访问按出口 IP 限流（实测 403 rate limit exceeded）。 */
        private string HttpHeadLocation(string url, int timeoutMs, out int code)
        {
            var req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(url);
            req.Method = "HEAD";
            req.AllowAutoRedirect = false;
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.UserAgent = "AtkkPing-HeroUI/" + Version();
            req.Accept = "*/*";
            try
            {
                var px = System.Net.WebRequest.DefaultWebProxy;
                if (px != null) { req.Proxy = px; req.Proxy.Credentials = System.Net.CredentialCache.DefaultCredentials; }
            }
            catch { }
            System.Net.HttpWebResponse resp = null;
            try { resp = (System.Net.HttpWebResponse)req.GetResponse(); }
            catch (System.Net.WebException wex) { resp = wex.Response as System.Net.HttpWebResponse; if (resp == null) throw; }
            code = resp == null ? 0 : (int)resp.StatusCode;
            string loc = resp == null ? "" : (resp.Headers["Location"] ?? "");
            if (resp != null) resp.Close();
            return loc;
        }

        private long HttpContentLength(string url, int timeoutMs)
        {
            var req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(url);
            req.Method = "HEAD";
            req.AllowAutoRedirect = true;
            req.Timeout = timeoutMs;
            req.ReadWriteTimeout = timeoutMs;
            req.UserAgent = "AtkkPing-HeroUI/" + Version();
            req.Accept = "*/*";
            try
            {
                var px = System.Net.WebRequest.DefaultWebProxy;
                if (px != null) { req.Proxy = px; req.Proxy.Credentials = System.Net.CredentialCache.DefaultCredentials; }
            }
            catch { }
            try
            {
                using (var resp = (System.Net.HttpWebResponse)req.GetResponse()) return resp.ContentLength;
            }
            catch { return 0; }
        }

        /* 多源并发读 package.json 的 version：文件只有几 KB，比拉 releases/latest 再加 HEAD 快一个数量级，
           任一源成功就返回，直连被墙时自动吃镜像。 */
        private string FetchLatestVersion(out string assetUrl, out long assetSize, out string source)
        {
            assetUrl = "";
            assetSize = 0;
            source = "";
            string baseRaw = "https://raw.githubusercontent.com/dekaron9989-code/AtkkPing-HeroUI/main/package.json";
            var urls = new List<string>();
            urls.Add(baseRaw);
            foreach (string m in GithubMirrors) urls.Add(m + baseRaw);
            string bestVer = "";
            string bestSrc = "";
            object gate = new object();
            var threads = new List<Thread>();
            foreach (string u in urls)
            {
                string cur = u;
                var th = new Thread(delegate()
                {
                    try
                    {
                        string txt = HttpGetText(cur, 7000);
                        var d = json.Deserialize<Dictionary<string, object>>(txt);
                        string v = d != null && d.ContainsKey("version") ? Convert.ToString(d["version"]).Trim().TrimStart('v', 'V') : "";
                        if (v.Length == 0) return;
                        lock (gate)
                        {
                            if (bestVer.Length == 0) { bestVer = v; bestSrc = cur; }
                        }
                    }
                    catch { }
                });
                th.IsBackground = true;
                th.Start();
                threads.Add(th);
            }
            var sw = System.Diagnostics.Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < 8000)
            {
                bool got = false;
                lock (gate) got = bestVer.Length > 0;
                if (got) break;
                Thread.Sleep(80);
            }
            foreach (var th in threads) { try { th.Join(200); } catch { } }
            if (bestVer.Length == 0) throw new Exception("所有更新源都没返回版本号");
            assetUrl = "https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/download/v" + bestVer + "/AtkkPing-HeroUI.exe";
            try { source = new Uri(bestSrc).Host; } catch { source = bestSrc; }
            return bestVer;
        }

        private string LatestTagViaRedirect(out string assetUrl, out long assetSize)
        {
            assetUrl = "";
            assetSize = 0;
            int code;
            string loc = HttpHeadLocation("https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/latest", 10000, out code);
            if (code == 404) throw new Exception("仓库还没有发布过 Release。");
            string tag = "";
            int slash = loc.LastIndexOf("/tag/", StringComparison.OrdinalIgnoreCase);
            if (slash >= 0) tag = Uri.UnescapeDataString(loc.Substring(slash + 5)).Trim();
            if (tag.Length == 0) throw new Exception("拿不到最新版本号（HTTP " + code + "）。");
            tag = tag.TrimStart('v', 'V');
            assetUrl = "https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/download/v" + tag + "/AtkkPing-HeroUI.exe";
            assetSize = HttpContentLength(assetUrl, 15000);
            return tag;
        }

        /* API 兜底：redirect 被拦时再试一次 JSON 接口 */
        private string LatestTagViaApi(out string assetUrl, out long assetSize, out string pageUrl)
        {
            assetUrl = "";
            assetSize = 0;
            pageUrl = "https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases";
            string text = HttpGetText("https://api.github.com/repos/dekaron9989-code/AtkkPing-HeroUI/releases/latest", 8000);
            var o = json.Deserialize<Dictionary<string, object>>(text);
            string tag = GetStr(o, "tag_name", "").TrimStart('v', 'V');
            if (tag.Length == 0) throw new Exception("API 没有返回 tag_name。");
            string html = GetStr(o, "html_url", pageUrl);
            if (html.Length > 0) pageUrl = html;
            object rawAssets = null;
            if (o != null) o.TryGetValue("assets", out rawAssets);
            var list = rawAssets as System.Collections.IEnumerable;
            if (list != null && !(rawAssets is string))
            {
                foreach (var item in list)
                {
                    var d = item as Dictionary<string, object>;
                    if (d == null) continue;
                    string nm = GetStr(d, "name", "");
                    if (!nm.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) continue;
                    string u2 = GetStr(d, "browser_download_url", "");
                    if (u2.Length == 0) continue;
                    assetUrl = u2;
                    long sz;
                    if (long.TryParse(GetStr(d, "size", "0"), out sz)) assetSize = sz;
                    if (string.Equals(nm, "AtkkPing-HeroUI.exe", StringComparison.OrdinalIgnoreCase)) break;
                }
            }
            return tag;
        }

        /* 官方 Release 是版本与校验值的唯一真值：asset.digest 提供 sha256。
           package.json / 镜像仅作为网络受限时的版本发现兜底，绝不作为下载信任依据。 */
        private void FetchOfficialRelease(out string tag, out string assetUrl, out long assetSize, out string sha256, out string pageUrl)
        {
            tag = ""; assetUrl = ""; assetSize = 0; sha256 = "";
            pageUrl = "https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases";
            string text = HttpGetText("https://api.github.com/repos/dekaron9989-code/AtkkPing-HeroUI/releases/latest", 8000);
            var o = json.Deserialize<Dictionary<string, object>>(text);
            tag = GetStr(o, "tag_name", "").TrimStart('v', 'V');
            if (tag.Length == 0) throw new Exception("API 没有返回 tag_name。");
            string html = GetStr(o, "html_url", "");
            if (html.Length > 0) pageUrl = html;
            object rawAssets = null;
            if (o != null) o.TryGetValue("assets", out rawAssets);
            var list = rawAssets as System.Collections.IEnumerable;
            if (list != null && !(rawAssets is string))
            {
                foreach (var item in list)
                {
                    var d = item as Dictionary<string, object>;
                    if (d == null) continue;
                    string nm = GetStr(d, "name", "");
                    if (!string.Equals(nm, "AtkkPing-HeroUI.exe", StringComparison.OrdinalIgnoreCase)) continue;
                    string u2 = GetStr(d, "browser_download_url", "");
                    if (u2.Length == 0) continue;
                    assetUrl = u2;
                    long sz;
                    if (long.TryParse(GetStr(d, "size", "0"), out sz)) assetSize = sz;
                    string dig = GetStr(d, "digest", "").Trim();
                    if (dig.StartsWith("sha256:", StringComparison.OrdinalIgnoreCase)) dig = dig.Substring(7);
                    sha256 = dig.Trim().ToLowerInvariant();
                    break;
                }
            }
            if (assetUrl.Length == 0 || !IsSha256Hex(sha256))
                throw new Exception("官方 Release 缺少 exe 资产或 SHA-256 摘要。");
        }

        private static bool IsSha256Hex(string s)
        {
            if (s == null || s.Length != 64) return false;
            foreach (char c in s)
                if (!((c >= '0' && c <= '9') || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F'))) return false;
            return true;
        }

        public void CheckUpdateAsync(string requestId)
        {
            string rid = requestId == null ? "" : requestId;
            Thread t = new Thread(delegate()
            {
                var res = new Dictionary<string, object> { { "requestId", rid }, { "current", Version() } };
                string tag = "", assetUrl = "", source = "", sha256 = "", pageUrl = "";
                long assetSize = 0;
                var errors = new List<string>();
                try
                {
                    FetchOfficialRelease(out tag, out assetUrl, out assetSize, out sha256, out pageUrl);
                    source = "github-api";
                }
                catch (Exception ex0)
                {
                    errors.Add("官方 Release " + ex0.Message);
                    try
                    {
                        tag = LatestTagViaRedirect(out assetUrl, out assetSize);
                        source = "releases/latest";
                    }
                    catch (Exception ex1)
                    {
                        errors.Add("latest 重定向 " + ex1.Message);
                        try
                        {
                            tag = FetchLatestVersion(out assetUrl, out assetSize, out source);
                        }
                        catch (Exception ex2)
                        {
                            errors.Add("版本镜像 " + ex2.Message);
                            res["ok"] = false;
                            res["error"] = string.Join("；", errors.ToArray());
                            UpdLog("check FAIL " + res["error"]);
                            Emit("update", res);
                            return;
                        }
                    }
                }
                res["ok"] = true;
                res["latest"] = tag;
                res["url"] = pageUrl.Length > 0 ? pageUrl : ("https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/tag/v" + tag);
                res["hasNew"] = CompareVersion(tag, Version()) > 0;
                res["source"] = source;
                res["assetSize"] = assetSize;
                /* 只有拿到官方 asset.digest 才允许自动下载；否则引导手动下载，绝不执行未校验的 exe。 */
                bool verified = sha256.Length > 0 && assetUrl.Length > 0;
                res["verified"] = verified;
                res["sha256"] = sha256;
                res["asset"] = verified ? assetUrl : "";
                if (!verified && (bool)res["hasNew"])
                    res["notice"] = "无法获取官方 SHA-256 校验值，已停用自动下载，请到 Releases 页面手动下载。";
                UpdLog("check ok tag=" + tag + " hasNew=" + res["hasNew"] + " verified=" + verified + " size=" + assetSize + " via " + source);
                Emit("update", res);
            });
            t.IsBackground = true;
            t.Start();
        }

        /* 下载新版 exe 到 %TEMP%，下载进度用 updateProgress 事件推给前端 */
        /* 国内直连 GitHub 常常只有几 KB/s。这里准备多个下载源（系统代理 / 公共镜像 / 直连），
           先并发读 64KB 测速，再按速度从快到慢依次尝试，任意一个成功即用。 */
        private static readonly string[] GithubMirrors = new string[]
        {
            "https://gh-proxy.com/",
            "https://proxy.v2gh.com/",
            "https://ghproxy.net/",
            "https://ghfast.top/",
            "https://99z.top/",
            "https://proxy.api.030101.xyz/",
        };

        private sealed class UpdateSource
        {
            public string Name;
            public string Url;
            public long Speed;
        }

        private List<UpdateSource> BuildUpdateSources(string assetUrl)
        {
            var list = new List<UpdateSource>();
            string px = NetBootstrap.ProxyServer;
            list.Add(new UpdateSource
            {
                Name = string.IsNullOrEmpty(px) ? "直连 GitHub" : "系统代理",
                Url = assetUrl,
                Speed = 0
            });
            foreach (string m in GithubMirrors)
            {
                string hostName = m;
                try { hostName = new Uri(m).Host; } catch { }
                list.Add(new UpdateSource { Name = hostName, Url = m + assetUrl, Speed = 0 });
            }
            return list;
        }

        /* 读最多 64KB 估算速度（字节/秒），失败返回 0 */
        private long ProbeSourceSpeed(UpdateSource s, int budgetMs)
        {
            var req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(s.Url);
            req.Method = "GET";
            req.Timeout = budgetMs;
            req.ReadWriteTimeout = budgetMs;
            req.UserAgent = "AtkkPing-HeroUI/" + Version();
            req.Accept = "*/*";
            try
            {
                var px = System.Net.WebRequest.DefaultWebProxy;
                if (px != null) req.Proxy = px;
            }
            catch { }
            try { req.AddRange(0, 65535); } catch { }
            var sw = System.Diagnostics.Stopwatch.StartNew();
            long got = 0;
            try
            {
                using (var resp = (System.Net.HttpWebResponse)req.GetResponse())
                using (var rs = resp.GetResponseStream())
                {
                    byte[] buf = new byte[16384];
                    while (sw.ElapsedMilliseconds < budgetMs)
                    {
                        int n = rs.Read(buf, 0, buf.Length);
                        if (n <= 0) break;
                        got += n;
                        if (got >= 65536) break;
                    }
                }
            }
            catch { }
            if (got < 4096) return 0;
            long ms = sw.ElapsedMilliseconds < 1 ? 1 : sw.ElapsedMilliseconds;
            return got * 1000L / ms;
        }

        private void DownloadOneSource(UpdateSource s, string file, string rid, long expectedSize, string expectedSha256)
        {
            var req = (System.Net.HttpWebRequest)System.Net.WebRequest.Create(s.Url);
            req.Method = "GET";
            req.Timeout = 20000;
            req.ReadWriteTimeout = 20000;
            req.UserAgent = "AtkkPing-HeroUI/" + Version();
            req.Accept = "*/*";
            try
            {
                var px = System.Net.WebRequest.DefaultWebProxy;
                if (px != null) req.Proxy = px;
            }
            catch { }

            using (var sha = SHA256.Create())
            using (var resp = (System.Net.HttpWebResponse)req.GetResponse())
            using (var rs = resp.GetResponseStream())
            using (var fs = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None))
            {
                long total = resp.ContentLength;
                if (total <= 0) total = expectedSize;
                long got = 0;
                int lastStep = -1;
                var sw = System.Diagnostics.Stopwatch.StartNew();
                byte[] buf = new byte[81920];
                int n;
                while ((n = rs.Read(buf, 0, buf.Length)) > 0)
                {
                    fs.Write(buf, 0, n);
                    sha.TransformBlock(buf, 0, n, null, 0);
                    got += n;
                    if (total > 0)
                    {
                        int pct = (int)(got * 100L / total);
                        if (pct / 4 != lastStep)
                        {
                            lastStep = pct / 4;
                            long spd = sw.ElapsedMilliseconds < 1 ? 0 : got * 1000L / sw.ElapsedMilliseconds;
                            Emit("updateProgress", new Dictionary<string, object>
                            {
                                { "requestId", rid }, { "pct", pct }, { "got", got }, { "total", total },
                                { "speed", spd }, { "src", s.Name }
                            });
                        }
                    }
                }
                if (resp.ContentLength > 0 && got < resp.ContentLength)
                    throw new Exception("连接提前结束（" + got + "/" + resp.ContentLength + "）");
                if (expectedSize > 0 && got != expectedSize)
                    throw new Exception("文件大小与官方资产不一致（" + got + "/" + expectedSize + "）");
                sha.TransformFinalBlock(buf, 0, 0);
                string actual = BitConverter.ToString(sha.Hash).Replace("-", "").ToLowerInvariant();
                if (!string.Equals(actual, expectedSha256, StringComparison.OrdinalIgnoreCase))
                    throw new Exception("SHA-256 校验失败，文件已被拒绝");
            }
        }

        public void DownloadUpdateAsync(string url, string requestId, string sha256, long expectedSize)
        {
            string rid = requestId == null ? "" : requestId;
            string target = (url ?? "").Trim();
            string wantSha = (sha256 ?? "").Trim().ToLowerInvariant();
            Thread t = new Thread(delegate()
            {
                var res = new Dictionary<string, object> { { "requestId", rid }, { "current", Version() } };
                try
                {
                    if (target.Length == 0) throw new Exception("这个版本没提供 exe 资产，请到 Releases 页面手动下载。");
                    if (!IsSha256Hex(wantSha))
                        throw new Exception("缺少官方 SHA-256 校验值，已拒绝自动下载；请从 Releases 页面手动下载并核对校验和。");
                    if (target.IndexOf("dekaron9989-code/AtkkPing-HeroUI/releases/download/", StringComparison.OrdinalIgnoreCase) < 0
                        || !target.EndsWith("AtkkPing-HeroUI.exe", StringComparison.OrdinalIgnoreCase))
                        throw new Exception("下载地址不是本项目的官方 Release 资产，已拒绝。");
                    string dir = Path.Combine(Path.GetTempPath(), "AtkkPingHeroUI_update");
                    Directory.CreateDirectory(dir);
                    string file = Path.Combine(dir, "AtkkPing-HeroUI-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".new.exe");
                    UpdLog("download start " + target + " -> " + file);
                    try
                    {
                        foreach (string old in Directory.GetFiles(dir, "*.new.exe"))
                        {
                            if (string.Equals(old, file, StringComparison.OrdinalIgnoreCase)) continue;
                            try { File.Delete(old); } catch { }
                        }
                    }
                    catch { }

                    var sources = BuildUpdateSources(target);
                    var probes = new List<Thread>();
                    foreach (var s in sources)
                    {
                        var cur = s;
                        var th = new Thread(delegate()
                        {
                            try { cur.Speed = ProbeSourceSpeed(cur, 4000); } catch { }
                        });
                        th.IsBackground = true;
                        th.Start();
                        probes.Add(th);
                    }
                    foreach (var th in probes) { try { th.Join(6000); } catch { } }
                    sources.Sort(delegate(UpdateSource a, UpdateSource b) { return b.Speed.CompareTo(a.Speed); });
                    var names = new List<string>();
                    foreach (var s in sources) names.Add(s.Name + "=" + (s.Speed / 1024) + "KB/s");
                    UpdLog("sources " + string.Join(" | ", names.ToArray()));

                    string lastErr = "";
                    bool done = false;
                    foreach (var s in sources)
                    {
                        try
                        {
                            UpdLog("try source " + s.Name);
                            DownloadOneSource(s, file, rid, expectedSize, wantSha);
                            long got = new FileInfo(file).Length;
                            if (got < 1000000L) throw new Exception("只下到 " + got + " 字节，源可能被截断");
                            res["source"] = s.Name;
                            done = true;
                            break;
                        }
                        catch (Exception ex)
                        {
                            lastErr = s.Name + "：" + ex.Message;
                            UpdLog("source fail " + lastErr);
                            try { if (File.Exists(file)) File.Delete(file); } catch { }
                            Emit("updateRetry", new Dictionary<string, object> { { "requestId", rid }, { "from", s.Name }, { "error", ex.Message } });
                        }
                    }
                    if (!done) throw new Exception("所有下载源都失败了（" + lastErr + "）");
                    long len = new FileInfo(file).Length;
                    UpdLog("download wrote " + len + " via " + Convert.ToString(res["source"]));
                    res["ok"] = true;
                    res["file"] = file;
                    res["size"] = len;
                    res["sha256"] = wantSha;
                }
                catch (Exception ex)
                {
                    res["ok"] = false;
                    res["error"] = ex.Message;
                    UpdLog("download FAIL " + ex.Message);
                }
                Emit("update", res);
            });
            t.IsBackground = true;
            t.Start();
        }

        /* 用批处理替换正在运行的 exe 再重启：本进程先退出，脚本等 2 秒后覆盖 */
        public void ApplyUpdate(string file, string sha256)
        {
            try
            {
                string cur = System.Windows.Forms.Application.ExecutablePath;
                if (string.IsNullOrEmpty(cur) || !File.Exists(cur)) throw new Exception("定位当前程序路径失败");
                string src = (file ?? "").Trim();
                if (src.Length == 0 || !File.Exists(src)) throw new Exception("更新包不存在，请重新检查更新");
                string wantSha = (sha256 ?? "").Trim().ToLowerInvariant();
                if (!IsSha256Hex(wantSha))
                    throw new Exception("缺少官方 SHA-256 校验值，已拒绝安装未校验的更新包");
                {
                    using (var sha = SHA256.Create())
                    using (var fs = File.OpenRead(src))
                    {
                        string actual = BitConverter.ToString(sha.ComputeHash(fs)).Replace("-", "").ToLowerInvariant();
                        if (!string.Equals(actual, wantSha, StringComparison.OrdinalIgnoreCase))
                            throw new Exception("更新包 SHA-256 校验失败，已拒绝安装");
                    }
                }

                UpdLog("apply " + src + " -> " + cur);
                string bat = Path.Combine(Path.GetTempPath(), "atkk_update_" + Guid.NewGuid().ToString("N").Substring(0, 8) + ".cmd");
                var sb = new StringBuilder();
                sb.AppendLine("@echo off");
                sb.AppendLine("ping -n 3 127.0.0.1 >nul");
                sb.AppendLine("copy /y \"" + cur + "\" \"" + cur + ".old\" >nul 2>&1");
                sb.AppendLine("for /l %%i in (1,1,20) do (");
                sb.AppendLine("  move /y \"" + src + "\" \"" + cur + "\" >nul 2>&1");
                sb.AppendLine("  if not errorlevel 1 if not exist \"" + src + "\" goto done");
                sb.AppendLine("  ping -n 2 127.0.0.1 >nul");
                sb.AppendLine(")");
                sb.AppendLine(":done");
                sb.AppendLine("start \"\" \"" + cur + "\"");
                sb.AppendLine("(goto) 2>nul & del \"%~f0\"");
                File.WriteAllText(bat, sb.ToString(), Encoding.Default);

                var psi = new ProcessStartInfo();
                psi.FileName = "cmd.exe";
                psi.Arguments = "/c \"" + bat + "\"";
                psi.CreateNoWindow = true;
                psi.UseShellExecute = false;
                psi.WindowStyle = ProcessWindowStyle.Hidden;
                Process.Start(psi);
                if (form != null) form.BeginInvoke(new Action(delegate { form.Close(); }));
            }
            catch (Exception ex)
            {
                Emit("updateError", new Dictionary<string, object> { { "error", ex.Message } });
            }
        }
        public void Minimize() { if (form != null) form.WindowState = FormWindowState.Minimized; }
        public void Close() { if (form != null) form.BeginInvoke(new Action(delegate { form.Close(); })); }
        public bool IsMaximized() { return form != null && form.WindowState == FormWindowState.Maximized; }
        public void ToggleMaximize()
        {
            if (form == null) return;
            form.WindowState = form.WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
        }
        public void NotifyMaximized(bool maximized)
        {
            Emit("maximized", new Dictionary<string, object> { { "value", maximized } });
        }
        public void Stop()
        {
            stopRequested = true;
        }

        public void MiniToggle(bool show)
        {
            if (form == null) return;
            try { form.BeginInvoke(new Action(delegate { form.ToggleMini(show); })); } catch { }
        }

        public void SetMini(string host, string lossText, string rttText)
        {
            if (form == null) return;
            try { form.BeginInvoke(new Action(delegate { form.UpdateMini(host, lossText, rttText); })); } catch { }
        }

        public void TestAlert()
        {
            /* Phase 3：测试通知也走全局通道配置（否则 MTR / 多目标面板的“发送测试通知”
               只有提示音和 toast，永远发不到钉钉 / 企业微信 / Telegram）。 */
            MaybeAlert(ResolveAlertConfig(new Dictionary<string, object> { { "enabled", true }, { "lossPct", 1 }, { "rttMs", 1 }, { "cooldownSec", 10 } }),
                "test", "告警测试", 100, 999, 10);
        }

        /* 供前端“测试发送”：按通道同步发一条测试消息，结果走 alertTest 事件回执。
           不经过 MaybeAlert（不触发提示音 / 托盘 / 冷却 / 日志导出），也不写地址原文进日志。
           configJson 是前端传来的 Config.alert 对象；channel 不在其中时以传入的 channel 为准。 */
        public void TestAlertChannelAsync(string channel, string configJson, string requestId)
        {
            string rid = requestId ?? "";
            string ch = (channel ?? "").Trim().ToLowerInvariant();
            System.Threading.ThreadPool.QueueUserWorkItem(delegate
            {
                string error = null;
                bool ok = false;
                try
                {
                    Dictionary<string, object> alertCfg;
                    try { alertCfg = json.Deserialize<Dictionary<string, object>>(configJson ?? "{}") ?? new Dictionary<string, object>(); }
                    catch { alertCfg = new Dictionary<string, object>(); }
                    string url, body, buildError;
                    if (!TryBuildChannelRequest(ch, alertCfg, "AtkkPing 告警测试", "这是一条告警通道测试消息，通道配置正常。", "test", "告警测试", 0, 0, "", true, out url, out body, out buildError))
                    {
                        error = buildError;
                    }
                    else
                    {
                        ok = PostJsonOk(url, body, out error);
                        if (!ok) Note("AlertTest", ch + " " + MaskSecret(url) + " -> " + error);
                    }
                }
                catch (Exception ex) { error = ex.Message; }
                Emit("alertTest", new Dictionary<string, object>
                {
                    { "requestId", rid }, { "ok", ok }, { "error", ok ? "" : (error ?? "发送失败") }
                });
            });
        }

        public void OpenLogFolder()
        {
            try { Process.Start(new ProcessStartInfo("explorer.exe", "\"" + LogDir() + "\"") { UseShellExecute = true }); } catch { }
        }

        public static string GetLocalIp()
        {
            try
            {
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    foreach (var addr in ni.GetIPProperties().UnicastAddresses)
                        if (addr.Address.AddressFamily == AddressFamily.InterNetwork && !IPAddress.IsLoopback(addr.Address))
                            return addr.Address.ToString();
                }
            }
            catch { }
            return "127.0.0.1";
        }

        public string LocalIp() { return GetLocalIp(); }
        public string GetGateway()
        {
            try
            {
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    foreach (var gw in ni.GetIPProperties().GatewayAddresses)
                    {
                        if (gw.Address != null && gw.Address.AddressFamily == AddressFamily.InterNetwork)
                        {
                            var ip = gw.Address.ToString();
                            if (ip != "0.0.0.0") return ip;
                        }
                    }
                }
            }
            catch { }
            return "192.168.1.1";
        }

        /* ---------------- 权限 ---------------- */

        public static bool IsAdmin()
        {
            try
            {
                var id = WindowsIdentity.GetCurrent();
                var p = new WindowsPrincipal(id);
                return p.IsInRole(WindowsBuiltInRole.Administrator);
            }
            catch { return false; }
        }

        public bool Admin() { return IsAdmin(); }

        public string RelaunchAsAdmin()
        {
            try
            {
                if (IsAdmin())
                    return Json(new Dictionary<string, object> { { "ok", false }, { "error", "当前已经是管理员权限。" } });
                var psi = new ProcessStartInfo(Application.ExecutablePath);
                psi.UseShellExecute = true;
                psi.Verb = "runas";
                Process.Start(psi);
                if (form != null) form.BeginInvoke(new Action(delegate { form.Close(); }));
                return Json(new Dictionary<string, object> { { "ok", true } });
            }
            catch (Exception ex)
            {
                return Json(new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
            }
        }

        /* ---------------- 配置持久化（保留 window 布局 ui.*） ---------------- */

        public string LoadConfig()
        {
            try
            {
                var root = ReadSettingsFile();
                // window（窗口位置尺寸）由宿主独占维护，不暴露给前端
                if (root.ContainsKey("window")) root.Remove("window");
                return json.Serialize(root);
            }
            catch { }
            return "{}";
        }

        public void SaveConfig(string configJson)
        {
            try
            {
                Dictionary<string, object> incoming;
                try { incoming = json.Deserialize<Dictionary<string, object>>(configJson) ?? new Dictionary<string, object>(); }
                catch { return; }
                var root = ReadSettingsFile();
                object win;
                root.TryGetValue("window", out win);
                var merged = new Dictionary<string, object>(incoming);
                if (win != null) merged["window"] = win;
                if (!WriteSettingsFile(merged))
                    Emit("warn", new Dictionary<string, object> { { "title", "设置未能保存" }, { "message", "写入 " + SettingsFile() + " 失败，详细原因见 host.log" } });
            }
            catch (Exception ex)
            {
                Note("SaveConfig", ex);
                Emit("warn", new Dictionary<string, object> { { "title", "设置未能保存" }, { "message", ex.Message } });
            }
        }

        /* ---------------- 导出 ---------------- */

        private static string CsvCell(string s)
        {
            if (s == null) s = "";
            if (s.IndexOf('"') >= 0) s = s.Replace("\"", "\"\"");
            if (s.IndexOf(',') >= 0 || s.IndexOf('"') >= 0 || s.IndexOf('\n') >= 0 || s.IndexOf('\r') >= 0)
                return "\"" + s + "\"";
            return s;
        }

        private string AskSavePath(string filter, string fileName)
        {
            string path = null;
            Action ask = delegate
            {
                try
                {
                    using (var dlg = new SaveFileDialog())
                    {
                        dlg.Filter = filter;
                        dlg.FileName = fileName;
                        dlg.InitialDirectory = LogDir();
                        dlg.OverwritePrompt = true;
                        dlg.AddExtension = true;
                        if (dlg.ShowDialog(form) == DialogResult.OK) path = dlg.FileName;
                    }
                }
                catch { }
            };
            try
            {
                if (form != null && form.InvokeRequired) form.Invoke(ask);
                else ask();
            }
            catch { }
            return path;
        }

        private string AskOpenPath(string filter)
        {
            string path = null;
            Action ask = delegate
            {
                try
                {
                    using (var dlg = new OpenFileDialog())
                    {
                        dlg.Filter = filter;
                        dlg.InitialDirectory = LogDir();
                        dlg.CheckFileExists = true;
                        if (dlg.ShowDialog(form) == DialogResult.OK) path = dlg.FileName;
                    }
                }
                catch { }
            };
            try
            {
                if (form != null && form.InvokeRequired) form.Invoke(ask);
                else ask();
            }
            catch { }
            return path;
        }
        private string SafeName(string s)
        {
            if (string.IsNullOrEmpty(s)) return "result";
            return string.Join("_", s.Split(Path.GetInvalidFileNameChars()));
        }

        private static string FormatTs(string format, DateTime d)
        {
            if (string.IsNullOrEmpty(format)) format = "yyyy-MM-dd HH:mm:ss.fff";
            try { return d.ToString(format, CultureInfo.InvariantCulture); }
            catch { return d.ToString("yyyy-MM-dd HH:mm:ss.fff", CultureInfo.InvariantCulture); }
        }

        public string ExportCsv(string tsFormat)
        {
            try
            {
                List<Dictionary<string, object>> snapshot;
                lock (recordsLock) snapshot = new List<Dictionary<string, object>>(records);
                if (snapshot.Count == 0)
                    return Json(new Dictionary<string, object> { { "ok", false }, { "error", "当前没有可导出的探测结果。" } });

                string first = Convert.ToString(snapshot[0]["host"]);
                string path = AskSavePath("CSV 文件 (*.csv)|*.csv|所有文件 (*.*)|*.*", "AtkkPing-" + SafeName(first) + "-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".csv");
                if (string.IsNullOrEmpty(path))
                    return Json(new Dictionary<string, object> { { "ok", false }, { "canceled", true } });

                var sb = new StringBuilder();
                sb.AppendLine("time,seq,target,address,rtt_ms,ttl,bytes,size,status,category,message,mode");
                foreach (var r in snapshot)
                {
                    object t;
                    r.TryGetValue("time", out t);
                    string timeText = t is DateTime ? FormatTs(tsFormat, (DateTime)t) : Convert.ToString(t);
                    string rtt = r["rtt"] == null ? "" : Convert.ToString(r["rtt"]);
                    sb.AppendLine(string.Join(",", new string[]
                    {
                        CsvCell(timeText),
                        Convert.ToString(r["seq"]),
                        CsvCell(Convert.ToString(r["host"])),
                        CsvCell(Convert.ToString(r["address"])),
                        CsvCell(rtt),
                        Convert.ToString(r["ttl"]),
                        Convert.ToString(r["bytes"]),
                        Convert.ToString(r["size"]),
                        Convert.ToString(r["status"]),
                        CsvCell(Convert.ToString(r["category"])),
                        CsvCell(Convert.ToString(r["message"])),
                        CsvCell(r.ContainsKey("mode") ? Convert.ToString(r["mode"]) : "")
                    }));
                }
                File.WriteAllText(path, sb.ToString(), new UTF8Encoding(true));
                return Json(new Dictionary<string, object> { { "ok", true }, { "path", path }, { "count", snapshot.Count } });
            }
            catch (Exception ex)
            {
                return Json(new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
            }
        }

        public string ExportText(string text, string defaultName)
        {
            try
            {
                if (string.IsNullOrEmpty(text))
                    return Json(new Dictionary<string, object> { { "ok", false }, { "error", "当前没有可导出的输出内容。" } });
                string path = AskSavePath("文本文件 (*.txt)|*.txt|所有文件 (*.*)|*.*", string.IsNullOrEmpty(defaultName) ? "AtkkPing-output.txt" : defaultName);
                if (string.IsNullOrEmpty(path))
                    return Json(new Dictionary<string, object> { { "ok", false }, { "canceled", true } });
                File.WriteAllText(path, text, new UTF8Encoding(true));
                return Json(new Dictionary<string, object> { { "ok", true }, { "path", path } });
            }
            catch (Exception ex)
            {
                return Json(new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } });
            }
        }

        private string Json(Dictionary<string, object> d)
        {
            return json.Serialize(d);
        }

        /* 导出走“后台线程执行 + 事件回传”：同步 host 对象会在 UI 线程弹模态保存框，
           期间 WebView2 的消息泵被阻塞，表现为点导出整窗卡住。 */
        private void RunExportAsync(string requestId, Func<string> work)
        {
            string rid = requestId == null ? "" : requestId;
            Thread t = new Thread(delegate()
            {
                Dictionary<string, object> res;
                try
                {
                    string payload = work();
                    res = json.Deserialize<Dictionary<string, object>>(payload) ?? new Dictionary<string, object>();
                }
                catch (Exception ex)
                {
                    res = new Dictionary<string, object> { { "ok", false }, { "error", ex.Message } };
                }
                var d = new Dictionary<string, object> { { "requestId", rid } };
                foreach (var kv in res) d[kv.Key] = kv.Value;
                Emit("export", d);
            });
            t.IsBackground = true;
            t.Start();
        }

        public void ExportCsvAsync(string tsFormat, string requestId)
        {
            RunExportAsync(requestId, delegate { return ExportCsv(tsFormat); });
        }

        public void ExportTextAsync(string text, string defaultName, string requestId)
        {
            RunExportAsync(requestId, delegate { return ExportText(text, defaultName); });
        }

        /* 当前探测模式：line / stats / status 事件都带上它，
           前端各面板只认自己模式的输出，切标签页时不会再串到别的面板。 */
        private string currentMode = "icmp";

        /* --cli 无界面跑探测时把 line 事件打到控制台。GUI 与 CLI 复用同一套 RunHttp，
           证书校验/协议协商的行为完全一致，不会出现“命令行能过、界面不能过”。 */
        internal static bool CliEcho = false;

        private void Emit(string type, object payload)
        {
            /* 告警日志切片的环形缓冲：放最前面，CLI 模式（form == null）同样记录。 */
            if (type == "line")
            {
                var d0 = payload as Dictionary<string, object>;
                object ln0;
                if (d0 != null && d0.TryGetValue("line", out ln0) && ln0 != null)
                {
                    lock (recentLogLock)
                    {
                        recentLogLines.Add(new KeyValuePair<DateTime, string>(DateTime.Now, Convert.ToString(ln0)));
                        if (recentLogLines.Count > RecentLogCap) recentLogLines.RemoveRange(0, recentLogLines.Count - RecentLogCap);
                    }
                }
            }
            if (form == null || form.IsDisposed)
            {
                if (CliEcho && type == "line")
                {
                    var p2 = payload as Dictionary<string, object>;
                    object ln;
                    if (p2 != null && p2.TryGetValue("line", out ln)) Console.WriteLine(Convert.ToString(ln));
                }
                else if (CliEcho && type == "mtr")
                {
                    var p3 = payload as Dictionary<string, object>;
                    if (p3 != null)
                    {
                        object last; p3.TryGetValue("last", out last);
                        Console.WriteLine(string.Format("hop {0,2}  {1,-16} {2,6}  loss {3,5}%  name={4}",
                            p3["hop"], Convert.ToString(p3["address"]), last == null ? "   *" : Convert.ToString(last),
                            Convert.ToString(p3["loss"]), Convert.ToString(p3["name"])));
                    }
                }
                return;
            }
            var dict = new Dictionary<string, object> { { "type", type } };
            if (type == "line" || type == "stats" || type == "status") dict["mode"] = currentMode;
            var d = payload as IDictionary<string, object>;
            if (d != null) foreach (var kv in d) dict[kv.Key] = kv.Value;
            var text = json.Serialize(dict);
            try
            {
                form.BeginInvoke(new Action(delegate
                {
                    try { form.WebView.CoreWebView2.PostWebMessageAsJson(text); } catch { }
                }));
            }
            catch { }
        }

        private static int GetInt(Dictionary<string, object> d, string key, int fallback)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            try { return Convert.ToInt32(d[key]); } catch { return fallback; }
        }

        private static bool GetBool(Dictionary<string, object> d, string key, bool fallback)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            try { return Convert.ToBoolean(d[key]); } catch { return fallback; }
        }

        private static string GetStr(Dictionary<string, object> d, string key, string fallback)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return fallback;
            return Convert.ToString(d[key]);
        }

        private static Dictionary<string, object> GetObj(Dictionary<string, object> d, string key)
        {
            if (d == null || !d.ContainsKey(key) || d[key] == null) return new Dictionary<string, object>();
            var r = d[key] as Dictionary<string, object>;
            return r ?? new Dictionary<string, object>();
        }

        private static string Validate(Dictionary<string, object> cfg)
        {
            var host = GetStr(cfg, "host", "").Trim();
            if (host.Length == 0) return "请输入目标主机 IP 地址或主机名。";
            int interval = GetInt(cfg, "interval", 1000);
            if (interval < 1 || interval > 60000) return "Choose Ping Interval time between 1 and 60000msec.";
            if (!GetBool(cfg, "forever", false))
            {
                int count = GetInt(cfg, "count", 4);
                if (count < 1 || count > 999999) return "Choose Number of ping between 1 and 999999.";
            }
            int ttl = GetInt(cfg, "ttl", 32);
            if (ttl < 1 || ttl > 255) return "Choose TTL(Time To Live) between 1 and 255.";
            int size = GetInt(cfg, "dataSize", 32);
            if (size < 0 || size > 1472) return "Choose Data size between 0 and 1472.";
            var stopOn = GetObj(cfg, "stopOn");
            if (GetBool(stopOn, "enabled", false))
            {
                int c = GetInt(stopOn, "count", 1);
                if (c < 1 || c > 999999) return "Choose Timeout Count To Stop between 1 and 999999.";
            }
            var stopAfter = GetObj(cfg, "stopAfterSeconds");
            if (GetBool(stopAfter, "enabled", false))
            {
                int s = GetInt(stopAfter, "seconds", 4);
                if (s < 1 || s > 999999) return "Choose Ping Stop Time between 1 and 999999seconds.";
            }
            string mode = GetStr(cfg, "dataSizeMode", "fixed");
            if (mode != "fixed")
            {
                int from = GetInt(cfg, "rangeFrom", 1);
                int to = GetInt(cfg, "rangeTo", 1472);
                /* 固定模式允许 0~1472，范围模式原来只允许 1~999，同一项参数两套上限；统一到 1472。 */
                if (from < 1 || from > 1472 || to < 1 || to > 1472) return "Choose Data size between 1 and 1472.";
                if (from >= to) return "The data range must be \"From size < To size\".";
                int rep = GetInt(cfg, "repeatPerSize", 1);
                if (rep < 1 || rep > 999999) return "Choose Number of ping between 1 and 999999.";
            }
            return null;
        }

        public string Start(string configJson)
        {
            Dictionary<string, object> cfg;
            try { cfg = json.Deserialize<Dictionary<string, object>>(configJson) ?? new Dictionary<string, object>(); }
            catch { cfg = new Dictionary<string, object>(); }
            string mode = GetStr(cfg, "mode", "icmp");
            string err = mode == "icmp" ? Validate(cfg) : ValidateProbe(cfg, mode);
            if (err != null) return json.Serialize(new Dictionary<string, object> { { "ok", false }, { "error", err } });
            lock (runLock)
            {
                /* 先请求旧线程停止，并且一定要等它真正退出；旧线程没退出就复位
                   stopRequested，会让两个 worker 同时 Emit，输出串行错乱、统计互相覆盖。 */
                stopRequested = true;
                Thread old = worker;
                if (old != null && old.IsAlive && !old.Join(4000))
                    return json.Serialize(new Dictionary<string, object> { { "ok", false }, { "error", "上一次探测仍在停止，请稍候再试。" } });
                worker = null;
                stopRequested = false;
                currentMode = mode;
                lock (recordsLock) records.Clear();
                worker = new Thread(delegate()
                {
                    if (mode == "tcp") RunTcp(cfg);
                    else if (mode == "http" || mode == "https") RunHttp(cfg);
                    else if (mode == "mtr") RunMtr(cfg);
                    else if (mode == "subnet") RunSubnet(cfg);
                    else if (mode == "batch") RunBatch(cfg);
                    else if (mode == "multi") RunMulti(cfg);
                    else RunPing(cfg);
                });
                worker.IsBackground = true;
                worker.Start();
            }
            return "{\"ok\":true}";
        }

        public string GetInterfaces()
        {
            var list = new List<Dictionary<string, object>>();
            try
            {
                foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (ni.OperationalStatus != OperationalStatus.Up) continue;
                    if (ni.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    foreach (var ua in ni.GetIPProperties().UnicastAddresses)
                    {
                        if (ua.Address.AddressFamily != AddressFamily.InterNetwork) continue;
                        list.Add(new Dictionary<string, object>
                        {
                            { "name", ni.Name }, { "description", ni.Description },
                            { "ip", ua.Address.ToString() }, { "index", ni.GetIPProperties().GetIPv4Properties() != null ? ni.GetIPProperties().GetIPv4Properties().Index : 0 }
                        });
                    }
                }
            }
            catch { }
            return json.Serialize(list);
        }

        /* JavaScriptSerializer 反序列化到 object 时，数组实际是 ArrayList 而不是 object[]，
           原来只判断 object[] 导致 targets 永远为空（前端传了目标也报"请至少填一个目标主机"）。
           统一在这里解析，多目标校验与执行共用同一份逻辑。 */
        private static List<string> TargetList(Dictionary<string, object> cfg)
        {
            var list = new List<string>();
            object raw;
            if (cfg.TryGetValue("targets", out raw) && raw != null && !(raw is string))
            {
                var seq = raw as System.Collections.IEnumerable;
                if (seq != null)
                    foreach (var o in seq)
                    {
                        string s = Convert.ToString(o);
                        if (!string.IsNullOrWhiteSpace(s)) list.Add(s.Trim());
                    }
            }
            if (list.Count == 0)
            {
                string hs = GetStr(cfg, "hosts", "");
                foreach (var s in hs.Split(new char[] { ',', ';', ' ', '\n', '\r' }, StringSplitOptions.RemoveEmptyEntries))
                    list.Add(s.Trim());
            }
            return list;
        }

        private static string ValidateProbe(Dictionary<string, object> c, string mode)
        {
            if (mode == "batch") return null;
            /* 多目标模式没有单一 host，必须先于 host 必填检查处理，否则总是被判"请输入目标主机"。 */
            if (mode == "multi")
            {
                int n = TargetList(c).Count;
                if (n < 1) return "请至少填一个目标主机。";
                if (n > 64) return "多目标模式一次最多 64 个目标。";
                int iv = GetInt(c, "interval", 1000);
                if (iv < 200 || iv > 60000) return "轮询间隔需在 200 ~ 60000ms 之间。";
                int to = GetInt(c, "timeout", 1000);
                if (to < 300 || to > 5000) return "每次超时需在 300 ~ 5000ms 之间。";
                return null;
            }
            if (mode == "subnet")
            {
                string b = GetStr(c, "base", "").Trim();
                if (b.Split('.').Length != 3) return "网段格式示例：192.168.1（将探测 192.168.1.1 ~ 254）。";
                return null;
            }
            if (string.IsNullOrWhiteSpace(GetStr(c, "host", ""))) return "请输入目标主机 IP 地址或主机名。";
            int interval = GetInt(c, "interval", 1000);
            if (interval < 50 || interval > 60000) return "探测间隔需在 50 ~ 60000 毫秒之间。";
            if (mode == "tcp")
            {
                int pf = GetInt(c, "portFrom", GetInt(c, "port", 80));
                int pt = GetInt(c, "portTo", pf);
                if (pf < 1 || pf > 65535 || pt < 1 || pt > 65535) return "端口需在 1 ~ 65535 之间。";
                if (pt < pf) return "结束端口不能小于起始端口。";
                if (pt - pf + 1 > 1024) return "一次最多扫描 1024 个端口，请缩小范围。";
            }
            if (mode == "http" || mode == "https")
            {
                int port = GetInt(c, "port", mode == "https" ? 443 : 80);
                if (port < 1 || port > 65535) return "端口需在 1 ~ 65535 之间。";
            }
            if (mode == "mtr" && (GetInt(c, "maxHops", 30) < 1 || GetInt(c, "maxHops", 30) > 64)) return "最大跳数需在 1 ~ 64 之间。";
            if (mode == "mtr" && (GetInt(c, "probesPerHop", 1) < 1 || GetInt(c, "probesPerHop", 1) > 5)) return "每跳探测次数需在 1 ~ 5 之间。";
            return null;
        }

        /* kind 用固定枚举描述失败原因（resolve/timeout/refused/unreachable/denied/other），
           调用方不再靠 error 里的中文子串猜“是不是超时”。 */
        private static Socket ConnectSocket(string host, int port, int timeout, string sourceIp, out string ip, out int ms, out string error, out string kind)
        {
            ip = ""; ms = 0; error = ""; kind = "other";
            IPAddress addr = null;
            try
            {
                var resolved = Dns.GetHostAddresses(host);
                /* 先 IPv4 再 IPv6：有 A 记录就按 v4 走（兼容老网络），只有 AAAA 时才用 v6。 */
                foreach (var a in resolved)
                    if (a.AddressFamily == AddressFamily.InterNetwork) { addr = a; break; }
                if (addr == null)
                    foreach (var a in resolved)
                        if (a.AddressFamily == AddressFamily.InterNetworkV6) { addr = a; break; }
                if (addr == null) { kind = "resolve"; error = "域名解析失败（无可用地址）"; return null; }
                ip = addr.ToString();
            }
            catch (Exception ex) { kind = "resolve"; error = "域名解析失败: " + ex.Message; return null; }

            Socket sock = new Socket(addr.AddressFamily, SocketType.Stream, ProtocolType.Tcp);
            try
            {
                IPAddress src;
                /* 源地址绑定只在同族时生效；目标为 IPv6 而绑定了 IPv4 会直接抛异常。 */
                if (!string.IsNullOrWhiteSpace(sourceIp) && IPAddress.TryParse(sourceIp, out src) && src.AddressFamily == addr.AddressFamily)
                    sock.Bind(new IPEndPoint(src, 0));
                var sw = Stopwatch.StartNew();
                var task = sock.ConnectAsync(new IPEndPoint(addr, port));
                bool done = false;
                try { done = task.Wait(timeout); } catch { done = false; }
                ms = (int)Math.Min(int.MaxValue, sw.ElapsedMilliseconds);
                if (!done || !sock.Connected)
                {
                    SocketException se = null;
                    if (task.Exception != null) se = task.Exception.GetBaseException() as SocketException;
                    kind = KindOf(se, done);
                    error = TextOf(se, done, timeout);
                    try { sock.Close(); } catch { }
                    return null;
                }
                return sock;
            }
            catch (Exception ex)
            {
                var se = ex as SocketException;
                kind = KindOf(se, true);
                error = se != null ? TextOf(se, true, timeout) : ex.Message;
                try { sock.Close(); } catch { }
                return null;
            }
        }

        private static string KindOf(SocketException se, bool done)
        {
            if (se == null) return done ? "other" : "timeout";
            switch (se.SocketErrorCode)
            {
                case SocketError.ConnectionRefused: return "refused";
                case SocketError.ConnectionReset: return "refused";
                case SocketError.TimedOut: return "timeout";
                case SocketError.WouldBlock: return "timeout";
                case SocketError.HostUnreachable: return "unreachable";
                case SocketError.NetworkUnreachable: return "unreachable";
                case SocketError.NetworkDown: return "unreachable";
                case SocketError.HostNotFound: return "resolve";
                case SocketError.NoData: return "resolve";
                case SocketError.AccessDenied: return "denied";
                default: return "other";
            }
        }

        private static string TextOf(SocketException se, bool done, int timeout)
        {
            if (se == null) return done ? "连接未建立" : "连接超时（" + timeout + "ms）";
            switch (se.SocketErrorCode)
            {
                case SocketError.ConnectionRefused: return "连接被拒绝（端口未监听或已被防火墙拒绝）";
                case SocketError.ConnectionReset: return "连接被重置（对端拒绝）";
                case SocketError.TimedOut: return "连接超时（" + timeout + "ms）";
                case SocketError.WouldBlock: return "连接超时（" + timeout + "ms）";
                case SocketError.HostUnreachable: return "目标主机不可达";
                case SocketError.NetworkUnreachable: return "目标网络不可达";
                case SocketError.NetworkDown: return "目标网络已断开（无路由）";
                case SocketError.HostNotFound: return "域名解析失败（主机不存在）";
                case SocketError.NoData: return "域名解析失败（无返回数据）";
                case SocketError.AccessDenied: return "拒绝访问（本机防火墙或安全策略拦截）";
                default: return "连接失败：" + se.SocketErrorCode;
            }
        }

        /* 统一写入一条结果记录：CSV 不再只有 ICMP 模式有内容。 */
        private void AddRecord(string mode, int seq, string host, string address, int? rtt, int ttl, int bytes, int? size, uint status, string category, string message)
        {
            lock (recordsLock)
            {
                records.Add(new Dictionary<string, object>
                {
                    { "time", DateTime.Now }, { "seq", seq }, { "host", host == null ? "" : host }, { "address", address == null ? "" : address },
                    { "rtt", rtt }, { "ttl", ttl }, { "bytes", bytes }, { "size", size },
                    { "status", status }, { "category", category == null ? "" : category }, { "message", message == null ? "" : message }, { "mode", mode }
                });
                /* 批量淘汰，避免高频探测时每条记录都触发一次 O(n) 数组搬移 */
                if (records.Count > RecordCap + 512) records.RemoveRange(0, records.Count - RecordCap);
            }
        }

        internal void CliRecordStats(out int sent, out int ok)
        {
            lock (recordsLock)
            {
                sent = records.Count;
                ok = 0;
                foreach (var r in records)
                    if (GetStr(r, "category", "") == "ok") ok++;
            }
        }

        internal string CliCsvRows()
        {
            var sb = new StringBuilder();
            lock (recordsLock)
            {
                foreach (var r in records)
                {
                    DateTime ts = r.ContainsKey("time") && r["time"] is DateTime ? (DateTime)r["time"] : DateTime.Now;
                    sb.AppendLine(string.Join(",", new string[] {
                        ts.ToString("yyyy-MM-dd HH:mm:ss.fff"),
                        Convert.ToString(r.ContainsKey("seq") ? r["seq"] : ""),
                        Convert.ToString(r.ContainsKey("host") ? r["host"] : ""),
                        Convert.ToString(r.ContainsKey("address") ? r["address"] : ""),
                        r.ContainsKey("rtt") && r["rtt"] != null ? Convert.ToString(r["rtt"]) : "",
                        Convert.ToString(r.ContainsKey("status") ? r["status"] : ""),
                        Convert.ToString(r.ContainsKey("category") ? r["category"] : ""),
                        (Convert.ToString(r.ContainsKey("message") ? r["message"] : "")).Replace(",", "，").Replace("\r", " ").Replace("\n", " ")
                    }));
                }
            }
            return sb.ToString();
        }

        private void EmitProbeStats(int sent, int received, int timeouts, int errors, int min, int max, double sum, DateTime startedAt, string stopText)
        {
            double avg = received > 0 ? sum / received : 0;
            Emit("stats", new Dictionary<string, object>
            {
                { "stats", new Dictionary<string, object>
                    {
                        { "sent", sent }, { "received", received }, { "timeouts", timeouts }, { "errors", errors },
                        { "loss", sent > 0 ? (sent - received) * 100.0 / sent : 0.0 },
                        { "min", received > 0 ? (object)min : null }, { "max", received > 0 ? (object)max : null },
                        { "avg", received > 0 ? (object)avg : null },
                        { "start", Ts(startedAt) }, { "elapsed", Elapsed((long)(DateTime.Now - startedAt).TotalMilliseconds) }, { "stop", stopText }
                    }
                }
            });
        }

        private void RunTcp(Dictionary<string, object> cfg)
        {
            string host = GetStr(cfg, "host", "").Trim();
            /* 端口范围：portFrom ~ portTo（兼容老的单 port 入参）。每轮依次探测范围内每个端口。 */
            int portFrom = Math.Max(1, Math.Min(65535, GetInt(cfg, "portFrom", GetInt(cfg, "port", 80))));
            int portTo = Math.Max(portFrom, Math.Min(65535, GetInt(cfg, "portTo", portFrom)));
            int interval = GetInt(cfg, "interval", 1000);
            int timeout = Math.Max(700, Math.Min(5000, GetInt(cfg, "timeout", 1000)));
            if (timeout < 100) timeout = 100;
            bool forever = GetBool(cfg, "forever", false);
            int maxCount = forever ? int.MaxValue : Math.Max(1, GetInt(cfg, "count", 4));
            string sourceIp = GetStr(cfg, "sourceIp", "");
            /* 并发数：>1 时一轮内多线程同时握手（扫 1024 个端口从几分钟降到几秒）。1 = 老的单线程顺序探测。 */
            int conc = Math.Max(1, Math.Min(256, GetInt(cfg, "concurrency", 1)));
            int sent = 0, received = 0, timeouts = 0, errors = 0, min = int.MaxValue, max = 0;
            double sum = 0;
            var startedAt = DateTime.Now;
            object statLock = new object();
            Emit("status", new Dictionary<string, object> { { "status", "running" }, { "logPath", "" } });
            EmitProbeStats(0, 0, 0, 0, 0, 0, 0, startedAt, "--");
            try
            {
                int seq = 0;
                int rounds = 0;
                /* 单端口探测：成功/失败都发 line + 记录，并发模式下被多线程同时调用，计数用锁保护 */
                Action<int> probePort = delegate(int port)
                {
                    var sw = Stopwatch.StartNew();
                    string ip, error, kind; int ms;
                    var sock = ConnectSocket(host, port, timeout, sourceIp, out ip, out ms, out error, out kind);
                    bool ok = sock != null;
                    int seqNo = Interlocked.Increment(ref seq);
                    int minSnap, maxSnap, sentSnap, recvSnap, toSnap, errSnap;
                    double sumSnap;
                    string level, line;
                    lock (statLock)
                    {
                        sent++;
                        if (ok)
                        {
                            received++;
                            if (ms < min) min = ms;
                            if (ms > max) max = ms;
                            sum += ms;
                        }
                        else if (kind == "timeout") timeouts++; else errors++;
                        minSnap = min; maxSnap = max; sentSnap = sent; recvSnap = received; toSnap = timeouts; errSnap = errors; sumSnap = sum;
                    }
                    if (ok)
                    {
                        try { sock.Close(); } catch { }
                        level = "reply";
                        line = string.Format("#{0} TCP 连接成功 {1}:{2} ({3}) 握手耗时 {4}ms{5}", seqNo, host, port, ip, ms, string.IsNullOrEmpty(sourceIp) ? "" : "  源IP " + sourceIp);
                    }
                    else
                    {
                        bool to = kind == "timeout";
                        level = to ? "timeout" : "error";
                        line = string.Format("#{0} TCP 连接失败 {1}:{2} — {3} ({4}ms)", seqNo, host, port, error, Math.Min(timeout, (int)sw.ElapsedMilliseconds));
                    }
                    /* 带 port：前端据此把「连通的端口」画成服务方块图 */
                    Emit("line", new Dictionary<string, object> { { "line", line }, { "level", level }, { "category", ok ? "ok" : kind }, { "seq", seqNo }, { "port", port }, { "rtt", ok ? (object)ms : null }, { "size", null }, { "tooLate", false } });
                    AddRecord("tcp", seqNo, host, ip, ok ? (int?)ms : null, 0, 0, null, 0u, ok ? "ok" : kind, ok ? "Connected" : error);
                    EmitProbeStats(sentSnap, recvSnap, toSnap, errSnap, minSnap, maxSnap, sumSnap, startedAt, "--");
                };
                while (!stopRequested && rounds < maxCount)
                {
                    rounds++;
                    var roundSw = Stopwatch.StartNew();
                    int total = portTo - portFrom + 1;
                    if (conc <= 1 || total <= 1)
                    {
                        for (int port = portFrom; port <= portTo && !stopRequested; port++) probePort(port);
                    }
                    else
                    {
                        /* 并发扫描：N 个后台线程从同一游标取端口，谁先完成谁先取下一个 */
                        int cursor = -1;
                        int workers = Math.Min(conc, total);
                        var threads = new List<Thread>();
                        for (int w = 0; w < workers; w++)
                        {
                            var t = new Thread(delegate()
                            {
                                while (!stopRequested)
                                {
                                    int i = Interlocked.Increment(ref cursor);
                                    if (i >= total) break;
                                    probePort(portFrom + i);
                                }
                            });
                            t.IsBackground = true;
                            t.Start();
                            threads.Add(t);
                        }
                        for (int w = 0; w < threads.Count; w++) threads[w].Join();
                    }
                    /* 一轮扫完整个端口范围后再等间隔，避免范围大时间隔被逐端口摊薄 */
                    if (!stopRequested)
                    {
                        int rest = interval - (int)roundSw.ElapsedMilliseconds;
                        for (int w = 0; w < rest && !stopRequested; w += 25) Thread.Sleep(Math.Min(25, rest - w));
                    }
                }
            }
            finally
            {
                string stopText = Ts(DateTime.Now);
                EmitProbeStats(sent, received, timeouts, errors, min, max, sum, startedAt, stopText);
                double avg = received > 0 ? sum / received : 0;
                Emit("line", new Dictionary<string, object> { { "line", string.Format("=== TCP 探测结束：{0} 次成功 / {1} 次发送，丢包 {2:F2}%，平均握手 {3:F2} ms ===", received, sent, sent > 0 ? (sent - received) * 100.0 / sent : 0, avg) }, { "level", "summary" }, { "seq", null }, { "rtt", null }, { "size", null }, { "tooLate", false } });
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", stopRequested ? "manual" : "completed" }, { "logPath", "" } });
            }
        }

        /* --cli 的 HTTP(S) 模式：复用与 GUI 完全相同的实现，只把输出改到控制台 */
        public void RunMtrHeadless(Dictionary<string, object> cfg)
        {
            currentMode = "mtr";
            RunMtr(cfg);
        }

        public void RunHttpHeadless(Dictionary<string, object> cfg)
        {
            currentMode = GetStr(cfg, "mode", "https");
            CliEcho = true;
            try { RunHttp(cfg); }
            finally { CliEcho = false; }
        }

        /* 显式声明 TLS 协议集合：只写 AuthenticateAsClientAsync(host) 时，协商结果取决于运行时默认值，
           同一目标在两台机器上可能一成一败。这里声明 TLS1.0~1.3；系统不支持 TLS1.3 时不带它，
           免得老系统直接抛 NotSupported。 */
        private static System.Security.Authentication.SslProtocols TlsProtocols()
        {
            var p = System.Security.Authentication.SslProtocols.Tls
                  | System.Security.Authentication.SslProtocols.Tls11
                  | System.Security.Authentication.SslProtocols.Tls12;
            try
            {
                var v = Environment.OSVersion.Version;
                if (v.Major >= 10 && v.Build >= 17763) p |= (System.Security.Authentication.SslProtocols)12288; /* Tls13 */
            }
            catch { }
            return p;
        }

        private static string ProtoName(System.Security.Authentication.SslProtocols p)
        {
            switch ((int)p)
            {
                case 3072: return "TLS1.2";
                case 768: return "TLS1.1";
                case 192: return "TLS1.0";
                case 12288: return "TLS1.3";
                case 48: return "SSL3.0";
                default: return p.ToString();
            }
        }

        /* 证书颁发者取 CN，没有 CN 就用 O/OU，避免整条 DN 把结果行撑爆 */
        private static string CertIssuerName(string dn)
        {
            if (string.IsNullOrEmpty(dn)) return "未知颁发者";
            string best = "";
            foreach (var raw in dn.Split(','))
            {
                var seg = raw.Trim();
                if (seg.StartsWith("CN=", StringComparison.OrdinalIgnoreCase)) return seg.Substring(3).Trim('"', ' ');
                if (best == "" && (seg.StartsWith("O=", StringComparison.OrdinalIgnoreCase) || seg.StartsWith("OU=", StringComparison.OrdinalIgnoreCase)))
                    best = seg.Substring(2).Trim('"', ' ');
            }
            return best == "" ? dn : best;
        }

        private static string PolicyText(SslPolicyErrors errs)
        {
            if (errs == SslPolicyErrors.None) return "";
            var list = new List<string>();
            if ((errs & SslPolicyErrors.RemoteCertificateNotAvailable) != 0) list.Add("未提供证书");
            if ((errs & SslPolicyErrors.RemoteCertificateNameMismatch) != 0) list.Add("域名不匹配");
            if ((errs & SslPolicyErrors.RemoteCertificateChainErrors) != 0) list.Add("证书链不可信或已过期");
            return string.Join("、", list.ToArray());
        }

        private void RunHttp(Dictionary<string, object> cfg)
        {
            string scheme = GetStr(cfg, "mode", "http") == "https" ? "https" : "http";
            bool https = scheme == "https";
            string host = GetStr(cfg, "host", "").Trim();
            int port = GetInt(cfg, "port", https ? 443 : 80);
            string path = GetStr(cfg, "path", "/");
            if (string.IsNullOrEmpty(path)) path = "/";
            if (!path.StartsWith("/")) path = "/" + path;
            int interval = GetInt(cfg, "interval", 1000);
            /* 超时与间隔解耦：默认 3000ms，夹在 700~15000ms。间隔设 50ms 也不会再判 50ms 超时。 */
            int timeout = Math.Max(700, Math.Min(15000, GetInt(cfg, "timeout", 3000)));
            bool forever = GetBool(cfg, "forever", false);
            int maxCount = forever ? int.MaxValue : Math.Max(1, GetInt(cfg, "count", 4));
            string sourceIp = GetStr(cfg, "sourceIp", "");
            int sent = 0, received = 0, timeouts = 0, errors = 0, min = int.MaxValue, max = 0, lastCode = 0;
            double sum = 0;
            var startedAt = DateTime.Now;
            Emit("status", new Dictionary<string, object> { { "status", "running" }, { "logPath", "" } });
            EmitProbeStats(0, 0, 0, 0, 0, 0, 0, startedAt, "--");
            try
            {
                int seq = 0;
                while (!stopRequested && seq < maxCount)
                {
                    seq++;
                    string ip, error, kind; int tcpMs;
                    Socket sock = ConnectSocket(host, port, timeout, sourceIp, out ip, out tcpMs, out error, out kind);
            int tlsMs = 0, ttfbMs = 0, totalMs = tcpMs, code = 0;
            string statusText = "";
            /* 证书与会话信息：不管是否放行证书错误，都把协商协议、颁发者、到期天数带到结果行，
               巡检时能直接看出“证书 3 天后过期”这类隐患。 */
            string tlsProto = "", certText = "", certPolicy = "", tlsErr = "";
            /* Phase 3 · 结构化证书字段：前端优先读 certDays / certIssuer，行文本里的
               certText 只作展示与旧宿主兼容（前端正则解析是 fallback）。 */
            int? certDaysLeft = null;
            string certIssuer = "";
                    if (sock == null)
                    {
                        bool connTimeout = kind == "timeout";
                        if (connTimeout) timeouts++; else errors++;
                        Emit("line", new Dictionary<string, object> { { "line", string.Format("#{0} {1} 连接失败 {2}:{3} — {4}", seq, scheme.ToUpperInvariant(), host, port, error) }, { "level", connTimeout ? "timeout" : "error" }, { "category", kind }, { "seq", seq }, { "rtt", null }, { "size", null }, { "tooLate", false } });
                        AddRecord(scheme, seq, host, ip, null, 0, 0, null, 0u, kind, error);
                    }
                    else
                    {
                        Stream stream = null;
                        try
                        {
                            sock.ReceiveTimeout = timeout;
                            sock.SendTimeout = timeout;
                            stream = new NetworkStream(sock, true);
                            if (https)
                            {
                                /* 默认严格校验证书：自签、过期、域名不匹配、链不完整都判失败；
                                   只有用户显式勾选「忽略证书错误」才放行。原来是无条件 return true，
                                   巡检时会给出「HTTPS 正常」的错误结论。 */
                                bool ignoreCert = GetBool(cfg, "tlsInsecure", false);
                                var ssl = new SslStream(stream, false, delegate(object sender, System.Security.Cryptography.X509Certificates.X509Certificate cert, System.Security.Cryptography.X509Certificates.X509Chain chain, SslPolicyErrors errs)
                                {
                                    certPolicy = PolicyText(errs);
                                    try
                                    {
                                        var c2 = cert as System.Security.Cryptography.X509Certificates.X509Certificate2;
                                        if (c2 != null)
                                        {
                                            int left = (int)Math.Floor((c2.NotAfter.ToUniversalTime() - DateTime.UtcNow).TotalDays);
                                            certDaysLeft = left;
                                            certIssuer = CertIssuerName(c2.Issuer);
                                            certText = left < 0
                                                ? string.Format("{0} · 已过期 {1} 天", CertIssuerName(c2.Issuer), -left)
                                                : string.Format("{0} · 剩余 {1} 天", CertIssuerName(c2.Issuer), left);
                                        }
                                    }
                                    catch { }
                                    return ignoreCert || errs == SslPolicyErrors.None;
                                });
                                var swTls = Stopwatch.StartNew();
                                /* 显式声明协议集合，避免不同机器的运行时默认协商出不同结果 */
                                var auth = ssl.AuthenticateAsClientAsync(host, null, TlsProtocols(), false);
                                bool tlsOk = false;
                                try { tlsOk = auth.Wait(timeout); }
                                catch (Exception ex) { tlsOk = false; if (ex.InnerException != null && tlsErr == "") tlsErr = ex.InnerException.Message; else if (tlsErr == "") tlsErr = ex.Message; }
                                tlsMs = (int)swTls.ElapsedMilliseconds;
                                if (!tlsOk || !ssl.IsAuthenticated)
                                {
                                    if (!string.IsNullOrEmpty(certPolicy))
                                        throw new Exception(string.Format("证书校验失败：{0}{1}", certPolicy, string.IsNullOrEmpty(certText) ? "" : "（" + certText + "）"));
                                    throw new Exception("TLS 握手失败" + (string.IsNullOrEmpty(tlsErr) ? "" : "：" + tlsErr));
                                }
                                tlsProto = ProtoName(ssl.SslProtocol);
                                stream = ssl;
                            }
                            string hostHeader = port == (https ? 443 : 80) ? host : host + ":" + port;
                            string req = "GET " + path + " HTTP/1.1\r\nHost: " + hostHeader + "\r\nUser-Agent: AtkkPing-HeroUI/1.5.3\r\nAccept: */*\r\nConnection: close\r\n\r\n";
                            byte[] reqBytes = Encoding.ASCII.GetBytes(req);
                            var swReq = Stopwatch.StartNew();
                            stream.Write(reqBytes, 0, reqBytes.Length);
                            stream.Flush();
                            /* 4KB 一块读，只在新增字节里找 \r\n\r\n。原来是 1 字节一次 Read，且每读 1 字节 ToArray() 一次，
                               头部长时是 O(n^2)；慢速或不回包头的服务器上会把整轮探测拖成超时。 */
                            byte[] chunk = new byte[4096];
                            var headBytes = new List<byte>(8192);
                            bool first = true;
                            int scanned = 0;
                            while (headBytes.Count < 32768)
                            {
                                int n = stream.Read(chunk, 0, chunk.Length);
                                if (n <= 0) break;
                                if (first) { ttfbMs = (int)swReq.ElapsedMilliseconds; first = false; }
                                for (int bi = 0; bi < n; bi++) headBytes.Add(chunk[bi]);
                                int totalRead = headBytes.Count;
                                bool headEnd = false;
                                for (int bi = Math.Max(0, scanned - 3); bi + 3 < totalRead; bi++)
                                {
                                    if (headBytes[bi] == 13 && headBytes[bi + 1] == 10 && headBytes[bi + 2] == 13 && headBytes[bi + 3] == 10) { headEnd = true; break; }
                                }
                                scanned = totalRead;
                                if (headEnd) break;
                            }
                            totalMs = (int)swReq.ElapsedMilliseconds + tcpMs + tlsMs;
                            string head = Encoding.ASCII.GetString(headBytes.ToArray());
                            string firstLine = head.Split('\n')[0].Trim();
                            statusText = firstLine;
                            var parts = firstLine.Split(' ');
                            if (parts.Length >= 2) int.TryParse(parts[1], out code);
                            if (code == 0) throw new Exception("未收到有效 HTTP 响应");
                            received++;
                            lastCode = code;
                            if (totalMs < min) min = totalMs;
                            if (totalMs > max) max = totalMs;
                            sum += totalMs;
                            string certSuffix = "";
                            if (https && certText != "")
                                certSuffix = (certPolicy == "" ? " | 证书 " : " | 已忽略证书错误（" + certPolicy + "）· 证书 ") + certText;
                            string line = string.Format("#{0} {1} {2}://{3}{4}{5} → {6} | TCP {7}ms{8} | TTFB {9}ms | 总计 {10}ms{11}{12}",
                                seq, scheme.ToUpperInvariant(), scheme, host, (port == (https ? 443 : 80) ? "" : ":" + port), path, statusText, tcpMs,
                                https ? string.Format(" | {0} {1}ms", string.IsNullOrEmpty(tlsProto) ? "TLS" : tlsProto, tlsMs) : "", ttfbMs, totalMs,
                                string.IsNullOrEmpty(sourceIp) ? "" : " | 源IP " + sourceIp, certSuffix);
                            Emit("line", new Dictionary<string, object> { { "line", line }, { "level", "reply" }, { "category", "ok" }, { "seq", seq }, { "rtt", totalMs }, { "size", null }, { "tooLate", false }, { "certDays", certDaysLeft.HasValue ? (object)certDaysLeft.Value : null }, { "certIssuer", certIssuer } });
                            AddRecord(scheme, seq, host, ip, totalMs, 0, headBytes.Count, null, (uint)code, "ok", statusText);
                        }
                        catch (Exception ex)
                        {
                            errors++;
                            Emit("line", new Dictionary<string, object> { { "line", string.Format("#{0} {1} 探测失败 {2}:{3}{4} — {5}", seq, scheme.ToUpperInvariant(), host, port, path, ex.Message) }, { "level", "error" }, { "category", "other" }, { "seq", seq }, { "rtt", null }, { "size", null }, { "tooLate", false } });
                            AddRecord(scheme, seq, host, ip, null, 0, 0, null, 0u, "other", ex.Message);
                        }
                        finally
                        {
                            try { if (stream != null) stream.Dispose(); } catch { }
                            try { sock.Close(); } catch { }
                        }
                    }
                    sent++;
                    EmitProbeStats(sent, received, timeouts, errors, min, max, sum, startedAt, "--");
                    if (!stopRequested)
                        for (int w = 0; w < interval && !stopRequested; w += 25) Thread.Sleep(Math.Min(25, interval - w));
                }
            }
            finally
            {
                string stopText = Ts(DateTime.Now);
                EmitProbeStats(sent, received, timeouts, errors, min, max, sum, startedAt, stopText);
                double avg = received > 0 ? sum / received : 0;
                Emit("line", new Dictionary<string, object> { { "line", string.Format("=== {0} 探测结束：{1} 次成功 / {2} 次发送，失败 {3} 次，平均总耗时 {4:F2} ms，最后状态码 {5} ===", scheme.ToUpperInvariant(), received, sent, sent - received, avg, lastCode) }, { "level", "summary" }, { "seq", null }, { "rtt", null }, { "size", null }, { "tooLate", false } });
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", stopRequested ? "manual" : "completed" }, { "logPath", "" } });
            }
        }

        /* 原生 ICMP 逐跳路由追踪：TTL 从 1 递增，收到「TTL 过期」即当前跳，
           收到 Echo 应答即到达目标。原实现是起 tracert.exe 再按 GBK 解析中文输出，
           语言/代码页一变就整块空白，也拿不到每跳的平均、最好/最差与累计丢包。 */
        private void RunMtr(Dictionary<string, object> cfg)
        {
            string host = GetStr(cfg, "host", "").Trim();
            int maxHops = Math.Max(1, Math.Min(64, GetInt(cfg, "maxHops", 30)));
            int timeout = Math.Max(200, Math.Min(5000, GetInt(cfg, "timeout", 1000)));
            int interval = Math.Max(200, GetInt(cfg, "interval", 1000));
            int probes = Math.Max(1, Math.Min(5, GetInt(cfg, "probesPerHop", 1)));
            /* 轮次：默认 3 轮；0 或负数 = 一直跑 */
            int wantCycles = GetInt(cfg, "count", 3);
            int maxCycles = wantCycles <= 0 ? int.MaxValue : Math.Max(1, wantCycles);
            bool resolveNames = GetBool(cfg, "resolveNames", true);
            /* proto=icmp 走系统 ICMP；tcp/udp 走「普通套接字带 TTL + 原始套接字收 ICMP 差错」，
               ICMP 被云厂商/企业出口禁用时仍能定位每一跳。 */
            string proto = GetStr(cfg, "proto", "icmp").Trim().ToLowerInvariant();
            if (proto != "tcp" && proto != "udp") proto = "icmp";
            int port = GetInt(cfg, "port", proto == "tcp" ? 443 : 33434);
            if (port < 1 || port > 65535) port = proto == "tcp" ? 443 : 33434;
            var alertCfg = ResolveAlertConfig(GetObj(cfg, "alert"));

            Emit("status", new Dictionary<string, object> { { "status", "running" }, { "logPath", "" } });
            IPAddress target;
            if (!TryResolve(host, out target))
            {
                Emit("mtrError", new Dictionary<string, object> { { "message", "无法解析目标主机：" + host } });
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", "error" }, { "logPath", "" } });
                return;
            }
            string targetIp = target.ToString();
            Emit("mtrTarget", new Dictionary<string, object> { { "host", host }, { "ip", targetIp }, { "proto", proto }, { "port", port } });
            RawTraceListener raw = null;
            if (proto != "icmp")
            {
                raw = RawTraceListener.Open(target, proto == "tcp" ? 6 : 17);
                if (raw == null)
                {
                    Emit("mtrError", new Dictionary<string, object> { { "message", "TCP/UDP 路由追踪需要以管理员身份运行（原始套接字被系统拒绝）。可改用 ICMP 模式，或以管理员身份重新启动。" } });
                    Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", "error" }, { "logPath", "" } });
                    return;
                }
            }

            /* 跨轮次累计：丢包率 / 平均 / 最好 / 最差都按累计值算，读法与 WinMTR 一致。 */
            var hSent = new int[maxHops + 2];
            var hRecv = new int[maxHops + 2];
            var hSum = new long[maxHops + 2];
            var hBest = new int[maxHops + 2];
            var hWorst = new int[maxHops + 2];
            var hLast = new int[maxHops + 2];
            var hAddr = new string[maxHops + 2];
            var hSumSq = new double[maxHops + 2];
            var hName = new string[maxHops + 2];
            for (int i = 0; i < hBest.Length; i++) { hBest[i] = -1; hWorst[i] = -1; hLast[i] = -1; hAddr[i] = ""; hName[i] = ""; }
            int prevReached = 0;
            var prevRoute = new List<string>();

            try
            {
                int cycle = 0;
                while (!stopRequested && cycle < maxCycles)
                {
                    cycle++;
                    long roundStart = Stopwatch.GetTimestamp();
                    Emit("mtrCycle", new Dictionary<string, object> { { "cycle", cycle }, { "target", targetIp } });

                    int reachedHop = 0;
                    var rows = new List<Dictionary<string, object>>();
                    var rowLock = new object();
                    /* 上一轮已到目标就只探到那一跳，避免继续对目标之后的空跳发包（WinMTR 也是这个行为）。 */
                    int probeLimit = prevReached > 0 ? Math.Min(maxHops, prevReached) : maxHops;
                    System.Threading.Tasks.Parallel.For(1, probeLimit + 1,
                        new System.Threading.Tasks.ParallelOptions { MaxDegreeOfParallelism = Math.Min(8, probeLimit) },
                        delegate(int ttl)
                        {
                            if (stopRequested) return;
                            /* 逐跳错开起始时间，避免整轮同时打出几十个 ICMP 被路由器限速丢包（否则丢包率虚高）。 */
                            int stagger = Math.Min(400, (ttl - 1) * 20);
                            if (stagger > 0) System.Threading.Thread.Sleep(stagger);
                            var agg = raw == null
                                ? ProbeHopIcmp(targetIp, ttl, probes, timeout)
                                : ProbeHopRaw(raw, target, targetIp, ttl, proto, port, probes, timeout);
                            int sentN = agg.Sent, okN = agg.Recv;
                            int sumRtt = agg.Sum, lastRtt = agg.Last, bestRtt = agg.Best, worstRtt = agg.Worst;
                            double sumSq = agg.SumSq;
                            string addr = agg.Addr;
                            bool reached = agg.Reached;
                            uint lastStatus = agg.Status;
                            string category = agg.Category;
                            string hopName = "";
                            if (resolveNames && !string.IsNullOrEmpty(addr) && hName[ttl].Length == 0)
                                hopName = PtrOf(addr);
                            lock (rowLock)
                            {
                                if (sentN == 0) return;
                                hSent[ttl] += sentN;
                                hRecv[ttl] += okN;
                                hSum[ttl] += sumRtt;
                                hSumSq[ttl] += sumSq;
                                if (hopName.Length > 0) hName[ttl] = hopName;
                                if (bestRtt >= 0 && (hBest[ttl] < 0 || bestRtt < hBest[ttl])) hBest[ttl] = bestRtt;
                                if (worstRtt >= 0 && worstRtt > hWorst[ttl]) hWorst[ttl] = worstRtt;
                                if (lastRtt >= 0) hLast[ttl] = lastRtt;
                                if (!string.IsNullOrEmpty(addr)) hAddr[ttl] = addr;
                                if (reached && (reachedHop == 0 || ttl < reachedHop)) reachedHop = ttl;
                                AddRecord("mtr", ttl, targetIp, addr, lastRtt >= 0 ? (int?)lastRtt : null, 0, 32, null, lastStatus, category, reached ? "Reached" : category);
                                rows.Add(new Dictionary<string, object> { { "hop", ttl }, { "last", lastRtt }, { "reached", reached } });
                            }
                        });

                    rows.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b) { return ((int)a["hop"]).CompareTo((int)b["hop"]); });
                    int upto = reachedHop > 0 ? reachedHop : maxHops;

                    /* 路由变化检测：本轮跳地址序列与上一轮不同即提示（常见于双出口/负载均衡抖动）。 */
                    var route = new List<string>();
                    for (int i = 1; i <= upto; i++) route.Add(hAddr[i]);
                    /* 只比较两轮都拿到地址的跳：偶发超时的空跳不算路由变化，否则每轮都会误报。 */
                    int cmp = 0, diff = 0;
                    for (int i = 0; i < Math.Min(prevRoute.Count, route.Count); i++)
                    {
                        if (prevRoute[i].Length == 0 || route[i].Length == 0) continue;
                        cmp++;
                        if (!string.Equals(prevRoute[i], route[i], StringComparison.Ordinal)) diff++;
                    }
                    bool routeChanged = cmp >= 2 && diff > 0;

                    foreach (var row in rows)
                    {
                        if (stopRequested) break;
                        int ttl = (int)row["hop"];
                        if (ttl > upto) break;
                        int sentTotal = hSent[ttl], recvTotal = hRecv[ttl];
                        double mean = recvTotal > 0 ? (double)hSum[ttl] / recvTotal : 0;
                        double stdev = 0;
                        if (recvTotal > 1)
                        {
                            double var = hSumSq[ttl] / recvTotal - mean * mean;
                            if (var > 0) stdev = Math.Sqrt(var);
                        }
                        bool hopChanged = routeChanged && (ttl - 1) < prevRoute.Count && prevRoute[ttl - 1].Length > 0
                            && hAddr[ttl].Length > 0 && prevRoute[ttl - 1] != hAddr[ttl];
                        Emit("mtr", new Dictionary<string, object>
                        {
                            { "hop", ttl },
                            { "address", hAddr[ttl] },
                            { "name", hName[ttl] },
                            { "last", hLast[ttl] >= 0 ? (object)hLast[ttl] : null },
                            { "rtt", hLast[ttl] >= 0 ? (object)hLast[ttl] : null },
                            { "avg", recvTotal > 0 ? (object)Math.Round(mean, 1) : null },
                            { "best", hBest[ttl] >= 0 ? (object)hBest[ttl] : null },
                            { "worst", hWorst[ttl] >= 0 ? (object)hWorst[ttl] : null },
                            { "stdev", recvTotal > 1 ? (object)Math.Round(stdev, 1) : null },
                            { "loss", sentTotal > 0 ? Math.Round((sentTotal - recvTotal) * 100.0 / sentTotal, 1) : 0.0 },
                            { "lost", sentTotal - recvTotal },
                            { "sent", sentTotal }, { "recv", recvTotal },
                            { "reached", (bool)row["reached"] },
                            { "changed", hopChanged }
                        });
                    }
                    if (routeChanged)
                        Emit("routeChanged", new Dictionary<string, object> { { "cycle", cycle }, { "hops", upto }, { "previous", prevRoute.ToArray() }, { "current", route.ToArray() } });
                    prevRoute = route;
                    prevReached = reachedHop > 0 ? reachedHop : 0;
                    if (proto != "icmp" && cycle == 1 && reachedHop == 0)
                    {
                        int answered = 0;
                        for (int i = 1; i <= upto; i++) if (hAddr[i].Length > 0) answered++;
                        if (answered == 0)
                            Emit("mtrNotice", new Dictionary<string, object> { { "proto", proto },
                                { "message", "本网络没有返回 TCP/UDP 的超时报文（部分路由器只对 ICMP 回 TTL 过期）。可切回 ICMP 模式对比。" } });
                    }
                    Emit("mtrCycleDone", new Dictionary<string, object> {
                        { "cycle", cycle }, { "hops", upto }, { "reached", reachedHop > 0 }, { "target", targetIp },
                        { "routeChanged", routeChanged }
                    });

                    /* 以「到达目标那一跳」的累计丢包/平均延迟触发告警（中间跳丢包常是 ICMP 限速，不代表业务丢包）。 */
                    int alarmHop = reachedHop > 0 ? reachedHop : upto;
                    if (alarmHop > 0 && hSent[alarmHop] > 0)
                    {
                        double lossPct = (hSent[alarmHop] - hRecv[alarmHop]) * 100.0 / hSent[alarmHop];
                        double avgMs = hRecv[alarmHop] > 0 ? (double)hSum[alarmHop] / hRecv[alarmHop] : 0;
                        MaybeAlert(alertCfg, "mtr", host, lossPct, avgMs, hSent[alarmHop]);
                    }

                    int elapsed = (int)((Stopwatch.GetTimestamp() - roundStart) * 1000L / Stopwatch.Frequency);
                    int rest = interval - elapsed;
                    for (int w = 0; w < rest && !stopRequested; w += 25) Thread.Sleep(Math.Min(25, rest - w));
                }
            }
            finally
            {
                if (raw != null) { try { raw.Dispose(); } catch { } }
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", stopRequested ? "manual" : "completed" }, { "logPath", "" } });
            }
        }

        /* ---------------- 逐跳探测核心：ICMP / TCP / UDP ---------------- */
        private sealed class HopAgg
        {
            public int Sent, Recv, Sum, Last = -1, Best = -1, Worst = -1;
            public double SumSq;
            public string Addr = "";
            public bool Reached;
            public uint Status;
            public string Category = "timeout";
        }

        private HopAgg ProbeHopIcmp(string targetIp, int ttl, int probes, int timeout)
        {
            var a = new HopAgg();
            for (int p = 0; p < probes; p++)
            {
                if (stopRequested) break;
                uint status; uint rtt; int rtl; int rbytes; string address; string error;
                var swProbe = Stopwatch.StartNew();
                var res = Echo(targetIp, timeout, (byte)ttl, false, 32, out status, out rtt, out rtl, out rbytes, out address, out error);
                int probeMs = (int)swProbe.ElapsedMilliseconds;
                bool ok = res != null && GetBool(res, "ok", false);
                bool expired = status == 11013u || status == 11014u;
                a.Sent++;
                a.Status = status;
                if (ok || expired)
                {
                    if (!string.IsNullOrEmpty(address)) a.Addr = address;
                    /* 路由器回的 TTL 过期报文里 PingReply.RoundtripTime 恒为 0，用自己掐的表兜底 */
                    int r = (int)rtt;
                    if (r <= 0) r = probeMs;
                    a.Recv++; a.Sum += r; a.Last = r; a.SumSq += (double)r * r;
                    if (a.Best < 0 || r < a.Best) a.Best = r;
                    if (r > a.Worst) a.Worst = r;
                    a.Category = ok ? "ok" : "ttl";
                    if (ok) { a.Reached = true; break; }
                }
                else a.Category = status == 11010u ? "timeout" : "other";
                if (p < probes - 1) System.Threading.Thread.Sleep(120);
            }
            return a;
        }

        private HopAgg ProbeHopRaw(RawTraceListener raw, IPAddress target, string targetIp, int ttl, string proto, int port, int probes, int timeout)
        {
            var a = new HopAgg();
            for (int p = 0; p < probes; p++)
            {
                if (stopRequested) break;
                var hit = TraceProbe(raw, target, ttl, proto, port, timeout);
                a.Sent++;
                if (hit.Ok)
                {
                    a.Recv++;
                    int r = hit.Rtt < 0 ? 0 : hit.Rtt;
                    a.Sum += r; a.Last = r; a.SumSq += (double)r * r;
                    if (a.Best < 0 || r < a.Best) a.Best = r;
                    if (r > a.Worst) a.Worst = r;
                    if (!string.IsNullOrEmpty(hit.Addr)) a.Addr = hit.Addr;
                    a.Category = hit.Category;
                    a.Status = hit.Reached ? 0u : 11013u;
                    if (hit.Reached) { a.Reached = true; break; }
                }
                else a.Category = "timeout";
                if (p < probes - 1) System.Threading.Thread.Sleep(120);
            }
            return a;
        }

        private sealed class TraceHit
        {
            public bool Ok, Reached;
            public string Addr = "";
            public int Rtt = -1;
            public string Category = "timeout";
        }

        private TraceHit TraceProbe(RawTraceListener raw, IPAddress target, int ttl, string proto, int port, int timeout)
        {
            var hit = new TraceHit();
            bool v6 = target.AddressFamily == AddressFamily.InterNetworkV6;
            bool tcp = proto == "tcp";
            Socket s = null;
            int localPort = 0;
            bool registered = false;
            try
            {
                s = new Socket(v6 ? AddressFamily.InterNetworkV6 : AddressFamily.InterNetwork,
                    tcp ? SocketType.Stream : SocketType.Dgram, tcp ? ProtocolType.Tcp : ProtocolType.Udp);
                s.Bind(new IPEndPoint(v6 ? IPAddress.IPv6Any : IPAddress.Any, 0));
                localPort = ((IPEndPoint)s.LocalEndPoint).Port;
                var slot = raw.Register(localPort);
                registered = true;
                if (v6) s.SetSocketOption(SocketOptionLevel.IPv6, SocketOptionName.HopLimit, ttl);
                else s.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.IpTimeToLive, ttl);
                var ep = new IPEndPoint(target, port);
                var sw = Stopwatch.StartNew();
                int wait = Math.Max(150, timeout);
                bool connected = false;
                SocketError err = SocketError.Success;
                if (tcp)
                {
                    /* 异步连接：不能用同步 Connect，否则一跳超时会把整个线程卡住十几秒 */
                    IAsyncResult ar = s.BeginConnect(ep, null, null);
                    int idx = WaitHandle.WaitAny(new WaitHandle[] { slot.Done.WaitHandle, ar.AsyncWaitHandle }, wait);
                    if (idx == 1)
                    {
                        try { s.EndConnect(ar); connected = true; }
                        catch (SocketException ex) { err = ex.SocketErrorCode; }
                        catch { }
                    }
                }
                else
                {
                    try { s.SendTo(new byte[24], ep); } catch { }
                    slot.Done.Wait(wait);
                }
                int rtt = (int)sw.ElapsedMilliseconds;
                if (connected)
                {
                    hit.Ok = true; hit.Reached = true; hit.Addr = target.ToString(); hit.Rtt = rtt; hit.Category = "ok";
                }
                else if (slot.Done.IsSet)
                {
                    bool fromTarget = string.Equals(slot.Addr, target.ToString(), StringComparison.OrdinalIgnoreCase);
                    hit.Ok = true;
                    hit.Addr = slot.Addr;
                    hit.Rtt = Math.Min(rtt, timeout);
                    if (slot.Kind == "ttl") hit.Category = "ttl";
                    else if (fromTarget) { hit.Reached = true; hit.Category = "ok"; }
                    else hit.Category = "unreach";
                }
                else if (tcp && err == SocketError.ConnectionRefused)
                {
                    /* 目标端口回 RST = 包已经到目标主机 */
                    hit.Ok = true; hit.Reached = true; hit.Addr = target.ToString(); hit.Rtt = rtt; hit.Category = "ok";
                }
                else hit.Category = "timeout";
            }
            catch { hit.Category = "other"; }
            finally
            {
                if (registered) { try { raw.Unregister(localPort); } catch { } }
                if (s != null) { try { s.Close(); } catch { } }
            }
            return hit;
        }

        /* 原始套接字监听 ICMP / ICMPv6 差错报文，按「本地源端口」把每一跳的地址回收给探测线程。 */
        private sealed class RawTraceListener : IDisposable
        {
            private readonly Socket sock;
            private readonly Thread th;
            private volatile bool stop;
            private readonly int proto;
            private readonly bool v6;
            private readonly byte[] targetBytes;
            private readonly Dictionary<int, Slot> pending = new Dictionary<int, Slot>();

            internal sealed class Slot
            {
                public readonly System.Threading.ManualResetEventSlim Done = new System.Threading.ManualResetEventSlim(false);
                public volatile string Addr = "";
                public volatile string Kind = "";
            }

            public static RawTraceListener Open(IPAddress target, int proto)
            {
                Socket s = null;
                try
                {
                    bool six = target.AddressFamily == AddressFamily.InterNetworkV6;
                    /* 必须先算出「去目标走哪个本地地址」：SIO_RCVALL 绑定在 0.0.0.0 上会直接报参数无效，
                       绑错网卡又会抓不到本接口的流量。 */
                    IPAddress local = RouteLocal(target);
                    s = six
                        ? new Socket(AddressFamily.InterNetworkV6, SocketType.Raw, ProtocolType.IcmpV6)
                        : new Socket(AddressFamily.InterNetwork, SocketType.Raw, ProtocolType.IP);
                    s.Bind(new IPEndPoint(local, 0));
                    s.ReceiveBufferSize = 1 << 20;
                    if (!six) s.IOControl(IOControlCode.ReceiveAll, new byte[] { 1, 0, 0, 0 }, null);
                    return new RawTraceListener(s, proto, six, target.GetAddressBytes());
                }
                catch
                {
                    try { if (s != null) s.Close(); } catch { }
                    return null;
                }
            }

            private static IPAddress RouteLocal(IPAddress target)
            {
                try
                {
                    using (var probe = new Socket(target.AddressFamily, SocketType.Dgram, ProtocolType.Udp))
                    {
                        probe.Connect(new IPEndPoint(target, 9));
                        var ep = probe.LocalEndPoint as IPEndPoint;
                        if (ep != null) return ep.Address;
                    }
                }
                catch { }
                return target.AddressFamily == AddressFamily.InterNetworkV6 ? IPAddress.IPv6Any : IPAddress.Any;
            }

            private RawTraceListener(Socket s, int proto, bool v6, byte[] target)
            {
                sock = s; this.proto = proto; this.v6 = v6; targetBytes = target;
                th = new Thread(Loop);
                th.IsBackground = true;
                th.Name = "atkk-trace-raw";
                th.Start();
            }

            public Slot Register(int port)
            {
                var slot = new Slot();
                lock (pending) pending[port] = slot;
                return slot;
            }

            public void Unregister(int port)
            {
                lock (pending) pending.Remove(port);
            }

            private void Loop()
            {
                var buf = new byte[65535];
                while (!stop)
                {
                    try
                    {
                        int n = sock.Receive(buf);
                        if (n > 0) Parse(buf, n);
                    }
                    catch
                    {
                        if (stop) return;
                        System.Threading.Thread.Sleep(20);
                    }
                }
            }

            private void Parse(byte[] b, int n)
            {
                if (v6) { Parse6(b, n); return; }
                if (n < 28) return;
                int ihl = (b[0] & 0x0F) * 4;
                if (ihl < 20 || b[9] != 1) return;   // 只处理 ICMP
                int type = b[ihl];
                if (type != 11 && type != 3) return;
                int inner = ihl + 8;
                if (inner + 20 > n) return;
                int innerIhl = (b[inner] & 0x0F) * 4;
                if (innerIhl < 20 || inner + innerIhl + 4 > n) return;
                if (b[inner + 9] != proto) return;
                int dstOff = inner + 16;
                for (int i = 0; i < 4; i++) if (b[dstOff + i] != targetBytes[i]) return;
                int t = inner + innerIhl;
                int srcPort = (b[t] << 8) | b[t + 1];
                string hop = b[12] + "." + b[13] + "." + b[14] + "." + b[15];
                Fill(srcPort, hop, type == 11 ? "ttl" : "unreach");
            }

            private void Parse6(byte[] b, int n)
            {
                if (n < 8 + 40 + 4) return;
                int type = b[0];
                /* 3 = Time Exceeded，1 = Destination Unreachable */
                if (type != 3 && type != 1) return;
                int inner = 8;
                if (b[inner + 6] != proto) return;
                int dstOff = inner + 24;
                for (int i = 0; i < 16; i++) if (b[dstOff + i] != targetBytes[i]) return;
                int t = inner + 40;
                int srcPort = (b[t] << 8) | b[t + 1];
                var hopBytes = new byte[16];
                Array.Copy(b, inner + 8, hopBytes, 0, 16);
                Fill(srcPort, new IPAddress(hopBytes).ToString(), type == 3 ? "ttl" : "unreach");
            }

            private void Fill(int port, string hop, string kind)
            {
                Slot slot = null;
                lock (pending) pending.TryGetValue(port, out slot);
                if (slot == null || slot.Done.IsSet) return;
                slot.Addr = hop;
                slot.Kind = kind;
                try { slot.Done.Set(); } catch { }
            }

            public void Dispose()
            {
                stop = true;
                try { sock.Close(); } catch { }
                try { th.Join(300); } catch { }
            }
        }

        /* ---------------- 多目标并行监控（对标 PingInfoView / MultiPing） ---------------- */
        private void RunMulti(Dictionary<string, object> cfg)
        {
            var targets = new List<string>();
            targets = TargetList(cfg);
            /* 去重，保持输入顺序 */
            var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            var list = new List<string>();
            foreach (var h in targets) if (seen.Add(h)) list.Add(h);
            targets = list;
            if (targets.Count == 0) return;

            int interval = Math.Max(200, Math.Min(60000, GetInt(cfg, "interval", 1000)));
            int timeout = Math.Max(300, Math.Min(5000, GetInt(cfg, "timeout", 1000)));
            bool forever = GetBool(cfg, "forever", false);
            int rounds = forever ? int.MaxValue : GetInt(cfg, "count", 0);
            if (rounds <= 0 && !forever) rounds = int.MaxValue;
            var alertCfg = ResolveAlertConfig(GetObj(cfg, "alert"));

            int n = targets.Count;
            var sent = new int[n];
            var recv = new int[n];
            var sum = new long[n];
            var last = new int[n];
            var mn = new int[n];
            var mx = new int[n];
            var addr = new string[n];
            var statLock = new object();
            for (int i = 0; i < n; i++) { mn[i] = -1; mx[i] = -1; last[i] = -1; addr[i] = ""; }

            Emit("status", new Dictionary<string, object> { { "status", "running" }, { "logPath", "" } });
            Emit("multiTargets", new Dictionary<string, object> { { "targets", targets.ToArray() } });

            int round = 0;
            string stopReason = "completed";
            try
            {
                while (!stopRequested && round < rounds)
                {
                    round++;
                    long t0 = Stopwatch.GetTimestamp();
                    Emit("multiRound", new Dictionary<string, object> { { "round", round }, { "total", rounds == int.MaxValue ? 0 : rounds } });

                    System.Threading.Tasks.Parallel.For(0, n,
                        new System.Threading.Tasks.ParallelOptions { MaxDegreeOfParallelism = Math.Min(12, n) },
                        delegate(int i)
                        {
                            if (stopRequested) return;
                            uint status; uint rtt; int rt, rb; string a, e;
                            var sw = Stopwatch.StartNew();
                            var res = Echo(targets[i], timeout, 128, false, 32, out status, out rtt, out rt, out rb, out a, out e);
                            int ms = (int)sw.ElapsedMilliseconds;
                            bool ok = res != null && GetBool(res, "ok", false);
                            lock (statLock)
                            {
                                sent[i]++;
                                if (ok)
                                {
                                    int r = (int)rtt;
                                    if (r <= 0) r = ms;
                                    recv[i]++; sum[i] += r; last[i] = r;
                                    if (mn[i] < 0 || r < mn[i]) mn[i] = r;
                                    if (r > mx[i]) mx[i] = r;
                                }
                                if (!string.IsNullOrEmpty(a) && addr[i].Length == 0) addr[i] = a;
                                double loss = sent[i] > 0 ? (sent[i] - recv[i]) * 100.0 / sent[i] : 0;
                                double avg = recv[i] > 0 ? (double)sum[i] / recv[i] : 0;
                                string cat = ok ? "ok" : (status == 11010u ? "timeout" : "other");
                                Emit("multi", new Dictionary<string, object>
                                {
                                    { "host", targets[i] }, { "address", addr[i] }, { "round", round },
                                    { "seq", sent[i] }, { "rtt", ok ? (object)last[i] : null }, { "ok", ok },
                                    { "sent", sent[i] }, { "recv", recv[i] }, { "loss", Math.Round(loss, 1) },
                                    { "avg", recv[i] > 0 ? (object)Math.Round(avg, 1) : null },
                                    { "min", mn[i] >= 0 ? (object)mn[i] : null },
                                    { "max", mx[i] >= 0 ? (object)mx[i] : null },
                                    { "category", cat }, { "message", ok ? "Reply" : e }
                                });
                                AddRecord("multi", sent[i], targets[i], addr[i], ok ? (int?)last[i] : null, 0, 32, null, status, cat, ok ? "Reply" : e);
                                MaybeAlert(alertCfg, "multi", targets[i], loss, avg, sent[i]);
                            }
                        });

                    if (!stopRequested)
                    {
                        double waited = (Stopwatch.GetTimestamp() - t0) * 1000.0 / Stopwatch.Frequency;
                        double wait = interval - waited;
                        while (wait > 0 && !stopRequested)
                        {
                            Thread.Sleep((int)Math.Min(40, wait));
                            waited = (Stopwatch.GetTimestamp() - t0) * 1000.0 / Stopwatch.Frequency;
                            wait = interval - waited;
                        }
                    }
                }
                if (stopRequested) stopReason = "manual";
            }
            finally
            {
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", stopReason }, { "logPath", "" } });
            }
        }

        private void RunSubnet(Dictionary<string, object> cfg)
        {
            string baseIp = GetStr(cfg, "base", "").Trim();
            int timeout = Math.Max(300, Math.Min(10000, GetInt(cfg, "timeout", 500)));
            int interval = Math.Max(500, GetInt(cfg, "interval", 5000));
            /* 扫描范围与并发都可调：原来写死 1–254 / 并发 32，既扫不了 .1–.100 这种小段，
               也没法在小路由器上把并发降下来（32 并发会把消费级设备打丢包，在线主机被误判）。 */
            int fromHost = Math.Max(1, Math.Min(254, GetInt(cfg, "from", 1)));
            int toHost = Math.Max(1, Math.Min(254, GetInt(cfg, "to", 254)));
            if (toHost < fromHost) { int tmp = fromHost; fromHost = toHost; toHost = tmp; }
            int subnetConc = Math.Max(1, Math.Min(128, GetInt(cfg, "concurrency", 32)));
            /* 轮次：默认扫 3 轮；0 或负数 = 一直扫到手动停止 */
            int wantRounds = GetInt(cfg, "count", 3);
            int maxRounds = wantRounds <= 0 ? int.MaxValue : Math.Max(1, wantRounds);
            Emit("status", new Dictionary<string, object> { { "status", "running" }, { "logPath", "" } });
            try
            {
                int rounds = 0;
                while (!stopRequested && rounds < maxRounds)
                {
                    rounds++;
                    long roundStart = Stopwatch.GetTimestamp();
                    var roundResults = new List<Dictionary<string, object>>();
                    var roundLock = new object();
                    System.Threading.Tasks.Parallel.For(fromHost, toHost + 1, new System.Threading.Tasks.ParallelOptions { MaxDegreeOfParallelism = subnetConc }, i =>
                    {
                        if (stopRequested) return;
                        string ip = baseIp + "." + i;
                        uint status = 11050, rtt = 0; int rtl = 0, rbytes = 0; string address = "", error = "";
                        bool ok = false;
                        try
                        {
                            var res = Echo(ip, timeout, 64, false, 32, out status, out rtt, out rtl, out rbytes, out address, out error);
                            ok = res != null && GetBool(res, "ok", false);
                        }
                        catch { }
                        var cell = new Dictionary<string, object> { { "ip", ip }, { "octet", i }, { "ok", ok }, { "rtt", ok ? (object)(int)rtt : null } };
                        lock (roundLock) { roundResults.Add(cell); }
                        if (!ok)
                        {
                            string scat, stxt;
                            Classify(false, status == 11010u, false, false, status, error, out scat, out stxt);
                            AddRecord("subnet", i, ip, address, null, rtl, rbytes, 32, status, scat, stxt);
                        }
                        else AddRecord("subnet", i, ip, address, (int?)rtt, rtl, rbytes, 32, 0u, "ok", "Reply");
                    });
                    roundResults.Sort(delegate(Dictionary<string, object> a, Dictionary<string, object> b) { return ((int)a["octet"]).CompareTo((int)b["octet"]); });
                    Emit("subnetBatch", new Dictionary<string, object> { { "cells", roundResults } });
                    Emit("subnetCycle", new Dictionary<string, object> { { "time", Ts(DateTime.Now) }, { "round", rounds } });
                    int elapsed = (int)((Stopwatch.GetTimestamp() - roundStart) * 1000L / Stopwatch.Frequency);
                    int rest = interval - elapsed;
                    for (int w = 0; w < rest && !stopRequested; w += 25) Thread.Sleep(Math.Min(25, rest - w));
                }
            }
            finally
            {
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", stopRequested ? "manual" : "completed" }, { "logPath", "" } });
            }
        }

        private void RunBatch(Dictionary<string, object> cfg)
        {
            var targets = new List<Dictionary<string, object>>();
            var raw = cfg.ContainsKey("targets") ? cfg["targets"] as System.Collections.IEnumerable : null;
            if (raw != null)
            {
                foreach (var item in raw)
                {
                    var t = item as Dictionary<string, object>;
                    if (t != null && !string.IsNullOrWhiteSpace(GetStr(t, "host", ""))) targets.Add(t);
                }
            }
            int interval = Math.Max(200, GetInt(cfg, "interval", 1000));
            int timeout = Math.Max(600, Math.Min(4000, GetInt(cfg, "timeout", 1000)));
            bool forever = GetBool(cfg, "forever", true);
            int maxCount = forever ? int.MaxValue : Math.Max(1, GetInt(cfg, "count", 4));
            int ttl = GetInt(cfg, "ttl", 32);
            int size = GetInt(cfg, "dataSize", 32);
            var states = new List<Dictionary<string, object>>();
            foreach (var t in targets)
            {
                states.Add(new Dictionary<string, object>
                {
                    { "id", GetStr(t, "id", GetStr(t, "host", "")) }, { "host", GetStr(t, "host", "").Trim() }, { "note", GetStr(t, "note", "") }, { "group", GetStr(t, "group", "") },
                    { "sent", 0 }, { "received", 0 }, { "timeouts", 0 }, { "errors", 0 }, { "min", int.MaxValue }, { "max", 0 }, { "sum", 0.0 }, { "last", (int?)null }
                });
            }
            Emit("status", new Dictionary<string, object> { { "status", "running" }, { "logPath", "" } });
            try
            {
                int round = 0;
                while (!stopRequested && round < maxCount && states.Count > 0)
                {
                    round++;
                    var roundSw = Stopwatch.StartNew();
                    foreach (var st in states)
                    {
                        if (stopRequested) break;
                        string host = (string)st["host"];
                        uint status = 11050, rtt = 0; int rtl = 0, rbytes = 0; string address = "", error = "";
                        Dictionary<string, object> res = null;
                        try { res = Echo(host, timeout, (byte)ttl, false, size, out status, out rtt, out rtl, out rbytes, out address, out error); } catch { }
                        bool ok = res != null && GetBool(res, "ok", false);
                        bool timedOut = res != null && GetBool(res, "timedOut", false);
                        int sent = (int)st["sent"] + 1; st["sent"] = sent;
                        if (ok)
                        {
                            int r = (int)rtt;
                            st["received"] = (int)st["received"] + 1;
                            st["sum"] = (double)st["sum"] + r;
                            if (r < (int)st["min"]) st["min"] = r;
                            if (r > (int)st["max"]) st["max"] = r;
                            st["last"] = r;
                        }
                        else if (timedOut) st["timeouts"] = (int)st["timeouts"] + 1;
                        else st["errors"] = (int)st["errors"] + 1;
                        int received = (int)st["received"];
                        Emit("batch", new Dictionary<string, object>
                        {
                            { "id", st["id"] }, { "host", host }, { "note", st["note"] }, { "group", st["group"] },
                            { "ok", ok }, { "timedOut", timedOut }, { "rtt", ok ? (object)(int)rtt : null },
                            { "address", address ?? "" }, { "error", error ?? "" }, { "seq", round },
                            { "sent", sent }, { "received", received }, { "timeouts", st["timeouts"] }, { "errors", st["errors"] },
                            { "loss", sent > 0 ? (sent - received) * 100.0 / sent : 0.0 },
                            { "min", received > 0 ? (object)(int)st["min"] : null }, { "max", received > 0 ? (object)(int)st["max"] : null },
                            { "avg", received > 0 ? (object)((double)st["sum"] / received) : null }, { "last", st["last"] }
                        });
                        if (states.Count > 1) Thread.Sleep(15);
                        string bcat, btxt;
                        Classify(ok, timedOut, false, false, status, error, out bcat, out btxt);
                        AddRecord("batch", round, host, address, ok ? (int?)rtt : null, rtl, rbytes, size, status, bcat, btxt);
                    }
                    if (!forever && round >= maxCount) break;
                    if (!stopRequested)
                    {
                        int rest = interval - (int)roundSw.ElapsedMilliseconds;
                        for (int w = 0; w < rest && !stopRequested; w += 25) Thread.Sleep(Math.Min(25, rest - w));
                    }
                }
            }
            finally
            {
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", stopRequested ? "manual" : "completed" }, { "logPath", "" } });
            }
        }

        private static string Pad(int n, int width) { return n.ToString().PadLeft(width, '0'); }
        private static string Ts(DateTime d)
        {
            return string.Format("{0}/{1}/{2} {3}:{4}:{5}", d.Year, Pad(d.Month, 2), Pad(d.Day, 2), Pad(d.Hour, 2), Pad(d.Minute, 2), Pad(d.Second, 2));
        }
        private static string Duration(long ms)
        {
            int s = (int)(ms / 1000);
            return string.Format("{0}:{1}:{2}", Pad(s / 3600, 3), Pad((s % 3600) / 60, 2), Pad(s % 60, 2));
        }
        private static string Elapsed(long ms)
        {
            int s = (int)(ms / 1000);
            return string.Format("{0}:{1}:{2}", Pad(s / 3600, 2), Pad((s % 3600) / 60, 2), Pad(s % 60, 2));
        }

        private static string StatusText(uint code)
        {
            switch (code)
            {
                case 0: return "";
                case 11001: return "Buffer too small.";
                case 11002: return "Destination net unreachable.";
                case 11003: return "Destination host unreachable.";
                case 11004: return "Destination protocol unreachable.";
                case 11005: return "Destination port unreachable.";
                case 11006: return "No resources.";
                case 11007: return "Bad option.";
                case 11008: return "Hardware error.";
                case 11009: return "Packet too big.";
                case 11010: return "Request timed out.";
                case 11011: return "Bad request.";
                case 11012: return "Bad route.";
                case 11013: return "TTL expired transit.";
                case 11014: return "TTL expired reassemble.";
                case 11015: return "Parameter problem.";
                case 11016: return "Source quench.";
                case 11017: return "Option too big.";
                case 11018: return "Bad destination.";
                case 11032: return "Negotiating IP security.";
                case 11041: return "Host unreachable.";
                case 11050: return "General failure.";
                default: return "Unknown error code= " + code;
            }
        }

        /// <summary>把 Windows ICMP 状态码归类成可读中文原因（v1.1 P0）</summary>
        private static void Classify(bool ok, bool timedOut, bool resolveFail, bool permFail, uint status, string raw, out string category, out string text)
        {
            if (ok) { category = "ok"; text = ""; return; }
            if (resolveFail) { category = "resolve"; text = "无法解析目标主机"; return; }
            if (permFail || status == 5u) { category = "permission"; text = "权限不足：需要以管理员身份运行"; return; }
            if (timedOut || status == 11010u) { category = "timeout"; text = "请求超时"; return; }
            switch (status)
            {
                case 11002u: category = "unreachable"; text = "目标网络不可达"; return;
                case 11003u: category = "unreachable"; text = "目标主机不可达"; return;
                case 11004u: category = "unreachable"; text = "目标协议不可达"; return;
                case 11005u: category = "unreachable"; text = "目标端口不可达"; return;
                case 11018u: category = "unreachable"; text = "目标地址无效"; return;
                case 11041u: category = "unreachable"; text = "目标主机不可达（路由返回）"; return;
                case 11013u: category = "ttl"; text = "TTL 传输中过期（路由跳数超限）"; return;
                case 11014u: category = "ttl"; text = "TTL 重组超时"; return;
                case 11009u: category = "filtered"; text = "数据包过大（已置 Don't Fragment，本跳 MTU 更小，包被丢弃）"; return;
                case 11015u: category = "other"; text = "参数问题（路由返回 ICMP 参数错误）"; return;
                case 11050u: category = "other"; text = "一般性故障（可能被防火墙过滤）"; return;
            }
            category = "other";
            text = string.IsNullOrEmpty(raw) ? "未知错误 (code=" + status + ")" : raw;
        }

        private static string CallHelper(Dictionary<string, object> req)
        {
            lock (req)
            {
                Process helper = null;
                try
                {
                    string script = Path.Combine(RuntimeDir(), "helper", "icmp.ps1");
                    if (!File.Exists(script)) return null;
                    var psi = new ProcessStartInfo("powershell.exe", "-NoProfile -ExecutionPolicy Bypass -File \"" + script + "\"");
                    psi.UseShellExecute = false;
                    psi.CreateNoWindow = true;
                    psi.RedirectStandardInput = true;
                    psi.RedirectStandardOutput = true;
                    psi.RedirectStandardError = true;
                    psi.StandardOutputEncoding = new UTF8Encoding(false);
                    psi.StandardErrorEncoding = new UTF8Encoding(false);
                    helper = Process.Start(psi);
                    helper.StandardInput.WriteLine(new JavaScriptSerializer().Serialize(req));
                    helper.StandardInput.Flush();
                    string line = helper.StandardOutput.ReadLine();
                    try { helper.StandardInput.WriteLine("{\"cmd\":\"exit\"}"); helper.StandardInput.Flush(); } catch { }
                    try { if (!helper.WaitForExit(400)) helper.Kill(); } catch { }
                    return line;
                }
                catch { return null; }
                finally { try { if (helper != null) helper.Dispose(); } catch { } }
            }
        }

        private static bool TryResolve(string host, out IPAddress ip)
        {
            ip = null;
            IPAddress parsed;
            if (IPAddress.TryParse(host, out parsed)) { ip = parsed; return true; }
            try
            {
                var ips = Dns.GetHostAddresses(host);
                if (ips == null || ips.Length == 0) return false;
                var ipv4 = ips.FirstOrDefault(i => i.AddressFamily == AddressFamily.InterNetwork);
                ip = ipv4 != null ? ipv4 : ips[0];
                return ip != null;
            }
            catch { return false; }
        }

        private static Dictionary<string, object> EchoResult(bool ok, bool timedOut, bool resolveFail, bool permissionFail, uint status, string error, int size)
        {
            return new Dictionary<string, object>
            {
                { "ok", ok }, { "timedOut", timedOut }, { "resolveFail", resolveFail },
                { "permissionFail", permissionFail }, { "status", status }, { "error", error }, { "size", size }
            };
        }

        /// <summary>
        /// 单次 ICMP Echo。使用 System.Net.NetworkInformation.Ping（内部走 ICMP 服务），
        /// 非管理员权限下同样可用；不再依赖 ICMP.dll 的 Raw Socket 路径。
        /// </summary>
        internal static Dictionary<string, object> Echo(string host, int timeout, byte ttl, bool df, int size, out uint status, out uint rtt, out int replyTtl, out int replyBytes, out string address, out string error)
        {
            status = 11050; rtt = 0; replyTtl = 0; replyBytes = 0; address = ""; error = "";

            IPAddress ip;
            if (!TryResolve(host, out ip))
            {
                status = 11003;
                error = "无法解析目标主机 " + host;
                return EchoResult(false, false, true, false, status, error, size);
            }
            address = ip.ToString();

            int payloadSize = Math.Max(0, Math.Min(65500, size));
            byte[] payload = new byte[payloadSize];
            for (int i = 0; i < payloadSize; i++) payload[i] = (byte)(97 + (i % 26));

            try
            {
                using (Ping ping = new Ping())
                {
                    var opt = new PingOptions(ttl < 1 ? (byte)1 : ttl, df);
                    PingReply reply = ping.Send(ip, Math.Max(1, timeout), payload, opt);
                    if (reply == null)
                    {
                        status = 11050; error = "无响应";
                        return EchoResult(false, false, false, false, status, error, size);
                    }
                    replyBytes = payloadSize;
                    /* TTL 过期时 reply.Address 是回 ICMP 错误的那台路由器，逐跳追踪必须用它；
                       同时非 Success 的应答也带 RoundtripTime，先统一取出。 */
                    if (reply.Address != null && !reply.Address.Equals(IPAddress.Any)) address = reply.Address.ToString();
                    if (reply.Status != IPStatus.TimedOut) rtt = (uint)reply.RoundtripTime;
                    switch (reply.Status)
                    {
                        case IPStatus.Success:
                            status = 0;
                            if (reply.Options != null) replyTtl = reply.Options.Ttl;
                            error = "";
                            return EchoResult(true, false, false, false, 0, "", size);
                        case IPStatus.TimedOut: status = 11010; error = "请求超时"; break;
                        case IPStatus.DestinationNetworkUnreachable: status = 11002; error = "目标网络不可达"; break;
                        case IPStatus.DestinationHostUnreachable: status = 11003; error = "目标主机不可达"; break;
                        case IPStatus.DestinationProtocolUnreachable: status = 11004; error = "目标协议不可达"; break;
                        case IPStatus.DestinationPortUnreachable: status = 11005; error = "目标端口不可达"; break;
                        case IPStatus.BadDestination: status = 11018; error = "目标地址无效"; break;
                        case IPStatus.TtlExpired: status = 11013; error = "TTL 传输中过期（路由跳数超限）"; break;
                        case IPStatus.TtlReassemblyTimeExceeded: status = 11014; error = "TTL 重组超时"; break;
                        case IPStatus.PacketTooBig: status = 11009; error = "数据包过大（已置 Don't Fragment，本跳 MTU 更小，包被丢弃）"; break;
                        case IPStatus.ParameterProblem: status = 11015; error = "参数问题"; break;
                        default: status = 11050; error = "一般性故障（" + reply.Status + "）"; break;
                    }
                    bool to = status == 11010;
                    return EchoResult(false, to, false, false, status, error, size);
                }
            }
            catch (SocketException se)
            {
                if (se.SocketErrorCode == SocketError.AccessDenied)
                {
                    status = 5; error = "权限不足：系统拒绝了 ICMP 请求，可尝试以管理员身份运行";
                    return EchoResult(false, false, false, true, 5, error, size);
                }
                status = 11050; error = "网络错误：" + se.Message;
                return EchoResult(false, false, false, false, status, error, size);
            }
            catch (Exception ex)
            {
                status = 11050; error = "探测失败：" + ex.Message;
                return EchoResult(false, false, false, false, status, error, size);
            }
        }

        /// <summary>
        /// 指定源 IP 的 ICMP Echo：System.Net.NetworkInformation.Ping 不能绑源地址，
        /// 这里走 Raw ICMP 自己发包收包（需要管理员权限）。目标为 IPv6 或源 IP 非法时退回普通 Echo。
        /// </summary>
        private static int icmpSeqSeed = 0;

        internal static Dictionary<string, object> EchoViaSource(string host, int timeout, byte ttl, bool df, int size, string sourceIp,
            out uint status, out uint rtt, out int replyTtl, out int replyBytes, out string address, out string error)
        {
            status = 11050; rtt = 0; replyTtl = 0; replyBytes = 0; address = ""; error = "";
            IPAddress target, src;
            if (!TryResolve(host, out target))
            {
                status = 11003; error = "无法解析目标主机 " + host;
                return EchoResult(false, false, true, false, status, error, size);
            }
            address = target.ToString();
            if (target.AddressFamily != AddressFamily.InterNetwork
                || !IPAddress.TryParse(sourceIp, out src)
                || src.AddressFamily != AddressFamily.InterNetwork)
            {
                /* 源 IP 不适用于该目标（例如目标是 IPv6）：退回系统默认出口 */
                return Echo(host, timeout, ttl, df, size, out status, out rtt, out replyTtl, out replyBytes, out address, out error);
            }

            int payloadSize = Math.Max(0, Math.Min(65000, size));
            int packetSize = 8 + payloadSize;
            byte[] packet = new byte[packetSize];
            packet[0] = 8; packet[1] = 0; packet[2] = 0; packet[3] = 0;
            int id = (Environment.TickCount & 0x7FFF) | 0x100;
            int seq = Interlocked.Increment(ref icmpSeqSeed) & 0xFFFF;
            packet[4] = (byte)(id >> 8); packet[5] = (byte)(id & 0xFF);
            packet[6] = (byte)(seq >> 8); packet[7] = (byte)(seq & 0xFF);
            for (int i = 8; i < packetSize; i++) packet[i] = (byte)(97 + ((i - 8) % 26));
            /* ICMP 校验和：按 16 位求和取反 */
            int sum = 0;
            for (int i = 0; i < packetSize; i += 2)
            {
                int hi = packet[i];
                int lo = i + 1 < packetSize ? packet[i + 1] : 0;
                sum += (hi << 8) | lo;
            }
            while ((sum >> 16) != 0) sum = (sum & 0xFFFF) + (sum >> 16);
            sum = ~sum & 0xFFFF;
            packet[2] = (byte)(sum >> 8); packet[3] = (byte)(sum & 0xFF);

            try
            {
                using (var sock = new Socket(AddressFamily.InterNetwork, SocketType.Raw, ProtocolType.Icmp))
                {
                    sock.Bind(new IPEndPoint(src, 0));
                    sock.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.IpTimeToLive, Math.Max(1, (int)ttl));
                    if (df)
                    {
                        try { sock.SetSocketOption(SocketOptionLevel.IP, SocketOptionName.DontFragment, true); } catch { }
                    }
                    sock.ReceiveTimeout = Math.Max(1, timeout);
                    var sw = Stopwatch.StartNew();
                    sock.SendTo(packet, new IPEndPoint(target, 0));
                    var buf = new byte[65536];
                    EndPoint from = new IPEndPoint(IPAddress.Any, 0);
                    while (sw.ElapsedMilliseconds < Math.Max(1, timeout))
                    {
                        int n;
                        try { n = sock.ReceiveFrom(buf, ref from); }
                        catch (SocketException re)
                        {
                            if (re.SocketErrorCode == SocketError.TimedOut) break;
                            throw;
                        }
                        if (n < 28) continue;
                        int ihl = (buf[0] & 0x0F) * 4;
                        if (n < ihl + 8) continue;
                        if (buf[ihl] != 0) continue; /* 只要 Echo Reply */
                        int rid = (buf[ihl + 4] << 8) | buf[ihl + 5];
                        int rseq = (buf[ihl + 6] << 8) | buf[ihl + 7];
                        if (rid != id || rseq != seq) continue;
                        rtt = (uint)sw.ElapsedMilliseconds;
                        replyTtl = buf[8];
                        replyBytes = payloadSize;
                        var ep = from as IPEndPoint;
                        if (ep != null) address = ep.Address.ToString();
                        status = 0;
                        return EchoResult(true, false, false, false, 0, "", size);
                    }
                    status = 11010; error = "请求超时（源 IP " + src + "）";
                    return EchoResult(false, true, false, false, status, error, size);
                }
            }
            catch (SocketException se)
            {
                if (se.SocketErrorCode == SocketError.AccessDenied)
                {
                    status = 5; error = "权限不足：指定源网卡发包需要管理员权限，请以管理员身份运行";
                    return EchoResult(false, false, false, true, 5, error, size);
                }
                status = 11050; error = "网络错误：" + se.Message;
                return EchoResult(false, false, false, false, status, error, size);
            }
            catch (Exception ex)
            {
                status = 11050; error = "探测失败：" + ex.Message;
                return EchoResult(false, false, false, false, status, error, size);
            }
        }

        /* ---------------- 统计计算 ---------------- */

        private static object PercentileOf(List<int> sorted, double p)
        {
            if (sorted.Count == 0) return null;
            if (sorted.Count == 1) return (double)sorted[0];
            double idx = (sorted.Count - 1) * p;
            int lo = (int)Math.Floor(idx);
            int hi = (int)Math.Ceiling(idx);
            if (lo == hi) return (double)sorted[lo];
            double v = sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
            return Math.Round(v, 2);
        }

        private static void Recompute(RunState st)
        {
            if (st.Window.Count == 0)
            {
                st.StdDev = null; st.P50 = null; st.P90 = null; st.P95 = null; st.P99 = null;
                return;
            }
            var sorted = new List<int>(st.Window);
            sorted.Sort();
            st.P50 = PercentileOf(sorted, 0.50);
            st.P90 = PercentileOf(sorted, 0.90);
            st.P95 = PercentileOf(sorted, 0.95);
            st.P99 = PercentileOf(sorted, 0.99);

            double mean = 0;
            foreach (int v in st.Window) mean += v;
            mean /= st.Window.Count;
            double acc = 0;
            foreach (int v in st.Window) acc += (v - mean) * (v - mean);
            st.StdDev = Math.Sqrt(acc / st.Window.Count);
        }

        private Dictionary<string, object> ComposeStats(RunState st, string stopText)
        {
            var d = new Dictionary<string, object>();
            d["sent"] = st.Sent;
            d["received"] = st.Received;
            d["timeouts"] = st.Timeouts;
            d["errors"] = st.Errors;
            d["loss"] = st.Sent > 0 ? (st.Sent - st.Received) * 100.0 / st.Sent : 0.0;
            d["min"] = st.Received > 0 ? (object)st.Min : null;
            d["max"] = st.Received > 0 ? (object)st.Max : null;
            d["avg"] = st.Received > 0 ? (object)Math.Round(st.Avg, 2) : null;
            d["jitter"] = st.JitterCount > 0 ? (object)Math.Round(st.JitterSum / st.JitterCount, 2) : null;
            d["stddev"] = st.StdDev.HasValue ? (object)Math.Round(st.StdDev.Value, 2) : null;
            d["p50"] = st.P50; d["p90"] = st.P90; d["p95"] = st.P95; d["p99"] = st.P99;
            d["categories"] = new Dictionary<string, object>
            {
                { "timeouts", st.Timeouts }, { "unreachable", st.ErrUnreachable }, { "ttl", st.ErrTtl },
                { "filtered", st.ErrFiltered }, { "resolve", st.ErrResolve }, { "permission", st.ErrPermission },
                { "other", st.ErrOther }
            };
            d["start"] = Ts(st.StartedAt);
            d["elapsed"] = Elapsed((long)(DateTime.Now - st.StartedAt).TotalMilliseconds);
            d["stop"] = stopText;
            d["sampleWindow"] = st.Window.Count;
            return d;
        }

        private void RunPing(Dictionary<string, object> cfg)
        {
            string host = GetStr(cfg, "host", "").Trim();
            int interval = GetInt(cfg, "interval", 1000);
            /* 超时不再等于间隔：间隔 100ms 时用 100ms 判丢包会把正常网络误判为丢包。
               默认 1000ms，允许配置项覆盖，并夹在 700~4000ms 之间。 */
            int timeout = Math.Max(700, Math.Min(4000, GetInt(cfg, "timeout", 1000)));
            byte ttl = (byte)GetInt(cfg, "ttl", 32);
            bool df = GetBool(cfg, "df", false);
            bool forever = GetBool(cfg, "forever", false);
            int maxCount = forever ? int.MaxValue : GetInt(cfg, "count", 4);
            bool ignoreInterval = GetBool(cfg, "ignoreInterval", false);
            bool logEnabled = GetBool(cfg, "logEnabled", false);
            bool stopOnError = GetBool(cfg, "stopOnError", false);
            var stopOn = GetObj(cfg, "stopOn");
            var stopAfter = GetObj(cfg, "stopAfterSeconds");
            var logSettings = GetObj(cfg, "logSettings");
            var alertCfg = ResolveAlertConfig(GetObj(cfg, "alert"));
            string logMode = GetStr(logSettings, "mode", "small");
            bool recordTooLate = GetBool(logSettings, "recordTooLate", false);
            int overPct = GetInt(logSettings, "overAveragePct", 50);
            bool logFileEnabled = logEnabled && GetBool(logSettings, "enabled", true);
            string tsFormat = GetStr(logSettings, "timestampFormat", "yyyy-MM-dd HH:mm:ss.fff");
            if (string.IsNullOrEmpty(tsFormat)) tsFormat = "yyyy-MM-dd HH:mm:ss.fff";
            string mode = GetStr(cfg, "dataSizeMode", "fixed");
            int fixedSize = GetInt(cfg, "dataSize", 32);
            int rangeFrom = GetInt(cfg, "rangeFrom", 0);
            int rangeTo = GetInt(cfg, "rangeTo", 1472);
            int repeatPerSize = Math.Max(1, GetInt(cfg, "repeatPerSize", 1));

            StreamWriter log = null;
            string logPath = "";
            if (logFileEnabled)
            {
                try
                {
                    string[] months = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" };
                    var now = DateTime.Now;
                    string stamp = string.Format("{0}{1}{2}.{3}{4}{5}.{6}", now.Year, months[now.Month - 1], Pad(now.Day, 2), Pad(now.Hour, 2), Pad(now.Minute, 2), Pad(now.Second, 2), Pad(now.Millisecond, 3));
                    Func<string, string> safe = delegate(string s) { return string.Join("_", s.Split(Path.GetInvalidFileNameChars())); };
                    logPath = Path.Combine(LogDir(), stamp + "from" + safe(GetLocalIp()) + "to" + safe(host) + ".txt");
                    log = new StreamWriter(new FileStream(logPath, FileMode.Append, FileAccess.Write, FileShare.Read), new UTF8Encoding(false));
                    log.WriteLine(FormatTs(tsFormat, now) + " ");
                    log.WriteLine("---- 本文件由 AtkkPing.exe 创建 -----");
                    log.WriteLine("Ping from " + GetLocalIp() + " to " + host);
                    log.WriteLine("==============================================================================");
                    log.Flush();
                }
                catch
                {
                    Emit("line", new Dictionary<string, object> { { "line", "Cannot create log file.  Log mode is going to DISABLE automatically." }, { "level", "warn" }, { "category", "other" }, { "seq", null }, { "rtt", null }, { "size", null } });
                    log = null;
                }
            }

            /* 源网卡 / 源 IP：留空走系统默认路由；指定后走 Raw ICMP 绑定该地址发包 */
            string icmpSourceIp = GetStr(cfg, "sourceIp", "").Trim();

            var st = new RunState();
            st.Reset(DateTime.Now);
            int consecutiveTimeouts = 0, totalTimeouts = 0;
            bool permissionAlerted = false;
            string stopReason = "completed";

            Action<string, string, string, int?, int?, int?, bool> pushLine = delegate(string line, string level, string category, int? seq, int? rtt, int? size, bool tooLate)
            {
                Emit("line", new Dictionary<string, object>
                {
                    { "line", line }, { "level", level }, { "category", category },
                    { "seq", seq }, { "rtt", rtt }, { "size", size }, { "tooLate", tooLate }
                });
            };
            Action pushStats = delegate
            {
                Emit("stats", new Dictionary<string, object> { { "stats", ComposeStats(st, "--") } });
                double lossPct = st.Sent > 0 ? (st.Sent - st.Received) * 100.0 / st.Sent : 0;
                MaybeAlert(alertCfg, "icmp", host, lossPct, st.Avg, st.Sent);
            };
            Action<string> writeLog = delegate(string line)
            {
                if (log != null) { log.WriteLine(FormatTs(tsFormat, DateTime.Now) + " " + line); log.Flush(); }
            };
            Action<Dictionary<string, object>> addRecord = delegate(Dictionary<string, object> rec)
            {
                if (!rec.ContainsKey("mode")) rec["mode"] = "icmp";
                lock (recordsLock)
                {
                    records.Add(rec);
                    if (records.Count > RecordCap) records.RemoveRange(0, records.Count - RecordCap);
                }
            };

            Emit("status", new Dictionary<string, object> { { "status", "running" }, { "logPath", logPath } });
            Emit("env", new Dictionary<string, object> { { "isAdmin", IsAdmin() } });
            pushStats();
            string header = string.Format("Ping to {0} with {1} bytes of data and {2} of TTL:", host, fixedSize, ttl);
            pushLine(header, "header", "ok", null, null, null, false);
            if (log != null) log.WriteLine("        " + header);

            try
            {
                int seq = 0;
                while (!stopRequested && seq < maxCount)
                {
                    seq++;
                    int size = fixedSize;
                    if (mode == "random")
                    {
                        var rnd = new Random(Environment.TickCount ^ seq * 7919);
                        size = rnd.Next(rangeFrom, rangeTo + 1);
                    }
                    else if (mode == "incremental")
                    {
                        size = rangeFrom + (((seq - 1) / repeatPerSize) % (rangeTo - rangeFrom + 1));
                    }

                    long t0 = Stopwatch.GetTimestamp();
                    uint status; uint rtt; int replyTtl; int replyBytes; string address; string error;
                    var res = string.IsNullOrWhiteSpace(icmpSourceIp)
                        ? Echo(host, timeout, ttl, df, size, out status, out rtt, out replyTtl, out replyBytes, out address, out error)
                        : EchoViaSource(host, timeout, ttl, df, size, icmpSourceIp, out status, out rtt, out replyTtl, out replyBytes, out address, out error);
                    st.Sent++;
                    bool ok = GetBool(res, "ok", false);
                    bool timedOut = GetBool(res, "timedOut", false);
                    bool resolveFail = GetBool(res, "resolveFail", false);
                    bool permFail = GetBool(res, "permissionFail", false);
                    string category, text;
                    Classify(ok, timedOut, resolveFail, permFail, status, error, out category, out text);

                    if (ok)
                    {
                        int r = (int)rtt;
                        st.AddSample(r);
                        consecutiveTimeouts = 0;
                        if (st.Sent % 5 == 0 || st.Received <= 5) Recompute(st);

                        string rttText = r < 1 ? "time<1ms" : "time=" + r + "ms";
                        bool tooLate = recordTooLate && st.Avg > 0 && r > st.Avg * (1 + overPct / 100.0);
                        bool isMin = r == st.Min;
                        bool isMax = r == st.Max && st.Received > 1;
                        string line = string.Format("#{0} Reply {1} bytes from {2}: {3} TTL={4}", seq, replyBytes, address, rttText, replyTtl);
                        if (tooLate) line += " (" + st.Avg.ToString("F2") + "ms 平均值 的超额)";
                        pushLine(line, tooLate ? "latelate" : "reply", "ok", seq, r, size, tooLate);
                        addRecord(new Dictionary<string, object>
                        {
                            { "time", DateTime.Now }, { "seq", seq }, { "host", host }, { "address", address },
                            { "rtt", r }, { "ttl", replyTtl }, { "bytes", replyBytes }, { "size", size },
                            { "status", 0 }, { "category", "ok" }, { "message", "Reply" }
                        });
                        if (log != null)
                        {
                            string tag = tooLate ? "TooLate " : isMin ? "PingMin " : isMax ? "PingMax " : "";
                            string full = tag + string.Format("#{0} Reply {1} bytes from {2}: {3} TTL={4}, ave={5:F2}ms", seq, replyBytes, address, rttText, replyTtl, st.Avg);
                            if (logMode == "full") writeLog(full);
                            else if (logMode == "small" && (isMin || isMax || tooLate)) writeLog(full);
                        }
                    }
                    else
                    {
                        string line;
                        if (category == "timeout")
                        {
                            st.Timeouts++; totalTimeouts++; consecutiveTimeouts++;
                            line = string.Format("    #{0} {1} ({2}ms)", seq, text, timeout);
                        }
                        else
                        {
                            st.Errors++;
                            consecutiveTimeouts = 0;
                            switch (category)
                            {
                                case "unreachable": st.ErrUnreachable++; break;
                                case "ttl": st.ErrTtl++; break;
                                case "filtered": st.ErrFiltered++; break;
                                case "resolve": st.ErrResolve++; break;
                                case "permission": st.ErrPermission++; break;
                                default: st.ErrOther++; break;
                            }
                            line = string.Format("#{0} {1} ({2} bytes)", seq, text, size);
                        }
                        pushLine(line, category == "timeout" ? "timeout" : "error", category, seq, null, size, false);
                        addRecord(new Dictionary<string, object>
                        {
                            { "time", DateTime.Now }, { "seq", seq }, { "host", host }, { "address", address },
                            { "rtt", null }, { "ttl", 0 }, { "bytes", 0 }, { "size", size },
                            { "status", status }, { "category", category }, { "message", text }
                        });
                        if (log != null && (logMode == "full" || logMode == "error" || category == "timeout")) writeLog(line);
                        if (category == "permission" && !permissionAlerted)
                        {
                            permissionAlerted = true;
                            Emit("permission", new Dictionary<string, object> { { "message", text }, { "isAdmin", IsAdmin() } });
                        }
                        if (stopOnError && category != "timeout") { stopReason = "error"; break; }
                    }

                    pushStats();

                    if (GetBool(stopOn, "enabled", false))
                    {
                        int target = GetInt(stopOn, "count", 1);
                        bool hit = GetStr(stopOn, "mode", "total") == "consecutive" ? consecutiveTimeouts >= target : totalTimeouts >= target;
                        if (hit) { stopReason = "timeout-stop"; break; }
                    }
                    if (GetBool(stopAfter, "enabled", false) && (DateTime.Now - st.StartedAt).TotalSeconds >= GetInt(stopAfter, "seconds", 4))
                    {
                        stopReason = "time-stop"; break;
                    }
                    if (!ignoreInterval)
                    {
                        double waited = (Stopwatch.GetTimestamp() - t0) * 1000.0 / Stopwatch.Frequency;
                        double wait = interval - waited;
                        while (wait > 0 && !stopRequested)
                        {
                            Thread.Sleep((int)Math.Min(40, wait));
                            waited = (Stopwatch.GetTimestamp() - t0) * 1000.0 / Stopwatch.Frequency;
                            wait = interval - waited;
                        }
                    }
                }
                if (stopRequested && stopReason == "completed") stopReason = "manual";
            }
            finally
            {
                var stoppedAt = DateTime.Now;
                long elapsedMs = (long)(stoppedAt - st.StartedAt).TotalMilliseconds;
                double loss = st.Sent > 0 ? (st.Sent - st.Received) * 100.0 / st.Sent : 0;
                Recompute(st);
                Emit("stats", new Dictionary<string, object> { { "stats", ComposeStats(st, Ts(stoppedAt)) } });

                string summary = string.Format("=== {0} 有效发送,   {1} 接收,     {2:F2}% 丢失, {3:F2}ms 平均值  ===", st.Sent, st.Received, loss, st.Avg);
                pushLine(summary, "summary", "ok", null, null, null, false);
                if (log != null)
                {
                    log.WriteLine();
                    log.WriteLine(FormatTs(tsFormat, stoppedAt) + "         " + summary);
                    log.WriteLine("--- 结果 & 统计信息 ------------------------------------------------------");
                    log.WriteLine("开始时间:  " + Ts(st.StartedAt));
                    log.WriteLine("经过时间:            " + Duration(elapsedMs));
                    log.WriteLine("结束时间:  " + Ts(stoppedAt));
                    log.WriteLine("----------------");
                    log.WriteLine("    " + st.Sent + " 总计发送  ");
                    log.WriteLine("    " + st.Errors + " 无效接收 (除了超时的其它错误)                ");
                    log.WriteLine("        └ 不可达 " + st.ErrUnreachable + " / TTL过期 " + st.ErrTtl + " / 被过滤 " + st.ErrFiltered + " / 解析失败 " + st.ErrResolve + " / 权限 " + st.ErrPermission + " / 其它 " + st.ErrOther);
                    log.WriteLine("----------------");
                    log.WriteLine("    " + st.Sent + " 有效发送  ");
                    log.WriteLine("    " + st.Received + " 有效接收      ");
                    log.WriteLine("    " + st.Timeouts + " timed out (" + loss.ToString("F2") + "% 丢失)");
                    log.WriteLine("Ping 最小值  " + (st.Min == int.MaxValue ? 0 : st.Min) + "ms, 最大值  " + st.Max + "ms, 平均值  " + st.Avg.ToString("F2") + "ms");
                    log.WriteLine("抖动  " + (st.JitterCount > 0 ? (st.JitterSum / st.JitterCount).ToString("F2") : "-") + "ms, 标准差  " + (st.StdDev.HasValue ? st.StdDev.Value.ToString("F2") : "-") + "ms");
                    log.WriteLine("P50 " + (st.P50 ?? (object)"-") + "ms, P90 " + (st.P90 ?? (object)"-") + "ms, P95 " + (st.P95 ?? (object)"-") + "ms, P99 " + (st.P99 ?? (object)"-") + "ms");
                    log.WriteLine("==============================================================================");
                    log.Dispose();
                }
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", stopReason }, { "logPath", logPath } });
            }
        }
    }

    /* 迷你悬浮面板：只显示 丢包 / 平均延迟，供挂机监测时置顶查看（无动画、无重绘特效）。 */
    public class MiniForm : Form
    {
        private readonly Label hostLabel;
        private readonly Label lossValue;
        private readonly Label rttValue;

        public MiniForm()
        {
            FormBorderStyle = FormBorderStyle.None;
            TopMost = true;
            ShowInTaskbar = false;
            StartPosition = FormStartPosition.Manual;
            Size = new Size(230, 104);
            BackColor = Color.FromArgb(15, 23, 42);
            var wa = Screen.PrimaryScreen.WorkingArea;
            Location = new Point(wa.Right - Width - 24, wa.Top + 24);

            var title = new Label();
            title.Text = "ATKKPING · 迷你";
            title.ForeColor = Color.FromArgb(148, 163, 184);
            title.Font = new Font("Segoe UI", 8f);
            title.Location = new Point(12, 8);
            title.AutoSize = true;

            hostLabel = new Label();
            hostLabel.Text = "未开始";
            hostLabel.ForeColor = Color.FromArgb(226, 232, 240);
            hostLabel.Font = new Font("Consolas", 9f);
            hostLabel.Location = new Point(12, 26);
            hostLabel.Size = new Size(200, 18);

            lossValue = new Label();
            lossValue.Text = "--";
            lossValue.ForeColor = Color.FromArgb(248, 113, 113);
            lossValue.Font = new Font("Segoe UI Semibold", 17f);
            lossValue.Location = new Point(10, 50);
            lossValue.AutoSize = true;

            rttValue = new Label();
            rttValue.Text = "--";
            rttValue.ForeColor = Color.FromArgb(96, 165, 250);
            rttValue.Font = new Font("Segoe UI Semibold", 17f);
            rttValue.Location = new Point(118, 50);
            rttValue.AutoSize = true;

            var hint = new Label();
            hint.Text = "丢包";
            hint.ForeColor = Color.FromArgb(100, 116, 139);
            hint.Font = new Font("Segoe UI", 7.5f);
            hint.Location = new Point(12, 86);
            hint.AutoSize = true;
            var hint2 = new Label();
            hint2.Text = "平均延迟";
            hint2.ForeColor = Color.FromArgb(100, 116, 139);
            hint2.Font = new Font("Segoe UI", 7.5f);
            hint2.Location = new Point(120, 86);
            hint2.AutoSize = true;

            var close = new Label();
            close.Text = "×";
            close.ForeColor = Color.FromArgb(148, 163, 184);
            close.Font = new Font("Segoe UI", 11f);
            close.Location = new Point(204, 4);
            close.AutoSize = true;
            close.Cursor = Cursors.Hand;
            close.Click += delegate { Hide(); };

            Controls.Add(title);
            Controls.Add(hostLabel);
            Controls.Add(lossValue);
            Controls.Add(rttValue);
            Controls.Add(hint);
            Controls.Add(hint2);
            Controls.Add(close);

            MouseDown += DragStart;
            title.MouseDown += DragStart;
            hostLabel.MouseDown += DragStart;
            lossValue.MouseDown += DragStart;
            rttValue.MouseDown += DragStart;
        }

        private void DragStart(object sender, MouseEventArgs e)
        {
            if (e.Button != MouseButtons.Left) return;
            DragNative.ReleaseCapture();
            DragNative.SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);
        }

        public void UpdateValues(string host, string lossText, string rttText)
        {
            hostLabel.Text = string.IsNullOrEmpty(host) ? "未开始" : host;
            lossValue.Text = string.IsNullOrEmpty(lossText) ? "--" : lossText;
            rttValue.Text = string.IsNullOrEmpty(rttText) ? "--" : rttText;
        }
    }

    public class MainForm : Form
    {
        public WebView2 WebView;
        private PingBridge bridge;
        private string wwwRoot;
        private NotifyIcon tray;
        private MiniForm mini;

        public MainForm()
        {
            Text = "AtkkPing HeroUI";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(1180, 800);
            MinimumSize = new Size(960, 620);
            /* 无边框窗口最大化会盖住任务栏，先把最大化边界夹到工作区 */
            MaximizedBounds = Screen.FromControl(this).WorkingArea;
            BackColor = Color.FromArgb(242, 245, 250);
            ForeColor = Color.FromArgb(15, 23, 42);
            ShowIcon = true;
            DoubleBuffered = true;
            var iconPath = Path.Combine(PingBridge.RuntimeDir(), "app.ico");
            if (File.Exists(iconPath)) Icon = new Icon(iconPath);
            wwwRoot = Path.Combine(PingBridge.RuntimeDir(), "wwwroot");
            bridge = new PingBridge(this);
            WebView = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(242, 245, 250) };
            Controls.Add(WebView);
            Load += (s, e) => ApplySavedBounds();
            bool lastMaximized = false;
            Resize += (s, e) =>
            {
                bool max = WindowState == FormWindowState.Maximized;
                if (!max) MaximizedBounds = Screen.FromControl(this).WorkingArea;
                ApplyWindowShape(max);
                if (max != lastMaximized) { lastMaximized = max; bridge.NotifyMaximized(max); }
            };
            Load += async (s, e) =>
            {
                try
                {
                    var userData = Path.Combine(PingBridge.RuntimeDir(), ".webview2");
                    var env = await CoreWebView2Environment.CreateAsync(null, userData);
                    await WebView.EnsureCoreWebView2Async(env);
                    var settings = WebView.CoreWebView2.Settings;
                    settings.AreDefaultContextMenusEnabled = false;
                    settings.IsZoomControlEnabled = false;
                    settings.AreBrowserAcceleratorKeysEnabled = false;
                    settings.IsStatusBarEnabled = false;
                    WebView.CoreWebView2.AddHostObjectToScript("atkk", bridge);
                    WebView.CoreWebView2.WebMessageReceived += (s3, e3) =>
                    {
                        try
                        {
                            string msg = e3.TryGetWebMessageAsString();
                            if (msg == "atkk-drag")
                            {
                                DragNative.ReleaseCapture();
                                DragNative.SendMessage(Handle, 0xA1, (IntPtr)2, IntPtr.Zero);
                            }
                            else if (msg == "atkk-max")
                            {
                                WindowState = WindowState == FormWindowState.Maximized ? FormWindowState.Normal : FormWindowState.Maximized;
                            }
                            else if (msg != null && msg.StartsWith("atkk-resize:"))
                            {
                                /* WebView2 铺满整个客户区，边缘的 WM_NCHITTEST 到不了 Form，
                                   改由前端命中边缘后回报命中码，这里再走系统的非客户区拖拽。 */
                                int ht = 0;
                                try { ht = Convert.ToInt32(msg.Substring(12)); } catch { }
                                if (ht >= 10 && ht <= 17)
                                {
                                    DragNative.ReleaseCapture();
                                    DragNative.SendMessage(Handle, 0xA1, (IntPtr)ht, IntPtr.Zero);
                                }
                            }
                        }
                        catch { }
                    };
                    WebView.CoreWebView2.SetVirtualHostNameToFolderMapping("atkkping.local", wwwRoot, CoreWebView2HostResourceAccessKind.Allow);
                    WebView.CoreWebView2.Navigate("http://atkkping.local/index.html");
                    WebView.CoreWebView2.NavigationCompleted += async (s4, e4) =>
                    {
                        try
                        {
                            var tab = Environment.GetEnvironmentVariable("ATKK_TAB");
                            if (!string.IsNullOrEmpty(tab))
                            {
                                await WebView.CoreWebView2.ExecuteScriptAsync("(function(){var bs=[].slice.call(document.querySelectorAll('button'));var b=bs.find(function(x){return x.textContent.indexOf('" + tab + "')>=0;});if(b){b.click();}})();");
                            }
                        }
                        catch { }
                    };
                }
                catch (Exception ex)
                {
                    File.WriteAllText(Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "startup-error.log"), ex.ToString());
                    MessageBox.Show("WebView2 初始化失败: " + ex.Message, "AtkkPing HeroUI");
                }
            };
            FormClosing += (s, e) => { try { bridge.Dispose(); } catch { } SaveBounds(); };
        }

        /* ---------------- 托盘与迷你面板 ---------------- */
        private void EnsureTray()
        {
            if (tray != null) return;
            tray = new NotifyIcon();
            tray.Icon = Icon != null ? Icon : SystemIcons.Application;
            tray.Text = "AtkkPing HeroUI";
            tray.Visible = true;
            var menu = new ContextMenuStrip();
            menu.Items.Add("显示主窗口", null, delegate { ShowMain(); });
            menu.Items.Add("迷你面板", null, delegate { ToggleMini(true); });
            menu.Items.Add(new ToolStripSeparator());
            menu.Items.Add("退出", null, delegate { try { Close(); } catch { } });
            tray.ContextMenuStrip = menu;
            tray.DoubleClick += delegate { ShowMain(); };
        }

        public void NotifyAlert(string title, string message)
        {
            try
            {
                EnsureTray();
                tray.BalloonTipTitle = title;
                tray.BalloonTipText = message;
                tray.BalloonTipIcon = ToolTipIcon.Warning;
                tray.ShowBalloonTip(5000);
            }
            catch { }
        }

        public void ShowMain()
        {
            try
            {
                Show();
                WindowState = FormWindowState.Normal;
                Activate();
            }
            catch { }
        }

        public void ToggleMini(bool show)
        {
            try
            {
                if (show)
                {
                    if (mini == null || mini.IsDisposed)
                    {
                        mini = new MiniForm();
                        mini.FormClosed += delegate { mini = null; };
                        mini.Show();
                    }
                    else { mini.Show(); mini.BringToFront(); }
                }
                else if (mini != null && !mini.IsDisposed)
                {
                    mini.Hide();
                }
            }
            catch { }
        }

        public void UpdateMini(string host, string lossText, string rttText)
        {
            try { if (mini != null && !mini.IsDisposed) mini.UpdateValues(host, lossText, rttText); } catch { }
        }

        private void ApplySavedBounds()
        {
            try
            {
                var root = PingBridge.ReadSettingsFile();
                object uiObj;
                if (!root.TryGetValue("window", out uiObj)) return;
                var ui = uiObj as Dictionary<string, object>;
                if (ui == null) return;
                int x = GetInt(ui, "x", int.MinValue), y = GetInt(ui, "y", int.MinValue);
                int w = GetInt(ui, "w", 1180), h = GetInt(ui, "h", 800);
                bool max = GetBool(ui, "max", false);
                if (w < MinimumSize.Width || h < MinimumSize.Height) return;
                var screen = Screen.FromPoint(new Point(x == int.MinValue ? Cursor.Position.X : x, y == int.MinValue ? Cursor.Position.Y : y));
                var wa = screen.WorkingArea;
                var target = new Rectangle(x, y, w, h);
                if (x == int.MinValue || y == int.MinValue || !wa.IntersectsWith(target))
                    target = new Rectangle(wa.X + (wa.Width - w) / 2, wa.Y + (wa.Height - h) / 2, w, h);
                Bounds = target;
                if (max) WindowState = FormWindowState.Maximized;
            }
            catch { }
            ApplyWindowShape(WindowState == FormWindowState.Maximized);
        }

        private void SaveBounds()
        {
            try
            {
                var root = PingBridge.ReadSettingsFile();
                var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                root["window"] = new Dictionary<string, object>
                {
                    { "x", b.X }, { "y", b.Y }, { "w", b.Width }, { "h", b.Height },
                    { "max", WindowState == FormWindowState.Maximized }
                };
                PingBridge.WriteSettingsFile(root);
            }
            catch { }
        }

        private static int GetInt(Dictionary<string, object> d, string key, int fallback)
        {
            try { if (d.ContainsKey(key) && d[key] != null) return Convert.ToInt32(d[key]); } catch { }
            return fallback;
        }

        private static bool GetBool(Dictionary<string, object> d, string key, bool fallback)
        {
            try { if (d.ContainsKey(key) && d[key] != null) return Convert.ToBoolean(d[key]); } catch { }
            return fallback;
        }

        private void ApplyWindowShape(bool maximized)
        {
            try
            {
                int pref = 2; // DWMWCP_ROUND
                DragNative.DwmSetWindowAttribute(Handle, 33, ref pref, sizeof(int));
            }
            catch { }
            if (maximized)
            {
                Region = null;
                return;
            }
            try
            {
                int r = 16;
                var path = new GraphicsPath();
                int d = r * 2;
                int w = Width, h = Height;
                if (w <= d || h <= d) { Region = null; return; }
                path.AddArc(0, 0, d, d, 180, 90);
                path.AddArc(w - d, 0, d, d, 270, 90);
                path.AddArc(w - d, h - d, d, d, 0, 90);
                path.AddArc(0, h - d, d, d, 90, 90);
                path.CloseFigure();
                Region = new Region(path);
            }
            catch { }
        }

        protected override void WndProc(ref Message m)
        {
            const int WM_NCHITTEST = 0x0084;
            if (m.Msg == WM_NCHITTEST && WindowState == FormWindowState.Normal)
            {
                base.WndProc(ref m);
                if ((int)m.Result == 1) // HTCLIENT -> 自定义无边框窗口的可缩放边缘
                {
                    int grip = 7;
                    Point p = PointToClient(Cursor.Position);
                    bool left = p.X <= grip;
                    bool right = p.X >= ClientSize.Width - grip;
                    bool top = p.Y <= grip;
                    bool bottom = p.Y >= ClientSize.Height - grip;
                    if (top && left) m.Result = (IntPtr)13;
                    else if (top && right) m.Result = (IntPtr)14;
                    else if (bottom && left) m.Result = (IntPtr)16;
                    else if (bottom && right) m.Result = (IntPtr)17;
                    else if (left) m.Result = (IntPtr)10;
                    else if (right) m.Result = (IntPtr)11;
                    else if (top) m.Result = (IntPtr)12;
                    else if (bottom) m.Result = (IntPtr)15;
                }
                return;
            }
            base.WndProc(ref m);
        }
    }

    internal static class Program
    {
        [STAThread]
        /* ---------------- 命令行模式 ----------------
           AtkkPing-HeroUI.exe --cli -h 8.8.8.8 -n 10 -i 1000 -o out.csv [-m icmp|mtr|tcptrace|udptrace] [-p port]
           便于计划任务 / 监控脚本调用，不创建任何窗口。 */
        internal static int RunCli(string[] args)
        {
            string host = null, outFile = null, mode = "icmp", reqPath = "/";
            bool insecure = false;
            int count = 4, interval = 1000, timeout = 1000, maxHops = 30, port = 0;
            try
            {
                for (int i = 1; i < args.Length; i++)
                {
                    string a = args[i];
                    if (a == "-h" || a == "--host") { host = args[++i]; }
                    else if (a == "-n" || a == "--count") { count = Convert.ToInt32(args[++i]); }
                    else if (a == "-i" || a == "--interval") { interval = Convert.ToInt32(args[++i]); }
                    else if (a == "-t" || a == "--timeout") { timeout = Convert.ToInt32(args[++i]); }
                    else if (a == "-m" || a == "--mode") { mode = args[++i]; }
                    else if (a == "-o" || a == "--out") { outFile = args[++i]; }
                    else if (a == "--hops") { maxHops = Convert.ToInt32(args[++i]); }
                    else if (a == "-p" || a == "--port") { port = Convert.ToInt32(args[++i]); }
                    else if (a == "--path") { reqPath = args[++i]; }
                    else if (a == "--insecure") { insecure = true; }
                }
            }
            catch { Console.Error.WriteLine("参数解析失败"); return 64; }
            if (string.IsNullOrWhiteSpace(host)) { Console.Error.WriteLine("缺少 -h <host>"); return 64; }

            var sb = new StringBuilder();
            sb.AppendLine("time,seq,target,address,rtt_ms,status,category,message");
            int okCount = 0, sent = 0;

            if (mode == "http" || mode == "https")
            {
                var pb = new PingBridge(null);
                var cfg = new Dictionary<string, object>
                {
                    { "mode", mode }, { "host", host },
                    { "port", port > 0 ? port : (mode == "https" ? 443 : 80) },
                    { "path", string.IsNullOrEmpty(reqPath) ? "/" : reqPath },
                    { "timeout", timeout }, { "count", count }, { "interval", interval },
                    { "tlsInsecure", insecure }, { "forever", false }
                };
                pb.RunHttpHeadless(cfg);
                pb.CliRecordStats(out sent, out okCount);
                sb.Append(pb.CliCsvRows());
            }
            if (mode == "mtr" || mode == "tcptrace" || mode == "udptrace")
            {
                var pb = new PingBridge(null);
                var traceCfg = new Dictionary<string, object>
                {
                    { "host", host },
                    { "proto", mode == "tcptrace" ? "tcp" : (mode == "udptrace" ? "udp" : "icmp") },
                    { "port", port > 0 ? port : (mode == "tcptrace" ? 443 : 33434) },
                    { "count", 1 }, { "maxHops", maxHops }, { "timeout", timeout },
                    { "interval", interval }, { "probesPerHop", 1 }, { "resolveNames", true }
                };
                PingBridge.CliEcho = true;
                try { pb.RunMtrHeadless(traceCfg); }
                finally { PingBridge.CliEcho = false; }
                pb.CliRecordStats(out sent, out okCount);
                sb.Append(pb.CliCsvRows());
            }
            else
            {
                for (int i = 1; i <= count; i++)
                {
                    uint status; uint rtt; int rt, rb; string addr, err;
                    PingBridge.Echo(host, timeout, 128, false, 32, out status, out rtt, out rt, out rb, out addr, out err);
                    sent++;
                    bool ok = status == 0u;
                    if (ok) okCount++;
                    Console.WriteLine(string.Format("#{0} {1} {2}", i, addr, ok ? (rtt + " ms") : err));
                    sb.AppendLine(string.Join(",", new string[] {
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss.fff"), i.ToString(), host, addr,
                        ok ? rtt.ToString() : "", status.ToString(),
                        ok ? "ok" : (status == 11010u ? "timeout" : "other"), ok ? "Reply" : err.Replace(",", "，")
                    }));
                    if (i < count) Thread.Sleep(Math.Max(1, interval));
                }
            }

            if (!string.IsNullOrEmpty(outFile))
            {
                if (!Path.IsPathRooted(outFile))
                {
                    string origCwd = Environment.GetEnvironmentVariable("ATKKPING_ORIG_CWD");
                    if (!string.IsNullOrEmpty(origCwd) && Directory.Exists(origCwd))
                        outFile = Path.Combine(origCwd, outFile);
                }
                try { File.WriteAllText(outFile, sb.ToString(), new UTF8Encoding(true)); Console.WriteLine("已写入 " + outFile); }
                catch (Exception ex) { Console.Error.WriteLine("写文件失败: " + ex.Message); return 74; }
            }
            /* Phase 3 · CLI 退出前等在途告警发送（有界 5 秒，超时只记日志、不改退出码）。
               现状：CLI 各模式都不触发 MaybeAlert（无 --alert 参数，RunHttp / RunMtr /
               直跑 ICMP 都不带 alertCfg），所以这一步目前是空操作；一旦以后 CLI 接了
               告警，这里保证发送先落袋、进程再退出，而不是被 Environment.Exit 截断。 */
            if (!PingBridge.FlushAlertSends(5000))
                Console.Error.WriteLine("警告：告警发送未在 5 秒内完成，进程仍将退出。");
            return (sent > 0 && okCount == 0) ? 2 : 0;
        }

        private static void Main(string[] args)
        {
            NetBootstrap.EnableModernTls();
            if (args.Length > 0 && (args[0] == "--cli" || args[0] == "-cli" || args[0] == "/cli"))
            {
                Environment.Exit(RunCli(args));
                return;
            }
            bool createdNew;
            using (var mutex = new Mutex(true, "Global\\AtkkPingHeroUI_SingleInstance_v1", out createdNew))
            {
                if (!createdNew)
                {
                    MessageBox.Show("AtkkPing HeroUI 已在运行中。", "AtkkPing HeroUI", MessageBoxButtons.OK, MessageBoxIcon.Information);
                    return;
                }
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            /* 崩溃留痕：以前未处理异常直接闪退，用户只看到窗口没了 */
            Application.ThreadException += delegate(object sender, System.Threading.ThreadExceptionEventArgs e)
            {
                PingBridge.Note("ThreadException", e.Exception);
            };
            AppDomain.CurrentDomain.UnhandledException += delegate(object sender, UnhandledExceptionEventArgs e)
            {
                PingBridge.Note("UnhandledException", e.ExceptionObject as Exception ?? new Exception("unknown"));
            };
            Application.Run(new MainForm());
            }
        }
    }
}
