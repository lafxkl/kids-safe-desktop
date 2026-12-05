using System.Text.Json;

namespace KidsSafeServer;

/// <summary>
/// 题库导入的两种格式。都只做一件事：把一段文本变成 <see cref="PscgQuestion"/> 列表，
/// 校验交给 <see cref="Pscg.Save"/> 里同一套 Normalize —— 导入与手动录入必须走同一条路，
/// 否则会出现「页面上能存、导入却报错」这种最难解释的问题。
///
/// 1) JSON 数组：给会用 Excel 导出/脚本的人，字段与接口一致（subject / grade / type / stem / options / answer / analysis / tags）。
/// 2) CSV / TSV：给只会复制粘贴的家长。一行一道题，表头可以写也可以不写：
///    <code>
///    科目,年级,题型,题干,选项A,选项B,选项C,选项D,答案,解析,标签
///    数学,2,single,3 × 4 = ?,7,12,34,9,B,三四十二,乘法口诀
///    </code>
///    判断题的选项留空即可（自动补「对 / 错」），答案写 A（对）或 B（错）。
/// </summary>
public static class PscgImport
{
    /// <summary>解析文本。返回 (题目, 无法解析的行数)。</summary>
    public static (List<PscgQuestion> Items, int Bad) Parse(string? text)
    {
        var items = new List<PscgQuestion>();
        var body = (text ?? "").Trim();
        if (body.Length == 0) return (items, 0);

        // 以 { 或 [ 开头就当 JSON：CSV 里不可能出现（题干也很少以括号开头）
        if (body[0] is '[' or '{')
            return ParseJson(body);

        return ParseTable(body);
    }

    // ------------------------------------------------------------------

    private static (List<PscgQuestion>, int) ParseJson(string body)
    {
        var items = new List<PscgQuestion>();
        try
        {
            using var doc = JsonDocument.Parse(body);
            var array = doc.RootElement.ValueKind == JsonValueKind.Array
                ? doc.RootElement.EnumerateArray().ToList()
                : [doc.RootElement];

            foreach (var el in array)
            {
                if (el.ValueKind != JsonValueKind.Object) continue;
                var q = new PscgQuestion
                {
                    Id = Str(el, "id"),
                    Subject = Str(el, "subject"),
                    Grade = Num(el, "grade"),
                    Type = Str(el, "type", "single"),
                    Stem = Str(el, "stem"),
                    Answer = Str(el, "answer"),
                    Analysis = Str(el, "analysis"),
                    Tags = Str(el, "tags"),
                    Options = []
                };

                if (el.TryGetProperty("options", out var opts) && opts.ValueKind == JsonValueKind.Array)
                {
                    var i = 0;
                    foreach (var o in opts.EnumerateArray())
                    {
                        var key = ((char)('A' + i++)).ToString();
                        if (o.ValueKind == JsonValueKind.String)
                            q.Options.Add(new PscgOption { Key = key, Text = o.GetString() ?? "" });
                        else if (o.ValueKind == JsonValueKind.Object)
                            q.Options.Add(new PscgOption { Key = Str(o, "key", key), Text = Str(o, "text") });
                    }
                }

                items.Add(q);
            }

            return (items, 0);
        }
        catch (Exception)
        {
            return (items, 1);
        }
    }

    private static string Str(JsonElement el, string name, string fallback = "") =>
        el.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String
            ? v.GetString() ?? fallback
            : fallback;

    private static int Num(JsonElement el, string name) =>
        el.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.Number && v.TryGetInt32(out var n)
            ? n
            : 0;

    // ------------------------------------------------------------------

    private static (List<PscgQuestion>, int) ParseTable(string body)
    {
        var lines = body.Replace("\r\n", "\n").Replace('\r', '\n')
                        .Split('\n', StringSplitOptions.RemoveEmptyEntries)
                        .Select(l => l.Trim())
                        .Where(l => l.Length > 0)
                        .ToList();

        if (lines.Count == 0) return ([], 0);

        // 分隔符：第一行里制表符比逗号多就用 TSV，否则按 CSV
        var sep = lines[0].Count(c => c == '\t') >= lines[0].Count(c => c == ',') ? '\t' : ',';
        var rows = lines.Select(l => SplitRow(l, sep)).ToList();

        // 有表头就按表头找列 —— 比「数第几列」稳得多：
        // 判断题没选项、填空题解析长，行里的空单元格数量本来就不整齐。
        var hasHeader = rows[0].Count > 1 && !int.TryParse(Field(rows[0], 1), out _);
        var col = hasHeader ? Columns(rows[0]) : DefaultColumns();

        var items = new List<PscgQuestion>();
        var bad = 0;

        foreach (var row in rows.Skip(hasHeader ? 1 : 0))
        {
            if (row.Count < 4) { bad++; continue; }

            var stem = Field(row, col.GetValueOrDefault("题干", 3));
            if (string.IsNullOrWhiteSpace(stem)) { bad++; continue; }

            var options = new List<PscgOption>();
            for (var i = 0; i < 6; i++)
            {
                var key = ((char)('A' + i)).ToString();
                // 表头可能写「选项A」也可能只写「A」，两种都认
                var index = col.TryGetValue("选项" + key, out var c1) ? c1
                          : col.TryGetValue(key, out var c2) ? c2
                          : 4 + i;
                var text = Field(row, index);
                if (!string.IsNullOrWhiteSpace(text))
                    options.Add(new PscgOption { Key = key, Text = text });
            }

            items.Add(new PscgQuestion
            {
                Subject = Field(row, col.GetValueOrDefault("科目", 0)),
                Grade = int.TryParse(Field(row, col.GetValueOrDefault("年级", 1)), out var g) ? g : 0,
                Type = Field(row, col.GetValueOrDefault("题型", 2), "single"),
                Stem = stem,
                Options = options,
                Answer = Field(row, col.GetValueOrDefault("答案", 8)),
                Analysis = Field(row, col.GetValueOrDefault("解析", 9)),
                Tags = Field(row, col.GetValueOrDefault("标签", 10))
            });
        }

        return (items, bad);
    }

    /// <summary>没有表头时的约定列序：科目,年级,题型,题干,选项A-D,答案,解析,标签。</summary>
    private static Dictionary<string, int> DefaultColumns() => new()
    {
        ["科目"] = 0, ["年级"] = 1, ["题型"] = 2, ["题干"] = 3,
        ["选项A"] = 4, ["选项B"] = 5, ["选项C"] = 6, ["选项D"] = 7,
        ["答案"] = 8, ["解析"] = 9, ["标签"] = 10
    };

    /// <summary>把表头文字映射到列号。认不出来的列直接忽略。</summary>
    private static Dictionary<string, int> Columns(List<string> header)
    {
        var map = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
        for (var i = 0; i < header.Count; i++)
        {
            var name = header[i].Trim().Trim('"').Replace(" ", "");
            if (name.Length == 0) continue;

            // 「选项 A」「选择A」「A」都当成选项 A
            if (name.StartsWith("选项", StringComparison.Ordinal) || name.StartsWith("选择", StringComparison.Ordinal))
                name = name[2..];
            else if (name.Length == 1 && char.IsAsciiLetterUpper(name[0]))
            {
                // 只写 A / B / C 的表头
            }
            else if (name is "题目" or "问题" or "试题")
            {
                name = "题干";
            }

            if (!map.ContainsKey(name)) map[name] = i;
        }
        return map;
    }

    private static string Field(List<string> row, int index, string fallback = "") =>
        index >= 0 && index < row.Count ? row[index].Trim() : fallback;

    /// <summary>按分隔符拆一行，支持用双引号包住含分隔符的内容（题干里有逗号是常事）。</summary>
    private static List<string> SplitRow(string line, char sep)
    {
        var cells = new List<string>();
        var sb = new System.Text.StringBuilder();
        var quoted = false;

        for (var i = 0; i < line.Length; i++)
        {
            var c = line[i];
            if (quoted)
            {
                if (c == '"')
                {
                    if (i + 1 < line.Length && line[i + 1] == '"') { sb.Append('"'); i++; }
                    else quoted = false;
                }
                else sb.Append(c);
                continue;
            }

            if (c == '"') { quoted = true; continue; }
            if (c == sep) { cells.Add(sb.ToString()); sb.Clear(); continue; }
            sb.Append(c);
        }

        cells.Add(sb.ToString());
        return cells;
    }
}
