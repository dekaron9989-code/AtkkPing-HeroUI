using System;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;

namespace AtkkPingHeroUI.SingleFile
{
    internal static class Bootstrap
    {
        [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        private static extern bool SetDllDirectory(string lpPathName);

        [STAThread]
        private static int Main(string[] args)
        {
            var asm = Assembly.GetExecutingAssembly();
            byte[] exeBytes = File.ReadAllBytes(asm.Location);
            string hash;
            using (var sha = SHA256.Create())
                hash = BitConverter.ToString(sha.ComputeHash(exeBytes)).Replace("-", "").Substring(0, 12);

            string exeDir = Path.GetDirectoryName(asm.Location);
            string localRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AtkkPingHeroUI");
            string[] candidates = new string[]
            {
                Path.Combine(localRoot, "runtime_" + hash),
                Path.Combine(exeDir, ".atkkping_runtime")
            };
            string dir = null;
            foreach (var c in candidates)
            {
                try
                {
                    /* 拒绝 junction / 符号链接目录：可预测哈希目录若被共享机器上的其他用户预建，
                       直接释放 DLL 会变成任意路径写入与 DLL 劫持。 */
                    if (Directory.Exists(c))
                    {
                        FileAttributes existing = File.GetAttributes(c);
                        if ((existing & FileAttributes.ReparsePoint) != 0) continue;
                    }
                    Directory.CreateDirectory(c);
                    if ((File.GetAttributes(c) & FileAttributes.ReparsePoint) != 0) continue;
                    string probe = Path.Combine(c, ".write_test");
                    File.WriteAllText(probe, "ok");
                    File.Delete(probe);
                    dir = c;
                    break;
                }
                catch { }
            }
            if (dir == null) throw new UnauthorizedAccessException("无法创建运行时解压目录。");

            try
            {
                string currentName = Path.GetFileName(dir);
                foreach (var old in Directory.GetDirectories(localRoot, "runtime_*"))
                {
                    if (!string.Equals(Path.GetFileName(old), currentName, StringComparison.OrdinalIgnoreCase))
                    {
                        try
                        {
                            if ((File.GetAttributes(old) & FileAttributes.ReparsePoint) == 0)
                                Directory.Delete(old, true);
                        }
                        catch { }
                    }
                }
            }
            catch { }

            string dirFull = Path.GetFullPath(dir);
            if (!dirFull.EndsWith(Path.DirectorySeparatorChar.ToString())) dirFull += Path.DirectorySeparatorChar;
            foreach (string name in asm.GetManifestResourceNames())
            {
                string rel = name;
                if (rel.StartsWith("res/", StringComparison.OrdinalIgnoreCase))
                    rel = rel.Substring(4);
                rel = rel.Replace('/', Path.DirectorySeparatorChar);
                string target = Path.Combine(dir, rel);
                if (!Path.GetFullPath(target).StartsWith(dirFull, StringComparison.OrdinalIgnoreCase))
                    throw new UnauthorizedAccessException("非法资源路径：" + rel);
                var parent = Path.GetDirectoryName(target);
                if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                using (var src = asm.GetManifestResourceStream(name))
                using (var dst = File.Create(target))
                {
                    if (src != null) src.CopyTo(dst);
                }
            }

            Environment.SetEnvironmentVariable("ATKKPING_ROOT", dir);
            /* 记录调用方原始工作目录：CLI 的 -o 相对路径应落在用户启动 exe 的目录，
               而不是单文件引导器解压后的运行时目录。 */
            Environment.SetEnvironmentVariable("ATKKPING_ORIG_CWD", Environment.CurrentDirectory);
            Environment.CurrentDirectory = dir;
            SetDllDirectory(dir);

            AppDomain.CurrentDomain.AssemblyResolve += (s, e) =>
            {
                string simple = new AssemblyName(e.Name).Name;
                string candidate = Path.Combine(dir, simple + ".dll");
                return File.Exists(candidate) ? Assembly.Load(File.ReadAllBytes(candidate)) : null;
            };

            var appAsm = Assembly.Load(File.ReadAllBytes(Path.Combine(dir, "app.dll")));
            var entry = appAsm.EntryPoint;
            if (entry == null) throw new InvalidOperationException("Embedded application has no entry point.");
            object result = entry.Invoke(null, new object[] { args });
            return result is int ? (int)result : 0;
        }
    }
}
