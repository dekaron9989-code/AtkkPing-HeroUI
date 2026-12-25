# -*- coding: utf-8 -*-
"""把 TLS 引导挪到独立的 NetBootstrap 类，修正上一版把 Main 所属类认错的问题。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")

# 1) 删掉插在 Main 前面的方法块
block_start = "        /* .NET Framework 4.x 的 ServicePointManager 默认只协商到 TLS1.0"
block_end = "        private static void Main(string[] args)\n        {\n            EnableModernTls();"
i = h.find(block_start)
j = h.find(block_end)
assert i > 0 and j > i, (i, j)
h = h[:i] + "        private static void Main(string[] args)\n        {\n            NetBootstrap.EnableModernTls();" + h[j + len(block_end):]

# 2) 修构造函数里的错误类名
h = h.replace("MainWindow.EnableModernTls();", "NetBootstrap.EnableModernTls();")
h = h.replace("IcmpNative.EnableModernTls();", "NetBootstrap.EnableModernTls();")

# 3) 在命名空间内插入 NetBootstrap
cls = '''    /* .NET Framework 4.x 的 ServicePointManager 默认只协商到 TLS1.0，GitHub 早已停用，
       于是「检查更新」一律报「未能创建 SSL/TLS 安全通道」。这里显式补上 TLS1.2（3072）。 */
    internal static class NetBootstrap
    {
        internal static void EnableModernTls()
        {
            try { ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072; }
            catch { }
            try { ServicePointManager.Expect100Continue = false; }
            catch { }
        }
    }

'''
ns = "namespace AtkkPingHeroUI"
k = h.find(ns)
assert k > 0
br = h.find("{", k)
h = h[:br + 1] + "\n" + cls + h[br + 1:]

assert h.count("NetBootstrap.EnableModernTls") == 2, h.count("NetBootstrap.EnableModernTls")
io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("tls bootstrap fixed")
