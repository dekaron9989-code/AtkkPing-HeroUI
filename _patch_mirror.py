# -*- coding: utf-8 -*-
"""下载加速：多源（系统代理 / 多个 GitHub 镜像 / 直连）先并发测速，再按速度依次尝试。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")

start = "        public void DownloadUpdateAsync(string url, string requestId)"
end = "        /* 用批处理替换正在运行的 exe 再重启"
i = h.find(start)
j = h.find(end)
assert i > 0 and j > i, (i, j)

new = r'''        /* 国内直连 GitHub 常常只有几 KB/s。这里准备多个下载源（系统代理 / 公共镜像 / 直连），
           先并发读 64KB 测速，再按速度从快到慢依次尝试，任意一个成功即用。 */
        private static readonly string[] GithubMirrors = new string[]
        {
            "https://gh-proxy.com/",
            "https://ghproxy.net/",
            "https://ghfast.top/",
            "https://hub.gitmirror.com/",
            "https://github.moeyy.xyz/",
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

        private void DownloadOneSource(UpdateSource s, string file, string rid, long expectedSize)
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
            }
        }

        public void DownloadUpdateAsync(string url, string requestId)
        {
            string rid = requestId == null ? "" : requestId;
            string target = (url ?? "").Trim();
            Thread t = new Thread(delegate()
            {
                var res = new Dictionary<string, object> { { "requestId", rid }, { "current", Version() } };
                try
                {
                    if (target.Length == 0) throw new Exception("这个版本没提供 exe 资产，请到 Releases 页面手动下载。");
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

                    long expected = 0;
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
                            DownloadOneSource(s, file, rid, expected);
                            long got = new FileInfo(file).Length;
                            if (got < 200000L) throw new Exception("只下到 " + got + " 字节");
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

'''

h = h[:i] + new + h[j:]
io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("multi-source download patched")
