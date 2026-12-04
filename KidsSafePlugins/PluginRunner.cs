using System.Diagnostics;
using System.Net.Http.Headers;
using System.Net.WebSockets;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace KidsSafeDesktop.Plugins;

/// <summary>
/// 插件执行器：把一份清单 + 一次输入，变成一次真实调用。
///
/// 三条硬规矩（都是被真实故障逼出来的）：
/// 1. 绝不把异常抛给界面。插件是外来的，报错必须变成一句人话返回，界面照常活着。
/// 2. 缺密钥在发请求之前就拦。等到 401 再报「鉴权失败」，家长只会以为网络坏了。
/// 3. 响应体一律限长。对方返回一个 50 MB 的 HTML 错误页不该把 App 拖死。
/// </summary>
public sealed class PluginRunner
{
    private const int MaxResponseBytes = 1 << 20; // 1 MB
    private static readonly TimeSpan ConnectTimeout = TimeSpan.FromSeconds(15);

    private readonly HttpClient _http;

    public PluginRunner(HttpClient? http = null)
    {
        _http = http ?? new HttpClient(new SocketsHttpHandler
        {
            // 不走系统代理：家长机器上常挂着抓包/加速代理，会把 wss 握手的签名参数搅乱
            UseProxy = false,
            AllowAutoRedirect = false,
        })
        { Timeout = Timeout.InfiniteTimeSpan };
    }

    public async Task<PluginResult> RunAsync(
        PluginManifest manifest,
        string input,
        IReadOnlyDictionary<string, string> secrets,
        string appVersion = "",
        CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();

        try
        {
            var vars = BuildVariables(manifest, input, secrets, appVersion);
            Template.ValidatePlaceholders(manifest, vars.Keys);

            return manifest.Transport.Type switch
            {
                "http" => await RunHttpAsync(manifest, vars, secrets, sw, ct).ConfigureAwait(false),
                "ws" => await RunWsAsync(manifest, vars, secrets, sw, ct).ConfigureAwait(false),
                _ => PluginResult.Failure($"不支持的传输类型「{manifest.Transport.Type}」", sw.ElapsedMilliseconds),
            };
        }
        catch (PluginException ex)
        {
            // 清单/配置层面的问题：照原样把话说清楚
            return PluginResult.Failure(ex.Message, sw.ElapsedMilliseconds);
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return PluginResult.Failure($"等待超时（{manifest.Transport.TimeoutMs / 1000} 秒没有结果）", sw.ElapsedMilliseconds);
        }
        catch (OperationCanceledException)
        {
            return PluginResult.Failure("已取消", sw.ElapsedMilliseconds);
        }
        catch (HttpRequestException ex)
        {
            return PluginResult.Failure("连不上服务器：" + ex.Message, sw.ElapsedMilliseconds);
        }
        catch (WebSocketException ex)
        {
            return PluginResult.Failure("WebSocket 连接失败：" + ex.Message, sw.ElapsedMilliseconds);
        }
        catch (Exception ex)
        {
            return PluginResult.Failure("插件执行出错：" + ex.Message, sw.ElapsedMilliseconds);
        }
    }

    // ── 变量 ────────────────────────────────────────────────

    private static Dictionary<string, string> BuildVariables(
        PluginManifest m, string input, IReadOnlyDictionary<string, string> secrets, string appVersion)
    {
        // 必填密钥缺失，在这里就拦住
        var missing = m.Secrets
            .Where(s => s.Required && (!secrets.TryGetValue(s.Key, out var v) || string.IsNullOrWhiteSpace(v)))
            .Select(s => string.IsNullOrWhiteSpace(s.Label) ? s.Key : s.Label)
            .ToList();
        if (missing.Count > 0)
            throw new PluginException("还没填密钥：" + string.Join("、", missing));

        var vars = new Dictionary<string, string>(StringComparer.Ordinal)
        {
            ["input"] = input ?? "",
            ["now"] = DateTime.Now.ToString("yyyy-MM-dd"),
            ["appVersion"] = string.IsNullOrWhiteSpace(appVersion) ? "0.0.0" : appVersion,
        };

        foreach (var s in m.Secrets)
            vars["secret." + s.Key] = secrets.TryGetValue(s.Key, out var v) ? v : "";

        return vars;
    }

    // ── HTTP ────────────────────────────────────────────────

    private async Task<PluginResult> RunHttpAsync(
        PluginManifest m, Dictionary<string, string> vars,
        IReadOnlyDictionary<string, string> secrets, Stopwatch sw, CancellationToken ct)
    {
        var url = m.Transport.Url;
        if (m.RequestQuery.Count > 0)
        {
            var qs = string.Join("&", m.RequestQuery.Select(kv =>
                $"{Uri.EscapeDataString(kv.Key)}={Uri.EscapeDataString(Template.Apply(kv.Value, vars))}"));
            url += (url.Contains('?') ? "&" : "?") + qs;
        }

        using var req = new HttpRequestMessage(new HttpMethod(m.Transport.Method), url);

        if (m.RequestBody is not null)
        {
            var body = Template.ApplyJson(m.RequestBody, vars)!.ToJsonString();
            req.Content = new StringContent(body, Encoding.UTF8, "application/json");
        }

        foreach (var h in m.Transport.Headers)
            req.Headers.TryAddWithoutValidation(h.Key, Template.Apply(h.Value, vars));

        ApplyHttpAuth(m.Transport.Auth, vars, secrets, req);

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(m.Transport.TimeoutMs);

        using var resp = await _http.SendAsync(req, HttpCompletionOption.ResponseContentRead, timeout.Token)
            .ConfigureAwait(false);

        var raw = await ReadLimitedAsync(resp.Content, timeout.Token).ConfigureAwait(false);
        var node = TryParse(raw);

        if (!resp.IsSuccessStatusCode)
        {
            var msg = ExtractError(m.Response, node, raw);
            return PluginResult.Failure(
                $"服务器返回 HTTP {(int)resp.StatusCode}：{msg}", sw.ElapsedMilliseconds,
                code: ((int)resp.StatusCode).ToString(), status: (int)resp.StatusCode, raw: Clip(raw));
        }

        var text = JsonPath.SelectString(node, m.Response.TextPath);
        if (text is null)
            return PluginResult.Failure(
                $"响应里找不到 response.textPath 指定的字段（{m.Response.TextPath}）。原始返回已附在后面，照着文档对一下字段名。",
                sw.ElapsedMilliseconds,
                code: ExtractCode(m.Response, node),
                status: (int)resp.StatusCode,
                raw: Clip(raw));

        return PluginResult.Success(text, sw.ElapsedMilliseconds);
    }

    private static void ApplyHttpAuth(
        PluginAuthSpec auth, Dictionary<string, string> vars,
        IReadOnlyDictionary<string, string> secrets, HttpRequestMessage req)
    {
        switch (auth.Type)
        {
            case "bearer":
                {
                    var token = ResolveValue(auth, vars, secrets);
                    if (string.IsNullOrWhiteSpace(token)) throw new PluginException("bearer 鉴权没拿到令牌");
                    req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
                    break;
                }
            case "header":
                {
                    if (string.IsNullOrWhiteSpace(auth.Name)) throw new PluginException("auth.type=header 时 auth.name 必填");
                    req.Headers.TryAddWithoutValidation(auth.Name, ResolveValue(auth, vars, secrets));
                    break;
                }
            case "query":
                {
                    if (string.IsNullOrWhiteSpace(auth.Name)) throw new PluginException("auth.type=query 时 auth.name 必填");
                    var u = req.RequestUri!;
                    var sep = string.IsNullOrEmpty(u.Query) ? "?" : "&";
                    req.RequestUri = new Uri(u + sep + Uri.EscapeDataString(auth.Name) + "=" +
                                             Uri.EscapeDataString(ResolveValue(auth, vars, secrets)));
                    break;
                }
            case "xfyun-hmac":
                throw new PluginException("xfyun-hmac 只能用于 ws 传输");
        }
    }

    /// <summary>密钥取值：优先 auth.value 模板，其次 auth.secret 指向的密钥。</summary>
    private static string ResolveValue(
        PluginAuthSpec auth, Dictionary<string, string> vars, IReadOnlyDictionary<string, string> secrets)
    {
        if (!string.IsNullOrWhiteSpace(auth.Value)) return Template.Apply(auth.Value, vars);
        if (!string.IsNullOrWhiteSpace(auth.Secret))
            return secrets.TryGetValue(auth.Secret, out var v)
                ? v
                : throw new PluginException($"auth.secret 指向的密钥「{auth.Secret}」没定义");
        return "";
    }

    // ── WebSocket ───────────────────────────────────────────

    private async Task<PluginResult> RunWsAsync(
        PluginManifest m, Dictionary<string, string> vars,
        IReadOnlyDictionary<string, string> secrets, Stopwatch sw, CancellationToken ct)
    {
        var endpoint = new Uri(m.Transport.Url);
        var url = m.Transport.Auth.Type == "xfyun-hmac"
            ? XfyunUrlSigner.BuildSignedUrl(
                endpoint,
                Template.Apply(string.IsNullOrWhiteSpace(m.Transport.Auth.ApiKey) ? "{{secret.apiKey}}" : m.Transport.Auth.ApiKey, vars),
                Template.Apply(string.IsNullOrWhiteSpace(m.Transport.Auth.ApiSecret) ? "{{secret.apiSecret}}" : m.Transport.Auth.ApiSecret, vars))
            : m.Transport.Url;

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(m.Transport.TimeoutMs);

        using var ws = new ClientWebSocket();
        ws.Options.KeepAliveInterval = TimeSpan.FromSeconds(20);

        using (var connectCts = CancellationTokenSource.CreateLinkedTokenSource(timeout.Token))
        {
            connectCts.CancelAfter(ConnectTimeout);
            try
            {
                await ws.ConnectAsync(new Uri(url), connectCts.Token).ConfigureAwait(false);
            }
            catch (WebSocketException ex) when (ex.Message.Contains("401") || ex.Message.Contains("Unauthorized"))
            {
                // 握手 401 几乎只有一个原因：APIKey / APISecret 不对，或者本机时间偏差超过 300 秒
                return PluginResult.Failure(
                    "握手被拒绝（401）：检查 APIKey 与 APISecret，以及本机时间是否准（服务端只容忍 300 秒偏差）",
                    sw.ElapsedMilliseconds, code: "401");
            }
        }

        var payload = m.RequestBody is null
            ? "{}"
            : Template.ApplyJson(m.RequestBody, vars)!.ToJsonString();

        var bytes = Encoding.UTF8.GetBytes(payload);
        await ws.SendAsync(bytes, WebSocketMessageType.Text, true, timeout.Token).ConfigureAwait(false);

        var stream = m.Response.Stream;
        var textPath = stream?.TextPath is { Length: > 0 } sp ? sp : m.Response.TextPath;
        var sb = new StringBuilder();
        var frames = 0;
        var buffer = new byte[8 * 1024];

        while (true)
        {
            using var ms = new MemoryStream();
            WebSocketReceiveResult result;
            do
            {
                result = await ws.ReceiveAsync(buffer, timeout.Token).ConfigureAwait(false);
                if (result.MessageType == WebSocketMessageType.Close) break;
                ms.Write(buffer, 0, result.Count);
                if (ms.Length > MaxResponseBytes)
                    return PluginResult.Failure("单帧响应过大，已中断", sw.ElapsedMilliseconds, frames: frames);
            } while (!result.EndOfMessage);

            if (result.MessageType == WebSocketMessageType.Close) break;

            frames++;
            var frame = TryParse(Encoding.UTF8.GetString(ms.ToArray()));

            // 先看错误码：星火把「appid 无效」这类问题放在正常帧里返回，code 非 0
            if (stream is not null && !string.IsNullOrEmpty(stream.ErrorCodePath)
                && JsonPath.TrySelectInt(frame, stream.ErrorCodePath, out var code) && code != 0)
            {
                var msg = string.IsNullOrEmpty(stream.ErrorMessagePath)
                    ? ""
                    : JsonPath.SelectString(frame, stream.ErrorMessagePath) ?? "";
                return PluginResult.Failure(
                    $"讯飞返回错误 {code}：{HumanizeSparkCode(code)} {msg}".Trim(),
                    sw.ElapsedMilliseconds, code: code.ToString(), frames: frames);
            }

            var piece = JsonPath.SelectString(frame, textPath);
            if (!string.IsNullOrEmpty(piece)) sb.Append(piece);

            if (stream is not null && !string.IsNullOrEmpty(stream.DonePath)
                && JsonPath.TrySelectInt(frame, stream.DonePath, out var status) && status == stream.DoneValue)
                break;
        }

        // 服务端正常关闭但一帧正文都没有
        if (sb.Length == 0)
            return PluginResult.Failure("连接已结束，但没有收到任何内容", sw.ElapsedMilliseconds, frames: frames);

        return PluginResult.Success(sb.ToString(), sw.ElapsedMilliseconds, frames);
    }

    // ── 小工具 ──────────────────────────────────────────────

    private static async Task<string> ReadLimitedAsync(HttpContent content, CancellationToken ct)
    {
        await using var s = await content.ReadAsStreamAsync(ct).ConfigureAwait(false);
        using var ms = new MemoryStream();
        var buf = new byte[16 * 1024];
        int n;
        while ((n = await s.ReadAsync(buf, ct).ConfigureAwait(false)) > 0)
        {
            ms.Write(buf, 0, n);
            if (ms.Length > MaxResponseBytes) break; // 截断即可，后面取字段还能用
        }
        return Encoding.UTF8.GetString(ms.ToArray());
    }

    private static JsonNode? TryParse(string s)
    {
        try { return JsonNode.Parse(s); }
        catch { return null; }
    }

    private static string ExtractError(PluginResponseSpec spec, JsonNode? node, string raw)
    {
        if (node is not null)
        {
            var msg = string.IsNullOrEmpty(spec.ErrorMessagePath) ? null : JsonPath.SelectString(node, spec.ErrorMessagePath);
            var code = string.IsNullOrEmpty(spec.ErrorPath) ? null : JsonPath.SelectString(node, spec.ErrorPath);
            if (!string.IsNullOrWhiteSpace(msg)) return string.IsNullOrWhiteSpace(code) ? msg : $"{msg}（{code}）";
        }
        // 非 JSON 的返回（网关错误页）只截前 200 字，够看出是哪一层挂了
        var flat = raw.Replace("\r", " ").Replace("\n", " ").Trim();
        return flat.Length <= 200 ? flat : flat[..200] + "…";
    }

    private static string? ExtractCode(PluginResponseSpec spec, JsonNode? node)
        => node is null || string.IsNullOrEmpty(spec.ErrorPath) ? null : JsonPath.SelectString(node, spec.ErrorPath);

    private static string Clip(string s) => s.Length <= 1000 ? s : s[..1000] + "…";

    /// <summary>星火常见错误码翻成人话。不全，但覆盖了接入期 90% 的坑。</summary>
    private static string HumanizeSparkCode(int code) => code switch
    {
        10005 => "请求参数错误",
        10006 => "APPID 与 APIKey/APISecret 不是同一个应用（三样要从同一个应用里抄）",
        10010 => "引擎等了太久没产出：多半是这个应用没配可定制策略，或域名/场景选错了",
        10013 => "appid 无效或与密钥不匹配（控制台核对 APPID）",
        10014 => "参数不合法（检查 domain、payload 结构）",
        10015 => "appid 未授权该接口",
        10041 => "服务端内部错误：先确认控制台里该场景是否已配置并发布",
        10160 => "对话参数错误",
        11200 => "该应用没有开通此服务（控制台开通星火大模型）",
        11201 => "当天调用量已用完",
        11202 => "QPS 超限",
        11203 => "并发超限",
        _ => "",
    };
}
