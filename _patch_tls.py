# -*- coding: utf-8 -*-
"""修 SSL/TLS：.NET 4.x 默认只到 TLS1.0，GitHub 已弃用 -> 显式打开 TLS1.2 并在启动时生效。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")
orig = h

old_main = '''        private static void Main(string[] args)
        {
            if (args.Length > 0 && (args[0] == "--cli" || args[0] == "-cli" || args[0] == "/cli"))'''

new_main = '''        /* .NET Framework 4.x 的 ServicePointManager 默认只协商到 TLS1.0，GitHub 早已停用，
           于是「检查更新」一律报「未能创建 SSL/TLS 安全通道」。这里显式补上 TLS1.2（3072）。 */
        internal static void EnableModernTls()
        {
            try
            {
                ServicePointManager.SecurityProtocol |= (SecurityProtocolType)3072;
            }
            catch { }
            try
            {
                ServicePointManager.Expect100Continue = false;
            }
            catch { }
        }

        private static void Main(string[] args)
        {
            EnableModernTls();
            if (args.Length > 0 && (args[0] == "--cli" || args[0] == "-cli" || args[0] == "/cli"))'''

assert old_main in h
h = h.replace(old_main, new_main, 1)

# 构造函数里也补一次：CLI / 设计器路径未必经过 Main
old_ctor = '''        public PingBridge(MainForm form)
        {'''
new_ctor = '''        public PingBridge(MainForm form)
        {
            MainWindow.EnableModernTls();'''
assert old_ctor in h

# 找出承载 Main 的类名
import re
m = re.search(r'class\s+(\w+)[^\n]*\n(?:.|\n){0,200000}?private static void Main\(', h)
cls = m.group(1)
print("entry class =", cls)
h = h.replace(old_ctor, new_ctor.replace("MainWindow.", cls + "."), 1)

assert h != orig
io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("tls patch done")
