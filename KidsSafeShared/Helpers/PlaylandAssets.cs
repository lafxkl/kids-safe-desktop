using System.IO.Compression;
using System.Net;
using System.Text.Json;
using KidsSafeDesktop.Services;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Helpers;

/// <summary>一次「进入游戏」时加载资源的结果。</summary>
/// <param name="Ok">可以打开网页（可能来自旧缓存）。</param>
/// <param name="HomeUrl">已就绪目录下 index.html 的 file:// 地址。</param>
/// <param name="Version">本地实际使用的资源版本。</param>
/// <param name="Bytes">本次新下载的字节数，0 表示没下载。</param>
/// <param name="FromCache">没有联网，直接用本地缓存。</param>
/// <param name="Stale">联网失败，退回的是旧缓存（能玩，但不是最新）。</param>
/// <param name="Error">失败原因，已整理成能给家长看的话。</param>
public sealed record PlaylandLoadResult(
    bool Ok,
    string? HomeUrl,
    string? Version,
    long Bytes,
    bool FromCache,
    bool Stale,
    string? Error);

/// <summary>下载进度：已下载 / 总字节（总字节未知时为 -1）。</summary>
public readonly record struct PlaylandProgress(long Done, long Total);

/// <summary>
/// 「游戏乐园」网页游戏资源：安装包不再内置，改为**进入时按需下载**。
///
/// 变化的原因很直接：这批文件（初版 23 个 1.7 MB，现在 100 个 4.9 MB）是安装包里最「不值得常驻」的部分 ——
/// 改一个游戏的手机适配就要重新发一次包，而绝大多数家庭一周也点不进一次游戏乐园。
/// 现在它跟着语音包的做法走服务端：客户端首次进入下载一次，之后按版本比对，
/// 版本没变就直接打开本地缓存（0 网络请求），安装包也少了这 4.9 MB。
///
/// 与语音包不同，这里**没有内置兜底**：没网的第一次进不去游戏乐园。
/// 这不是妥协，是取舍 —— 内置 19 款原生小游戏完全离线可玩，网页游戏只是补充；
/// 界面会明确说「首次进入需要联网下载」，并给一个重试按钮，而不是让人对着白屏猜。
///
/// 目录布局（版本目录 + current.json，切换是原子的）：
/// <code>
///   {AppData}/playland/current.json          {"version":"d882652bdc","bytes":...,"checkedAt":...}
///   {AppData}/playland/v-d882652bdc/index.html
///   {AppData}/playland/dl/playland-d882652bdc.zip.part   断点续传的半成品
/// </code>
/// 为什么用版本目录而不是覆盖写：覆盖到一半断网，页面会变成「新 HTML + 旧图片」，
/// 轻则样式错乱，重则脚本报错白屏。新版本解压完整后再切换 current.json，
/// 最差情况也只是继续用上一版。
/// </summary>
public static class PlaylandAssets
{
    private const string Folder = "playland";
    private const string CurrentName = "current.json";
    private const int BufferSize = 81920;

    /// <summary>缓存有效期：超过这个时间才去问一次服务端有没有新版。</summary>
    /// <remarks>
    /// 每次进入都发一次 info 请求也能工作，但游戏乐园是孩子随手点开的地方，
    /// 让「打开游戏」先等一个网络往返不值得。12 小时是折中：
    /// 改了游戏，最晚半天内所有设备都能拿到；平时打开则完全不联网。
    /// </remarks>
    private static readonly TimeSpan RecheckAfter = TimeSpan.FromHours(12);

    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromMinutes(3) };
    private static readonly SemaphoreSlim Gate = new(1, 1);
    private static readonly JsonSerializerOptions Json = new() { PropertyNameCaseInsensitive = true };

    /// <summary>资源根目录。</summary>
    public static string RootPath => Path.Combine(FileSystem.AppDataDirectory, Folder);

    private static string CurrentPath => Path.Combine(RootPath, CurrentName);
    private static string DownloadDir => Path.Combine(RootPath, "dl");

    /// <summary>
    /// 进入游戏时调用：保证本地有一份可用资源，返回大厅 index.html 的地址。
    /// 任何失败都不抛异常，把原因放进 <see cref="PlaylandLoadResult.Error"/>。
    /// </summary>
    /// <param name="force">忽略 12 小时缓存有效期，强制问一次服务端（「重试」按钮用）。</param>
    public static async Task<PlaylandLoadResult> EnsureAsync(
        IProgress<PlaylandProgress>? progress = null,
        bool force = false,
        CancellationToken ct = default)
    {
        if (!await Gate.WaitAsync(0, ct).ConfigureAwait(false))
            return Fail("游戏正在准备中，请稍候");

        try
        {
            Directory.CreateDirectory(RootPath);
            CleanupLegacyLayout();

            var local = ReadCurrent();
            var hasLocal = local is not null && File.Exists(Path.Combine(local.Dir, "index.html"));

            // 缓存还新鲜：直接用，连 info 都不发
            if (hasLocal && !force && DateTimeOffset.Now - local!.CheckedAt < RecheckAfter)
                return Serve(local, fromCache: true, stale: false, bytes: 0);

            var baseUrl = AppEndpoints.ResolveServer(
                ServiceProvider.GetOrDefault<ISettingsService>()?.Current.ServerUrl);

            string? serverVersion;
            try
            {
                serverVersion = await FetchVersionAsync(baseUrl, ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                return hasLocal
                    ? Serve(local!, fromCache: false, stale: true, bytes: 0)
                    : Fail("联网超时。网页小游戏首次进入需要联网下载，请检查网络后重试");
            }
            catch (NoPlaylandEndpointException)
            {
                // 家长自建的旧服务端没有这个接口：说清楚是服务端版本旧，不是家里网络坏了
                return hasLocal
                    ? Serve(local!, fromCache: false, stale: true, bytes: 0)
                    : Fail("当前服务器版本较旧，没有网页游戏资源，请更新服务端后重试");
            }
            catch (Exception ex)
            {
                AppLog.W("游戏", "查询游戏资源版本失败", ex);
                return hasLocal
                    ? Serve(local!, fromCache: false, stale: true, bytes: 0)
                    : Fail("连不上服务器。网页小游戏首次进入需要联网下载，请检查网络后重试");
            }

            if (string.IsNullOrEmpty(serverVersion))
                return hasLocal
                    ? Serve(local!, fromCache: false, stale: true, bytes: 0)
                    : Fail("服务器上还没有游戏资源，请稍后再试");

            if (hasLocal && local!.Version == serverVersion)
            {
                await TouchAsync(local).ConfigureAwait(false);   // 记下这次检查时间
                return Serve(local, fromCache: false, stale: false, bytes: 0);
            }

            var (dir, bytes, error) = await DownloadAsync(baseUrl, serverVersion, progress, ct)
                .ConfigureAwait(false);
            if (dir is null)
            {
                return hasLocal
                    ? Serve(local!, fromCache: false, stale: true, bytes: 0)
                    : Fail(error ?? "游戏资源下载失败，请检查网络后重试");
            }

            var fresh = new Current(serverVersion, bytes, DateTimeOffset.Now);
            await WriteCurrentAsync(fresh).ConfigureAwait(false);
            CleanupOldVersions(dir);

            AppLog.I("游戏", $"网页游戏资源已更新到 v{serverVersion}（{bytes / 1024} KB）");
            return Serve(fresh, fromCache: false, stale: false, bytes: bytes);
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

    // ------------------------------------------------------------------
    // 服务端
    // ------------------------------------------------------------------

    /// <summary>问服务端当前版本；没有资源返回空串。</summary>
    private static async Task<string?> FetchVersionAsync(string baseUrl, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(6));

        using var resp = await Http.GetAsync($"{baseUrl}/api/playland/info", timeout.Token)
            .ConfigureAwait(false);

        // 404 = 家长自建的旧服务端，没有这个接口。不当成网络故障，单独告诉用户。
        if (resp.StatusCode == HttpStatusCode.NotFound)
            throw new NoPlaylandEndpointException();

        resp.EnsureSuccessStatusCode();

        using var doc = JsonDocument.Parse(
            await resp.Content.ReadAsStringAsync(timeout.Token).ConfigureAwait(false));
        var root = doc.RootElement;

        if (!root.TryGetProperty("available", out var av) || av.ValueKind != JsonValueKind.True)
            return string.Empty;

        return root.TryGetProperty("version", out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString()
            : string.Empty;
    }

    /// <summary>
    /// 下载整包并解压到版本目录。返回 (目录, 下载字节, 失败原因)。
    /// 目录为 null 表示失败，调用方决定退回旧缓存还是报错。
    /// </summary>
    private static async Task<(string? Dir, long Bytes, string? Error)> DownloadAsync(
        string baseUrl,
        string version,
        IProgress<PlaylandProgress>? progress,
        CancellationToken ct)
    {
        var safe = Sanitize(version);
        var dir = Path.Combine(RootPath, "v-" + safe);
        var part = Path.Combine(DownloadDir, $"playland-{safe}.zip.part");

        try
        {
            Directory.CreateDirectory(DownloadDir);

            // 最多两轮：第一轮带 version + Range（能续传），第二轮去掉这两个头请求「无条件整包」。
            //
            // 为什么需要第二轮：`?version=` 的语义在服务端被理解成「客户端已经有的版本」，
            // 而客户端发的是「我要这个版本」——刚从 /info 拿到 current 就带着它来取包，
            // 服务端于是回 304、body 为空，本地又没有半成品可解压，界面就卡死在
            // 「游戏资源已是最新，请重试」，而且重试还会走同一串请求（v1.22 线上事故）。
            // 服务端已经改成不再按 version 回 304，这层是兜底：万一中间还有别的服务端/代理
            // 这么理解，第二轮也一定能拿到整包。
            for (var attempt = 0; attempt < 2; attempt++)
            {
                var plain = attempt > 0;
                var have = plain ? 0 : (File.Exists(part) ? new FileInfo(part).Length : 0);

                using var req = new HttpRequestMessage(
                    HttpMethod.Get,
                    plain
                        ? $"{baseUrl}/api/playland/bundle"
                        : $"{baseUrl}/api/playland/bundle?version={Uri.EscapeDataString(version)}");
                if (have > 0) req.Headers.Range = new System.Net.Http.Headers.RangeHeaderValue(have, null);

                using var resp = await Http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct)
                    .ConfigureAwait(false);

                // 304 / 416 = 「内容没变」。只有本地已有大半成品时才可以直接解压它
                //（上次下载完成但没来得及解压，重进会走到这里）；
                // 否则清掉半成品重发，绝不能报「已是最新」把用户堵在这一页。
                if (resp.StatusCode is HttpStatusCode.NotModified or HttpStatusCode.RequestedRangeNotSatisfiable)
                {
                    if (!plain && File.Exists(part) && new FileInfo(part).Length > 1024)
                        return Commit(part, dir, 0);

                    SafeDelete(part);
                    if (!plain)
                    {
                        AppLog.W("游戏", "取游戏资源返回 304/416 且本地无可用半成品，改发无条件请求");
                        continue;
                    }
                    return (null, 0, "游戏资源暂时取不到，请稍后重试");
                }

                var resumed = resp.StatusCode == HttpStatusCode.PartialContent && have > 0;
                if (!resp.IsSuccessStatusCode && !resumed)
                    return (null, 0, $"游戏资源下载失败（{(int)resp.StatusCode}）");

                var bodyTotal = resp.Content.Headers.ContentLength ?? -1;
                var total = resumed && bodyTotal > 0 ? have + bodyTotal : bodyTotal;
                var got = resumed ? have : 0;
                progress?.Report(new PlaylandProgress(got, total));

                var lastReport = got;
                await using (var src = await resp.Content.ReadAsStreamAsync(ct).ConfigureAwait(false))
                await using (var dst = new FileStream(part, resumed ? FileMode.Append : FileMode.Create,
                                 FileAccess.Write, FileShare.None, BufferSize, useAsync: true))
                {
                    var buf = new byte[BufferSize];
                    int n;
                    while ((n = await src.ReadAsync(buf.AsMemory(0, buf.Length), ct).ConfigureAwait(false)) > 0)
                    {
                        await dst.WriteAsync(buf.AsMemory(0, n), ct).ConfigureAwait(false);
                        got += n;
                        // 每 64 KB 报一次：500 KB 的包，进度条能走出十几格，看得出在动
                        if (got - lastReport >= 65536 || (total > 0 && got >= total))
                        {
                            lastReport = got;
                            progress?.Report(new PlaylandProgress(got, total));
                        }
                    }
                }

                if (total > 0 && got < total)
                    return (null, got, "游戏资源没下完，下次会接着下");

                if (got < 1024)
                {
                    SafeDelete(part);
                    return (null, got, "游戏资源文件不完整");
                }

                return Commit(part, dir, got);
            }

            return (null, 0, "游戏资源暂时取不到，请稍后重试");
        }
        catch (OperationCanceledException)
        {
            return (null, 0, "游戏资源下载被取消");
        }
        catch (Exception ex)
        {
            AppLog.W("游戏", "下载游戏资源失败", ex);
            return (null, 0, "游戏资源下载失败：" + ex.Message);
        }
    }

    /// <summary>
    /// 解压到临时目录 → 校验 index.html → 整体改名为版本目录。
    /// 中途失败只会留下一个 .tmp，不会被 current.json 指向。
    /// </summary>
    private static (string? Dir, long Bytes, string? Error) Commit(string part, string dir, long got)
    {
        var tmp = dir + ".tmp";
        try
        {
            if (Directory.Exists(tmp)) Directory.Delete(tmp, true);
            Directory.CreateDirectory(tmp);

            if (!Extract(part, tmp, out var error))
            {
                try { Directory.Delete(tmp, true); } catch { }
                SafeDelete(part);
                return (null, got, error ?? "游戏资源解压失败");
            }

            if (Directory.Exists(dir)) Directory.Delete(dir, true);
            Directory.Move(tmp, dir);
            SafeDelete(part);
            return (dir, got, null);
        }
        catch (Exception ex)
        {
            try { if (Directory.Exists(tmp)) Directory.Delete(tmp, true); } catch { }
            AppLog.W("游戏", "提交游戏资源失败", ex);
            return (null, got, "游戏资源解压失败：" + ex.Message);
        }
    }

    /// <summary>解压 zip，返回是否拿到了可用的 index.html。</summary>
    private static bool Extract(string zipPath, string target, out string? error)
    {
        error = null;
        try
        {
            var root = Path.GetFullPath(target);
            using var zip = ZipFile.OpenRead(zipPath);
            foreach (var entry in zip.Entries)
            {
                if (string.IsNullOrEmpty(entry.Name)) continue;            // 目录项
                var rel = entry.FullName.Replace('\\', '/');
                if (rel.Contains("..", StringComparison.Ordinal)) continue;  // 防目录穿越

                var dest = Path.GetFullPath(Path.Combine(root, rel.Replace('/', Path.DirectorySeparatorChar)));
                if (!dest.StartsWith(root, StringComparison.OrdinalIgnoreCase)) continue;

                var parent = Path.GetDirectoryName(dest);
                if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
                entry.ExtractToFile(dest, overwrite: true);
            }

            if (File.Exists(Path.Combine(root, "index.html"))) return true;
            error = "游戏资源包里没有 index.html";
            return false;
        }
        catch (Exception ex)
        {
            error = "游戏资源解压失败：" + ex.Message;
            return false;
        }
    }

    // ------------------------------------------------------------------
    // 本地状态
    // ------------------------------------------------------------------

    private sealed record Current(string Version, long Bytes, DateTimeOffset CheckedAt)
    {
        /// <summary>版本目录，按版本号推导，不在 json 里存路径（避免被改坏后指到别处）。</summary>
        [System.Text.Json.Serialization.JsonIgnore]
        public string Dir => Path.Combine(PlaylandAssets.RootPath, "v-" + Sanitize(Version));
    }

    /// <summary>服务端没有 /api/playland 接口（家长自建的旧版本）。</summary>
    private sealed class NoPlaylandEndpointException : Exception
    {
        public NoPlaylandEndpointException() : base("服务端没有游戏资源接口") { }
    }

    private static PlaylandLoadResult Serve(Current c, bool fromCache, bool stale, long bytes) =>
        new(true, new Uri(Path.Combine(c.Dir, "index.html")).AbsoluteUri,
            c.Version, bytes, fromCache, stale, null);

    private static PlaylandLoadResult Fail(string error) =>
        new(false, null, null, 0, false, false, error);

    private static Current? ReadCurrent()
    {
        try
        {
            if (!File.Exists(CurrentPath)) return null;
            var c = JsonSerializer.Deserialize<Current>(File.ReadAllText(CurrentPath), Json);
            if (c is null || string.IsNullOrWhiteSpace(c.Version)) return null;
            return c;
        }
        catch (Exception)
        {
            return null;   // 文件被写坏：当作没有缓存，重新下载
        }
    }

    private static async Task WriteCurrentAsync(Current c)
    {
        try
        {
            var tmp = CurrentPath + ".tmp";
            await File.WriteAllTextAsync(tmp, JsonSerializer.Serialize(c, Json)).ConfigureAwait(false);
            File.Move(tmp, CurrentPath, overwrite: true);
        }
        catch (Exception ex)
        {
            AppLog.W("游戏", "写入游戏缓存标记失败", ex);
        }
    }

    /// <summary>版本没变时只刷新「最后检查时间」，不用重写整个清单。</summary>
    private static async Task TouchAsync(Current c)
    {
        var updated = c with { CheckedAt = DateTimeOffset.Now };
        try
        {
            var tmp = CurrentPath + ".tmp";
            await File.WriteAllTextAsync(tmp, JsonSerializer.Serialize(updated, Json)).ConfigureAwait(false);
            File.Move(tmp, CurrentPath, overwrite: true);
        }
        catch (Exception)
        {
            // 写不进去只影响「多久后再检查」，不影响能不能玩，不打扰用户
        }
    }

    /// <summary>删掉除当前版本外的旧版本目录，避免装着三四个版本的白占空间。</summary>
    private static void CleanupOldVersions(string keep)
    {
        try
        {
            foreach (var d in Directory.EnumerateDirectories(RootPath, "v-*"))
            {
                if (string.Equals(Path.GetFullPath(d), Path.GetFullPath(keep), StringComparison.OrdinalIgnoreCase))
                    continue;
                try { Directory.Delete(d, true); } catch { }
            }
        }
        catch (Exception)
        {
            // 清理失败不影响使用
        }
    }

    /// <summary>
    /// 清掉老版本的释放布局（文件直接摊在 playland/ 根下）。
    /// v1.21 之前安装包自带这批文件，升级上来的设备会留下 1.7 MB 垃圾（当时只有 23 个文件），
    /// 这里顺手删掉；只删我们自己的 index.html / pages，不动任何其它东西。
    /// </summary>
    private static void CleanupLegacyLayout()
    {
        try
        {
            if (File.Exists(CurrentPath)) return;

            var legacyIndex = Path.Combine(RootPath, "index.html");
            var legacyPages = Path.Combine(RootPath, "pages");
            if (!File.Exists(legacyIndex)) return;

            SafeDelete(legacyIndex);
            if (Directory.Exists(legacyPages)) Directory.Delete(legacyPages, true);
            SafeDelete(Path.Combine(RootPath, ".assetversion"));
        }
        catch (Exception)
        {
            // 删不掉最多占点空间，不影响游戏
        }
    }

    private static string Sanitize(string version)
    {
        var safe = new string(version.Where(c => char.IsAsciiLetterOrDigit(c) || c == '-').ToArray());
        return safe.Length == 0 ? "unknown" : safe;
    }

    private static void SafeDelete(string path)
    {
        try { if (File.Exists(path)) File.Delete(path); } catch { }
    }
}
