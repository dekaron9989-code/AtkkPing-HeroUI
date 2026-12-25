# -*- coding: utf-8 -*-
"""把 check update 从 GitHub API 换成 releases/latest 的 302 Location（API 只做兜底）。

原因：api.github.com 对匿名请求按出口 IP 限流，本机实测 403 rate limit exceeded；
而 https://github.com/<repo>/releases/latest 的 302 Location 无需鉴权、不限流。
"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")

start_mark = "        public void CheckUpdateAsync(string requestId)"
end_mark = "        /* 下载新版 exe 到 %TEMP%，下载进度用 updateProgress 事件推给前端 */"
i = h.find(start_mark)
j = h.find(end_mark)
assert i > 0 and j > i, (i, j)

new = r'''        /* 走 releases/latest 的 302 Location 取 tag：不依赖 api.github.com，
           避开匿名访问按出口 IP 限流（实测 403 rate limit exceeded）。 */
        private static string HttpHeadLocation(string url, int timeoutMs, out int code)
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

        private static long HttpContentLength(string url, int timeoutMs)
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

        private static string LatestTagViaRedirect(out string assetUrl, out long assetSize)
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
        private static string LatestTagViaApi(out string assetUrl, out long assetSize, out string pageUrl)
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

        public void CheckUpdateAsync(string requestId)
        {
            string rid = requestId == null ? "" : requestId;
            Thread t = new Thread(delegate()
            {
                var res = new Dictionary<string, object> { { "requestId", rid }, { "current", Version() } };
                string tag = "", assetUrl = "", source = "";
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
                        Emit("update", res);
                        return;
                    }
                }
                if (assetUrl.Length == 0)
                {
                    /* 资产名被改过时，按 tag 拼默认地址，HEAD 一次确认存在 */
                    assetUrl = "https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/download/v" + tag + "/AtkkPing-HeroUI.exe";
                }
                assetLen = assetSize;
                if (assetLen <= 0) assetLen = HttpContentLength(assetUrl, 15000);
                res["ok"] = true;
                res["latest"] = tag;
                if (!res.ContainsKey("url")) res["url"] = "https://github.com/dekaron9989-code/AtkkPing-HeroUI/releases/tag/v" + tag;
                res["hasNew"] = CompareVersion(tag, Version()) > 0;
                res["asset"] = assetUrl;
                res["assetSize"] = assetLen;
                res["source"] = source;
                Emit("update", res);
            });
            t.IsBackground = true;
            t.Start();
        }

'''

h = h[:i] + new + h[j:]
io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("CheckUpdateAsync replaced; file bytes =", os.path.getsize(p))
