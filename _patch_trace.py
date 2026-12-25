# -*- coding: utf-8 -*-
"""给更新流程加前后端联调打点：host 加 UpdTrace，bridge 暴露 updTrace，前端各步写日志。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"

# ---------- host ----------
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")
anchor = "        /* 走 releases/latest 的 302 Location 取 tag"
assert anchor in h
h = h.replace(anchor, '''        /* 前端更新流程打点，和宿主日志落同一个文件，排查“点了没反应”时一眼看出卡在哪 */
        public void UpdTrace(string msg)
        {
            UpdLog("FE " + (msg ?? ""));
        }

''' + anchor, 1)
io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))

# ---------- bridge ----------
p = os.path.join(root, "src", "bridge.ts")
b = io.open(p, encoding="utf-8", newline="").read()

b = b.replace('''  applyUpdate: (file: string) => void;''',
'''  applyUpdate: (file: string) => void;
  updTrace: (msg: string) => void;''', 1)

b = b.replace('''    applyUpdate: (file) => { const fn = (sync as any).ApplyUpdate; if (typeof fn === 'function') fn.call(sync, file); },''',
'''    applyUpdate: (file) => { const fn = (sync as any).ApplyUpdate; if (typeof fn === 'function') fn.call(sync, file); },
    updTrace: (msg) => { try { const fn = (sync as any).UpdTrace; if (typeof fn === 'function') fn.call(sync, msg); } catch { } },''', 1)

b = b.replace('''      const rid = 'u' + (++seq) + '-' + Date.now().toString(36);''',
'''      const rid = 'u' + (++seq) + '-' + Date.now().toString(36);''', 1)
b = b.replace('''        if (pendingMisc.has(rid)) { pendingMisc.delete(rid); resolve({ ok: false, error: '检查更新超时，请检查网络或代理' }); }
      }, 15000);''',
'''        if (pendingMisc.has(rid)) { pendingMisc.delete(rid); resolve({ ok: false, error: '检查更新超时，请检查网络或代理' }); }
      }, 30000);''', 1)

# stub 兜底对象里补一个空实现，避免未定义
b = b.replace('''  checkUpdate: async () => ({ ok: false, error: '未检测到宿主运行时' }),''',
'''  checkUpdate: async () => ({ ok: false, error: '未检测到宿主运行时' }),
  updTrace: () => {},''', 1)

io.open(p, "w", encoding="utf-8", newline="").write(b)

# ---------- App ----------
p = os.path.join(root, "src", "App.tsx")
a = io.open(p, encoding="utf-8", newline="").read()

a = a.replace('''    setUpd({ phase: 'check', pct: 0, ver: '' });

    const r = await atkk.checkUpdate();
    if (!r.ok) {''',
'''    setUpd({ phase: 'check', pct: 0, ver: '' });
    atkk.updTrace('start');

    const r = await atkk.checkUpdate();
    atkk.updTrace(`check ok=${r.ok} cur=${r.current} latest=${r.latest} hasNew=${r.hasNew} asset=${r.asset ? 'yes' : 'no'} err=${r.error || ''}`);
    if (!r.ok) {''', 1)

a = a.replace('''    const d = await atkk.downloadUpdate(r.asset);
    if (!d.ok || !d.file) {''',
'''    const d = await atkk.downloadUpdate(r.asset);
    atkk.updTrace(`download ok=${d.ok} file=${d.file || ''} size=${d.size || 0} err=${d.error || ''}`);
    if (!d.ok || !d.file) {''', 1)

io.open(p, "w", encoding="utf-8", newline="").write(a)
print("trace hooks added")
