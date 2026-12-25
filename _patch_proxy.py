# -*- coding: utf-8 -*-
"""修下载卡死：.NET 的 DefaultWebProxy 在本机解析为空（实际直连），而直连 GitHub 只有 ~5KB/s。
改为自己读 WinINET 代理设置，并且只对 GitHub 相关域名走代理，避免影响其它网络功能。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")

start = "    /* .NET Framework 4.x 的 ServicePointManager 默认只协商到 TLS1.0"
end = "    internal static class NetBootstrap"
i = h.find(start)
assert i > 0
j = h.find("        }\n    }\n", h.find("internal static void EnableModernTls", i))
assert j > i
block_end = j + len("        }\n    }\n")

new_block = r'''    /* .NET Framework 4.x 的 ServicePointManager 默认只协商到 TLS1.0，GitHub 早已停用；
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
            try { ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072; }
            catch { }
            try { ServicePointManager.Expect100Continue = false; }
            catch { }
            try { ServicePointManager.DefaultConnectionLimit = 8; }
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
'''

h = h[:i] + new_block + h[block_end:]

# 下载的读超时收紧：20s 没有任何数据直接失败，别让界面卡十几天
h = h.replace('''                    req.Timeout = 20000;
                    req.ReadWriteTimeout = 60000;
                    req.UserAgent = "AtkkPing-HeroUI/" + Version();''',
'''                    req.Timeout = 20000;
                    req.ReadWriteTimeout = 20000;
                    req.UserAgent = "AtkkPing-HeroUI/" + Version();''', 1)

io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("proxy patch done")
