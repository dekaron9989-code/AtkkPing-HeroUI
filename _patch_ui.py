# -*- coding: utf-8 -*-
"""前端：更新浮层显示下载速度与来源，并处理换源重试事件。"""
import io

p = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0\src\App.tsx"
h = io.open(p, encoding="utf-8", newline="").read()
o = h

# 1) state 类型加 speed / src
h = h.replace(
    "const [upd, setUpd] = useState<{ phase: 'check' | 'down' | 'apply' | 'err'; pct: number; ver: string; msg?: string } | null>(null);",
    "const [upd, setUpd] = useState<{ phase: 'check' | 'down' | 'apply' | 'err'; pct: number; ver: string; msg?: string; speed?: number; src?: string } | null>(null);",
    1)

# 2) 文案带速度与来源
old_txt = """  const updText = !upd ? '' : upd.phase === 'check' ? '正在检查更新…'
    : upd.phase === 'down' ? `正在下载 v${upd.ver}${upd.pct > 0 ? '  ' + upd.pct + '%' : ''}`
      : upd.phase === 'apply' ? '下载完成，正在替换并重启…' : '更新失败';"""
new_txt = """  const updSpeed = upd && upd.speed && upd.speed > 0 ? ` · ${Math.max(1, Math.round(upd.speed / 1024))} KB/s` : '';
  const updSrc = upd && upd.src ? ` · ${upd.src}` : '';
  const updText = !upd ? '' : upd.phase === 'check' ? '正在检查更新…'
    : upd.phase === 'down' ? `正在下载 v${upd.ver}${upd.pct > 0 ? '  ' + upd.pct + '%' : ''}${updSpeed}${updSrc}`
      : upd.phase === 'apply' ? '下载完成，正在替换并重启…' : '更新失败';"""
assert old_txt in h
h = h.replace(old_txt, new_txt, 1)

io.open(p, "w", encoding="utf-8", newline="").write(h)
print("app overlay patched", h != o)

# 3) 事件订阅里 updateProgress / updateRetry
p2 = p
h = io.open(p2, encoding="utf-8", newline="").read()
i = h.find("updateProgress")
print("--- updateProgress branch ---")
print(h[max(0, i - 700):i + 900])
