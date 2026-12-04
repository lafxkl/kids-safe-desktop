using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace KidsSafeDesktop.Plugins;

/// <summary>
/// 模板变量替换：清单里写 {{input}}、{{secret.apiKey}}，发送前换成真实值。
///
/// 关键点在于「先替换、后序列化」的时机：只替换 JsonValue 的字符串内容，
/// 转义交给 JsonSerializer。如果反过来（先序列化成字符串再全局替换），
/// 孩子输入里的引号和换行会把整个 JSON 扯坏，那是一门心思制造注入漏洞的写法。
/// </summary>
public static class Template
{
    private static readonly Regex Placeholder =
        new(@"\{\{\s*([A-Za-z0-9_.]+)\s*\}\}", RegexOptions.Compiled);

    /// <summary>清单里出现过、但运行时没给值的变量名，用于装载阶段提前报错。</summary>
    public static IEnumerable<string> FindPlaceholders(string? text)
    {
        if (string.IsNullOrEmpty(text)) yield break;
        foreach (Match m in Placeholder.Matches(text)) yield return m.Groups[1].Value;
    }

    public static string Apply(string text, IReadOnlyDictionary<string, string> vars)
    {
        return Placeholder.Replace(text, m =>
        {
            var key = m.Groups[1].Value;
            if (vars.TryGetValue(key, out var v)) return v;
            throw new PluginException($"清单里用了 {{{{{key}}}}}，但没有对应的值（secrets 里没定义 {key}？）");
        });
    }

    /// <summary>递归替换 JSON 里所有字符串节点，返回新树（不改调用方那份清单）。</summary>
    public static JsonNode? ApplyJson(JsonNode? node, IReadOnlyDictionary<string, string> vars)
    {
        switch (node)
        {
            case null:
                return null;
            case JsonObject obj:
                {
                    var result = new JsonObject();
                    foreach (var kv in obj) result[kv.Key] = ApplyJson(kv.Value, vars);
                    return result;
                }
            case JsonArray arr:
                {
                    var result = new JsonArray();
                    foreach (var item in arr) result.Add(ApplyJson(item, vars));
                    return result;
                }
            case JsonValue val when val.TryGetValue<string>(out var s):
                return JsonValue.Create(Apply(s, vars));
            default:
                return node.DeepClone();
        }
    }

    /// <summary>
    /// 给 http 用：把 body / query / headers 里所有占位符扫一遍，
    /// 提前发现拼错的变量名，而不是等请求发出去才 401。
    /// </summary>
    public static void ValidatePlaceholders(PluginManifest manifest, IEnumerable<string> knownKeys)
    {
        var known = new HashSet<string>(knownKeys, StringComparer.Ordinal);
        var unknown = new SortedSet<string>(StringComparer.Ordinal);

        void Scan(string? s)
        {
            foreach (var name in FindPlaceholders(s))
                if (!known.Contains(name)) unknown.Add(name);
        }

        ScanTree(manifest.RequestBody);

        foreach (var q in manifest.RequestQuery.Values) Scan(q);
        foreach (var h in manifest.Transport.Headers.Values) Scan(h);
        Scan(manifest.Transport.Auth.Value);
        Scan(manifest.Transport.Auth.Name);
        // xfyun-hmac 的三段是必填项，拼错由运行时 auth 自己报，这里只查已写的
        Scan(manifest.Transport.Auth.AppId);
        Scan(manifest.Transport.Auth.ApiKey);
        Scan(manifest.Transport.Auth.ApiSecret);

        if (unknown.Count > 0)
            throw new PluginException(
                "清单里用了没定义的变量：" + string.Join("、", unknown.Select(u => "{{" + u + "}}")) +
                "。可用的是 {{input}}、{{now}}、{{appVersion}}，密钥要写成 {{secret.键名}}。");

        void ScanTree(JsonNode? node)
        {
            switch (node)
            {
                case JsonObject o:
                    foreach (var kv in o) { Scan(kv.Key); ScanTree(kv.Value); }
                    break;
                case JsonArray a:
                    foreach (var item in a) ScanTree(item);
                    break;
                case JsonValue v when v.TryGetValue<string>(out var s):
                    Scan(s);
                    break;
            }
        }
    }
}
