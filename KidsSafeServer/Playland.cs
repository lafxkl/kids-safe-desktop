using System.IO.Compression;
using System.Text.Json;

namespace KidsSafeServer;

/// <summary>
/// 「游戏乐园」网页小游戏资源包。
///
/// 为什么改成服务端下发：
/// 这批页面是 100 个 HTML/CSS/JS（约 4.9 MB，含三个开源游戏合集），安装包里占的地方不大不小，
/// 但它**改得比主程序勤**——修一个游戏的手机适配、换一张图，都得重新发一次 APK。
/// 挪到服务端以后，客户端首次进入游戏乐园时整包下载一次并缓存，之后只在版本变化时重下，
/// 安装包同时也少背这 4.9 MB。
///
/// 与语音包的区别：语音包必须内置一份冷启动（视障孩子开机没声音是最糟的体验），
/// 网页游戏没有这个约束——没网的第一次进不去，界面说清楚「需要联网下载」就够了，
/// 内置的 19 款原生小游戏仍然完全离线可玩。
///
/// 目录约定（由 Scripts/sync_playland.py 从 KidsSafeDesktop/Resources/Raw/Playland 同步）：
/// <code>
///   wwwroot/playland/manifest.json     {"version":"9f3a1c2b7d","files":23,"bytes":1825104}
///   wwwroot/playland/index.html
///   wwwroot/playland/pages/plane_war.html
///   wwwroot/playland/pages/assets/images/*.webp
/// </code>
///
/// version 是「所有文件路径 + 内容」的 sha256 前 10 位，换一个字节就变，
/// 不需要人工记得 +1；客户端只拿它做字符串比较。
/// </summary>
public static class Playland
{
    public const string FolderName = "playland";

    private static readonly object Sync = new();
    private static string _cachePath = string.Empty;
    private static DateTime _cacheStamp;
    private static long _cacheLength;
    private static byte[]? _cacheBytes;

    /// <summary>资源目录（wwwroot/playland）。</summary>
    public static string Dir(string webRoot) => Path.Combine(webRoot, FolderName);

    /// <summary>
    /// 读取 manifest 原始字节。文件没变时直接返回缓存，避免每次进入游戏都读一遍磁盘。
    /// 返回 null 表示「服务端还没放游戏资源」，客户端应提示稍后再试。
    /// </summary>
    public static byte[]? ReadManifest(string webRoot)
    {
        var path = Path.Combine(Dir(webRoot), "manifest.json");
        var info = new FileInfo(path);
        if (!info.Exists) return null;

        lock (Sync)
        {
            if (_cacheBytes is not null && _cachePath == path &&
                _cacheStamp == info.LastWriteTimeUtc && _cacheLength == info.Length)
            {
                return _cacheBytes;
            }

            try
            {
                var bytes = File.ReadAllBytes(path);
                // 坏清单不发：宁可让客户端继续用缓存，也别把解析失败的 JSON 灌下去
                using var _ = JsonDocument.Parse(bytes);
                _cachePath = path;
                _cacheStamp = info.LastWriteTimeUtc;
                _cacheLength = info.Length;
                _cacheBytes = bytes;
                return bytes;
            }
            catch (Exception)
            {
                return null;
            }
        }
    }

    /// <summary>当前版本号（manifest 里的 version 字符串）。读不到就是空串。</summary>
    public static string Version(string webRoot)
    {
        var bytes = ReadManifest(webRoot);
        if (bytes is null) return string.Empty;
        try
        {
            using var doc = JsonDocument.Parse(bytes);
            return doc.RootElement.TryGetProperty("version", out var v) && v.ValueKind == JsonValueKind.String
                ? v.GetString() ?? string.Empty
                : string.Empty;
        }
        catch (Exception)
        {
            return string.Empty;
        }
    }

    /// <summary>
    /// 把整个资源目录打成一个 zip，返回文件路径（没有资源时返回 null）。
    ///
    /// 用 Optimal 而不是 NoCompression：语音包是 mp3 已压缩、再压只烧 CPU；
    /// 这里是 HTML/CSS/JS，压缩率能到 3~4 倍，对家长手机流量和首次等待时间都是实打实的收益。
    /// 实测整包 4.9 MB → 1.7 MB（HTML/CSS/JS 压缩率高；webp 图片已经压过，压不动）。
    /// 产物按版本缓存，版本没变不重打。
    /// </summary>
    public static string? GetBundlePath(string webRoot)
    {
        var dir = Dir(webRoot);
        var manifest = Path.Combine(dir, "manifest.json");
        if (!File.Exists(manifest)) return null;

        var version = Version(webRoot);
        if (version.Length == 0) return null;

        // 版本号只允许十六进制：直接拼进文件名前先挡一下，避免清单被写坏时出现路径穿越
        var safe = new string(version.Where(c => char.IsAsciiLetterOrDigit(c) || c == '-').ToArray());
        if (safe.Length == 0) safe = "unknown";

        var cacheDir = Path.Combine(Path.GetTempPath(), "kidssafe-playland");
        var zipPath = Path.Combine(cacheDir, $"playland-{safe}.zip");

        lock (Sync)
        {
            try
            {
                Directory.CreateDirectory(cacheDir);
                var stamp = File.GetLastWriteTimeUtc(manifest);

                if (File.Exists(zipPath) && File.GetLastWriteTimeUtc(zipPath) >= stamp)
                    return zipPath;

                var tmp = zipPath + ".tmp";
                if (File.Exists(tmp)) File.Delete(tmp);

                using (var fs = File.Create(tmp))
                using (var zip = new ZipArchive(fs, ZipArchiveMode.Create))
                {
                    foreach (var file in Directory.EnumerateFiles(dir, "*", SearchOption.AllDirectories))
                    {
                        var rel = Path.GetRelativePath(dir, file).Replace('\\', '/');

                        // 清单由接口单独给，不塞进包
                        if (rel == "manifest.json") continue;

                        // 跳过静态资源预压缩的副本：dotnet publish 会为每个 html/css/js
                        // 生成 .br / .gz，它们是给浏览器协商压缩用的，塞进整包只会让
                        // 1.7 MB 变 2.4 MB，客户端解压出来还是一堆用不上的文件。
                        if (rel.EndsWith(".br", StringComparison.OrdinalIgnoreCase) ||
                            rel.EndsWith(".gz", StringComparison.OrdinalIgnoreCase))
                            continue;

                        var entry = zip.CreateEntry(rel, CompressionLevel.Optimal);
                        entry.LastWriteTime = File.GetLastWriteTime(file);
                        using var es = entry.Open();
                        using var src = File.OpenRead(file);
                        src.CopyTo(es);
                    }
                }

                File.Move(tmp, zipPath, overwrite: true);

                // 清掉旧版本的包：磁盘不大，但也没必要攒着
                foreach (var old in Directory.EnumerateFiles(cacheDir, "playland-*.zip"))
                    if (!string.Equals(old, zipPath, StringComparison.Ordinal))
                        try { File.Delete(old); } catch { }

                return zipPath;
            }
            catch (Exception)
            {
                return null;
            }
        }
    }

    /// <summary>概览：给家长后台 / 客户端显示「游戏资源 v75d2ade420 · 100 个文件 · 4.9 MB」。</summary>
    public static object Info(string webRoot)
    {
        var bytes = ReadManifest(webRoot);
        if (bytes is null)
        {
            return new { ok = true, available = false, version = "", files = 0, bytes = 0 };
        }

        try
        {
            using var doc = JsonDocument.Parse(bytes);
            var root = doc.RootElement;
            var version = root.TryGetProperty("version", out var v) ? v.GetString() : null;
            var builtAt = root.TryGetProperty("builtAt", out var b) ? b.GetString() : null;
            var files = root.TryGetProperty("files", out var f) && f.TryGetInt32(out var n) ? n : 0;
            var total = root.TryGetProperty("bytes", out var bt) && bt.TryGetInt64(out var sz) ? sz : 0;

            return new
            {
                ok = true,
                available = true,
                version,
                builtAt,
                files,
                bytes = total,
            };
        }
        catch (Exception)
        {
            return new { ok = true, available = false, version = "", files = 0, bytes = 0 };
        }
    }
}
