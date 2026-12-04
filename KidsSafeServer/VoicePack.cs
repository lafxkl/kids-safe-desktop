using System.IO.Compression;
using System.Text.Json;

namespace KidsSafeServer;

/// <summary>
/// 语音包（视障辅助的全程语音提示）供货接口。
///
/// 为什么放服务端而不是打进安装包：
/// 语音包是**有限语料**（200 多条、约 5 MB），但改文案就得重出音频。
/// 打进包体意味着「改一句提示语要发一次版」；放服务端则可以随时更新，
/// 客户端在后台静默增量下载，家长和孩子都不用管。
///
/// 代价是「首次无网就没声」，所以客户端内置了一小份冷启动包（见 VoicePackStore），
/// 网络恢复后再补齐全量。这不是兜底妥协，是必须的：视障孩子开机后一片死寂，
/// 比听到音质一般的提示糟糕得多。
///
/// 目录约定（由 Scripts/voicepack/build_voicepack.py 生成）：
/// <code>
///   wwwroot/voicepack/manifest.json
///   wwwroot/voicepack/page_home.mp3
///   wwwroot/voicepack/tip_double_tap.mp3
/// </code>
/// </summary>
public static class VoicePack
{
    public const string FolderName = "voicepack";

    private static readonly object Sync = new();
    private static string _cachePath = string.Empty;
    private static DateTime _cacheStamp;
    private static long _cacheLength;
    private static byte[]? _cacheBytes;

    /// <summary>语音包目录（wwwroot/voicepack）。</summary>
    public static string Dir(string webRoot) => Path.Combine(webRoot, FolderName);

    /// <summary>
    /// 读取 manifest 原始字节。文件没变时直接返回缓存，避免每次请求都读 100 KB 磁盘。
    /// 返回 null 表示「服务端还没放语音包」，客户端应继续用内置包。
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
                // 坏清单不发：宁可让客户端用旧的，也别把解析失败的 JSON 灌下去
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

    /// <summary>当前版本号（manifest 里的 version）。读不到就是 0。</summary>
    public static int Version(string webRoot)
    {
        var bytes = ReadManifest(webRoot);
        if (bytes is null) return 0;
        try
        {
            using var doc = JsonDocument.Parse(bytes);
            return doc.RootElement.TryGetProperty("version", out var v) && v.TryGetInt32(out var n) ? n : 0;
        }
        catch (Exception)
        {
            return 0;
        }
    }

    /// <summary>
    /// 把整个语音包打成一个 zip，返回文件路径（没有语音包时返回 null）。
    ///
    /// 为什么需要它：语音包是 200 多个 20 KB 的小文件，逐条下载时每条都要付一次
    /// TCP + TLS 的往返。实测这台服务器单条请求 TTFB 约 1 秒、整条 3.5 秒，
    /// 197 条在 8 并发下也要 86 秒 —— 界面上就是「正在检查更新…」卡两分钟。
    /// 换成一次 4.7 MB 的请求，RTT 只付一次，通常 5 秒内完成。
    ///
    /// mp3 本身已压缩，这里用 NoCompression 存储（几乎不耗 CPU、几秒出包），
    /// 只为了「合并成一次传输」。产物按版本缓存，版本没变不重打。
    /// </summary>
    public static string? GetBundlePath(string webRoot)
    {
        var dir = Dir(webRoot);
        var manifest = Path.Combine(dir, "manifest.json");
        if (!File.Exists(manifest)) return null;

        var version = Version(webRoot);
        if (version <= 0) return null;

        var cacheDir = Path.Combine(Path.GetTempPath(), "kidssafe-voicepack");
        var zipPath = Path.Combine(cacheDir, $"voicepack-v{version}.zip");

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
                        var entry = zip.CreateEntry(rel, CompressionLevel.NoCompression);
                        entry.LastWriteTime = File.GetLastWriteTime(file);
                        using var es = entry.Open();
                        using var src = File.OpenRead(file);
                        src.CopyTo(es);
                    }
                }

                File.Move(tmp, zipPath, overwrite: true);

                // 清掉旧版本的包：磁盘不大，但也没必要攒着
                foreach (var old in Directory.EnumerateFiles(cacheDir, "voicepack-v*.zip"))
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

    /// <summary>概览：给家长后台显示「语音包 v12 · 225 条 · 5.1 MB」。</summary>
    public static object Info(string webRoot)
    {
        var bytes = ReadManifest(webRoot);
        if (bytes is null)
        {
            return new { ok = true, available = false, version = 0, clips = 0, bytes = 0 };
        }

        try
        {
            using var doc = JsonDocument.Parse(bytes);
            var root = doc.RootElement;
            var version = root.TryGetProperty("version", out var v) && v.TryGetInt32(out var n) ? n : 0;
            var builtAt = root.TryGetProperty("builtAt", out var b) ? b.GetString() : null;
            var voice = root.TryGetProperty("voice", out var vo) ? vo.GetString() : null;
            var count = 0;
            long total = 0;
            if (root.TryGetProperty("clips", out var clips) && clips.ValueKind == JsonValueKind.Object)
            {
                foreach (var clip in clips.EnumerateObject())
                {
                    count++;
                    if (clip.Value.TryGetProperty("bytes", out var bts) && bts.TryGetInt64(out var sz))
                        total += sz;
                }
            }

            return new
            {
                ok = true,
                available = true,
                version,
                builtAt,
                voice,
                clips = count,
                bytes = total,
            };
        }
        catch (Exception)
        {
            return new { ok = true, available = false, version = 0, clips = 0, bytes = 0 };
        }
    }
}
