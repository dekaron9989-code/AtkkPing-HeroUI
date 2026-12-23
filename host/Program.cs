using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace AtkkPingHeroUI
{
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

    [ComVisible(true)]
    [ClassInterface(ClassInterfaceType.AutoDispatch)]
    public class PingBridge
    {
        private readonly MainForm form;
        private readonly JavaScriptSerializer json = new JavaScriptSerializer();
        private readonly string settingsPath;
        private readonly object helperLock = new object();
        private Process helperProc;
        private string helperError = "";
        private Thread worker;
        private volatile bool stopRequested;

        public PingBridge(MainForm form)
        {
            this.form = form;
            settingsPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "AtkkPingHeroUI", "settings.json");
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

        public static string RuntimeDir()
        {
            var env = Environment.GetEnvironmentVariable("ATKKPING_ROOT");
            return string.IsNullOrEmpty(env) ? Path.GetDirectoryName(Application.ExecutablePath) : env;
        }

        public string ExeDir()
        {
            return RuntimeDir();
        }

        public string Version() { return "1.0.0"; }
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
        public void Stop() { stopRequested = true; }

        public void OpenLogFolder()
        {
            try { Process.Start(new ProcessStartInfo("explorer.exe", "\"" + ExeDir() + "\"") { UseShellExecute = true }); } catch { }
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

        public string LoadConfig()
        {
            try { if (File.Exists(settingsPath)) return File.ReadAllText(settingsPath, Encoding.UTF8); } catch { }
            return "{}";
        }

        public void SaveConfig(string configJson)
        {
            try
            {
                Directory.CreateDirectory(Path.GetDirectoryName(settingsPath));
                File.WriteAllText(settingsPath, configJson, new UTF8Encoding(false));
            }
            catch { }
        }

        private void Emit(string type, object payload)
        {
            if (form == null || form.IsDisposed) return;
            var dict = new Dictionary<string, object> { { "type", type } };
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
                int from = GetInt(cfg, "rangeFrom", 0);
                int to = GetInt(cfg, "rangeTo", 1472);
                if (from < 1 || from > 999 || to < 1 || to > 999) return "Choose Data size between 1 and 999.";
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
            var err = Validate(cfg);
            if (err != null) return json.Serialize(new Dictionary<string, object> { { "ok", false }, { "error", err } });
            stopRequested = true;
            if (worker != null && worker.IsAlive) worker.Join(300);
            stopRequested = false;
            worker = new Thread(delegate() { RunPing(cfg); });
            worker.IsBackground = true;
            worker.Start();
            return "{\"ok\":true}";
        }

        private static string Pad(int n, int width) { return n.ToString().PadLeft(width, '0'); }
        private static string Ts(DateTime d)
        {
            return string.Format("{0}/{1}/{2} {3}:{4}:{5}", d.Year, Pad(d.Month, 2), Pad(d.Day, 2), Pad(d.Hour, 2), Pad(d.Minute, 2), Pad(d.Second, 2));
        }
        private static string ShortTs(DateTime d)
        {
            return string.Format("{0}/{1} {2}:{3}:{4}", Pad(d.Month, 2), Pad(d.Day, 2), Pad(d.Hour, 2), Pad(d.Minute, 2), Pad(d.Second, 2));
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
                case 11050: return "General failure.";
                default: return "Unknown error code= " + code;
            }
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

        private static Dictionary<string, object> EchoDirect(string host, int timeout, byte ttl, bool df, int size, out uint status, out uint rtt, out int replyTtl, out int replyBytes, out string address, out string error)
        {
            status = 11003; rtt = 0; replyTtl = 0; replyBytes = 0; address = ""; error = "";
            uint dest;
            try
            {
                var ips = Dns.GetHostAddresses(host);
                var ipv4 = ips.FirstOrDefault(i => i.AddressFamily == AddressFamily.InterNetwork);
                if (ipv4 == null) { error = "无法解析目标主机 " + host + " (code=11003)"; return null; }
                dest = BitConverter.ToUInt32(ipv4.GetAddressBytes(), 0);
            }
            catch { error = "无法解析目标主机 " + host + " (code=11003)"; return null; }

            IntPtr icmp = IcmpNative.IcmpCreateFile();
            if (icmp == IntPtr.Zero || icmp == new IntPtr(-1)) { error = "IcmpCreateFile failed"; return null; }
            int replySize = Marshal.SizeOf(typeof(ICMP_ECHO_REPLY)) + 8 + size;
            IntPtr req = Marshal.AllocHGlobal(Math.Max(1, size));
            IntPtr replyBuf = Marshal.AllocHGlobal(replySize);
            try
            {
                if (size > 0)
                {
                    var buf = new byte[size];
                    const string chars = "abcdefghijklmnopqrstuvwxyz0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
                    for (int i = 0; i < size; i++) buf[i] = (byte)chars[i % chars.Length];
                    Marshal.Copy(buf, 0, req, size);
                }
                var opt = new IP_OPTION_INFORMATION { Ttl = ttl, Tos = 0, Flags = (byte)(df ? 2 : 0), OptionsSize = 0, OptionsData = IntPtr.Zero };
                uint count = IcmpNative.IcmpSendEcho(icmp, dest, req, (ushort)size, ref opt, replyBuf, (uint)replySize, (uint)timeout);
                if (count > 0)
                {
                    var rep = (ICMP_ECHO_REPLY)Marshal.PtrToStructure(replyBuf, typeof(ICMP_ECHO_REPLY));
                    status = rep.Status; rtt = rep.RoundTripTime; replyTtl = rep.Options.Ttl; replyBytes = rep.DataSize;
                    address = string.Join(".", BitConverter.GetBytes(rep.Address).Select(b => b.ToString()));
                    error = StatusText(status);
                    return new Dictionary<string, object> { { "ok", status == 0 }, { "timedOut", status == 11010 }, { "status", status }, { "error", error }, { "size", size } };
                }
                status = (uint)Marshal.GetLastWin32Error();
                error = status == 5 ? "系统拒绝了当前进程的 ICMP 请求" : "IcmpSendEcho failed (code=" + status + ")";
                return new Dictionary<string, object> { { "ok", false }, { "timedOut", false }, { "status", status }, { "error", error }, { "size", size } };
            }
            finally
            {
                Marshal.FreeHGlobal(replyBuf);
                Marshal.FreeHGlobal(req);
                IcmpNative.IcmpCloseHandle(icmp);
            }
        }

        private static Dictionary<string, object> Echo(string host, int timeout, byte ttl, bool df, int size, out uint status, out uint rtt, out int replyTtl, out int replyBytes, out string address, out string error)
        {
            uint s2 = 11003, r2 = 0; int t2 = 0, b2 = 0; string a2 = "", e2 = "";
            var direct = EchoDirect(host, timeout, ttl, df, size, out status, out rtt, out replyTtl, out replyBytes, out address, out error);
            if (direct != null && GetBool(direct, "ok", false)) return direct;

            var req = new Dictionary<string, object>
            {
                { "cmd", "ping" }, { "host", host }, { "timeout", timeout },
                { "ttl", (int)ttl }, { "df", df }, { "size", size }
            };
            var js = new JavaScriptSerializer();
            string line = CallHelper(req);
            if (!string.IsNullOrEmpty(line))
            {
                try
                {
                    var res = js.Deserialize<Dictionary<string, object>>(line);
                    if (res != null)
                    {
                        bool ok = GetBool(res, "ok", false);
                        bool timedOut = GetBool(res, "timedOut", false);
                        if (ok || timedOut)
                        {
                            status = (uint)GetInt(res, "status", 11050);
                            rtt = (uint)GetInt(res, "rtt", 0);
                            replyTtl = GetInt(res, "ttl", 0);
                            replyBytes = GetInt(res, "bytes", 0);
                            address = GetStr(res, "address", "");
                            error = GetStr(res, "error", "");
                            res["size"] = size;
                            return res;
                        }
                    }
                }
                catch { }
            }
            if (direct != null) return direct;
            error = error ?? "";
            return new Dictionary<string, object> { { "ok", false }, { "timedOut", false }, { "status", status }, { "error", error }, { "size", size } };
        }

        private void RunPing(Dictionary<string, object> cfg)
        {
            string host = GetStr(cfg, "host", "").Trim();
            int interval = GetInt(cfg, "interval", 1000);
            int timeout = interval;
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
            string logMode = GetStr(logSettings, "mode", "small");
            bool recordTooLate = GetBool(logSettings, "recordTooLate", false);
            int overPct = GetInt(logSettings, "overAveragePct", 50);
            bool logFileEnabled = logEnabled && GetBool(logSettings, "enabled", true);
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
                    logPath = Path.Combine(ExeDir(), stamp + "from" + safe(GetLocalIp()) + "to" + safe(host) + ".txt");
                    log = new StreamWriter(new FileStream(logPath, FileMode.Append, FileAccess.Write, FileShare.Read), new UTF8Encoding(false));
                    log.WriteLine(Ts(now) + " ");
                    log.WriteLine("---- 本文件由 AtkkPing.exe 创建 -----");
                    log.WriteLine("Ping from " + GetLocalIp() + " to " + host);
                    log.WriteLine("==============================================================================");
                    log.Flush();
                }
                catch
                {
                    Emit("line", new Dictionary<string, object> { { "line", "Cannot create log file.  Log mode is going to DISABLE automatically." }, { "level", "warn" }, { "seq", null }, { "rtt", null }, { "size", null } });
                    log = null;
                }
            }

            int sent = 0, received = 0, timeouts = 0, errors = 0, consecutiveTimeouts = 0, totalTimeouts = 0;
            int min = int.MaxValue, max = 0;
            double sum = 0, avg = 0;
            var startedAt = DateTime.Now;
            string stopReason = "completed";

            Action<string, string, int?, int?, int?, bool> pushLine = delegate(string line, string level, int? seq, int? rtt, int? size, bool tooLate)
            {
                Emit("line", new Dictionary<string, object> { { "line", line }, { "level", level }, { "seq", seq }, { "rtt", rtt }, { "size", size }, { "tooLate", tooLate } });
            };
            Action pushStats = delegate
            {
                var stats = new Dictionary<string, object>
                {
                    { "sent", sent }, { "received", received }, { "timeouts", timeouts }, { "errors", errors },
                    { "loss", sent > 0 ? (sent - received) * 100.0 / sent : 0.0 },
                    { "min", received > 0 ? (object)min : null }, { "max", received > 0 ? (object)max : null },
                    { "avg", received > 0 ? (object)avg : null },
                    { "start", Ts(startedAt) }, { "elapsed", Elapsed((long)(DateTime.Now - startedAt).TotalMilliseconds) }, { "stop", "--" }
                };
                Emit("stats", new Dictionary<string, object> { { "stats", stats } });
            };
            Action<string> writeLog = delegate(string line)
            {
                if (log != null) { log.WriteLine(ShortTs(DateTime.Now) + " " + line); log.Flush(); }
            };

            Emit("status", new Dictionary<string, object> { { "status", "running" }, { "logPath", logPath } });
            pushStats();
            string header = string.Format("Ping to {0} with {1} bytes of data and {2} of TTL:", host, fixedSize, ttl);
            pushLine(header, "header", null, null, null, false);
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
                    var res = Echo(host, timeout, ttl, df, size, out status, out rtt, out replyTtl, out replyBytes, out address, out error);
                    sent++;
                    bool ok = GetBool(res, "ok", false);
                    bool timedOut = GetBool(res, "timedOut", false);

                    if (ok)
                    {
                        int r = (int)rtt;
                        received++;
                        sum += r;
                        if (r < min) min = r;
                        if (r > max) max = r;
                        avg = sum / received;
                        consecutiveTimeouts = 0;
                        string rttText = r < 1 ? "time<1ms" : "time=" + r + "ms";
                        bool tooLate = recordTooLate && avg > 0 && r > avg * (1 + overPct / 100.0);
                        bool isMin = r == min;
                        bool isMax = r == max && received > 1;
                        string line = string.Format("#{0} Reply {1} bytes from {2}: {3} TTL={4}", seq, replyBytes, address, rttText, replyTtl);
                        if (tooLate) line += " (" + avg.ToString("F2") + "ms 平均值 的超额)";
                        pushLine(line, tooLate ? "latelate" : "reply", seq, r, size, tooLate);
                        if (log != null)
                        {
                            string tag = tooLate ? "TooLate " : isMin ? "PingMin " : isMax ? "PingMax " : "";
                            string full = tag + string.Format("#{0} Reply {1} bytes from {2}: {3} TTL={4}, ave={5:F2}ms", seq, replyBytes, address, rttText, replyTtl, avg);
                            if (logMode == "full") writeLog(full);
                            else if (logMode == "small" && (isMin || isMax || tooLate)) writeLog(full);
                        }
                    }
                    else if (timedOut)
                    {
                        timeouts++; totalTimeouts++; consecutiveTimeouts++;
                        string line = string.Format("    #{0} timed out ({1}ms)", seq, timeout);
                        pushLine(line, "timeout", seq, null, size, false);
                        if (log != null && (logMode == "full" || logMode == "error")) writeLog(line);
                    }
                    else
                    {
                        errors++; consecutiveTimeouts = 0;
                        string line = string.Format("#{0} *****({1} bytes) {2}", seq, size, error);
                        pushLine(line, "error", seq, null, size, false);
                        if (log != null) writeLog(line);
                        if (stopOnError) { stopReason = "error"; break; }
                    }

                    pushStats();

                    if (GetBool(stopOn, "enabled", false))
                    {
                        int target = GetInt(stopOn, "count", 1);
                        bool hit = GetStr(stopOn, "mode", "total") == "consecutive" ? consecutiveTimeouts >= target : totalTimeouts >= target;
                        if (hit) { stopReason = "timeout-stop"; break; }
                    }
                    if (GetBool(stopAfter, "enabled", false) && (DateTime.Now - startedAt).TotalSeconds >= GetInt(stopAfter, "seconds", 4))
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
                long elapsedMs = (long)(stoppedAt - startedAt).TotalMilliseconds;
                double loss = sent > 0 ? (sent - received) * 100.0 / sent : 0;
                Emit("stats", new Dictionary<string, object>
                {
                    { "stats", new Dictionary<string, object>
                        {
                            { "sent", sent }, { "received", received }, { "timeouts", timeouts }, { "errors", errors },
                            { "loss", loss }, { "min", received > 0 ? (object)min : null }, { "max", received > 0 ? (object)max : null },
                            { "avg", received > 0 ? (object)avg : null }, { "start", Ts(startedAt) },
                            { "elapsed", Elapsed(elapsedMs) }, { "stop", Ts(stoppedAt) }
                        }
                    }
                });
                string summary = string.Format("=== {0} 有效发送,   {1} 接收,     {2:F2}% 丢失, {3:F2}ms 平均值  ===", sent, received, loss, avg);
                pushLine(summary, "summary", null, null, null, false);
                if (log != null)
                {
                    log.WriteLine();
                    log.WriteLine(ShortTs(stoppedAt) + "         " + summary);
                    log.WriteLine("--- 结果 & 统计信息 ------------------------------------------------------");
                    log.WriteLine("开始时间:  " + Ts(startedAt));
                    log.WriteLine("经过时间:            " + Duration(elapsedMs));
                    log.WriteLine("结束时间:  " + Ts(stoppedAt));
                    log.WriteLine("----------------");
                    log.WriteLine("    " + sent + " 总计发送  ");
                    log.WriteLine("    " + errors + " 无效接收 (除了超时的其它错误)                ");
                    log.WriteLine("----------------");
                    log.WriteLine("    " + sent + " 有效发送  ");
                    log.WriteLine("    " + received + " 有效接收      ");
                    log.WriteLine("    " + timeouts + " timed out (" + loss.ToString("F2") + "% 丢失)");
                    log.WriteLine("Ping 最小值  " + (min == int.MaxValue ? 0 : min) + "ms, 最大值  " + max + "ms, 平均值  " + avg.ToString("F2") + "ms");
                    log.WriteLine("==============================================================================");
                    log.Dispose();
                }
                Emit("status", new Dictionary<string, object> { { "status", "stopped" }, { "reason", stopReason }, { "logPath", logPath } });
            }
        }
    }

    public class MainForm : Form
    {
        public WebView2 WebView;
        private PingBridge bridge;
        private string wwwRoot;

        public MainForm()
        {
            Text = "AtkkPing HeroUI";
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.CenterScreen;
            Size = new Size(600, 960);
            MinimumSize = new Size(600, 960);
            MaximumSize = new Size(600, 960);
            BackColor = Color.FromArgb(242, 245, 250);
            ForeColor = Color.FromArgb(15, 23, 42);
            ShowIcon = true;
            var iconPath = Path.Combine(PingBridge.RuntimeDir(), "app.ico");
            if (File.Exists(iconPath)) Icon = new Icon(iconPath);
            wwwRoot = Path.Combine(PingBridge.RuntimeDir(), "wwwroot");
            bridge = new PingBridge(this);
            WebView = new WebView2 { Dock = DockStyle.Fill, DefaultBackgroundColor = Color.FromArgb(242, 245, 250) };
            Controls.Add(WebView);
            Load += (s, e) => ApplyWindowShape();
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
                        }
                        catch { }
                    };
                    WebView.CoreWebView2.SetVirtualHostNameToFolderMapping("atkkping.local", wwwRoot, CoreWebView2HostResourceAccessKind.Allow);
                    WebView.CoreWebView2.Navigate("http://atkkping.local/index.html");
                }
                catch (Exception ex)
                {
                    File.WriteAllText(Path.Combine(Path.GetDirectoryName(Application.ExecutablePath), "startup-error.log"), ex.ToString());
                    MessageBox.Show("WebView2 初始化失败: " + ex.Message, "AtkkPing HeroUI");
                }
            };
            FormClosing += (s, e) => { try { bridge.Dispose(); } catch { } };
        }

        private void ApplyWindowShape()
        {
            try
            {
                int pref = 2; // DWMWCP_ROUND
                DragNative.DwmSetWindowAttribute(Handle, 33, ref pref, sizeof(int));
            }
            catch { }
            try
            {
                int r = 18;
                var path = new GraphicsPath();
                int d = r * 2;
                path.AddArc(0, 0, d, d, 180, 90);
                path.AddArc(Width - d, 0, d, d, 270, 90);
                path.AddArc(Width - d, Height - d, d, d, 0, 90);
                path.AddArc(0, Height - d, d, d, 90, 90);
                path.CloseFigure();
                Region = new Region(path);
            }
            catch { }
        }
    }

    internal static class Program
    {
        [STAThread]
        private static void Main(string[] args)
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm());
        }
    }
}
