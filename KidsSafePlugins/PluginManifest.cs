using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace KidsSafeDesktop.Plugins;

/// <summary>
/// 插件清单（plugin.json）的解析与校验。
///
/// 为什么要校验得这么死：插件是本机 App 里唯一「由外部提供、会往外发数据」的东西。
/// 一个拼错的字段在运行时表现为「点了没反应」，开发者根本无从下手；
/// 所以宁可在装载阶段就把话说清楚——哪一行、哪个字段、期望什么，一次报全。
/// </summary>
public sealed class PluginManifest
{
    public const int CurrentSchema = 1;

    /// <summary>清单格式版本。将来加字段不改它，只有破坏兼容才加一。</summary>
    public int Schema { get; init; } = CurrentSchema;

    /// <summary>插件标识，小写字母数字与短横线，2–48 位。密钥与开关都以它为键。</summary>
    public string Id { get; init; } = "";

    public string Name { get; init; } = "";
    public string Version { get; init; } = "0.0.0";
    public string Author { get; init; } = "";
    public string Description { get; init; } = "";

    /// <summary>最低 App 版本。低于它不装载——老版本 App 拿到新清单只会莫名其妙失败。</summary>
    public string MinAppVersion { get; init; } = "";

    /// <summary>能力声明，目前只有 network。没有 network 的插件不许发网络请求。</summary>
    public IReadOnlyList<string> Capabilities { get; init; } = [];

    /// <summary>
    /// 启用前给家长看的一句话：会把什么数据发到哪里。
    /// 这一栏是必填的——本项目「儿童数据不出本机」是基线，插件想破例就得先说明白。
    /// </summary>
    public string Privacy { get; init; } = "";

    public IReadOnlyList<PluginSecretField> Secrets { get; init; } = [];
    public PluginInputSpec Input { get; init; } = new();
    public PluginTransport Transport { get; init; } = new();

    /// <summary>请求体模板。里面的 {{input}} / {{secret.xxx}} 在发送前替换。</summary>
    public JsonNode? RequestBody { get; init; }

    /// <summary>附加到 URL 的查询参数模板（HTTP 用；WS 的鉴权参数由 auth 自己拼）。</summary>
    public IReadOnlyDictionary<string, string> RequestQuery { get; init; }
        = new Dictionary<string, string>();

    public PluginResponseSpec Response { get; init; } = new();

    /// <summary>清单所在目录。装载后由 PluginCatalog 填，供相对资源使用。</summary>
    public string SourceDirectory { get; private set; } = "";

    internal void AttachSource(string dir) => SourceDirectory = dir;

    // ── 解析 ────────────────────────────────────────────────

    // 只列真正实现了的能力。写个 storage 却不支持本地文件，等于在文档里说谎。
    public static readonly string[] KnownCapabilities = ["network"];

    private static readonly Regex IdPattern = new(@"^[a-z0-9][a-z0-9-]{1,47}$", RegexOptions.Compiled);
    private static readonly Regex VersionPattern = new(@"^\d+\.\d+\.\d+", RegexOptions.Compiled);

    public static PluginManifest Parse(string json, out IReadOnlyList<string> errors)
    {
        var list = new List<string>();
        errors = list;

        JsonNode? root;
        try { root = JsonNode.Parse(json); }
        catch (JsonException ex)
        {
            list.Add($"plugin.json 不是合法 JSON：{ex.Message}");
            return new PluginManifest();
        }

        if (root is not JsonObject obj)
        {
            list.Add("plugin.json 顶层必须是一个对象 { }");
            return new PluginManifest();
        }

        var m = new PluginManifest
        {
            Schema = ReadInt(obj, "schema", CurrentSchema, list),
            Id = ReadString(obj, "id", "", list).Trim(),
            Name = ReadString(obj, "name", "", list).Trim(),
            Version = ReadString(obj, "version", "0.0.0", list).Trim(),
            Author = ReadString(obj, "author", "", list),
            Description = ReadString(obj, "description", "", list),
            MinAppVersion = ReadString(obj, "minAppVersion", "", list).Trim(),
            Privacy = ReadString(obj, "privacy", "", list),
            Capabilities = ReadStringArray(obj, "capabilities", list),
            Secrets = ReadSecrets(obj, list),
            Input = ReadInput(obj, list),
            Transport = ReadTransport(obj, list),
            RequestBody = obj["request"]?["body"]?.DeepClone(),
            RequestQuery = ReadQuery(obj, list),
            Response = ReadResponse(obj, list),
        };

        Validate(m, list);
        return m;
    }

    private static void Validate(PluginManifest m, List<string> e)
    {
        if (m.Schema != CurrentSchema)
            e.Add($"schema 只支持 {CurrentSchema}，当前清单写的是 {m.Schema}");

        if (!IdPattern.IsMatch(m.Id))
            e.Add("id 只能用小写字母、数字和短横线，2–48 位，且以字母或数字开头（例：xfyun-spark）");

        if (string.IsNullOrWhiteSpace(m.Name))
            e.Add("name 不能为空（插件中心里显示的名字）");

        if (!VersionPattern.IsMatch(m.Version))
            e.Add($"version 要写成 1.0.0 这种形式，当前是「{m.Version}」");

        if (string.IsNullOrWhiteSpace(m.Privacy))
            e.Add("privacy 不能为空：必须写清这个插件会把什么数据发到哪个服务器");

        foreach (var cap in m.Capabilities)
            if (!KnownCapabilities.Contains(cap))
                e.Add($"capabilities 里有未知能力「{cap}」，目前只认 {string.Join(" / ", KnownCapabilities)}");

        var needsNetwork = m.Transport.Type is "http" or "ws";
        if (needsNetwork && !m.Capabilities.Contains("network"))
            e.Add("用了 http/ws 传输，capabilities 里必须声明 \"network\"");

        if (!Uri.TryCreate(m.Transport.Url, UriKind.Absolute, out var uri))
        {
            e.Add($"transport.url 不是完整地址：「{m.Transport.Url}」");
        }
        else
        {
            var schemeOk = uri.Scheme switch
            {
                "https" or "wss" => true,
                // 明文只放行本机，方便开发者拿本地假服务器联调。
                // 公网明文等于把密钥和儿童对话摊在路上，直接拒绝。
                "http" or "ws" => uri.IsLoopback,
                _ => false,
            };
            if (!schemeOk)
                e.Add($"transport.url 必须用 https / wss（明文 http / ws 只允许本机调试），当前是 {uri.Scheme}://{uri.Host}");
        }

        if (m.Transport.TimeoutMs is < 1000 or > 120_000)
            e.Add($"transport.timeoutMs 要在 1000–120000 之间，当前是 {m.Transport.TimeoutMs}");

        if (m.Transport.Auth.Type == "xfyun-hmac" && m.Transport.Type != "ws")
            e.Add("auth 的 xfyun-hmac 只用于 ws（它的签名里带 request-line，HTTP 请用 bearer / header）");

        if (m.Transport.Auth.Type is "bearer" or "header" or "query" or "xfyun-hmac")
            if (m.Secrets.Count == 0)
                e.Add("声明了鉴权却没定义 secrets，没有密钥可用");

        if (string.IsNullOrWhiteSpace(m.Response.TextPath))
            e.Add("response.textPath 不能为空：得告诉运行时从返回里取哪一段当答案");

        if (m.Transport.Type == "ws" && m.Response.Stream is { DonePath: "" })
            e.Add("ws 传输要在 response.stream 里写 donePath（否则不知道该在哪一帧停下）");

        foreach (var s in m.Secrets)
            if (string.IsNullOrWhiteSpace(s.Key) || !Regex.IsMatch(s.Key, "^[A-Za-z][A-Za-z0-9_]*$"))
                e.Add($"secrets[].key 只能是字母开头的标识符（当前「{s.Key}」）");

        CheckPlaceholders(m, e);
    }

    /// <summary>
    /// 扫一遍所有模板，把写错的变量名在装载期就揪出来。
    /// 留到发送前才发现，开发者看到的是一句「请求失败」，得翻半天才知道是把 secret.apiKey 拼成了 secret.apikey。
    /// </summary>
    private static void CheckPlaceholders(PluginManifest m, List<string> e)
    {
        var allowed = new HashSet<string>(StringComparer.Ordinal) { "input", "now", "appVersion" };
        foreach (var s in m.Secrets) allowed.Add("secret." + s.Key);

        var unknown = new SortedSet<string>(StringComparer.Ordinal);

        void Scan(string? text)
        {
            foreach (var name in Template.FindPlaceholders(text))
                if (!allowed.Contains(name)) unknown.Add(name);
        }

        void Walk(JsonNode? node)
        {
            switch (node)
            {
                case JsonObject o:
                    foreach (var kv in o) { Scan(kv.Key); Walk(kv.Value); }
                    break;
                case JsonArray a:
                    foreach (var item in a) Walk(item);
                    break;
                case JsonValue v when v.TryGetValue<string>(out var s):
                    Scan(s);
                    break;
            }
        }

        Walk(m.RequestBody);
        foreach (var q in m.RequestQuery.Values) Scan(q);
        foreach (var h in m.Transport.Headers.Values) Scan(h);
        var auth = m.Transport.Auth;
        Scan(auth.Value);
        Scan(auth.Name);
        Scan(auth.AppId);
        Scan(auth.ApiKey);
        Scan(auth.ApiSecret);

        if (unknown.Count > 0)
            e.Add("清单里用了没定义的变量：" +
                  string.Join("、", unknown.Select(u => "{{" + u + "}}")) +
                  "。可用的只有 {{input}}、{{now}}、{{appVersion}} 和 {{secret.键名}}（键名要在 secrets 里声明）");
    }

    // ── 字段读取（每个都带一句人话错误） ────────────────────

    private static string ReadString(JsonObject o, string name, string fallback, List<string> e)
        => o[name] is JsonValue v && v.TryGetValue<string>(out var s) ? s : fallback;

    private static int ReadInt(JsonObject o, string name, int fallback, List<string> e)
    {
        if (o[name] is not JsonValue v) return fallback;
        if (v.TryGetValue<int>(out var i)) return i;
        e.Add($"{name} 应该是整数");
        return fallback;
    }

    private static IReadOnlyList<string> ReadStringArray(JsonObject o, string name, List<string> e)
    {
        if (o[name] is not JsonArray arr) return [];
        var list = new List<string>();
        foreach (var item in arr)
        {
            if (item is JsonValue v && v.TryGetValue<string>(out var s)) list.Add(s);
            else e.Add($"capabilities 里只能放字符串，遇到 {item?.ToJsonString() ?? "null"}");
        }
        return list;
    }

    private static IReadOnlyList<PluginSecretField> ReadSecrets(JsonObject o, List<string> e)
    {
        if (o["secrets"] is not JsonArray arr) return [];
        var list = new List<PluginSecretField>();
        var idx = 0;
        foreach (var item in arr)
        {
            if (item is not JsonObject so) { e.Add($"secrets[{idx}] 应该是对象"); idx++; continue; }
            list.Add(new PluginSecretField
            {
                Key = ReadString(so, "key", "", e),
                Label = ReadString(so, "label", "", e),
                Hint = ReadString(so, "hint", "", e),
                Required = so["required"] is JsonValue rv && rv.TryGetValue<bool>(out var b) ? b : true,
                // 默认按密文处理：只有显式写 false 才明文显示，避免默认泄露
                Secret = so["secret"] is JsonValue sv && sv.TryGetValue<bool>(out var sb) ? sb : true,
            });
            idx++;
        }
        return list;
    }

    private static PluginInputSpec ReadInput(JsonObject o, List<string> e)
    {
        if (o["input"] is not JsonObject io) return new PluginInputSpec();
        return new PluginInputSpec
        {
            Label = ReadString(io, "label", "输入内容", e),
            Placeholder = ReadString(io, "placeholder", "", e),
            Multiline = io["multiline"] is JsonValue mv && mv.TryGetValue<bool>(out var mb) && mb,
            MaxLength = io["maxLength"] is JsonValue lv && lv.TryGetValue<int>(out var ml) ? ml : 1000,
            Required = io["required"] is JsonValue rv && rv.TryGetValue<bool>(out var rb) ? rb : true,
        };
    }

    private static PluginTransport ReadTransport(JsonObject o, List<string> e)
    {
        if (o["transport"] is not JsonObject t)
        {
            e.Add("缺少 transport 段（插件得说明自己怎么发请求）");
            return new PluginTransport();
        }

        var auth = new PluginAuthSpec();
        if (t["auth"] is JsonObject ao)
        {
            auth = new PluginAuthSpec
            {
                Type = ReadString(ao, "type", "none", e).ToLowerInvariant(),
                Secret = ReadString(ao, "secret", "", e),
                Name = ReadString(ao, "name", "", e),
                Value = ReadString(ao, "value", "", e),
                AppId = ReadString(ao, "appId", "", e),
                ApiKey = ReadString(ao, "apiKey", "", e),
                ApiSecret = ReadString(ao, "apiSecret", "", e),
            };
            if (auth.Type is not ("none" or "bearer" or "header" or "query" or "xfyun-hmac"))
                e.Add($"transport.auth.type 只认 none / bearer / header / query / xfyun-hmac，当前是「{auth.Type}」");
        }

        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (t["headers"] is JsonObject ho)
            foreach (var kv in ho)
                if (kv.Value is JsonValue hv && hv.TryGetValue<string>(out var hs))
                    headers[kv.Key] = hs;

        return new PluginTransport
        {
            Type = ReadString(t, "type", "", e).ToLowerInvariant(),
            Url = ReadString(t, "url", "", e).Trim(),
            Method = ReadString(t, "method", "POST", e).ToUpperInvariant(),
            Headers = headers,
            TimeoutMs = t["timeoutMs"] is JsonValue tv && tv.TryGetValue<int>(out var tms) ? tms : 30_000,
            Auth = auth,
        };
    }

    private static IReadOnlyDictionary<string, string> ReadQuery(JsonObject o, List<string> e)
    {
        var dict = new Dictionary<string, string>();
        if (o["request"]?["query"] is JsonObject q)
            foreach (var kv in q)
                if (kv.Value is JsonValue v && v.TryGetValue<string>(out var s))
                    dict[kv.Key] = s;
        return dict;
    }

    private static PluginResponseSpec ReadResponse(JsonObject o, List<string> e)
    {
        if (o["response"] is not JsonObject r)
        {
            e.Add("缺少 response 段（得说明从返回的哪一段取答案）");
            return new PluginResponseSpec();
        }

        PluginStreamSpec? stream = null;
        if (r["stream"] is JsonObject so)
        {
            stream = new PluginStreamSpec
            {
                TextPath = ReadString(so, "textPath", "", e),
                DonePath = ReadString(so, "donePath", "", e),
                DoneValue = so["doneValue"] is JsonValue dv && dv.TryGetValue<int>(out var di) ? di : 2,
                ErrorCodePath = ReadString(so, "errorCodePath", "", e),
                ErrorMessagePath = ReadString(so, "errorMessagePath", "", e),
            };
        }

        return new PluginResponseSpec
        {
            TextPath = ReadString(r, "textPath", stream?.TextPath ?? "", e),
            ErrorPath = ReadString(r, "errorPath", "", e),
            ErrorMessagePath = ReadString(r, "errorMessagePath", "", e),
            Stream = stream,
        };
    }

    // ── 版本比较 ────────────────────────────────────────────

    /// <summary>App 版本是否满足 minAppVersion。任一侧解析不出来就当满足，不为难开发者。</summary>
    public bool IsCompatibleWith(string appVersion)
    {
        if (string.IsNullOrWhiteSpace(MinAppVersion)) return true;
        if (!TryVersion(MinAppVersion, out var need) || !TryVersion(appVersion, out var have)) return true;
        return have >= need;
    }

    private static bool TryVersion(string s, out Version v)
    {
        v = new Version(0, 0);
        var core = s.Split('-', '+')[0];
        // 必须写全名：本类有同名的 Version 属性，直接写 Version 会被解析成那个属性
        return System.Version.TryParse(core, out v!);
    }
}

public sealed class PluginSecretField
{
    public string Key { get; init; } = "";
    public string Label { get; init; } = "";
    public string Hint { get; init; } = "";
    public bool Required { get; init; } = true;
    /// <summary>true = 输入框打码、写入 SecureStorage；false = 当普通配置明文存。</summary>
    public bool Secret { get; init; } = true;
}

public sealed class PluginInputSpec
{
    public string Label { get; init; } = "输入内容";
    public string Placeholder { get; init; } = "";
    public bool Multiline { get; init; }
    public int MaxLength { get; init; } = 1000;
    public bool Required { get; init; } = true;
}

public sealed class PluginTransport
{
    public string Type { get; init; } = "";
    public string Url { get; init; } = "";
    public string Method { get; init; } = "POST";
    public IReadOnlyDictionary<string, string> Headers { get; init; } = new Dictionary<string, string>();
    public int TimeoutMs { get; init; } = 30_000;
    public PluginAuthSpec Auth { get; init; } = new();
}

public sealed class PluginAuthSpec
{
    public string Type { get; init; } = "none";
    /// <summary>bearer / header / query 时，用哪个 secret 的值。</summary>
    public string Secret { get; init; } = "";
    /// <summary>header / query 的参数名。</summary>
    public string Name { get; init; } = "";
    /// <summary>固定值模板，可与 secret 二选一。</summary>
    public string Value { get; init; } = "";
    // xfyun-hmac 专用：三段都可以写成 {{secret.xxx}} 模板
    public string AppId { get; init; } = "";
    public string ApiKey { get; init; } = "";
    public string ApiSecret { get; init; } = "";
}

public sealed class PluginResponseSpec
{
    public string TextPath { get; init; } = "";
    public string ErrorPath { get; init; } = "";
    public string ErrorMessagePath { get; init; } = "";
    public PluginStreamSpec? Stream { get; init; }
}

public sealed class PluginStreamSpec
{
    public string TextPath { get; init; } = "";
    public string DonePath { get; init; } = "";
    public int DoneValue { get; init; } = 2;
    public string ErrorCodePath { get; init; } = "";
    public string ErrorMessagePath { get; init; } = "";
}
