using System.Text.Json.Nodes;
using KidsSafeDesktop.Helpers;
using KidsSafeDesktop.Plugins;
using Microsoft.Maui.Storage;

namespace KidsSafeDesktop.Services;

/// <summary>
/// 插件中心的实现：目录发现 + 开关 + 密钥 + 执行。
///
/// 三处刻意设计，都是为了「家长看得懂、孩子碰不到」：
/// 1. 插件目录在 AppData 下，卸载 App 一起清掉，不留尾巴；
/// 2. 开关默认关、且入口在家长中心（有 PIN 挡着），孩子端根本进不来；
/// 3. 密钥优先进 SecureStorage，个别机型 keystore 不可用时退化为应用私有目录里的明文，
///    与 StoryLoomAi 的处理保持一致——宁可降级也要能用，但要留日志。
/// </summary>
public sealed class PluginService : IPluginService
{
    private const string PrefEnabledPrefix = "plugin_on_";
    private const string SecurePrefix = "plugin_secret_";
    private const string PlainPrefix = "plugin_secret_plain_";
    private const string SampleIndexAsset = "plugins/index.json";

    private readonly PluginCatalog _catalog;
    private readonly PluginRunner _runner = new();
    private readonly object _gate = new();

    private List<PluginEntry>? _cache;

    public PluginService()
    {
        (RootDirectory, RootIsExternal) = ResolveRoot();
        _catalog = new PluginCatalog(RootDirectory, () => AppVersion.Version);

        // 目录必须**在应用启动时就存在**：家长想先把插件文件夹拷进去再打开 App，
        // 以前要先进一次「插件中心」才会 EnsureRoot，等于永远看不到目录。
        AppLog.I("插件", $"插件目录就绪：{RootDirectory}" +
                        (RootIsExternal ? "（外部可见，可用文件管理器或 adb 放入插件）"
                                        : "（应用私有目录，外部不可见）"));
    }

    public string RootDirectory { get; }

    /// <summary>插件目录是否落在「外部可见」的位置（安卓外部私有目录为 true，兜底私有目录为 false）。</summary>
    public bool RootIsExternal { get; }

    /// <summary>
    /// 选插件根目录。安卓优先用 <c>Android/data/&lt;包名&gt;/files/plugins</c>：
    /// 与日志目录同一套约定，家长能通过文件管理器 / adb 把插件放进去；
    /// 内部私有目录（/data/user/0/...）家长根本碰不到，等于「插件功能不可用」。
    /// 外部目录不可写时退回内部私有目录，功能不中断。
    /// </summary>
    private static (string Path, bool External) ResolveRoot()
    {
        try
        {
#if ANDROID
            var ext = global::Android.App.Application.Context.GetExternalFilesDir(null);
            if (ext is not null && !string.IsNullOrEmpty(ext.AbsolutePath))
            {
                var dir = Path.Combine(ext.AbsolutePath, "plugins");
                Directory.CreateDirectory(dir);

                // 真写一次再确认，避免某些机型返回路径但无写权限
                var probe = Path.Combine(dir, ".probe");
                File.WriteAllText(probe, "1");
                File.Delete(probe);

                return (dir, true);
            }
#endif
        }
        catch (Exception ex)
        {
            AppLog.W("插件", "外部插件目录不可用，改用应用私有目录", ex);
        }

        var fallback = Path.Combine(FileSystem.AppDataDirectory, "plugins");
        try { Directory.CreateDirectory(fallback); } catch { /* 建不出来只能等 EnsureRoot 再试 */ }
        return (fallback, false);
    }

    // ── 列插件 ──────────────────────────────────────────────

    public async Task<IReadOnlyList<PluginEntry>> ListAsync(bool refresh = false)
    {
        if (!refresh && _cache is not null) return _cache;

        await Task.Run(() =>
        {
            _catalog.EnsureRoot();
            var list = _catalog.Scan().ToList();
            lock (_gate) _cache = list;
        }).ConfigureAwait(false);

        return _cache ?? [];
    }

    public PluginEntry? Find(string pluginId)
        => _cache?.FirstOrDefault(e => string.Equals(e.Id, pluginId, StringComparison.Ordinal));

    // ── 开关 ────────────────────────────────────────────────

    public bool IsEnabled(string pluginId) => Preferences.Get(PrefEnabledPrefix + pluginId, false);

    public Task SetEnabledAsync(string pluginId, bool enabled)
    {
        Preferences.Set(PrefEnabledPrefix + pluginId, enabled);
        AppLog.I("插件", $"{pluginId} {(enabled ? "已启用" : "已停用")}");
        return Task.CompletedTask;
    }

    // ── 密钥 ────────────────────────────────────────────────

    public async Task<string?> GetSecretAsync(string pluginId, string key)
    {
        try
        {
            var v = await SecureStorage.GetAsync(SecurePrefix + pluginId + "_" + key);
            if (!string.IsNullOrEmpty(v)) return v;
        }
        catch (Exception ex)
        {
            AppLog.W("插件", $"{pluginId}/{key} 从 SecureStorage 读取失败，改用兜底", ex);
        }
        return Preferences.Get(PlainPrefix + pluginId + "_" + key, "");
    }

    public async Task SetSecretAsync(string pluginId, string key, string? value)
    {
        var v = value?.Trim() ?? "";
        try
        {
            if (v.Length == 0) SecureStorage.Remove(SecurePrefix + pluginId + "_" + key);
            else await SecureStorage.SetAsync(SecurePrefix + pluginId + "_" + key, v);
            Preferences.Remove(PlainPrefix + pluginId + "_" + key);
        }
        catch (Exception ex)
        {
            AppLog.W("插件", $"{pluginId}/{key} 写入 SecureStorage 失败，退化明文存储", ex);
            try
            {
                if (v.Length == 0) Preferences.Remove(PlainPrefix + pluginId + "_" + key);
                else Preferences.Set(PlainPrefix + pluginId + "_" + key, v);
            }
            catch { /* 存不下就算了，试运行时会提示缺密钥 */ }
        }
    }

    // ── 执行 ────────────────────────────────────────────────

    public async Task<PluginResult> RunAsync(string pluginId, string input, CancellationToken ct = default)
    {
        if (_cache is null) await ListAsync().ConfigureAwait(false);

        var entry = Find(pluginId);
        if (entry is null)
            return PluginResult.Failure("找不到这个插件，可能已经被删掉了。下拉刷新一下。", 0);

        if (!entry.Ok)
            return PluginResult.Failure("插件清单有问题：" + string.Join("；", entry.Errors), 0);

        if (!IsEnabled(pluginId))
            return PluginResult.Failure("插件还没启用：先打开上面的开关", 0);

        var m = entry.Manifest!;
        var secrets = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var s in m.Secrets)
        {
            var v = await GetSecretAsync(pluginId, s.Key).ConfigureAwait(false);
            if (!string.IsNullOrEmpty(v)) secrets[s.Key] = v;
        }

        var result = await _runner.RunAsync(m, input ?? "", secrets, AppVersion.Version, ct).ConfigureAwait(false);

        AppLog.I("插件", $"{pluginId} 调用{(result.Ok ? "成功" : "失败")}：{result.ElapsedMs}ms" +
                        (result.Ok ? $"，{result.Frames} 帧，{result.Text?.Length ?? 0} 字" : $"，{result.Error}"));

        return result;
    }

    // ── 内置示例 ────────────────────────────────────────────

    public async Task<int> SeedSamplesAsync()
    {
        try
        {
            _catalog.EnsureRoot();

            var index = await ReadAssetAsync(SampleIndexAsset).ConfigureAwait(false);
            if (string.IsNullOrWhiteSpace(index)) return 0;

            if (JsonNode.Parse(index) is not JsonObject root || root["samples"] is not JsonArray arr) return 0;

            var count = 0;
            foreach (var item in arr)
            {
                var id = item?.ToString();
                if (string.IsNullOrWhiteSpace(id)) continue;

                var dir = Path.Combine(RootDirectory, id);
                var manifestPath = Path.Combine(dir, PluginCatalog.ManifestFileName);
                if (File.Exists(manifestPath)) continue; // 已经装过（可能已被家长改过密钥），不覆盖

                var json = await ReadAssetAsync($"plugins/{id}/{PluginCatalog.ManifestFileName}").ConfigureAwait(false);
                if (string.IsNullOrWhiteSpace(json)) continue;

                Directory.CreateDirectory(dir);
                await File.WriteAllTextAsync(manifestPath, json).ConfigureAwait(false);
                count++;
            }

            if (count > 0)
            {
                AppLog.I("插件", $"铺了 {count} 个内置示例插件到 {RootDirectory}");
                lock (_gate) _cache = null;
            }
            return count;
        }
        catch (Exception ex)
        {
            AppLog.W("插件", "铺内置示例失败（不影响手动安装的插件）", ex);
            return 0;
        }
    }

    private static async Task<string?> ReadAssetAsync(string name)
    {
        try
        {
            await using var s = await FileSystem.OpenAppPackageFileAsync(name).ConfigureAwait(false);
            using var reader = new StreamReader(s);
            return await reader.ReadToEndAsync().ConfigureAwait(false);
        }
        catch
        {
            // 包里没有这个资源（比如裁剪掉示例的发行包），安静跳过
            return null;
        }
    }
}
