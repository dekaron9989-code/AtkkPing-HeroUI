# -*- coding: utf-8 -*-
import io
h = io.open(r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0\host\Program.cs",
            encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")
i = h.find('private void Emit(string type, object payload)')
seg = h[i:i + 2600]
k = seg.find('var dict = new Dictionary<string, object>')
print(seg[k:k + 1500])
