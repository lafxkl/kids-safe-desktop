using System.Globalization;
using System.Security.Cryptography;
using System.Text;

namespace KidsSafeDesktop.Plugins;

/// <summary>
/// 讯飞系的 WebSocket 鉴权（官方叫「通用 URL 鉴权」）。
///
/// 步骤固定五步，错一步服务端只会甩一个 401，看不出错在哪：
///   1. date = 当前 UTC 时间的 RFC1123 格式（服务端允许 300 秒偏差，本机时间不准会直接失败）
///   2. 待签名串 = "host: {host}\ndate: {date}\nGET {path} HTTP/1.1"（三段之间是 \n，末尾没有）
///   3. 用 APISecret 做 HMAC-SHA256，再 base64
///   4. 拼 authorization_origin 再整体 base64
///   5. 把 authorization / date / host 三个参数挂到握手 URL 上
///
/// 注意第 2 步用的是 GET + 路径（不含查询串），即使实际是 WebSocket 升级请求。
/// 这一点最容易写错——按 POST 或带上 query 签出来的值永远对不上。
/// 星火的对话、语音听写、语音合成、图像理解全都用这套，实现一次就够。
/// </summary>
public static class XfyunUrlSigner
{
    public static string BuildSignedUrl(Uri endpoint, string apiKey, string apiSecret, DateTimeOffset? now = null)
    {
        if (string.IsNullOrWhiteSpace(apiKey)) throw new PluginException("缺少 APIKey");
        if (string.IsNullOrWhiteSpace(apiSecret)) throw new PluginException("缺少 APISecret");

        var host = endpoint.Host;
        var path = endpoint.AbsolutePath;
        var date = (now ?? DateTimeOffset.UtcNow).UtcDateTime
            .ToString("r", CultureInfo.InvariantCulture); // "Fri, 05 May 2023 10:43:39 GMT"

        var origin = $"host: {host}\ndate: {date}\nGET {path} HTTP/1.1";

        var signature = Convert.ToBase64String(
            HMACSHA256.HashData(Encoding.UTF8.GetBytes(apiSecret), Encoding.UTF8.GetBytes(origin)));

        var authOrigin =
            $"api_key=\"{apiKey}\", algorithm=\"hmac-sha256\", headers=\"host date request-line\", signature=\"{signature}\"";
        var authorization = Convert.ToBase64String(Encoding.UTF8.GetBytes(authOrigin));

        var sep = string.IsNullOrEmpty(endpoint.Query) ? "?" : "&";
        return $"{endpoint.Scheme}://{host}{path}{sep}" +
               $"authorization={Uri.EscapeDataString(authorization)}" +
               $"&date={Uri.EscapeDataString(date)}" +
               $"&host={Uri.EscapeDataString(host)}";
    }
}
