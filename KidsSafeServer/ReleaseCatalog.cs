using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace KidsSafeServer;

/// <summary>
/// 版本清单（运行时）：内置 <see cref="Releases"/> 打底，定时从 Gitee 发布页拉取 Release 自动叠加。
///
/// 为什么要有这一层：以前发一版要改 <c>Releases.cs</c>、重新发布服务端、重启容器，
/// 客户端「检查更新」才知道有新版本；漏改一次或没来得及部署，孩子端就永远停在旧版。
/// 现在发版时只要在 Gitee 建好 Release（tag 形如 <c>v1.27</c>，说明里带 <c>versionCode 28</c>），
/// 服务端最迟一个刷新周期（默认 10 分钟）内会自动把它当成最新版本下发，
/// 不需要改代码、不需要重启。
///
/// 几条底线：
///   · 只认「比内置清单更新」的 Release（versionCode 更大），拉取失败 / 返回旧数据 / 限流时
///     一律继续用上一份可用清单（内存或 data/release-feed.json 缓存），绝不让客户端「检查更新」失效；
///   · 已在内置清单里的版本优先用内置那份人工写好的要点，Gitee 上那份只用于「内置还没有的新版本」；
///   · 只接受正式版（prerelease 为 false），tag 必须能解析成版本号；
///   · 网络请求有独立超时，后台线程里跑，任何异常只记 lastError，不往外抛。
/// </summary>
public static class ReleaseCatalog
{
    private static readonly object Gate = new();
    private static readonly SemaphoreSlim FetchLock = new(1, 1);
    // Gitee 发布页列表在海外机器上返回很慢（29 个版本时约 9.5s），且在持续变慢；
    // 只取最近 10 个 Release 就够（更早的版本以内置清单为准），超时放宽到 20 秒。
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNameCaseInsensitive = true
    };

    // ── 可配置项（ReleaseFeed 节） ──────────────────────────────────────────
    private static bool _enabled = true;
    private static string _owner = "lafxluc";
    private static string _repo = "kids-safe-desktop";
    private static string _apiBase = "https://gitee.com/api/v5";
    private static string _token = "";
    private static int _refreshMinutes = 10;
    private static string? _cachePath;
    private static bool _started;

    // ── 运行状态 ────────────────────────────────────────────────────────────
    private static ReleaseNote[] _remote = [];          // Gitee 上比内置更新的版本（解析后）
    private static ReleaseNote[] _merged = Releases.All;
    private static string _source = "内置清单";
    private static string? _lastError;
    private static DateTimeOffset? _checkedAt;

    private static readonly Regex TagRx = new(@"^\s*[vV]?(\d+(?:\.\d+)+)\s*$", RegexOptions.Compiled);
    private static readonly Regex CodeRx = new(@"versionCode\s*[：:·]?\s*(\d+)", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex DateRx = new(@"(\d{4}-\d{2}-\d{2})", RegexOptions.Compiled);

    /// <summary>当前可用版本清单（Gitee 新版本 + 内置历史，按 versionCode 倒序）。</summary>
    public static ReleaseNote[] All
    {
        get { lock (Gate) return _merged; }
    }

    /// <summary>当前最新版本。</summary>
    public static ReleaseNote Latest
    {
        get { lock (Gate) return _merged[0]; }
    }

    public static int Total
    {
        get { lock (Gate) return _merged.Length; }
    }

    /// <summary>清单来源：Gitee 发布页 / Gitee 发布页（缓存）/ 内置清单。</summary>
    public static string Source
    {
        get { lock (Gate) return _source; }
    }

    public static string? LastError
    {
        get { lock (Gate) return _lastError; }
    }

    public static DateTimeOffset? CheckedAt
    {
        get { lock (Gate) return _checkedAt; }
    }

    public static bool Enabled => _enabled;

    /// <summary>按版本号查找（同时接受 "1.14" 与 "v1.14"）。</summary>
    public static ReleaseNote? Find(string? version)
    {
        if (string.IsNullOrWhiteSpace(version)) return null;
        var v = version.Trim().TrimStart('v', 'V');
        return Array.Find(All, r => r.Version == v);
    }

    /// <summary>取前 N 条（N ≤ 0 时返回全部）。</summary>
    public static ReleaseNote[] Take(int count)
    {
        var all = All;
        return count > 0 && count < all.Length ? all[..count] : all;
    }

    /// <summary>
    /// 读取配置并载入上次缓存。必须在 <see cref="Start"/> 之前调用一次。
    /// </summary>
    public static void Initialize(IConfiguration cfg, string dataDir)
    {
        var sec = cfg.GetSection("ReleaseFeed");
        _enabled = sec.GetValue("Enabled", true);
        _owner = sec["Owner"] is { Length: > 0 } o ? o : "lafxluc";
        _repo = sec["Repo"] is { Length: > 0 } r ? r : "kids-safe-desktop";
        _apiBase = (sec["ApiBase"] is { Length: > 0 } a ? a : "https://gitee.com/api/v5").TrimEnd('/');
        _refreshMinutes = Math.Max(1, sec.GetValue("RefreshMinutes", 10));
        _token = sec["Token"] ?? "";
        if (string.IsNullOrWhiteSpace(_token))
        {
            // 令牌不进仓库、不进部署包：线上要限流时用环境变量注入
            _token = Environment.GetEnvironmentVariable("KIDSSAFE_GITEE_TOKEN")
                     ?? Environment.GetEnvironmentVariable("GITEE_TOKEN")
                     ?? "";
        }
        _cachePath = Path.Combine(dataDir, "release-feed.json");
        LoadCache();
    }

    /// <summary>启动后台定时刷新（立即拉一次，之后每 RefreshMinutes 一次）。</summary>
    public static void Start()
    {
        if (!_enabled || _started) return;
        _started = true;
        _ = Task.Run(async () =>
        {
            try { await RefreshAsync(); } catch { /* RefreshAsync 自己会吞异常 */ }
            try
            {
                using var timer = new PeriodicTimer(TimeSpan.FromMinutes(_refreshMinutes));
                while (await timer.WaitForNextTickAsync())
                    await RefreshAsync();
            }
            catch { /* 进程退出时忽略 */ }
        });
    }

    /// <summary>
    /// 立即向 Gitee 拉一次 Release 列表并更新清单。成功或失败都不抛异常；
    /// 返回 true 表示这次真的完成了拉取（不代表一定出现了新版本）。
    /// </summary>
    public static async Task<bool> RefreshAsync()
    {
        if (!_enabled) return false;
        // 已有一次在拉：等它结束（最多 13 秒，覆盖单次请求的超时），复用它的结果
        if (!await FetchLock.WaitAsync(TimeSpan.FromSeconds(23))) return false;
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(22));
            var releaseUrl = $"{_apiBase}/repos/{Uri.EscapeDataString(_owner)}/{Uri.EscapeDataString(_repo)}/releases" +
                             "?per_page=10&page=1";
            if (!string.IsNullOrWhiteSpace(_token))
                releaseUrl += "&access_token=" + Uri.EscapeDataString(_token);

            using var req = new HttpRequestMessage(HttpMethod.Get, releaseUrl);
            req.Headers.UserAgent.ParseAdd("KidsSafeServer/" + Releases.ServerVersion);
            req.Headers.Accept.ParseAdd("application/json");

            using var resp = await Http.SendAsync(req, cts.Token).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
                throw new HttpRequestException($"Gitee 返回 {(int)resp.StatusCode}");

            var json = await resp.Content.ReadAsStringAsync(cts.Token).ConfigureAwait(false);
            var raw = JsonSerializer.Deserialize<List<GiteeRelease>>(json, JsonOpts) ?? [];
            var parsed = ParseNewer(raw);

            lock (Gate)
            {
                _remote = parsed;
                _merged = Merge(parsed);
                _lastError = null;
                _checkedAt = DateTimeOffset.Now;
                _source = "Gitee 发布页";
            }
            SaveCache();
            return true;
        }
        catch (Exception ex)
        {
            lock (Gate)
            {
                _lastError = ex.Message;
                // 没拉到新的就用现有的（上一次成功的结果或内置清单），只更新来源说明
                if (_remote.Length > 0) _source = "Gitee 发布页（缓存）";
                else _source = "内置清单";
            }
            return false;
        }
        finally
        {
            FetchLock.Release();
        }
    }

    // ── Gitee 数据解析 ──────────────────────────────────────────────────────

    private sealed class GiteeRelease
    {
        [JsonPropertyName("tag_name")] public string? TagName { get; set; }
        [JsonPropertyName("name")] public string? Name { get; set; }
        [JsonPropertyName("body")] public string? Body { get; set; }
        [JsonPropertyName("prerelease")] public bool? Prerelease { get; set; }
        [JsonPropertyName("created_at")] public string? CreatedAt { get; set; }
    }

    private sealed class FeedCache
    {
        public DateTimeOffset? CheckedAt { get; set; }
        public ReleaseNote[] Remote { get; set; } = [];
    }

    /// <summary>
    /// 把 Gitee 返回的 Release 列表转成「比内置清单更新」的发布记录。
    /// 内置已有的版本不在这里覆盖（人工写的要点更完整）；解析不出版本号的条目直接忽略。
    /// </summary>
    private static ReleaseNote[] ParseNewer(List<GiteeRelease> raw)
    {
        var builtinLatest = Releases.Latest;
        var seen = new HashSet<string>();
        var drafts = new List<(string Version, int Code, string Date, string Title, string[] Tags, string[] Highlights, string Name)>();

        foreach (var r in raw)
        {
            if (r.Prerelease == true) continue;
            var m = TagRx.Match(r.TagName ?? "");
            if (!m.Success) continue;
            var version = m.Groups[1].Value;
            if (version == builtinLatest.Version && builtinLatest.VersionCode > 0) continue;
            var builtin = Releases.Find(version);
            if (builtin is not null) continue;              // 内置已有：用内置的那份
            if (!seen.Add(version)) continue;

            var body = r.Body ?? "";
            var codeMatch = CodeRx.Match(body);
            if (!codeMatch.Success) codeMatch = CodeRx.Match(r.Name ?? "");
            var code = codeMatch.Success && int.TryParse(codeMatch.Groups[1].Value, out var c) ? c : 0;

            var date = DateOf(body, r.CreatedAt);
            var title = CleanTitle(r.Name, version);
            var tags = InferTags(title);
            var highlights = ExtractHighlights(body, title);
            drafts.Add((version, code, date, title, tags, highlights, r.Name ?? ""));
        }

        // 没在正文里写 versionCode 的新版本：按版本号升序顺延，保证单调递增、能触发客户端更新
        var next = Math.Max(builtinLatest.VersionCode, drafts.Where(d => d.Code > 0).Select(d => d.Code).DefaultIfEmpty(0).Max());
        foreach (var d in drafts.Where(d => d.Code <= 0).OrderBy(d => VersionKey(d.Version)).ToList())
        {
            var idx = drafts.FindIndex(x => x.Version == d.Version);
            drafts[idx] = d with { Code = ++next };
        }

        // 只保留比内置最新版更新的正式版本；版本号倒序（versionCode 大的在前）
        return drafts
            .Where(d => d.Code > builtinLatest.VersionCode)
            .OrderByDescending(d => d.Code)
            .Select(d => new ReleaseNote(d.Version, d.Code, d.Date, d.Title, d.Tags, d.Highlights))
            .ToArray();
    }

    private static ReleaseNote[] Merge(ReleaseNote[] remote)
    {
        if (remote.Length == 0) return Releases.All;
        var list = new List<ReleaseNote>(remote.Length + Releases.All.Length);
        list.AddRange(remote.OrderByDescending(r => r.VersionCode));
        foreach (var b in Releases.All)
            if (!list.Any(r => r.Version == b.Version || r.VersionCode == b.VersionCode))
                list.Add(b);
        return list.OrderByDescending(r => r.VersionCode).ToArray();
    }

    private static long VersionKey(string version)
    {
        long key = 0;
        foreach (var part in version.Split('.'))
        {
            if (!int.TryParse(part, out var n)) n = 0;
            key = key * 1000 + Math.Clamp(n, 0, 999);
        }
        return key;
    }

    private static string DateOf(string body, string? createdAt)
    {
        // 模板第一段：- **版本** v1.27 · versionCode 28 · 2026-12-16
        var head = body.Length > 600 ? body[..600] : body;
        var m = DateRx.Match(head);
        if (m.Success) return m.Groups[1].Value;
        if (!string.IsNullOrEmpty(createdAt) && createdAt.Length >= 10) return createdAt[..10];
        return DateTime.Now.ToString("yyyy-MM-dd");
    }

    private static string CleanTitle(string? name, string version)
    {
        var t = (name ?? "").Trim();
        if (t.Length == 0) return "新版本 v" + version;
        t = Regex.Replace(t, @"^[vV]?" + Regex.Escape(version) + @"\s*[·•\-—:：|/]?\s*", "");
        return t.Length == 0 ? "新版本 v" + version : t;
    }

    private static string[] InferTags(string title)
    {
        var tags = new List<string>();
        if (Regex.IsMatch(title, "新增|新功能|上线|加入|推出")) tags.Add("新增");
        if (Regex.IsMatch(title, "修|修复|bug|Bug|问题|故障")) tags.Add("修复");
        if (Regex.IsMatch(title, "优化|调整|改进|提速|精简|统一")) tags.Add("优化");
        return tags.Count > 0 ? tags.ToArray() : ["更新"];
    }

    /// <summary>
    /// 从 Release 正文里提炼要点（给客户端更新弹窗用）。
    /// 优先取「### 改了什么」小节；没有小节就取全文；一段一条，去掉 Markdown 记号。
    /// </summary>
    private static string[] ExtractHighlights(string? body, string title)
    {
        if (string.IsNullOrWhiteSpace(body)) return [title];
        var lines = body.Replace("\r\n", "\n").Replace('\r', '\n').Split('\n');

        // 定位正文主体
        var start = 0;
        var end = lines.Length;
        var sectionRx = new Regex(@"^#{2,4}\s*(改了什么|更新内容|本版更新|更新说明|修复|新增|优化|变更)");
        var anyHeading = false;
        for (var i = 0; i < lines.Length; i++)
        {
            if (!sectionRx.IsMatch(lines[i])) continue;
            start = i + 1;
            for (var j = start; j < lines.Length; j++)
            {
                if (lines[j].StartsWith("## ") || lines[j].StartsWith("### "))
                {
                    end = j;
                    break;
                }
            }
            anyHeading = true;
            break;
        }
        if (!anyHeading) { start = 0; end = lines.Length; }

        // 全文模式下遇到「### 下载 / ### 安装 / ### 相关链接」就停
        if (!anyHeading)
        {
            for (var i = 0; i < lines.Length; i++)
            {
                if (Regex.IsMatch(lines[i], @"^#{2,3}\s*(下载|安装|相关链接|说明)"))
                {
                    end = i;
                    break;
                }
            }
        }

        var items = new List<string>();
        var cur = new StringBuilder();
        var pendingColon = false;

        void Flush()
        {
            pendingColon = false;
            var s = cur.ToString().Trim();
            cur.Clear();
            s = CleanInline(s);
            if (s.Length == 0) return;
            if (Regex.IsMatch(s, @"^(版本|系统要求|许可证|下载页|官网|更新日志|开源引用|隐私政策)\b")) return;
            if (s.Length > 220) s = s[..220].TrimEnd() + "…";
            if (!items.Contains(s)) items.Add(s);
        }

        var itemRx = new Regex(@"^(\*\*[^*].*|[-*•]\s+.*|\d+[.、]\s+.*)$");
        for (var i = start; i < end; i++)
        {
            var line = lines[i].Trim();
            if (line.Length == 0) { continue; }
            if (line.StartsWith("|") || line.StartsWith(">") || line.StartsWith("```") || line.StartsWith("---") || line.StartsWith("!["))
                continue;
            if (line.StartsWith("## ") || line.StartsWith("### ")) continue;

            if (itemRx.IsMatch(line))
            {
                Flush();
                cur.Append(line);
                pendingColon = line.StartsWith("**");   // 粗体小标题后接正文时用「：」连起来
            }
            else if (cur.Length > 0)
            {
                if (pendingColon) { cur.Append('：'); pendingColon = false; }
                else cur.Append(' ');
                cur.Append(line);
            }
            else
            {
                cur.Append(line);
            }
            if (items.Count >= 10) break;
        }
        Flush();

        if (items.Count == 0) items.Add(title);
        return items.Take(10).ToArray();
    }

    private static string CleanInline(string s)
    {
        s = Regex.Replace(s, @"\*\*([^*]+)\*\*", "$1");
        s = Regex.Replace(s, @"__([^_]+)__", "$1");
        s = Regex.Replace(s, @"`([^`]+)`", "$1");
        s = Regex.Replace(s, @"<br\s*/?>", " ", RegexOptions.IgnoreCase);
        s = Regex.Replace(s, @"^\s*(\*\*|[-*•]|\d+[.、])\s*", "");
        s = Regex.Replace(s, @"\s+", " ");
        return s.Trim();
    }

    // ── 缓存（data/release-feed.json） ──────────────────────────────────────

    private static void SaveCache()
    {
        try
        {
            if (string.IsNullOrEmpty(_cachePath)) return;
            FeedCache snap;
            lock (Gate) snap = new FeedCache { CheckedAt = _checkedAt, Remote = _remote };
            var dir = Path.GetDirectoryName(_cachePath);
            if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
            File.WriteAllText(_cachePath, JsonSerializer.Serialize(snap, JsonOpts), new UTF8Encoding(false));
        }
        catch { /* 缓存写失败不影响内存里的清单 */ }
    }

    private static void LoadCache()
    {
        try
        {
            if (string.IsNullOrEmpty(_cachePath) || !File.Exists(_cachePath)) return;
            var snap = JsonSerializer.Deserialize<FeedCache>(File.ReadAllText(_cachePath), JsonOpts);
            if (snap?.Remote is not { Length: > 0 } cached) return;
            var valid = cached.Where(r => r.VersionCode > Releases.Latest.VersionCode && !string.IsNullOrWhiteSpace(r.Version)).ToArray();
            if (valid.Length == 0) return;
            lock (Gate)
            {
                _remote = valid;
                _merged = Merge(valid);
                _source = "Gitee 发布页（缓存）";
                _checkedAt = snap.CheckedAt;
            }
        }
        catch { /* 缓存损坏就退回内置清单 */ }
    }
}
