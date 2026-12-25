# -*- coding: utf-8 -*-
"""检查更新改为多源并发读 package.json 里的 version（几 KB，秒回），不再 HEAD 大文件/单点依赖。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")

# 1) 新增 FetchLatestVersion，插在 LatestTagViaRedirect 之前
anchor = "        private string LatestTagViaRedirect(out string assetUrl, out long assetSize)"
assert anchor in h
fetch = r'''        /* 多源并发读 package.json 的 version：文件只有几 KB，比拉 releases/latest 再加 HEAD 快一个数量级，
           任一源成功就返回，直连被墙时自动吃镜像。 */
        private string FetchLatestVersion(out string assetUrl, out long assetSize, out string source)
        {
            assetUrl = "";
            assetSize = 0;
            source = "";
            string baseRaw = "https://raw.githubusercontent.com/dekaron9989-code/AtkkPing-HeroUI/main/package.json";
            string[] urls = new string[]
            {
                baseRaw,
                "https://gh-proxy.com/" + baseRaw,
                "https://ghproxy.net/" + baseRaw,
                "https://ghfast.top/" + baseRaw,
                "https://hub.gitmirror.com/" + baseRaw,
            };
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
            foreach (var th in threads) { try { th.Join(8000); } catch { } }
            if (bestVer.Length == 0) throw new Exception("所有更新源都没返回版本号");
            assetUrl = "https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/download/v" + bestVer + "/AtkkPing-HeroUI.exe";
            try { source = new Uri(bestSrc).Host; } catch { source = bestSrc; }
            return bestVer;
        }

'''
h = h.replace(anchor, fetch + anchor, 1)

# 2) 主流程：先版本文件，再 latest 重定向，最后 API
old = '''                string tag = "", assetUrl = "", source = "";
                long assetSize = 0, assetLen = 0;
                string firstError = null;
                try
                {
                    tag = LatestTagViaRedirect(out assetUrl, out assetSize);
                    source = "releases/latest";
                }
                catch (Exception ex1)
                {
                    firstError = ex1.Message;
                    try
                    {
                        string pageUrl;
                        tag = LatestTagViaApi(out assetUrl, out assetSize, out pageUrl);
                        res["url"] = pageUrl;
                        source = "api";
                    }
                    catch (Exception ex2)
                    {
                        res["ok"] = false;
                        res["error"] = firstError + "；备用接口也失败：" + ex2.Message;
                        UpdLog("check FAIL " + res["error"]);
                        Emit("update", res);
                        return;
                    }
                }'''
new = '''                string tag = "", assetUrl = "", source = "";
                long assetSize = 0, assetLen = 0;
                var errors = new List<string>();
                try
                {
                    tag = FetchLatestVersion(out assetUrl, out assetSize, out source);
                }
                catch (Exception ex0)
                {
                    errors.Add("版本文件 " + ex0.Message);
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
                            string pageUrl;
                            tag = LatestTagViaApi(out assetUrl, out assetSize, out pageUrl);
                            res["url"] = pageUrl;
                            source = "api";
                        }
                        catch (Exception ex2)
                        {
                            errors.Add("GitHub API " + ex2.Message);
                            res["ok"] = false;
                            res["error"] = string.Join("；", errors.ToArray());
                            UpdLog("check FAIL " + res["error"]);
                            Emit("update", res);
                            return;
                        }
                    }
                }'''
assert old in h
h = h.replace(old, new, 1)

# 3) 不再 HEAD 大文件拿大小（很慢），大小留给下载时 ContentLength
old2 = '''                assetLen = assetSize;
                if (assetLen <= 0) assetLen = HttpContentLength(assetUrl, 15000);'''
new2 = '''                assetLen = assetSize;'''
assert old2 in h
h = h.replace(old2, new2, 1)

io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("check-update fast path patched")
