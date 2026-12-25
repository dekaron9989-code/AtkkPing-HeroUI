# -*- coding: utf-8 -*-
"""给更新链路加 %TEMP%\\atkk_upd.log 诊断日志，便于真机排查更新问题。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")
orig = h

# 1) 插入 UpdLog
anchor = "        /* 走 releases/latest 的 302 Location 取 tag"
assert anchor in h
logfn = r'''        /* 更新链路诊断：写到 %TEMP%\atkk_upd.log，用户反馈「检查更新没反应」时看这里 */
        private static void UpdLog(string s)
        {
            try
            {
                string f = Path.Combine(Path.GetTempPath(), "atkk_upd.log");
                var fi = new FileInfo(f);
                if (fi.Exists && fi.Length > 262144) fi.Delete();
                File.AppendAllText(f, DateTime.Now.ToString("MM-dd HH:mm:ss.fff ", CultureInfo.InvariantCulture) + s + "\r\n", new UTF8Encoding(false));
            }
            catch { }
        }

'''
h = h.replace(anchor, logfn + anchor, 1)

# 2) 检查成功 / 失败
h = h.replace('''                res["source"] = source;
                Emit("update", res);''',
'''                res["source"] = source;
                UpdLog("check ok tag=" + tag + " hasNew=" + res["hasNew"] + " size=" + assetLen + " via " + source);
                Emit("update", res);''', 1)

h = h.replace('''                        res["ok"] = false;
                        res["error"] = firstError + "；备用接口也失败：" + ex2.Message;
                        Emit("update", res);''',
'''                        res["ok"] = false;
                        res["error"] = firstError + "；备用接口也失败：" + ex2.Message;
                        UpdLog("check FAIL " + res["error"]);
                        Emit("update", res);''', 1)

# 3) 下载
h = h.replace('''                    string file = Path.Combine(dir, "AtkkPing-HeroUI.new.exe");''',
'''                    string file = Path.Combine(dir, "AtkkPing-HeroUI.new.exe");
                    UpdLog("download start " + target);''', 1)

h = h.replace('''                    res["size"] = len;''',
'''                    res["size"] = len;
                    UpdLog("download ok " + len + " bytes -> " + file);''', 1)

h = h.replace('''                    res["ok"] = false;
                    res["error"] = ex.Message;
                }
                Emit("update", res);''',
'''                    res["ok"] = false;
                    res["error"] = ex.Message;
                    UpdLog("download FAIL " + ex.Message);
                }
                Emit("update", res);''', 1)

# 4) 应用
h = h.replace('''                string bat = Path.Combine(Path.GetTempPath(), "atkk_update_"''',
'''                UpdLog("apply " + src + " -> " + cur);
                string bat = Path.Combine(Path.GetTempPath(), "atkk_update_"''', 1)

assert h != orig
io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("log hooks inserted")
