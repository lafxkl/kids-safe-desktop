using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace KidsSafeServer;

/// <summary>一个选项。判断题固定两个：A=对、B=错。</summary>
public sealed class PscgOption
{
    public string Key { get; set; } = "";
    public string Text { get; set; } = "";
}

/// <summary>
/// 一道题。字段刻意贴着小学题库的实际情况定，不多也不少：
/// 题型只有单选 / 多选 / 判断 / 填空四种 —— 小学阶段 90% 的题都在这四种里，
/// 再往上加（连线、作文、听力）就得配专门的作答界面，不该塞进同一个结构。
/// </summary>
public sealed class PscgQuestion
{
    public string Id { get; set; } = "";

    /// <summary>科目：语文 / 数学 / 英语 / 科学 / 通用。</summary>
    public string Subject { get; set; } = "";

    /// <summary>年级 1-6；0 表示不分年级（如安全常识）。</summary>
    public int Grade { get; set; }

    /// <summary>single / multiple / judge / fill。</summary>
    public string Type { get; set; } = "single";

    public string Stem { get; set; } = "";
    public List<PscgOption> Options { get; set; } = [];

    /// <summary>答案：单选 "A"，多选 "ABC"（字母升序），判断 "A"=对 "B"=错，填空为原文。</summary>
    public string Answer { get; set; } = "";

    /// <summary>解析：答完给孩子看的那句话，短、说人话。</summary>
    public string Analysis { get; set; } = "";

    /// <summary>可选标签，如「乘法口诀,二年级上」。</summary>
    public string Tags { get; set; } = "";
}

/// <summary>一次作答记录。只在服务端留存，用来算正确率与错题本。</summary>
public sealed class PscgAnswer
{
    public string DeviceId { get; set; } = "";
    public string QuestionId { get; set; } = "";
    public string Subject { get; set; } = "";
    public bool Correct { get; set; }
    public string Given { get; set; } = "";
    public int Ms { get; set; }
    public DateTimeOffset At { get; set; }
}

/// <summary>
/// 题库练习（PSCG 精简版）的服务端。
///
/// 与 PC 上的 PSCG（Vue + Express + MySQL，带登录/班级/权限/AI）不同，这里只保留
/// 家庭场景真正用得到的一条主线：**抽题 → 作答 → 判卷 → 记错题 → 看正确率**。
/// 砍掉的东西都不是「没做完」，是不该出现在儿童桌面里：
///   · 账号体系：孩子用的是家长那台设备，设备 ID 就够了，多一个登录只是多一道坎；
///   · 班级 / 排行榜：把孩子和别的孩子放在一起排名，和这个应用「不比较」的定位冲突；
///   · 权限系统：题库只给家长一个人改，AdminKey 一套就够。
///
/// 存储用 data/pscg/*.json 而不是 MySQL：家长自建服务端时多半没有数据库，
/// 让他们为了几十道题去装 MySQL 不合适。写法与 data/feedback 一致 —— 一个锁、
/// 写临时文件再改名，断电最多丢最后一次写入。
/// </summary>
public static class Pscg
{
    private static readonly object Sync = new();
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        WriteIndented = true,
        Encoder = System.Text.Encodings.Web.JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    /// <summary>每台设备最多留多少条作答记录：够算正确率、够翻错题，又不会把文件撑大。</summary>
    private const int MaxAnswersPerDevice = 2000;

    private static string _dir = "";
    private static List<PscgQuestion>? _questions;
    private static Dictionary<string, List<PscgAnswer>>? _answers;
    private static Dictionary<string, List<string>>? _cleared;

    private static string QuestionsPath => Path.Combine(_dir, "questions.json");
    private static string AnswersPath => Path.Combine(_dir, "answers.json");
    private static string ClearedPath => Path.Combine(_dir, "cleared.json");

    // ------------------------------------------------------------------
    // 初始化
    // ------------------------------------------------------------------

    /// <summary>启动时调一次：建目录、读盘、没有题库就落一份种子题。</summary>
    public static void Init(string dataDir)
    {
        lock (Sync)
        {
            _dir = Path.Combine(dataDir, "pscg");
            Directory.CreateDirectory(_dir);

            _questions = Read<List<PscgQuestion>>(QuestionsPath) ?? [];
            _answers = Read<Dictionary<string, List<PscgAnswer>>>(AnswersPath) ?? [];
            _cleared = Read<Dictionary<string, List<string>>>(ClearedPath) ?? [];

            // 首次部署（或题库被清空）时给一份能直接玩的种子题。
            // 不给种子的话，家长看到的是一张空列表 + 一个不知道长什么样的导入框。
            if (_questions.Count == 0)
            {
                _questions = SeedQuestions();
                Write(QuestionsPath, _questions);
            }
        }
    }

    private static T? Read<T>(string path)
    {
        try
        {
            if (!File.Exists(path)) return default;
            return JsonSerializer.Deserialize<T>(File.ReadAllText(path), Json);
        }
        catch (Exception)
        {
            return default;   // 文件被写坏：当空的处理，别让整个接口 500
        }
    }

    private static void Write<T>(string path, T value)
    {
        try
        {
            var tmp = path + ".tmp";
            File.WriteAllText(tmp, JsonSerializer.Serialize(value, Json), new UTF8Encoding(false));
            File.Move(tmp, path, overwrite: true);
        }
        catch (Exception)
        {
            // 写失败只影响「下次启动还在不在」，不影响本次答题
        }
    }

    // ------------------------------------------------------------------
    // 学生端
    // ------------------------------------------------------------------

    /// <summary>概览：有哪些科目、多少题、我的成绩。</summary>
    public static object Overview(string deviceId)
    {
        lock (Sync)
        {
            var qs = _questions ?? [];
            var subjects = qs
                .GroupBy(q => string.IsNullOrWhiteSpace(q.Subject) ? "通用" : q.Subject)
                .Select(g => new { name = g.Key, count = g.Count(), grades = g.Select(q => q.Grade).Distinct().OrderBy(x => x).ToArray() })
                .OrderByDescending(s => s.count)
                .ToArray();

            var mine = AnswersOf(deviceId);
            var answered = mine.Count;
            var correct = mine.Count(a => a.Correct);
            var days = mine.Select(a => a.At.ToLocalTime().Date).Distinct().Count();

            return new
            {
                ok = true,
                totalQuestions = qs.Count,
                subjects,
                grades = qs.Select(q => q.Grade).Where(g => g > 0).Distinct().OrderBy(g => g).ToArray(),
                mine = new
                {
                    answered,
                    correct,
                    accuracy = answered == 0 ? 0 : (int)Math.Round(correct * 100.0 / answered),
                    wrongCount = WrongIds(deviceId).Count,
                    days
                }
            };
        }
    }

    /// <summary>
    /// 抽一组题。不返回答案与解析 —— 答案留在服务端，客户端改不了分数。
    /// 随机用的是「按设备 ID 洗牌」之外的朴素随机：题目本来就多，孩子也记不住顺序。
    /// </summary>
    public static object Quiz(string deviceId, string? subject, int grade, int count, string? types)
    {
        lock (Sync)
        {
            var pool = (_questions ?? []).AsEnumerable();

            if (!string.IsNullOrWhiteSpace(subject) && subject != "全部")
                pool = pool.Where(q => string.Equals(Norm(q.Subject), Norm(subject), StringComparison.OrdinalIgnoreCase));

            // 年级 0 表示不限；选了年级时，把「不分年级」的题也算进来（常识题各年级都能做）
            if (grade > 0)
                pool = pool.Where(q => q.Grade == grade || q.Grade == 0);

            if (!string.IsNullOrWhiteSpace(types))
            {
                var set = types.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
                               .ToHashSet(StringComparer.OrdinalIgnoreCase);
                if (set.Count > 0)
                    pool = pool.Where(q => set.Contains(q.Type));
            }

            var list = pool.ToList();
            if (list.Count == 0)
                return new { ok = false, error = "这个科目、年级下还没有题目，让家长在题库里加几道吧" };

            count = Math.Clamp(count <= 0 ? 10 : count, 1, 30);
            if (list.Count > count)
            {
                // 洗牌取前 count 个：Fisher-Yates，避免「永远前 10 题」
                for (var i = list.Count - 1; i > 0; i--)
                {
                    var j = Random.Shared.Next(i + 1);
                    (list[i], list[j]) = (list[j], list[i]);
                }
                list = list.GetRange(0, count);
            }

            return new
            {
                ok = true,
                count = list.Count,
                questions = list.Select(q => new
                {
                    id = q.Id,
                    subject = q.Subject,
                    grade = q.Grade,
                    type = q.Type,
                    stem = q.Stem,
                    options = q.Options.Select(o => new { key = o.Key, text = o.Text }).ToArray()
                }).ToArray()
            };
        }
    }

    /// <summary>判卷并记录。返回每一题的对错、正确答案、解析。</summary>
    public static object Submit(string deviceId, IEnumerable<(string Id, string Answer, int Ms)> items)
    {
        if (string.IsNullOrWhiteSpace(deviceId))
            return new { ok = false, error = "缺少设备标识" };

        lock (Sync)
        {
            var map = (_questions ?? []).ToDictionary(q => q.Id, q => q, StringComparer.OrdinalIgnoreCase);
            var list = AnswersOf(deviceId);
            var details = new List<object>();
            var correctCount = 0;
            var now = DateTimeOffset.Now;

            foreach (var (id, given, ms) in items)
            {
                if (!map.TryGetValue(id ?? "", out var q)) continue;

                var correct = Judge(q, given);
                if (correct) correctCount++;

                list.Add(new PscgAnswer
                {
                    DeviceId = deviceId,
                    QuestionId = q.Id,
                    Subject = q.Subject,
                    Correct = correct,
                    Given = given ?? "",
                    Ms = Math.Clamp(ms, 0, 600_000),
                    At = now
                });

                details.Add(new
                {
                    id = q.Id,
                    correct,
                    answer = q.Answer,
                    analysis = q.Analysis
                });
            }

            if (list.Count > MaxAnswersPerDevice)
                list.RemoveRange(0, list.Count - MaxAnswersPerDevice);

            _answers ??= [];
            _answers[deviceId] = list;
            Write(AnswersPath, _answers);

            var total = details.Count;
            return new
            {
                ok = true,
                total,
                correct = correctCount,
                score = total == 0 ? 0 : (int)Math.Round(correctCount * 100.0 / total),
                details
            };
        }
    }

    /// <summary>错题本：答错过、且家长/孩子没点「已掌握」的题。</summary>
    public static object Wrong(string deviceId, string? subject, int limit)
    {
        lock (Sync)
        {
            var ids = WrongIds(deviceId);
            var map = (_questions ?? []).ToDictionary(q => q.Id, q => q, StringComparer.OrdinalIgnoreCase);

            var items = ids
                .Where(map.ContainsKey)
                .Select(id => map[id])
                .Where(q => string.IsNullOrWhiteSpace(subject) || subject == "全部" ||
                            string.Equals(Norm(q.Subject), Norm(subject), StringComparison.OrdinalIgnoreCase))
                .Take(Math.Clamp(limit <= 0 ? 50 : limit, 1, 200))
                .Select(q => new
                {
                    id = q.Id,
                    subject = q.Subject,
                    grade = q.Grade,
                    type = q.Type,
                    stem = q.Stem,
                    options = q.Options.Select(o => new { key = o.Key, text = o.Text }).ToArray(),
                    answer = q.Answer,
                    analysis = q.Analysis
                })
                .ToArray();

            return new { ok = true, count = items.Length, items };
        }
    }

    /// <summary>标记「已掌握」，从错题本里移出去（作答记录不动，正确率仍然是真账）。</summary>
    public static object ClearWrong(string deviceId, IEnumerable<string> ids)
    {
        lock (Sync)
        {
            var list = ClearedOf(deviceId);
            foreach (var id in ids.Where(i => !string.IsNullOrWhiteSpace(i)))
                if (!list.Contains(id, StringComparer.OrdinalIgnoreCase))
                    list.Add(id);

            _cleared ??= [];
            _cleared[deviceId] = list;
            Write(ClearedPath, _cleared);
            return new { ok = true, cleared = list.Count };
        }
    }

    // ------------------------------------------------------------------
    // 管理端
    // ------------------------------------------------------------------

    public static object AdminList(string? keyword, string? subject, int page, int size)
    {
        lock (Sync)
        {
            var qs = (_questions ?? []).AsEnumerable();

            if (!string.IsNullOrWhiteSpace(subject) && subject != "全部")
                qs = qs.Where(q => string.Equals(Norm(q.Subject), Norm(subject), StringComparison.OrdinalIgnoreCase));

            if (!string.IsNullOrWhiteSpace(keyword))
            {
                var k = keyword.Trim();
                qs = qs.Where(q => q.Stem.Contains(k, StringComparison.OrdinalIgnoreCase) ||
                                   q.Tags.Contains(k, StringComparison.OrdinalIgnoreCase));
            }

            var all = qs.ToList();
            size = Math.Clamp(size <= 0 ? 20 : size, 1, 200);
            page = Math.Max(1, page);
            var skip = (page - 1) * size;

            return new
            {
                ok = true,
                total = all.Count,
                page,
                size,
                items = all.OrderBy(q => q.Subject).ThenBy(q => q.Grade).ThenBy(q => q.Id)
                            .Skip(skip).Take(size).ToArray()
            };
        }
    }

    /// <summary>新增或修改一道题；Id 为空时生成。</summary>
    public static object Save(PscgQuestion input, out string? error)
    {
        error = null;
        var q = Normalize(input, out error);
        if (q is null) return new { ok = false, error };

        lock (Sync)
        {
            _questions ??= [];
            var idx = _questions.FindIndex(x => string.Equals(x.Id, q.Id, StringComparison.OrdinalIgnoreCase));
            if (idx >= 0) _questions[idx] = q;
            else _questions.Add(q);

            Write(QuestionsPath, _questions);
            return new { ok = true, question = q, total = _questions.Count };
        }
    }

    public static object Delete(string id)
    {
        lock (Sync)
        {
            _questions ??= [];
            var n = _questions.RemoveAll(q => string.Equals(q.Id, id, StringComparison.OrdinalIgnoreCase));
            if (n > 0) Write(QuestionsPath, _questions);
            return new { ok = n > 0, removed = n, total = _questions.Count };
        }
    }

    /// <summary>批量导入：JSON 数组 或 CSV/TSV 文本。返回「加了几道、跳了几道」。</summary>
    public static object Import(string text, bool replace)
    {
        var (parsed, bad) = PscgImport.Parse(text);

        var normalized = new List<PscgQuestion>();
        var skipped = bad;
        foreach (var raw in parsed)
        {
            var q = Normalize(raw, out _);
            if (q is null) { skipped++; continue; }
            normalized.Add(q);
        }

        lock (Sync)
        {
            _questions ??= [];
            if (replace) _questions.Clear();

            var byId = _questions.ToDictionary(q => q.Id, q => q, StringComparer.OrdinalIgnoreCase);
            var added = 0;
            foreach (var q in normalized)
            {
                if (byId.TryGetValue(q.Id, out var old))
                {
                    // 同 Id 视为更新：导入同一份题库两次不会翻倍
                    var idx = _questions.IndexOf(old);
                    _questions[idx] = q;
                }
                else
                {
                    _questions.Add(q);
                    byId[q.Id] = q;
                    added++;
                }
            }

            Write(QuestionsPath, _questions);
            return new { ok = true, added, updated = normalized.Count - added, skipped, total = _questions.Count };
        }
    }

    public static object AdminStats()
    {
        lock (Sync)
        {
            var qs = _questions ?? [];
            var answers = (_answers ?? []).SelectMany(kv => kv.Value).ToList();

            var bySubject = qs.GroupBy(q => string.IsNullOrWhiteSpace(q.Subject) ? "通用" : q.Subject)
                .Select(g => new
                {
                    name = g.Key,
                    questions = g.Count(),
                    answered = answers.Count(a => string.Equals(Norm(a.Subject), Norm(g.Key), StringComparison.OrdinalIgnoreCase)),
                    accuracy = Accuracy(answers.Where(a => string.Equals(Norm(a.Subject), Norm(g.Key), StringComparison.OrdinalIgnoreCase)))
                })
                .OrderByDescending(x => x.questions)
                .ToArray();

            return new
            {
                ok = true,
                questions = qs.Count,
                devices = (_answers ?? []).Count,
                answers = answers.Count,
                accuracy = Accuracy(answers),
                last7days = answers.Count(a => a.At > DateTimeOffset.Now.AddDays(-7)),
                bySubject
            };
        }
    }

    private static int Accuracy(IEnumerable<PscgAnswer> items)
    {
        var list = items as IList<PscgAnswer> ?? items.ToList();
        return list.Count == 0 ? 0 : (int)Math.Round(list.Count(a => a.Correct) * 100.0 / list.Count);
    }

    // ------------------------------------------------------------------
    // 内部
    // ------------------------------------------------------------------

    private static List<PscgAnswer> AnswersOf(string deviceId)
    {
        if (string.IsNullOrWhiteSpace(deviceId) || _answers is null) return [];
        return _answers.TryGetValue(deviceId, out var list) ? list : [];
    }

    private static List<string> ClearedOf(string deviceId)
    {
        if (string.IsNullOrWhiteSpace(deviceId) || _cleared is null) return [];
        return _cleared.TryGetValue(deviceId, out var list) ? list : [];
    }

    /// <summary>答错过、且没被标成「已掌握」的题目 Id（按最近答错时间倒序）。</summary>
    private static List<string> WrongIds(string deviceId)
    {
        var mine = AnswersOf(deviceId);
        if (mine.Count == 0) return [];

        var cleared = ClearedOf(deviceId).ToHashSet(StringComparer.OrdinalIgnoreCase);
        var lastWrong = new Dictionary<string, DateTimeOffset>(StringComparer.OrdinalIgnoreCase);

        foreach (var a in mine)
        {
            if (a.Correct || cleared.Contains(a.QuestionId)) continue;
            if (!lastWrong.TryGetValue(a.QuestionId, out var at) || a.At > at)
                lastWrong[a.QuestionId] = a.At;
        }

        return lastWrong.OrderByDescending(kv => kv.Value).Select(kv => kv.Key).ToList();
    }

    /// <summary>判分：多选按字母集合比（"AC"="CA"），填空去空白、全半角归一。</summary>
    private static bool Judge(PscgQuestion q, string? given)
    {
        var g = given ?? "";
        return q.Type switch
        {
            "multiple" => Letters(g) == Letters(q.Answer),
            "fill" => string.Equals(NormFill(g), NormFill(q.Answer), StringComparison.OrdinalIgnoreCase),
            _ => string.Equals(g.Trim(), q.Answer.Trim(), StringComparison.OrdinalIgnoreCase)
        };
    }

    private static string Letters(string s) =>
        new string(s.Where(char.IsLetter).Select(char.ToUpperInvariant).Distinct().OrderBy(c => c).ToArray());

    private static string NormFill(string s) =>
        s.Replace(" ", "").Replace("\u3000", "").Replace("，", ",").Replace("。", ".")
         .Replace("（", "(").Replace("）", ")").Trim();

    private static string Norm(string s) => (s ?? "").Trim();

    /// <summary>把外部输入整理成一道「一定能判分」的题，不合格返回 null。</summary>
    private static PscgQuestion? Normalize(PscgQuestion input, out string? error)
    {
        error = null;

        var stem = (input.Stem ?? "").Trim();
        if (stem.Length == 0) { error = "题干不能为空"; return null; }

        var type = (input.Type ?? "single").Trim().ToLowerInvariant();
        if (type is not ("single" or "multiple" or "judge" or "fill")) type = "single";

        var options = (input.Options ?? []).Where(o => !string.IsNullOrWhiteSpace(o.Text)).ToList();

        if (type == "judge")
        {
            // 判断题的选项固定，不让人手填，省得每道题都写一遍「对 / 错」
            options = [new PscgOption { Key = "A", Text = "对" }, new PscgOption { Key = "B", Text = "错" }];
        }

        var answer = (input.Answer ?? "").Trim();
        if (type is "single" or "multiple" or "judge")
        {
            answer = Letters(answer);
            if (answer.Length == 0) { error = "选择题必须给出答案（A / B / C…）"; return null; }
            if (options.Count < 2) { error = "选择题至少要两个选项"; return null; }
            if (answer.Any(c => options.All(o => !string.Equals(o.Key, c.ToString(), StringComparison.OrdinalIgnoreCase))))
            { error = "答案 " + answer + " 不在选项里"; return null; }
        }
        else if (answer.Length == 0)
        {
            error = "填空题必须给出答案";
            return null;
        }

        var id = (input.Id ?? "").Trim();
        if (id.Length == 0)
        {
            // Id 是「科目-年级-题干」的短哈希：同一道题重复导入不会再存一份
            id = "q" + ShortHash($"{input.Subject}|{input.Grade}|{stem}");
        }

        return new PscgQuestion
        {
            Id = id,
            Subject = string.IsNullOrWhiteSpace(input.Subject) ? "通用" : input.Subject.Trim(),
            Grade = Math.Clamp(input.Grade, 0, 6),
            Type = type,
            Stem = stem,
            Options = options,
            Answer = answer,
            Analysis = (input.Analysis ?? "").Trim(),
            Tags = (input.Tags ?? "").Trim()
        };
    }

    private static string ShortHash(string s)
    {
        var bytes = System.Security.Cryptography.SHA256.HashData(Encoding.UTF8.GetBytes(s));
        return Convert.ToHexString(bytes)[..10].ToLowerInvariant();
    }

    // ------------------------------------------------------------------
    // 种子题：让第一次打开就有东西可做
    // ------------------------------------------------------------------

    private static List<PscgQuestion> SeedQuestions() =>
    [
        Q("语文", 1, "single", "「春眠不觉晓」的下一句是？",
            ["处处闻啼鸟", "夜来风雨声", "花落知多少", "春风吹又生"], "A",
            "《春晓》：春眠不觉晓，处处闻啼鸟。夜来风雨声，花落知多少。", "古诗"),
        Q("语文", 1, "single", "「鹅，鹅，鹅」出自哪首诗？",
            ["《咏鹅》", "《静夜思》", "《春晓》", "《悯农》"], "A",
            "骆宾王七岁写的《咏鹅》，第一句就是「鹅，鹅，鹅」。", "古诗"),
        Q("语文", 2, "single", "「亡羊补牢」的意思最接近下面哪一句？",
            ["出了问题及时补救还不晚", "丢了东西就找不回来了", "做事要一次做对", "不要养羊"], "A",
            "亡羊补牢：羊丢了才修羊圈，比喻出了问题及时补救。", "成语"),
        Q("语文", 2, "judge", "「的、地、得」三个字读音完全一样。", [], "A",
            "它们都读轻声 de，但用法不同：的+名词，地+动词，动词+得。", "词语"),
        Q("语文", 3, "single", "下面哪个词是形容声音的？",
            ["叮咚", "碧绿", "高大", "快乐"], "A",
            "「叮咚」是拟声词，其余分别写颜色、形状、心情。", "词语"),
        Q("语文", 3, "fill", "「床前明月光」的下一句是____。", [], "疑是地上霜",
            "李白《静夜思》：床前明月光，疑是地上霜。", "古诗"),

        Q("数学", 1, "single", "8 + 7 = ?", ["13", "14", "15", "16"], "C",
            "8 凑十需要 2，7 拆成 2 和 5，10 + 5 = 15。", "20以内加法"),
        Q("数学", 1, "single", "15 里面有几个十和几个一？",
            ["1 个十 5 个一", "5 个十 1 个一", "1 个十 1 个一", "15 个一 0 个十"], "A",
            "15 = 10 + 5，所以是 1 个十和 5 个一。", "数的组成"),
        Q("数学", 2, "single", "3 × 4 = ?", ["7", "12", "34", "9"], "B",
            "3×4 就是 4+4+4，等于 12。", "乘法口诀"),
        Q("数学", 2, "single", "小明有 20 元，买笔用了 7 元，还剩多少？",
            ["12 元", "13 元", "14 元", "27 元"], "B",
            "20 − 7 = 13（元）。", "减法"),
        Q("数学", 3, "single", "一个长方形的长是 6 厘米，宽是 4 厘米，周长是多少？",
            ["10 厘米", "20 厘米", "24 厘米", "12 厘米"], "B",
            "周长 =（长+宽）×2 =（6+4）×2 = 20 厘米。", "周长"),
        Q("数学", 3, "judge", "0 乘任何数都等于 0。", [], "A",
            "0 表示「一个也没有」，几个 0 相加还是 0。", "乘法"),
        Q("数学", 3, "fill", "1 米 = ____ 厘米。", [], "100",
            "1 米 = 100 厘米，这是长度单位换算最常用的一条。", "单位换算"),

        Q("英语", 1, "single", "「苹果」的英文是？", ["apple", "banana", "orange", "pear"], "A",
            "apple 苹果，banana 香蕉，orange 橙子，pear 梨。", "单词"),
        Q("英语", 1, "single", "「cat」是什么动物？", ["猫", "狗", "鸟", "鱼"], "A",
            "cat 猫，dog 狗，bird 鸟，fish 鱼。", "单词"),
        Q("英语", 2, "single", "How many days are there in a week?",
            ["five", "six", "seven", "eight"], "C",
            "一周七天：Monday 到 Sunday。", "常识"),
        Q("英语", 2, "judge", "「Good morning」是晚上见面时的问候语。", [], "B",
            "Good morning 是早上好；晚上用 Good evening。", "问候语"),
        Q("英语", 3, "single", "哪个单词的复数形式是「boxes」？",
            ["box", "book", "bus", "boy"], "A",
            "以 x、s、ch、sh 结尾的名词加 -es：box → boxes。", "语法"),

        Q("科学", 0, "single", "太阳从哪个方向升起来？", ["东", "南", "西", "北"], "A",
            "太阳东升西落，所以早上影子朝西。", "常识"),
        Q("科学", 0, "judge", "水在 100 摄氏度时会沸腾（标准大气压下）。", [], "A",
            "标准大气压下水的沸点是 100 ℃，海拔越高沸点越低。", "物理常识"),
        Q("科学", 0, "single", "下面哪种做法更省电？", ["随手关灯", "白天也开着灯", "电视一直待机", "空调开到最低"], "A",
            "随手关灯、拔掉待机电源，是最容易做到的省电习惯。", "生活常识"),
        Q("科学", 2, "single", "植物制造养分主要靠什么？", ["光合作用", "呼吸作用", "蒸发", "发芽"], "A",
            "叶子用阳光、水和二氧化碳做光合作用，制造养分。", "植物"),
        Q("通用", 0, "judge", "过马路时要走斑马线、看红绿灯。", [], "A",
            "红灯停、绿灯行，走斑马线；没有斑马线时也要左右看确认安全。", "安全"),
        Q("通用", 0, "single", "陌生人说「跟我走，我带你去买玩具」，正确的做法是？",
            ["不跟他走，马上告诉家长或老师", "跟他去，看看买什么", "不理他继续玩", "跟他要钱"], "A",
            "任何陌生人要求跟他走都要拒绝，并立刻告诉家长、老师或警察。", "安全"),
        Q("通用", 0, "single", "连续看屏幕多久应该让眼睛休息一下？",
            ["20 分钟左右", "2 小时", "半天", "不用休息"], "A",
            "20-20-20 法则：每 20 分钟，看 20 英尺（约 6 米）外的东西 20 秒。", "护眼")
    ];

    private static PscgQuestion Q(string subject, int grade, string type, string stem,
                                  string[] options, string answer, string analysis, string tags)
    {
        var q = new PscgQuestion
        {
            Subject = subject,
            Grade = grade,
            Type = type,
            Stem = stem,
            Answer = answer,
            Analysis = analysis,
            Tags = tags,
            Options = options.Select((t, i) => new PscgOption { Key = ((char)('A' + i)).ToString(), Text = t }).ToList()
        };

        if (type == "judge")
        {
            q.Options = [new PscgOption { Key = "A", Text = "对" }, new PscgOption { Key = "B", Text = "错" }];
        }

        q.Id = "q" + ShortHash($"{subject}|{grade}|{stem}");
        return q;
    }
}

// ── 接口的请求体 ──────────────────────────────────────────────────────────
// 用 record 而不是在 Program.cs 里拼 JsonElement：Minimal API 能直接绑定，
// 字段少、拼错时会立刻报 400，比「body 里少一个字段就静默当空处理」安全。

/// <summary>提交作答。</summary>
public sealed record PscgSubmitBody(string? DeviceId, List<PscgSubmitItem>? Items);

public sealed record PscgSubmitItem(string? Id, string? Answer, int Ms);

/// <summary>把错题标成「已掌握」。</summary>
public sealed record PscgClearBody(string? DeviceId, List<string>? Ids);

/// <summary>批量导入题库。</summary>
public sealed record PscgImportBody(string? Text, bool Replace);
