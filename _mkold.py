# -*- coding: utf-8 -*-
"""把 host 里的版本号临时降为 1.5.0，构建一个用于验证自动更新的“旧版” exe。"""
import io, shutil, os
ROOT = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
hp = ROOT + r"\host\Program.cs"
bak = ROOT + r"\_Program.cs.keep"

if os.path.exists(bak):
    os.remove(bak)
shutil.copy2(hp, bak)

h = io.open(hp, encoding="utf-8-sig", newline="").read()
n = h.count("1.5.1")
h = h.replace("1.5.1", "1.5.0")
io.open(hp, "w", encoding="utf-8-sig", newline="").write(h)
print("downgraded", n, "occurrences to 1.5.0 (backup at _Program.cs.keep)")
