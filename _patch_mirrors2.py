# -*- coding: utf-8 -*-
"""把用户给的 5 个 GitHub 加速源接进更新链路（检查版本 + 下载都走多源测速）。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")

old_mirrors = '''        private static readonly string[] GithubMirrors = new string[]
        {
            "https://gh-proxy.com/",
            "https://ghproxy.net/",
            "https://ghfast.top/",
            "https://hub.gitmirror.com/",
            "https://github.moeyy.xyz/",
        };'''
new_mirrors = '''        private static readonly string[] GithubMirrors = new string[]
        {
            "https://gh-proxy.com/",
            "https://proxy.v2gh.com/",
            "https://ghproxy.net/",
            "https://ghfast.top/",
            "https://99z.top/",
            "https://proxy.api.030101.xyz/",
        };'''
assert old_mirrors in h
h = h.replace(old_mirrors, new_mirrors, 1)

old_urls = '''            string[] urls = new string[]
            {
                baseRaw,
                "https://gh-proxy.com/" + baseRaw,
                "https://ghproxy.net/" + baseRaw,
                "https://ghfast.top/" + baseRaw,
                "https://hub.gitmirror.com/" + baseRaw,
            };'''
new_urls = '''            var urls = new List<string>();
            urls.Add(baseRaw);
            foreach (string m in GithubMirrors) urls.Add(m + baseRaw);'''
assert old_urls in h
h = h.replace(old_urls, new_urls, 1)

io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("mirrors updated")
