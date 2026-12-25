# -*- coding: utf-8 -*-
"""下载改唯一文件名（避免残留占用），并把下载每步写进日志。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")

old = '''                    string file = Path.Combine(dir, "AtkkPing-HeroUI.new.exe");
                    UpdLog("download start " + target);
                    if (File.Exists(file)) File.Delete(file);
'''
new = '''                    /* 唯一文件名：上一轮残留的 new.exe 若被杀软/索引器占着，固定名会直接失败 */
                    string file = Path.Combine(dir, "AtkkPing-HeroUI-" + DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture) + ".new.exe");
                    UpdLog("download start " + target + " -> " + file);
                    try
                    {
                        foreach (string old in Directory.GetFiles(dir, "*.new.exe"))
                        {
                            if (string.Equals(old, file, StringComparison.OrdinalIgnoreCase)) continue;
                            try { File.Delete(old); } catch { }
                        }
                    }
                    catch { }
'''
assert old in h
h = h.replace(old, new, 1)

old2 = '''                    using (var resp = (System.Net.HttpWebResponse)req.GetResponse())
                    using (var rs = resp.GetResponseStream())'''
new2 = '''                    using (var resp = (System.Net.HttpWebResponse)req.GetResponse())
                    using (var rs = resp.GetResponseStream())'''
h = h.replace(old2, new2, 1)

# 连接成功 + 写完两处打点
h = h.replace('''                        long total = resp.ContentLength;
                        long got = 0;''',
'''                        long total = resp.ContentLength;
                        long got = 0;
                        UpdLog("download conn ok len=" + total);''', 1)

h = h.replace('''                    long len = new FileInfo(file).Length;
                    if (len < 200000L)''',
'''                    long len = new FileInfo(file).Length;
                    UpdLog("download wrote " + len);
                    if (len < 200000L)''', 1)

io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("download path patched")
