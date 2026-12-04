using System.Text.Json.Nodes;
using KidsSafeDesktop.Plugins;

// 用法：
//   ksplugin validate <插件目录|插件根目录>
//   ksplugin run <插件目录> --input "要问的话" --secrets <密钥.json> [--app-version 1.21.0] [--show-request]
//
// 密钥文件可以写成扁平 { "apiKey": "..." }，也可以按插件 id 分组 { "xfyun-spark": { ... } }。

if (args.Length == 0 || args[0] is "-h" or "--help" or "help")
{
    PrintHelp();
    return 0;
}

var command = args[0];
var positional = new List<string>();
var options = new Dictionary<string, string>(StringComparer.Ordinal);
for (var i = 1; i < args.Length; i++)
{
    if (args[i].StartsWith("--", StringComparison.Ordinal))
    {
        var key = args[i][2..];
        var value = i + 1 < args.Length && !args[i + 1].StartsWith("--", StringComparison.Ordinal) ? args[++i] : "true";
        options[key] = value;
    }
    else positional.Add(args[i]);
}

if (positional.Count == 0)
{
    Console.Error.WriteLine("缺少插件目录。用法：ksplugin " + command + " <插件目录>");
    return 2;
}

var target = Path.GetFullPath(positional[0]);
var appVersion = options.TryGetValue("app-version", out var av) ? av : "0.0.0";

// 目录本身是插件，还是插件根目录（下面一层层是插件）
var directories = File.Exists(Path.Combine(target, PluginCatalog.ManifestFileName))
    ? [target]
    : Directory.Exists(target)
        ? Directory.GetDirectories(target).Where(d => File.Exists(Path.Combine(d, PluginCatalog.ManifestFileName))).ToArray()
        : [];

if (directories.Length == 0)
{
    Console.Error.WriteLine($"在 {target} 下没找到 {PluginCatalog.ManifestFileName}");
    return 2;
}

var catalog = new PluginCatalog(target, () => appVersion);
var exit = 0;

foreach (var dir in directories)
{
    var entry = catalog.Load(dir);
    if (entry is null) continue;

    Console.WriteLine();
    Console.WriteLine($"── {Path.GetFileName(dir)} ─────────────────────────────");

    if (!entry.Ok)
    {
        exit = 1;
        Console.WriteLine("  清单有问题：");
        foreach (var e in entry.Errors) Console.WriteLine("   ✗ " + e);
        continue;
    }

    var m = entry.Manifest!;
    Console.WriteLine($"  名称     {m.Name}  {m.Version}");
    Console.WriteLine($"  传输     {m.Transport.Type.ToUpperInvariant()} {m.Transport.Url}");
    Console.WriteLine($"  鉴权     {m.Transport.Auth.Type}");
    Console.WriteLine($"  密钥     {(m.Secrets.Count == 0 ? "无" : string.Join("、", m.Secrets.Select(s => s.Label.Length > 0 ? s.Label : s.Key)))}");
    Console.WriteLine($"  联网     {(m.Capabilities.Contains("network") ? "需要" : "不需要")}");
    Console.WriteLine("  清单     OK");

    if (command != "run") continue;

    var secrets = ReadSecrets(options.TryGetValue("secrets", out var sf) ? sf : null, m.Id);
    if (secrets is null) { exit = 2; continue; }

    var input = options.TryGetValue("input", out var inp) ? inp : "";
    var runner = new PluginRunner();

    if (options.ContainsKey("show-request") && m.RequestBody is not null)
    {
        var vars = new Dictionary<string, string>(StringComparer.Ordinal) { ["input"] = input, ["now"] = DateTime.Now.ToString("yyyy-MM-dd"), ["appVersion"] = appVersion };
        foreach (var s in m.Secrets) vars["secret." + s.Key] = secrets.TryGetValue(s.Key, out var v) ? Mask(v) : "";
        Console.WriteLine("  请求体   " + Template.ApplyJson(m.RequestBody, vars)!.ToJsonString());
    }

    Console.WriteLine("  调用中……");
    var result = await runner.RunAsync(m, input, secrets, appVersion);

    if (result.Ok)
    {
        Console.WriteLine($"  ✓ 成功（{result.ElapsedMs} ms / {result.Frames} 帧）");
        Console.WriteLine();
        foreach (var line in (result.Text ?? "").Split('\n')) Console.WriteLine("   " + line.TrimEnd());
    }
    else
    {
        exit = 1;
        Console.WriteLine($"  ✗ 失败（{result.ElapsedMs} ms）{(result.ErrorCode is null ? "" : $" code={result.ErrorCode}")}");
        Console.WriteLine("   " + result.Error);
        if (result.Raw is not null)
        {
            Console.WriteLine("   原始返回：");
            Console.WriteLine("   " + result.Raw.Replace("\n", "\n   "));
        }
    }
}

Console.WriteLine();
return exit;

static string Mask(string s) => string.IsNullOrEmpty(s) ? "" : s.Length <= 6 ? "***" : s[..3] + "***" + s[^2..];

static Dictionary<string, string>? ReadSecrets(string? file, string pluginId)
{
    // 没给密钥文件时给空表：这样「不需要密钥」的插件照样能跑，
    // 需要密钥的会在运行前报「还没填密钥」，比这里报错更贴切
    if (string.IsNullOrWhiteSpace(file)) return [];

    if (!File.Exists(file))
    {
        Console.Error.WriteLine($"找不到密钥文件：{file}");
        return null;
    }

    var root = JsonNode.Parse(File.ReadAllText(file));
    var dict = new Dictionary<string, string>(StringComparer.Ordinal);

    if (root is JsonObject obj)
    {
        // 分组写法：优先取本插件那一组
        if (obj[pluginId] is JsonObject group)
        {
            foreach (var kv in group) dict[kv.Key] = kv.Value?.ToString() ?? "";
            return dict;
        }
        foreach (var kv in obj)
            if (kv.Value is not JsonObject)
                dict[kv.Key] = kv.Value?.ToString() ?? "";
    }
    return dict;
}

static void PrintHelp()
{
    Console.WriteLine("""
        ksplugin —— 儿童安全桌面插件工具

        ksplugin validate <目录>                       检查 plugin.json 是否合法
        ksplugin run <目录> --input "问题" \
                 --secrets keys.json [--app-version 1.21.0] [--show-request]

        <目录> 可以是单个插件目录，也可以是放着一堆插件的根目录。
        退出码：0 全部通过，1 有失败，2 用法错误。
        """);
}
