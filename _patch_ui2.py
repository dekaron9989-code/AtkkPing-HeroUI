# -*- coding: utf-8 -*-
"""事件订阅：updateProgress 带速度/来源，updateRetry 显示换源提示。"""
import io

p = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0\src\App.tsx"
h = io.open(p, encoding="utf-8", newline="").read()

old = """      } else if (ev.type === 'updateProgress') {
        setUpd((u) => (u && u.phase === 'down' ? { ...u, pct: Number(ev.pct) || 0 } : u));"""
new = """      } else if (ev.type === 'updateProgress') {
        setUpd((u) => (u && u.phase === 'down'
          ? { ...u, pct: Number(ev.pct) || 0, speed: Number(ev.speed) || u.speed, src: ev.src ? String(ev.src) : u.src }
          : u));
      } else if (ev.type === 'updateRetry') {
        setUpd((u) => (u && u.phase === 'down' ? { ...u, pct: 0, src: `${String(ev.from || '')} 失败，正在换源` } : u));"""
assert old in h
h = h.replace(old, new, 1)
io.open(p, "w", encoding="utf-8", newline="").write(h)
print("progress branch patched")
