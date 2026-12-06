using KidsSafeDesktop.Plugins;

namespace KidsSafeDesktop.Services;

/// <summary>
/// 插件中心的数据入口。只管三件事：有哪些插件、开关与密钥存在哪、点一下试运行。
/// 真正的执行逻辑在 KidsSafePlugins（无 MAUI 依赖），这里只做平台适配。
/// </summary>
public interface IPluginService
{
    /// <summary>
    /// 插件安装目录。安卓上是 <c>Android/data/&lt;包名&gt;/files/plugins</c>（外部可见，
    /// 家长可以直接把插件文件夹拷进去）；该目录不可写时退回应用私有目录。
    /// </summary>
    string RootDirectory { get; }

    /// <summary>插件目录是否外部可见（安卓外部私有目录为 true；退回私有目录为 false）。</summary>
    bool RootIsExternal { get; }

    /// <summary>扫描已安装插件。发现失败也会返回条目，Errors 里写清原因。</summary>
    Task<IReadOnlyList<PluginEntry>> ListAsync(bool refresh = false);

    bool IsEnabled(string pluginId);
    Task SetEnabledAsync(string pluginId, bool enabled);

    Task<string?> GetSecretAsync(string pluginId, string key);
    Task SetSecretAsync(string pluginId, string key, string? value);

    /// <summary>跑一次。未启用、缺密钥、清单坏了都会返回 Ok=false + 一句人话。</summary>
    Task<PluginResult> RunAsync(string pluginId, string input, CancellationToken ct = default);

    /// <summary>把随包内置的示例插件铺到安装目录，返回新铺的数量。重复调用不会覆盖。</summary>
    Task<int> SeedSamplesAsync();
}
