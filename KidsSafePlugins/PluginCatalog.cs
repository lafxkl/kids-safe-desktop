using System.Text.Json.Nodes;

namespace KidsSafeDesktop.Plugins;

/// <summary>
/// 装载结果。坏掉的插件也要能显示出来——
/// 「装了但一片空白」比「装了并明确告诉你第 3 行写错了」难查一百倍。
/// </summary>
public sealed class PluginEntry
{
    public required string Directory { get; init; }
    public PluginManifest? Manifest { get; init; }

    /// <summary>装载失败的原因；成功时为 null。</summary>
    public IReadOnlyList<string> Errors { get; init; } = [];

    /// <summary>和当前 App 版本不匹配（清单声明的 minAppVersion 更高）。</summary>
    public bool Incompatible { get; init; }

    public bool Ok => Manifest is not null && Errors.Count == 0;

    public string Id => Manifest?.Id ?? System.IO.Path.GetFileName(Directory);
    public string Name => Manifest?.Name ?? Id;
}

/// <summary>
/// 从目录里发现插件：一个子目录 = 一个插件，子目录里必须有 plugin.json。
///
/// 为什么不支持把插件都塞进一个 json 数组：插件要能单独装、单独删、单独改版本。
/// 一个目录一个插件，解压覆盖就是升级，删目录就是卸载，家长也能自己看懂。
/// </summary>
public sealed class PluginCatalog
{
    public const string ManifestFileName = "plugin.json";

    private readonly string _root;
    private readonly Func<string> _appVersion;

    public PluginCatalog(string rootDirectory, Func<string>? appVersion = null)
    {
        _root = rootDirectory;
        _appVersion = appVersion ?? (() => "0.0.0");
    }

    public string Root => _root;

    public void EnsureRoot()
    {
        if (!Directory.Exists(_root)) Directory.CreateDirectory(_root);
    }

    public IReadOnlyList<PluginEntry> Scan()
    {
        if (!Directory.Exists(_root)) return [];

        var list = new List<PluginEntry>();
        foreach (var dir in Directory.GetDirectories(_root).OrderBy(d => d, StringComparer.OrdinalIgnoreCase))
        {
            var entry = Load(dir);
            if (entry is not null) list.Add(entry);
        }
        return list;
    }

    /// <summary>目录里没有 plugin.json 就返回 null（不是插件目录，安静跳过）。</summary>
    public PluginEntry? Load(string directory)
    {
        var file = Path.Combine(directory, ManifestFileName);
        if (!File.Exists(file)) return null;

        string json;
        try
        {
            json = File.ReadAllText(file);
        }
        catch (Exception ex)
        {
            return new PluginEntry { Directory = directory, Errors = [$"读不了 plugin.json：{ex.Message}"] };
        }

        var manifest = PluginManifest.Parse(json, out var errors);
        var compatible = manifest.IsCompatibleWith(_appVersion());
        var list = new List<string>(errors);

        if (!compatible)
            list.Add($"需要 App {manifest.MinAppVersion} 或更高版本，当前是 {_appVersion()}");

        if (list.Count > 0)
            return new PluginEntry { Directory = directory, Manifest = null, Errors = list, Incompatible = !compatible };

        manifest.AttachSource(directory);
        return new PluginEntry { Directory = directory, Manifest = manifest };
    }

    /// <summary>
    /// 把内置示例插件从安装包里铺到可写目录（只在目标不存在时铺）。
    /// 家长第一次打开插件中心就能看到一个能用的例子，比看文档快。
    /// </summary>
    public static void SeedFrom(string sourceDirectory, string targetDirectory)
    {
        if (!Directory.Exists(sourceDirectory)) return;

        foreach (var src in Directory.GetDirectories(sourceDirectory))
        {
            var name = Path.GetFileName(src);
            var dst = Path.Combine(targetDirectory, name);
            if (Directory.Exists(dst)) continue;

            Directory.CreateDirectory(dst);
            foreach (var file in Directory.GetFiles(src))
                File.Copy(file, Path.Combine(dst, Path.GetFileName(file)), overwrite: false);
        }
    }
}

/// <summary>
/// 内置插件的 C# 接口。
///
/// 适用场景：逻辑复杂到用 json 描述不清（比如要读本地数据、要算分数），
/// 且愿意随 App 一起发版。实现类在 App 启动时注册进 PluginRegistry，
/// 在插件中心里与外部插件并列显示、用同一套开关。
/// 注意：这类插件跑在 App 进程里，能力不受清单约束——只放自己人写的代码。
/// </summary>
public interface IKidsSafePlugin
{
    string Id { get; }
    string Name { get; }
    string Description { get; }

    /// <summary>是否需要联网。true 时启用前同样要给家长看隐私说明。</summary>
    bool UsesNetwork { get; }

    string Privacy { get; }

    Task<PluginResult> InvokeAsync(string input, CancellationToken ct = default);
}

/// <summary>内置插件的注册表。外部插件不在这里，它们由 PluginCatalog 从磁盘发现。</summary>
public sealed class BuiltinPluginRegistry
{
    private readonly Dictionary<string, IKidsSafePlugin> _items = new(StringComparer.Ordinal);

    public void Add(IKidsSafePlugin plugin) => _items[plugin.Id] = plugin;

    public IReadOnlyCollection<IKidsSafePlugin> All => _items.Values;

    public IKidsSafePlugin? Find(string id) => _items.TryGetValue(id, out var p) ? p : null;
}

/// <summary>
/// 插件状态存储（开关、密钥）。
/// 密钥读写是异步的——安卓的 SecureStorage 走 keystore，同步等它会卡住 UI 线程。
/// </summary>
public interface IPluginStateStore
{
    bool IsEnabled(string pluginId);
    void SetEnabled(string pluginId, bool enabled);

    Task<string?> GetSecretAsync(string pluginId, string key);
    Task SetSecretAsync(string pluginId, string key, string? value);
}

/// <summary>内存实现，命令行与单元测试用。</summary>
public sealed class MemoryPluginStateStore : IPluginStateStore
{
    private readonly Dictionary<string, bool> _enabled = new(StringComparer.Ordinal);
    private readonly Dictionary<string, string> _secrets = new(StringComparer.Ordinal);

    public bool IsEnabled(string pluginId) => _enabled.TryGetValue(pluginId, out var v) && v;

    public void SetEnabled(string pluginId, bool enabled) => _enabled[pluginId] = enabled;

    public Task<string?> GetSecretAsync(string pluginId, string key)
        => Task.FromResult(_secrets.TryGetValue(pluginId + "/" + key, out var v) ? v : null);

    public Task SetSecretAsync(string pluginId, string key, string? value)
    {
        if (string.IsNullOrEmpty(value)) _secrets.Remove(pluginId + "/" + key);
        else _secrets[pluginId + "/" + key] = value;
        return Task.CompletedTask;
    }

    /// <summary>命令行用：把密钥从 JSON 文件一次性灌进来（扁平或按插件 id 分组都认）。</summary>
    public void LoadSecretsFromJson(string json, string? onlyPluginId = null)
    {
        if (JsonNode.Parse(json) is not JsonObject root) return;

        if (onlyPluginId is not null && root[onlyPluginId] is JsonObject group)
        {
            foreach (var s in group) SetSecretAsync(onlyPluginId, s.Key, s.Value?.ToString()).Wait();
            return;
        }

        foreach (var kv in root)
        {
            if (kv.Value is JsonObject inner)
                foreach (var s in inner) SetSecretAsync(kv.Key, s.Key, s.Value?.ToString()).Wait();
            else if (onlyPluginId is not null)
                SetSecretAsync(onlyPluginId, kv.Key, kv.Value?.ToString()).Wait();
        }
    }
}
