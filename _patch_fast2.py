# -*- coding: utf-8 -*-
"""1) 检查版本拿到第一个结果就返回，不再死等 8 秒；2) 下载完整性按声明长度 + 1MB 下限双重校验。"""
import io, os

root = r"C:\Users\Administrator\Doubao\chats\2026-12-23\new-chat-4\AtkkPing-p0"
p = os.path.join(root, "host", "Program.cs")
h = io.open(p, encoding="utf-8-sig", newline="").read().replace("\r\n", "\n")

old = '''            foreach (var th in threads) { try { th.Join(8000); } catch { } }
            if (bestVer.Length == 0) throw new Exception("所有更新源都没返回版本号");'''
new = '''            var sw = System.Diagnostics.Stopwatch.StartNew();
            while (sw.ElapsedMilliseconds < 8000)
            {
                bool got = false;
                lock (gate) got = bestVer.Length > 0;
                if (got) break;
                Thread.Sleep(80);
            }
            foreach (var th in threads) { try { th.Join(200); } catch { } }
            if (bestVer.Length == 0) throw new Exception("所有更新源都没返回版本号");'''
assert old in h
h = h.replace(old, new, 1)

# 下载：连接提前结束要报错，别把半截文件当成功
old2 = '''                            long got = new FileInfo(file).Length;
                            if (got < 200000L) throw new Exception("只下到 " + got + " 字节");'''
new2 = '''                            long got = new FileInfo(file).Length;
                            if (got < 1000000L) throw new Exception("只下到 " + got + " 字节，源可能被截断");'''
assert old2 in h
h = h.replace(old2, new2, 1)

old3 = '''                while ((n = rs.Read(buf, 0, buf.Length)) > 0)
                {
                    fs.Write(buf, 0, n);
                    got += n;
                    if (total > 0)'''
new3 = '''                while ((n = rs.Read(buf, 0, buf.Length)) > 0)
                {
                    fs.Write(buf, 0, n);
                    got += n;
                    if (total > 0)'''
h = h.replace(old3, new3, 1)

# 在 using 块结束后校验声明长度
old4 = '''                            long spd = sw.ElapsedMilliseconds < 1 ? 0 : got * 1000L / sw.ElapsedMilliseconds;
                            Emit("updateProgress", new Dictionary<string, object>
                            {
                                { "requestId", rid }, { "pct", pct }, { "got", got }, { "total", total },
                                { "speed", spd }, { "src", s.Name }
                            });
                        }
                    }
                }
            }
        }'''
new4 = '''                            long spd = sw.ElapsedMilliseconds < 1 ? 0 : got * 1000L / sw.ElapsedMilliseconds;
                            Emit("updateProgress", new Dictionary<string, object>
                            {
                                { "requestId", rid }, { "pct", pct }, { "got", got }, { "total", total },
                                { "speed", spd }, { "src", s.Name }
                            });
                        }
                    }
                }
                if (resp.ContentLength > 0 && got < resp.ContentLength)
                    throw new Exception("连接提前结束（" + got + "/" + resp.ContentLength + "）");
            }
        }'''
assert old4 in h
h = h.replace(old4, new4, 1)

io.open(p, "w", encoding="utf-8-sig", newline="").write(h.replace("\n", "\r\n"))
print("fast-check + integrity patched")
