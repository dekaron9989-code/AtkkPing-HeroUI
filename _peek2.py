# -*- coding: utf-8 -*-
import io
p = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0\src\App.tsx"
h = io.open(p, encoding="utf-8", newline="").read()
i = h.find("setUpd(null)")
j = h.find("const doCheckUpdate")
print("=== state decl area ===")
k = h.find("updBusy")
print(h[max(0, k - 800):k + 600])
print("=== overlay jsx ===")
m = h.find("正在检查更新")
print(h[max(0, m - 2200):m + 2200])
