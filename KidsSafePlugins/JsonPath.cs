using System.Globalization;
using System.Text.Json.Nodes;

namespace KidsSafeDesktop.Plugins;

/// <summary>
/// 极简 JSON 路径求值，只支持插件清单写得出来的那几种形态：
///     $                    整个文档
///     $.payload.choices    逐级取属性
///     $.header.status
///     $.payload.choices.text[0].content
///     $["odd.name"]        属性名里带点号时用方括号
///
/// 为什么不用 JSONPath 库：需求只到「顺着属性往下走 + 取数组第几个」，
/// 引一个库要带一整套过滤/递归语义，还得跟 IL 裁剪较劲；三十行自己写完更省心。
/// 不支持的写法会明确返回 false，而不是悄悄取到 null。
/// </summary>
public static class JsonPath
{
    public static bool TrySelect(JsonNode? root, string path, out JsonNode? value)
    {
        value = null;
        if (string.IsNullOrWhiteSpace(path) || path[0] != '$') return false;

        var node = root;
        var i = 1;
        while (i < path.Length)
        {
            switch (path[i])
            {
                case '.':
                    {
                        i++;
                        var start = i;
                        while (i < path.Length && path[i] != '.' && path[i] != '[') i++;
                        if (i == start) return false;
                        var name = path[start..i];
                        if (node is not JsonObject o) return false;
                        node = o[name];
                        break;
                    }
                case '[':
                    {
                        i++;
                        if (i < path.Length && (path[i] == '"' || path[i] == '\''))
                        {
                            var quote = path[i];
                            i++;
                            var start = i;
                            while (i < path.Length && path[i] != quote) i++;
                            if (i >= path.Length) return false;
                            var name = path[start..i];
                            i++; // 跳过引号
                            if (i >= path.Length || path[i] != ']') return false;
                            i++;
                            if (node is not JsonObject o) return false;
                            node = o[name];
                        }
                        else
                        {
                            var start = i;
                            while (i < path.Length && path[i] != ']') i++;
                            if (i >= path.Length) return false;
                            var num = path[start..i];
                            i++; // 跳过 ]
                            if (!int.TryParse(num, NumberStyles.Integer, CultureInfo.InvariantCulture, out var idx)) return false;
                            if (node is not JsonArray a) return false;
                            // 越界按「没取到」处理：最后一帧常常只有 usage 没有 text，
                            // 这不是错误，不能因此把整轮回答判失败。
                            if (idx < 0 || idx >= a.Count) return false;
                            node = a[idx];
                        }
                        break;
                    }
                default:
                    return false;
            }
            if (node is null) return false;
        }

        value = node;
        return true;
    }

    /// <summary>取字符串；数字/布尔也顺手转成字符串（很多接口把 code 写成数字，但不保证）。</summary>
    public static string? SelectString(JsonNode? root, string path)
    {
        if (!TrySelect(root, path, out var node) || node is null) return null;
        if (node is JsonValue v)
        {
            if (v.TryGetValue<string>(out var s)) return s;
            if (v.TryGetValue<int>(out var i)) return i.ToString(CultureInfo.InvariantCulture);
            if (v.TryGetValue<long>(out var l)) return l.ToString(CultureInfo.InvariantCulture);
            if (v.TryGetValue<double>(out var d)) return d.ToString(CultureInfo.InvariantCulture);
            if (v.TryGetValue<bool>(out var b)) return b ? "true" : "false";
        }
        return node.ToJsonString();
    }

    public static bool TrySelectInt(JsonNode? root, string path, out int value)
    {
        value = 0;
        if (!TrySelect(root, path, out var node) || node is not JsonValue v) return false;
        if (v.TryGetValue<int>(out value)) return true;
        if (v.TryGetValue<long>(out var l) && l is >= int.MinValue and <= int.MaxValue) { value = (int)l; return true; }
        if (v.TryGetValue<string>(out var s)) return int.TryParse(s, out value);
        return false;
    }
}
