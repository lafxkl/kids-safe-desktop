using System.IO.Compression;
using Microsoft.Maui.ApplicationModel;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Helpers;

/// <summary>一次「进入游戏」时加载资源的结果。</summary>
/// <param name="Ok">可以打开网页。</param>
/// <param name="HomeUrl">已释放目录下 index.html 的 file:// 地址。</param>
/// <param name="Version">本次使用的资源版本标记。</param>
/// <param name="Error">失败原因，已整理成能给家长看的话。</param>
public sealed record PlaylandLoadResult(
    bool Ok,
    string? HomeUrl,
    string? Version,
    string? Error);

/// <summary>
/// 「游戏乐园」网页游戏资源管理器：随安装包内置，**不再联网下载**。
///
/// 历史：v1.21 之前这批 HTML/CSS/webp 直接摊在 Raw/Playland 下随包发布；v1.22 起移出安装包，
/// 改成首次进入时从服务端 /api/playland/bundle 整包下载并缓存。实际用下来，网页游戏只是
/// 补充，家庭第一次点进游戏乐园却经常因为没网/服务端旧版本被挡在「需要联网下载一次」上，
/// 所以 v1.27 起重新内置：源文件仍在 Resources/Raw/Playland 下（唯一数据源），
/// 打包时压成 Resources/Raw/Playland.zip 一个 MauiAsset，进游戏时释放到应用数据目录，
/// 再用 file:// 交给 WebView，全程不联网。
///
/// 为什么用 zip 而不是把目录直接摊成 MauiAsset：Android 上 file:// 不能直接读 APK 内资源，
/// 而 OpenAppPackageFileAsync 只能按已知文件名逐个读；压成一个 zip 后解压一次即可拿到完整目录树
/// （页面之间大量相对路径引用），也和 Nsfd.zip / ScienceLab.zip 的做法一致。
///
/// 目录布局：
/// <code>
///   {AppData}/playland/app/index.html
///   {AppData}/playland/app/.assetversion     app 版本号，应用升级后自动重新释放
/// </code>
/// 旧版按需下载留下的 current.json / v-* / dl / 根目录散文件在成功释放后顺手清掉。
/// </summary>
public static class PlaylandAssets
{
    /// <summary>打包资源名（对应 Resources/Raw/Playland.zip，由 Scripts/sync_playland.py 生成）。</summary>
    private const string AssetName = "Playland.zip";

    /// <summary>zip 内部顶层目录名。</summary>
    private const string ZipTop = "Playland/";

    /// <summary>应用数据目录下的根文件夹（旧版下载缓存也在这里，释放后清理）。</summary>
    private const string Folder = "playland";

    /// <summary>内置资源释放到根文件夹下的子目录，避免和旧版 v-* 布局混在一起。</summary>
    private const string AppFolder = "app";

    private const string VersionFile = ".assetversion";

    private static readonly SemaphoreSlim Gate = new(1, 1);

    /// <summary>旧版下载缓存 / 旧布局所在的根目录。</summary>
    public static string BasePath => Path.Combine(FileSystem.AppDataDirectory, Folder);

    /// <summary>内置资源释放后的目录。</summary>
    public static string RootPath => Path.Combine(BasePath, AppFolder);

    /// <summary>游戏大厅页面路径。</summary>
    public static string IndexPath => Path.Combine(RootPath, "index.html");

    private static string VersionFilePath => Path.Combine(RootPath, VersionFile);

    /// <summary>资源版本标记：跟随应用版本，应用一升级就重新释放一次。</summary>
    private static string Version => $"{AppVersion.Version}({AppInfo.Current.BuildString})";

    /// <summary>
    /// 进入游戏时调用：保证内置资源已释放到本地，返回大厅 index.html 的 file:// 地址。
    /// 不发起任何网络请求；任何失败都不抛异常，把原因放进 <see cref="PlaylandLoadResult.Error"/>。
    /// </summary>
    /// <param name="force">忽略版本标记，强制重新释放（「重试」按钮用）。</param>
    public static async Task<PlaylandLoadResult> EnsureAsync(bool force = false, CancellationToken ct = default)
    {
        // 同一时间只允许一次释放：后来者排队等待，而不是直接报「正在打开中」
        // （连点两下游戏、或刚退出又点另一款时，第一次释放还没结束就会撞上）。
        try
        {
            await Gate.WaitAsync(ct).ConfigureAwait(false);
        }
        catch (OperationCanceledException)
        {
            return Fail("游戏打开被取消");
        }

        try
        {
            Directory.CreateDirectory(BasePath);

            if (!force && IsUpToDate())
            {
                CleanupLegacy();
                return Success();
            }

            var tmp = RootPath + ".tmp";
            try
            {
                if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
                Directory.CreateDirectory(tmp);

                await using var stream = await FileSystem.OpenAppPackageFileAsync(AssetName).ConfigureAwait(false);
                using var archive = new ZipArchive(stream, ZipArchiveMode.Read);
                foreach (var entry in archive.Entries)
                {
                    ct.ThrowIfCancellationRequested();

                    // 目录项跳过；目录穿越项忽略
                    var rel = entry.FullName.Replace('\\', '/');
                    if (rel.StartsWith(ZipTop, StringComparison.OrdinalIgnoreCase))
                        rel = rel[ZipTop.Length..];
                    if (string.IsNullOrEmpty(rel) || rel.EndsWith('/') || rel.Contains("..", StringComparison.Ordinal))
                        continue;

                    var dest = Path.GetFullPath(Path.Combine(tmp, rel.Replace('/', Path.DirectorySeparatorChar)));
                    if (!dest.StartsWith(Path.GetFullPath(tmp), StringComparison.OrdinalIgnoreCase))
                        continue;

                    var dir = Path.GetDirectoryName(dest);
                    if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
                    entry.ExtractToFile(dest, overwrite: true);
                }

                if (!File.Exists(Path.Combine(tmp, "index.html")))
                    return Fail("应用内置的游戏资源不完整，请重新安装应用");

                await File.WriteAllTextAsync(Path.Combine(tmp, VersionFile), Version, ct).ConfigureAwait(false);

                if (Directory.Exists(RootPath)) Directory.Delete(RootPath, true);
                Directory.Move(tmp, RootPath);
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                try { if (Directory.Exists(tmp)) Directory.Delete(tmp, true); } catch { }
                AppLog.W("游戏", "释放内置网页游戏资源失败", ex);

                // 旧版已释放的资源还在时退回旧版，至少能玩
                if (File.Exists(IndexPath))
                {
                    CleanupLegacy();
                    return Success();
                }
                return Fail("游戏资源准备失败：" + ex.Message);
            }

            CleanupLegacy();
            return Success();
        }
        catch (OperationCanceledException)
        {
            return Fail("游戏打开被取消");
        }
        catch (Exception ex)
        {
            AppLog.W("游戏", "游戏资源准备失败", ex);
            return Fail("游戏资源准备失败：" + ex.Message);
        }
        finally
        {
            Gate.Release();
        }
    }

    private static PlaylandLoadResult Success() =>
        new(true, new Uri(IndexPath).AbsoluteUri, Version, null);

    private static PlaylandLoadResult Fail(string error) => new(false, null, null, error);

    private static bool IsUpToDate()
    {
        try
        {
            return File.Exists(IndexPath)
                && File.Exists(VersionFilePath)
                && File.ReadAllText(VersionFilePath).Trim() == Version;
        }
        catch
        {
            return false;
        }
    }

    /// <summary>
    /// 清掉 v1.22~v1.26 按需下载留下的缓存（current.json、v-*、dl、根目录散文件）。
    /// 只处理 playland/ 下我们自己的东西，不碰 app/。
    /// </summary>
    private static void CleanupLegacy()
    {
        try
        {
            if (!Directory.Exists(BasePath)) return;

            var app = Path.GetFullPath(RootPath);
            foreach (var dir in Directory.EnumerateDirectories(BasePath))
            {
                var full = Path.GetFullPath(dir);
                if (string.Equals(full, app, StringComparison.OrdinalIgnoreCase)) continue;
                var name = Path.GetFileName(full);
                if (name.StartsWith("v-", StringComparison.Ordinal) || name.Equals("dl", StringComparison.OrdinalIgnoreCase))
                {
                    try { Directory.Delete(full, true); } catch { }
                }
            }

            var current = Path.Combine(BasePath, "current.json");
            SafeDelete(current);
            SafeDelete(Path.Combine(BasePath, "index.html"));
            SafeDelete(Path.Combine(BasePath, VersionFile));
            var pages = Path.Combine(BasePath, "pages");
            if (Directory.Exists(pages))
            {
                try { Directory.Delete(pages, true); } catch { }
            }
        }
        catch (Exception)
        {
            // 清理失败最多占点空间，不影响游戏
        }
    }

    private static void SafeDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }
}
