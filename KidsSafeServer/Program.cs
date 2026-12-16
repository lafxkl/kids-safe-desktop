using KidsSafeServer;
using KidsSafeServer.Auth;
using Microsoft.AspNetCore.StaticFiles;

var builder = WebApplication.CreateBuilder(args);

// 允许跨设备访问家长后台（同局域网内用手机/电脑浏览器打开）
builder.Services.AddCors(o => o.AddDefaultPolicy(p =>
    p.AllowAnyOrigin().AllowAnyHeader().AllowAnyMethod()));

// 故事大全（mxnzp）代理：密钥仅在服务端保存，客户端不直接接触第三方
builder.Services.AddOptions<MxnzpOptions>().Bind(builder.Configuration.GetSection("Mxnzp"));
builder.Services.AddSingleton<MxnzpStoryService>();

var app = builder.Build();
app.UseCors();

// 静态文件：家长后台仪表盘（wwwroot/index.html）、登录页（wwwroot/login.html）
app.UseDefaultFiles();
// .apk 不在 ASP.NET Core 默认的 MIME 表里，不补就会出现「/api/download/list 列出了安卓包、
// 点下载却 404」——家长自建服务端时最容易踩这个坑（zip / exe 是默认认识的，只有 apk 不行）。
var contentTypes = new FileExtensionContentTypeProvider();
contentTypes.Mappings[".apk"] = "application/vnd.android.package-archive";
app.UseStaticFiles(new StaticFileOptions { ContentTypeProvider = contentTypes });

// ── 数据目录：配置、账号、令牌密钥全部落在 data/ 下，整个目录拷走即可迁移 ──
var dataDir = Path.Combine(app.Environment.ContentRootPath, "data");
var profiles = new ProfileStore(
    Path.Combine(dataDir, "profile.json"),        // 老的单账号配置（未注册时的 default 账号）
    Path.Combine(dataDir, "profiles"));           // 每个正式账号一份 {accountId}.json

// 题库练习：data/pscg/*.json，第一次启动自动落一份种子题（25 道，直接能玩）
Pscg.Init(dataDir);

// 版本清单：内置 Releases.cs 打底，后台定时从 Gitee 发布页拉 Release 自动检测新版本。
// 发版只要在 Gitee 建好 Release，服务端不用改代码、不用重启就能把新版本报给客户端。
ReleaseCatalog.Initialize(builder.Configuration, dataDir);
ReleaseCatalog.Start();

// 账号存储：配了 ConnectionStrings:Accounts 就走 MySQL 8.0，否则退回 data/accounts.json。
// 开发机不装 MySQL 也能跑；线上把连接串塞进环境变量即可（见 appsettings.sample.json）。
var accountsConn = builder.Configuration.GetConnectionString("Accounts");
IAccountStore accounts;
if (!string.IsNullOrWhiteSpace(accountsConn))
{
    accounts = new MySqlAccountStore(accountsConn, Path.Combine(dataDir, "accounts.json"));
}
else
{
    accounts = new AccountStore(Path.Combine(dataDir, "accounts.json"));
}
var tokenService = new TokenService(
    builder.Configuration["Auth:Secret"],
    Path.Combine(dataDir, "auth.key"));           // 没配密钥就自动生成并持久化，重启不掉线

var authOptions = builder.Configuration.GetSection("Auth").Get<AuthOptions>() ?? new AuthOptions();

// 兼容老配置文件里的顶层 AdminPin（原来是唯一的登录方式）
var legacyPin = builder.Configuration["AdminPin"];
if (!string.IsNullOrWhiteSpace(legacyPin)) authOptions.AdminPin = legacyPin!;

var auth = new AuthService(accounts, tokenService, profiles, authOptions);
var throttle = new LoginThrottle();

// 配置变更信号：家长保存配置后唤醒该账号下所有正在长轮询的儿童设备（见 /api/watch）
var signal = new WatchSignal();

// 用户反馈：意见反馈 / 满意度 / 问卷统一落 data/feedback/*.jsonl，
// 官网（同域 /api/）与各端都写这里，管理端用 AdminKey 看明细、导 CSV。
var feedback = new FeedbackStore(Path.Combine(dataDir, "feedback"));
var feedbackLimiter = new FeedbackLimiter();
var feedbackAdminKey = builder.Configuration["Feedback:AdminKey"] ?? "";

// 客户端运行日志：和账号共用一个连接串（同一个库），没配连接串时落 data/logs/*.jsonl。
// 日志是排障用的，量比反馈大得多，所以走 MySQL 的独立表而不是 jsonl 文件。
var logs = new LogStore(accountsConn, dataDir);

// 启动时间：/api/health 用它算运行时长，便于判断「服务是不是刚重启过」
var startedAt = DateTimeOffset.UtcNow;

// 下载页地址：配置里写绝对地址最省事，写相对路径（download.html）也行 —— 这里统一拼成绝对地址。
// 客户端是用系统浏览器/应用商店打开这个地址的，相对路径在 Launcher 里会直接失败：
// v1.23 之前 DownloadUrl 留空，家长点「去打下载页」什么都不发生，就是这里的原因。
static string Absolute(string raw, string siteBase) =>
    raw.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
    raw.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
        ? raw
        : siteBase.TrimEnd('/') + "/" + raw.TrimStart('/');

var siteBase = (builder.Configuration["Site:BaseUrl"] ?? "https://kids.siguangblog.cc").TrimEnd('/');
var rawDownloadUrl = builder.Configuration["Site:DownloadUrl"];
var rawReleasePage = builder.Configuration["Site:ReleasePage"];
var downloadUrl = Absolute(string.IsNullOrWhiteSpace(rawDownloadUrl) ? "download.html" : rawDownloadUrl, siteBase);
var releasePage = Absolute(string.IsNullOrWhiteSpace(rawReleasePage) ? "changelog.html" : rawReleasePage, siteBase);

// ── 身份解析小工具：令牌可以放查询串（老客户端）、Authorization 头（curl / 新客户端） ──
static string? TokenOf(HttpContext ctx, string? query)
{
    if (!string.IsNullOrWhiteSpace(query)) return query;
    var header = ctx.Request.Headers.Authorization.ToString();
    if (header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase))
        return header["Bearer ".Length..].Trim();
    return null;
}

AuthSession? SessionOf(HttpContext ctx, string? query) => auth.Resolve(TokenOf(ctx, query));

// 反馈管理端鉴权：优先用配置里的 Feedback:AdminKey（官网管理页用），
// 没配这个键时退回「已登录的 owner 账号」——开发机上不必为了看几条反馈去改配置。
// 比较走定长比较，避免有人靠响应时间逐字节猜密钥。
bool IsFeedbackAdmin(HttpContext ctx, string? key)
{
    var given = key;
    if (string.IsNullOrWhiteSpace(given))
        given = ctx.Request.Headers["X-Admin-Key"].ToString();

    if (!string.IsNullOrWhiteSpace(feedbackAdminKey) &&
        !string.IsNullOrWhiteSpace(given) &&
        given.Length == feedbackAdminKey.Length &&
        System.Security.Cryptography.CryptographicOperations.FixedTimeEquals(
            System.Text.Encoding.UTF8.GetBytes(given),
            System.Text.Encoding.UTF8.GetBytes(feedbackAdminKey)))
        return true;

    return SessionOf(ctx, null) is { Role: "owner" };
}

static object UserPayload(AuthSession s) => new
{
    id = s.AccountId,
    name = s.Name,
    role = s.Role,
    username = s.Username,
    device = s.IsDevice,
    canWrite = s.CanWrite
};

static IResult LoginOk(AuthResult r) => Results.Ok(new
{
    ok = true,
    token = r.Token,
    user = UserPayload(r.Session!)
});

static IResult LoginFail(string? error) =>
    Results.Json(new { ok = false, error }, statusCode: 401);

// ── 登录页用：服务器有没有账号、能不能注册、还支不支持老密码 ──
app.MapGet("/api/auth/status", () => Results.Ok(new
{
    ok = true,
    hasAccounts = auth.Store.Count > 0,
    accountCount = auth.Store.Count,
    registrationOpen = auth.RegistrationOpen,
    pinLoginEnabled = auth.PinLoginEnabled,
    pairCodeMinutes = auth.PairCodeMinutes,
    serverVersion = Releases.ServerVersion,
    latestAppVersion = ReleaseCatalog.Latest.Version
}));

// ── 注册：第一个注册的账号是 owner，并接管老配置 / 老设备令牌 ──
app.MapPost("/api/auth/register", (RegisterRequest req, HttpContext ctx) =>
{
    var result = auth.Register(req.Username, req.Password, req.DisplayName);
    if (!result.Ok)
        return Results.Json(new { ok = false, error = result.Error }, statusCode: 400);

    var first = auth.Store.Count == 1;
    return Results.Ok(new
    {
        ok = true,
        token = result.Token,
        user = UserPayload(result.Session!),
        adoptedLegacyProfile = first,      // 前端可以提示「已把原有配置迁到新账号」
        role = result.Session!.Role
    });
});

// ── 登录：三种请求体都能吃 ──
//   { "username": "...", "password": "..." }  家长账号
//   { "code": "123456", "device": "小明的平板" } 儿童设备配对
//   { "pin": "1234" }                          老客户端（配对码 / 老密码都走这里）
app.MapPost("/api/auth/login", (LoginRequest req, HttpContext ctx) =>
{
    var ip = ctx.Connection.RemoteIpAddress?.ToString() ?? "local";
    if (throttle.LockedFor(ip) is { } wait)
        return Results.Json(
            new { ok = false, error = $"尝试次数过多，请 {Math.Ceiling(wait.TotalSeconds)} 秒后再试" },
            statusCode: 429);

    var result = !string.IsNullOrWhiteSpace(req.Code)
        ? auth.PairDevice(req.Code, req.Device)
        : !string.IsNullOrWhiteSpace(req.Username)
            ? auth.LoginByPassword(req.Username, req.Password)
            : auth.LoginByPin(req.Pin, req.Device);

    if (!result.Ok)
    {
        throttle.Fail(ip);
        return LoginFail(result.Error);
    }

    throttle.Reset(ip);
    return LoginOk(result);
});

// 当前登录者；登录页/后台刷新时校验令牌是否还有效
app.MapGet("/api/auth/me", (string? token, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    return s is null ? Results.Unauthorized() : Results.Ok(new { ok = true, user = UserPayload(s) });
});

// 退出：令牌是自签的，服务端不留会话，客户端丢掉即可（改密码会让旧令牌自动失效）
app.MapPost("/api/auth/logout", () => Results.Ok(new { ok = true }));

app.MapPost("/api/auth/password", (PasswordRequest req, string? token, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null) return Results.Unauthorized();
    if (s.IsDevice) return Results.Json(new { ok = false, error = "设备令牌不能修改密码" }, statusCode: 403);

    var error = auth.ChangePassword(s.AccountId, req.OldPassword, req.NewPassword);
    return error is null
        ? Results.Ok(new { ok = true })
        : Results.Json(new { ok = false, error }, statusCode: 400);
});

app.MapPut("/api/auth/profile", (ProfileRequest req, string? token, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null) return Results.Unauthorized();
    if (s.IsDevice) return Results.Json(new { ok = false, error = "设备令牌不能修改资料" }, statusCode: 403);

    var error = auth.RenameAccount(s.AccountId, req.DisplayName);
    return error is null
        ? Results.Ok(new { ok = true, displayName = req.DisplayName })
        : Results.Json(new { ok = false, error }, statusCode: 400);
});

// ── 设备配对码：家长在后台点一下生成 6 位数字，儿童端填进去即可同步（只读） ──
app.MapGet("/api/auth/paircode", (string? token, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null) return Results.Unauthorized();
    if (s.IsDevice) return Results.Json(new { ok = false, error = "设备令牌不能生成配对码" }, statusCode: 403);

    var (code, expiresAt, error) = auth.NewPairCode(s.AccountId);
    return error is not null
        ? Results.Json(new { ok = false, error }, statusCode: 400)
        : Results.Ok(new
        {
            ok = true,
            code,
            expiresAt,
            minutes = auth.PairCodeMinutes,
            tip = "在儿童端「账号 → 家长服务器密码」里填这 6 位数字，孩子只能同步配置、不能修改"
        });
});

app.MapGet("/api/auth/devices", (string? token, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null) return Results.Unauthorized();
    var account = auth.Store.Find(s.AccountId);
    return Results.Ok(new { ok = true, devices = account?.Devices ?? new List<DeviceEntry>() });
});

// 移除设备：该设备的令牌立刻作废（Resolve 时找不到设备记录即拒绝）
app.MapDelete("/api/auth/devices/{id}", (string id, string? token, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null) return Results.Unauthorized();
    var removed = auth.RemoveDevice(s.AccountId, id);
    return removed
        ? Results.Ok(new { ok = true })
        : Results.NotFound(new { ok = false, error = "没有这台设备" });
});

// ── 账号管理后台（/admin.html）────────────────────────────────────────
// 只认 owner 账号的令牌：普通家长（parent）和设备令牌一律 401，避免家长之间互相改密码。
// 页面本身是静态文件，没有令牌也能打开，但所有接口都会挡下来。

bool IsOwner(HttpContext ctx, string? token) => SessionOf(ctx, token) is { Role: "owner" };

IResult NeedOwner() => Results.Json(new { ok = false, error = "需要管理员账号登录" }, statusCode: 401);

// 总览：账号列表 + 顶部统计。一次请求拿全，页面不用连着打好几个接口。
app.MapGet("/api/admin/overview", (string? token, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();

    var now = DateTimeOffset.UtcNow;
    var all = auth.Store.All();
    ctx.Response.Headers.CacheControl = "no-store";

    return Results.Ok(new
    {
        ok = true,
        serverVersion = Releases.ServerVersion,
        registrationOpen = auth.RegistrationOpen,
        pinLoginEnabled = auth.PinLoginEnabled,
        stats = new
        {
            accounts = all.Count,
            owners = all.Count(a => a.Role == "owner"),
            parents = all.Count(a => a.Role == "parent"),
            devices = all.Sum(a => a.Devices.Count),
            active7d = all.Count(a => a.LastLoginAt is { } t && t > now.AddDays(-7)),
            active30d = all.Count(a => a.LastLoginAt is { } t && t > now.AddDays(-30)),
            new30d = all.Count(a => a.CreatedAt > now.AddDays(-30))
        },
        accounts = all.Select(a => new
        {
            id = a.Id,
            username = a.Username,
            displayName = a.DisplayName,
            role = a.Role,
            createdAt = a.CreatedAt,
            lastLoginAt = a.LastLoginAt,
            // 配对码只在有效期内回给页面；过期的直接当没有
            pairCode = a.PairCode is not null && a.PairCodeExpiresAt > now ? a.PairCode : null,
            pairCodeExpiresAt = a.PairCodeExpiresAt,
            devices = a.Devices.Select(d => new
            {
                id = d.Id,
                name = d.Name,
                pairedAt = d.PairedAt,
                lastSeenAt = d.LastSeenAt
            })
        })
    });
});

// 管理员直接建号：不经过开放注册，注册开关关着也能用。
app.MapPost("/api/admin/accounts", (AdminCreateAccountRequest req, string? token, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();

    var error = AccountRules.ValidateUsername(req.Username)
                ?? AccountRules.ValidatePassword(req.Password);
    if (error is not null) return Results.Json(new { ok = false, error }, statusCode: 400);

    var key = req.Username!.Trim().ToLowerInvariant();
    if (auth.Store.FindByUsername(key) is not null)
        return Results.Json(new { ok = false, error = "该账号已被使用" }, statusCode: 400);

    var (hash, salt) = PasswordHasher.Create(req.Password!);
    var account = new Account
    {
        Id = auth.Store.NewId(),
        Username = key,
        DisplayName = AccountRules.CleanDisplayName(req.DisplayName, key),
        PasswordHash = hash,
        Salt = salt,
        Role = string.Equals(req.Role, "owner", StringComparison.OrdinalIgnoreCase) ? "owner" : "parent",
        CreatedAt = DateTimeOffset.UtcNow
    };

    try
    {
        auth.Store.Add(account);
    }
    catch (InvalidOperationException ex)
    {
        return Results.Json(new { ok = false, error = ex.Message }, statusCode: 400);
    }

    return Results.Ok(new { ok = true, id = account.Id, username = account.Username });
});

app.MapPost("/api/admin/accounts/{id}/password", (string id, AdminPasswordRequest req, string? token, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();
    var error = auth.SetPassword(id, req.Password);
    return error is null
        ? Results.Ok(new { ok = true })
        : Results.Json(new { ok = false, error }, statusCode: 400);
});

app.MapPost("/api/admin/accounts/{id}/role", (string id, AdminRoleRequest req, string? token, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();
    var error = auth.SetRole(id, req.Role);
    return error is null
        ? Results.Ok(new { ok = true, role = req.Role })
        : Results.Json(new { ok = false, error }, statusCode: 400);
});

app.MapPost("/api/admin/accounts/{id}/profile", (string id, ProfileRequest req, string? token, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();
    var error = auth.RenameAccount(id, req.DisplayName);
    return error is null
        ? Results.Ok(new { ok = true, displayName = req.DisplayName })
        : Results.Json(new { ok = false, error }, statusCode: 400);
});

// 踢掉一台设备：该设备的令牌立刻失效（Resolve 找不到设备记录即拒绝）
app.MapDelete("/api/admin/accounts/{id}/devices/{deviceId}", (string id, string deviceId, string? token, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();
    return auth.RemoveDevice(id, deviceId)
        ? Results.Ok(new { ok = true })
        : Results.NotFound(new { ok = false, error = "没有这台设备" });
});

app.MapDelete("/api/admin/accounts/{id}", (string id, string? token, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();

    // 防止把自己删掉后连后台都进不去：当前登录的账号一律不允许删
    var me = SessionOf(ctx, token);
    if (me is not null && me.AccountId == id)
        return Results.Json(new { ok = false, error = "不能删除当前登录的账号" }, statusCode: 400);

    var error = auth.DeleteAccount(id);
    return error is null
        ? Results.Ok(new { ok = true, id })
        : Results.Json(new { ok = false, error }, statusCode: 400);
});

// ── 客户端运行日志：上传 / 查询 / 分析 / 删除 / 导出 ──
// 上传面向客户端，家长令牌与儿童设备令牌都放行；匿名不行 ——
// 公网域名下匿名写库等于白送一个存储，还会把分析结果搅乱。
var logLimiter = new FeedbackLimiter();

static object LogPayload(ClientLogRecord r) => new
{
    id = r.Id,
    at = r.OccurredAt.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
    receivedAt = r.ReceivedAt.ToString("yyyy-MM-ddTHH:mm:ss.fffZ"),
    level = LogStore.LevelName(r.Level),
    levelNum = r.Level,
    category = r.Category,
    message = r.Message,
    stack = r.Stack,
    deviceId = r.DeviceId,
    platform = r.Platform,
    appVersion = r.AppVersion,
    os = r.Os,
    model = r.Model,
};

app.MapPost("/api/logs/upload", (LogUploadRequest body, string? token, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null)
        return Results.Json(new { ok = false, error = "需要登录后才能上传日志" }, statusCode: 401);

    // 30 分钟一批，一天最多 48 批；给 800 的余量是留给「断网后补传」的
    if (!logLimiter.Allow(s.AccountId, per10Min: 30, perDay: 800))
        return Results.Json(new { ok = false, error = "上传太频繁，稍后再试" }, statusCode: 429);

    var (ok, duplicate, error) = logs.AddBatch(body, s.AccountId, 0);
    if (!ok) return Results.Json(new { ok = false, error }, statusCode: 400);

    return Results.Ok(new { ok = true, duplicate, saved = body.lines?.Count ?? 0 });
});

// 列表：筛选 + 分页。limit 上限 500，页面用 50。
app.MapGet("/api/logs/query", (string? token, string? device, string? category, string? q,
    int? level, int? days, int? limit, int? offset, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();

    var (items, total) = logs.Query(new LogQuery
    {
        Days = days ?? 7,
        Level = level ?? -1,
        Category = category,
        Device = device,
        Q = q,
        Limit = limit ?? 50,
        Offset = offset ?? 0,
    });

    return Results.Ok(new
    {
        ok = true,
        total,
        limit = Math.Clamp(limit ?? 50, 1, 500),
        offset = Math.Max(0, offset ?? 0),
        items = items.Select(LogPayload),
    });
});

// 分析：日志分析 + 故障率分析合在一份数据里（页面也放一页，口径才不会被拆开误读）
app.MapGet("/api/logs/stats", (string? token, int? days, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();
    return Results.Ok(logs.Stats(days ?? 14));
});

// 趋势图取数：设备 / 级别 / 关键字与列表一致，管理页的「导出趋势图」用它
app.MapGet("/api/logs/trend", (string? token, int? days, int? level, string? device, string? q, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();
    return Results.Ok(logs.Trend(days ?? 7, level ?? -1, device, q));
});

app.MapGet("/api/logs/devices", (string? token, int? days, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();
    return Results.Ok(new { ok = true, items = logs.Devices(days ?? 30) });
});

app.MapGet("/api/logs/export.csv", (string? token, string? device, string? category, string? q,
    int? level, int? days, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();

    var csv = logs.ToCsv(new LogQuery
    {
        Days = days ?? 7,
        Level = level ?? -1,
        Category = category,
        Device = device,
        Q = q,
    });

    var name = $"logs-{DateTime.Now:yyyyMMdd-HHmm}.csv";
    return Results.File(System.Text.Encoding.UTF8.GetBytes(csv), "text/csv; charset=utf-8", name);
});

// 删除：必须带条件；清空要显式 all=true，避免页面误点抹掉全部
app.MapDelete("/api/logs", (string? device, int? olderThanDays, bool? all, string? token, HttpContext ctx) =>
{
    if (!IsOwner(ctx, token)) return NeedOwner();

    var (deleted, error) = logs.Delete(device, olderThanDays, all == true);
    return error is null
        ? Results.Ok(new { ok = true, deleted })
        : Results.Json(new { ok = false, error }, statusCode: 400);
});

// ── 配置读写：每个账号一份，设备令牌只读 ──
app.MapGet("/api/settings", (string? token, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    return s is null ? Results.Unauthorized() : Results.Ok(profiles.Load(s.AccountId));
});

app.MapPut("/api/settings", (string? token, ManagedProfile profile, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null) return Results.Unauthorized();
    if (!s.CanWrite) return Results.Json(new { ok = false, error = "设备只能同步配置，修改请在家长后台" }, statusCode: 403);

    profiles.Save(profile, s.AccountId);
    signal.Pulse(s.AccountId);
    return Results.Ok(new { ok = true, updatedAt = profile.UpdatedAt });
});

// 兼容客户端用 POST 提交
app.MapPost("/api/settings", (string? token, ManagedProfile profile, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null) return Results.Unauthorized();
    if (!s.CanWrite) return Results.Json(new { ok = false, error = "设备只能同步配置，修改请在家长后台" }, statusCode: 403);

    profiles.Save(profile, s.AccountId);
    signal.Pulse(s.AccountId);
    return Results.Ok(new { ok = true, updatedAt = profile.UpdatedAt });
});

// ── 实时下发通道：儿童设备长轮询「配置有没有变」 ──
// 客户端带上自己已知的版本号 since 挂起请求；家长一保存就立即返回 changed=true，
// 客户端收到后调用 /api/settings 拉取并应用。没有变化时最多挂 25 秒再返回，
// 客户端拿到 changed=false 就重新发起，形成「近似推送」的效果。
// 这样既不依赖荣耀/华为等厂商推送通道（个人开发者拿不到），也不需要 WebSocket 中间件。
app.MapGet("/api/watch", async (string? token, long? since, CancellationToken ct, HttpContext ctx) =>
{
    var s = SessionOf(ctx, token);
    if (s is null) return Results.Unauthorized();

    var known = since ?? 0;
    var current = signal.VersionFor(s.AccountId);

    // 来之前已经变过了：立刻返回，不用挂起
    if (current != known)
        return Results.Ok(new { ok = true, version = current, changed = true });

    var latest = await signal.WaitAsync(s.AccountId, TimeSpan.FromSeconds(25), ct);

    // 客户端断开（关页面、切网络、重新发起）：返回空响应收尾，不当成错误
    if (latest is null) return Results.Empty;

    return Results.Ok(new { ok = true, version = latest.Value, changed = latest.Value != known });
});


// ── 健康检查：保留 ok 字段（老调用方依赖），并补充版本与运行状态 ──
app.MapGet("/api/health", () => Results.Ok(new
{
    ok = true,
    server = "KidsSafeServer",
    serverVersion = Releases.ServerVersion,
    startedAt = startedAt,
    uptimeSeconds = (long)(DateTimeOffset.UtcNow - startedAt).TotalSeconds,
    watchVersion = signal.PulseCount,    // 所有账号累计的配置变更次数
    pulseCount = signal.PulseCount,
    lastPulseAt = signal.LastPulseUtc,
    accountCount = auth.Store.Count,     // 0 表示还没注册家长账号
    // 用户反馈：官网「数据看板」的数据源。这里只给条数，明细要 AdminKey。
    feedbackCount = feedback.Count,
    // 客户端日志：只给行数，明细与分析要 owner 令牌（日志里有设备型号与堆栈）
    logLines = logs.Count,
    logStore = logs.Mode,
    latestAppVersion = ReleaseCatalog.Latest.Version,
    latestAppVersionCode = ReleaseCatalog.Latest.VersionCode,
    // 版本清单来源：正常是「Gitee 发布页」，拉取失败时退回「Gitee 发布页（缓存）」或「内置清单」
    releaseFeed = new
    {
        enabled = ReleaseCatalog.Enabled,
        provider = "gitee",
        source = ReleaseCatalog.Source,
        latest = ReleaseCatalog.Latest.Version,
        checkedAt = ReleaseCatalog.CheckedAt,
        lastError = ReleaseCatalog.LastError
    },
    // 增量补丁发到哪一版了：运维不用登服务器翻目录，看这一行就知道
    patchVersion = new
    {
        windows = PatchFeed.VersionOf(
            app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"),
            "windows"),
        android = PatchFeed.VersionOf(
            app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"),
            "android")
    }
}));

// ── 发布信息：给客户端「检查更新」和官网更新日志用的同一份数据 ──
// 内置清单来自 Releases.cs，最新版本由 ReleaseCatalog 定时从 Gitee 发布页自动拉取叠加。

// 简版（不含要点），用于列表
static object Brief(ReleaseNote r) => new
{
    r.Version,
    r.VersionCode,
    r.Date,
    r.Title,
    r.Tags
};

app.MapGet("/api/app/release", (int? limit) => Results.Ok(new
{
    ok = true,
    channel = Releases.Channel,
    serverVersion = Releases.ServerVersion,
    latest = ReleaseCatalog.Latest,
    history = ReleaseCatalog.Take(limit ?? 0),
    releaseSource = ReleaseCatalog.Source,
    releaseCheckedAt = ReleaseCatalog.CheckedAt
}));

// 只要最新一版
app.MapGet("/api/app/release/latest", () => Results.Ok(new
{
    ok = true,
    channel = Releases.Channel,
    latest = ReleaseCatalog.Latest,
    downloadUrl,
    releasePage,
    releaseSource = ReleaseCatalog.Source,
    releaseCheckedAt = ReleaseCatalog.CheckedAt
}));

// 更新日志：默认全量，?limit=5 只看最近 5 版
app.MapGet("/api/app/changelog", (int? limit) => Results.Ok(new
{
    ok = true,
    total = ReleaseCatalog.Total,
    items = ReleaseCatalog.Take(limit ?? 0)
}));

// 客户端检查更新：传入自己的 versionCode，返回是否需要更新
// signatureChanged=true 表示跨越了签名变更点，不能覆盖安装，必须先卸载。
// 最新版本默认取 ReleaseCatalog 的缓存（后台定时从 Gitee 拉取），延迟很低；
// 运维/客户端想强制立刻去 Gitee 核对一次，可带 ?refresh=1（有独立超时，失败仍回退到现有清单）。
app.MapGet("/api/app/update-check", async (int versionCode, string? platform, string? refresh) =>
{
    if (refresh is "1" or "true" or "yes")
        await ReleaseCatalog.RefreshAsync();

    var latest = ReleaseCatalog.Latest;
    var hasUpdate = versionCode < latest.VersionCode;
    return Results.Ok(new
    {
        ok = true,
        platform = platform ?? "android",
        currentVersionCode = versionCode,
        hasUpdate,
        latest = Brief(latest),
        latestHighlights = latest.Highlights,
        signatureChanged = versionCode < Releases.SignatureChangedAt,
        downloadUrl,
        releasePage,
        releaseSource = ReleaseCatalog.Source,
        releaseCheckedAt = ReleaseCatalog.CheckedAt,
        releaseError = ReleaseCatalog.LastError
    });
});

// ── 增量更新：返回签名清单与补丁文件根地址 ──────────────────────────────
// 服务端只转发发版机上签好的文件，不持有私钥、不在线签名：
// 即使服务器被入侵，也发不出能通过客户端验签的补丁（见 Docs/增量更新方案.md 第七节）。
app.MapGet("/api/app/patch", (string? platform, string? from, IWebHostEnvironment env) =>
{
    var key = (platform ?? "android").Trim().ToLowerInvariant();
    if (key is not ("android" or "windows"))
    {
        return Results.BadRequest(new { ok = false, error = "platform 只支持 android / windows" });
    }

    var webRoot = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
    var feed = PatchFeed.Read(webRoot, key, from);
    return Results.Ok(feed ?? new
    {
        ok = true,
        available = false,
        reason = "服务端还没有发布这个平台的增量补丁，请用完整安装包更新"
    });
});

// 指定版本的详情（版本号可带 v 前缀）
app.MapGet("/api/app/release/{version}", (string version) =>
{
    var note = ReleaseCatalog.Find(version);
    return note is null
        ? Results.NotFound(new { ok = false, error = "未找到该版本：" + version })
        : Results.Ok(new { ok = true, release = note });
});

// ── 安装包下载：扫描 wwwroot/downloads，发版时只要把新包丢进目录就会自动出现 ──
var downloadsDir = Path.Combine(
    app.Environment.WebRootPath ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot"),
    "downloads");
DownloadCatalog.Ensure(downloadsDir);

app.MapGet("/api/download/list", () =>
{
    var files = DownloadCatalog.List(downloadsDir);
    var android = files.FirstOrDefault(f => f.Platform == "android");

    // Windows 主推「安装版」（setup.exe / .msi），没有才退回免安装 zip。
    // 列表是按修改时间倒序的，发版时最后传上去的常常是 zip，直接取第一个会把免安装包当成主推，
    // 家长点「下载 Windows 版」拿到的就是不写注册表、没有桌面右键的那一份。
    var windows = files.FirstOrDefault(f => f.Platform == "windows" &&
            (f.Name.EndsWith("-setup.exe", StringComparison.OrdinalIgnoreCase) ||
             f.Name.EndsWith(".msi", StringComparison.OrdinalIgnoreCase)))
        ?? files.FirstOrDefault(f => f.Platform == "windows");

    return Results.Ok(new
    {
        ok = true,
        latestAppVersion = ReleaseCatalog.Latest.Version,
        latestVersionCode = ReleaseCatalog.Latest.VersionCode,
        downloadUrl,          // 配置了外部下载地址（应用市场 / 对象存储）时优先用它
        files,
        preferred = new { android = android?.Url, windows = windows?.Url }
    });
});

// ── 语音包：视障辅助的「全程语音提示」音频，客户端按版本增量下载 ──
// 不鉴权：语音包不含任何个人信息，且首次配置发生在登录之前（首次设置页就要出声）。
// 音视频文件本身由 UseStaticFiles 从 wwwroot/voicepack/ 提供，这里只管清单。
app.MapGet("/api/voicepack/info", (IWebHostEnvironment env) =>
{
    var root = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
    return Results.Ok(VoicePack.Info(root));
});

app.MapGet("/api/voicepack/manifest", (int? version, HttpContext ctx, IWebHostEnvironment env) =>
{
    var root = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
    var bytes = VoicePack.ReadManifest(root);
    if (bytes is null)
    {
        // 还没放语音包：告诉客户端「用你内置的那份」，这不是错误
        return Results.NotFound(new { ok = false, available = false, error = "服务端还没有语音包" });
    }

    var current = VoicePack.Version(root);
    var etag = $"\"vp{current}\"";
    ctx.Response.Headers.ETag = etag;

    // 客户端已是这个版本 → 304，省掉一次 100 KB 传输
    if ((version is > 0 && version == current) ||
        string.Equals(ctx.Request.Headers.IfNoneMatch.ToString(), etag, StringComparison.Ordinal))
    {
        return Results.StatusCode(StatusCodes.Status304NotModified);
    }

    return Results.Bytes(bytes, "application/json; charset=utf-8");
});

// 整包下载：客户端一次拿全量，避免 200 次小请求的往返开销。
// 老客户端不认这个地址，仍走逐条下载，所以不删任何旧接口。
app.MapGet("/api/voicepack/bundle", (HttpContext ctx, IWebHostEnvironment env) =>
{
    var root = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
    var path = VoicePack.GetBundlePath(root);
    if (path is null)
        return Results.NotFound(new { ok = false, available = false, error = "服务端还没有语音包" });

    var version = VoicePack.Version(root);
    var etag = $"\"vpb{version}\"";
    ctx.Response.Headers.ETag = etag;
    if (string.Equals(ctx.Request.Headers.IfNoneMatch.ToString(), etag, StringComparison.Ordinal))
        return Results.StatusCode(StatusCodes.Status304NotModified);

    // enableRangeProcessing：弱网断了可以续传，不用从 0 重来
    return Results.File(path, "application/zip", "voicepack.zip", enableRangeProcessing: true);
});

// ── 游戏乐园：18 个入口（15 款自有 + 汤圆合集 / 占城棋 / 扫雷），首次进入时整包下载并缓存 ──
// 不鉴权：只有 HTML/CSS/图片，不含任何个人信息。version 是内容哈希，客户端只做字符串比较。
app.MapGet("/api/playland/info", (IWebHostEnvironment env) =>
{
    var root = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
    return Results.Ok(Playland.Info(root));
});

app.MapGet("/api/playland/bundle", (string? version, HttpContext ctx, IWebHostEnvironment env) =>
{
    var root = env.WebRootPath ?? Path.Combine(env.ContentRootPath, "wwwroot");
    var current = Playland.Version(root);
    if (current.Length == 0)
        return Results.NotFound(new { ok = false, available = false, error = "服务端还没有游戏资源" });

    var etag = $"\"pl{current}\"";
    ctx.Response.Headers.ETag = etag;
    ctx.Response.Headers["X-Playland-Version"] = current;

    // ⚠ 这里**不能**用「version == current → 304」来省流量（v1.22 线上事故，2026-12-05）：
    // 客户端的 version 是「我要这个版本」，不是「我已经有这个版本」。它刚从 /info
    // 拿到 current，再带着同一个版本号来取包，两个语义撞在一起 → 永远 304、永远没包，
    // 界面卡在「游戏资源已是最新，请重试」，重试一百次也一样。
    // 真要省一次传输，只用标准的 If-None-Match：客户端本地确实握着这份包时才会发。
    if (string.Equals(ctx.Request.Headers.IfNoneMatch.ToString(), etag, StringComparison.Ordinal))
    {
        return Results.StatusCode(StatusCodes.Status304NotModified);
    }

    var path = Playland.GetBundlePath(root);
    if (path is null)
        return Results.NotFound(new { ok = false, available = false, error = "游戏资源打包失败" });

    // enableRangeProcessing：弱网断了可以续传，不用从 0 重来
    return Results.File(path, "application/zip", "playland.zip", enableRangeProcessing: true);
});

// ── 题库练习（PSCG 精简版）────────────────────────────────────────────────
// 只保留「抽题 → 判卷 → 错题本 → 正确率」这条主线，账号/班级/排行榜/权限全部去掉：
// 孩子用的就是家长这台设备，多一个登录只是多一道坎。答案与解析只在 submit 里回，
// 抽题接口不下发答案 —— 客户端改不了分数。
// 题库管理走 AdminKey（与反馈管理页同一把钥匙），页面在 /pscg-admin.html。

app.MapGet("/api/pscg/overview", (string? deviceId) =>
    Results.Ok(Pscg.Overview(deviceId ?? "")));

app.MapGet("/api/pscg/quiz", (string? deviceId, string? subject, int? grade, int? count, string? types) =>
    Results.Ok(Pscg.Quiz(deviceId ?? "", subject, grade ?? 0, count ?? 10, types)));

app.MapPost("/api/pscg/submit", (PscgSubmitBody? body) =>
{
    if (body?.Items is null || body.Items.Count == 0)
        return Results.BadRequest(new { ok = false, error = "没有作答内容" });

    var items = body.Items
        .Where(i => !string.IsNullOrWhiteSpace(i.Id))
        .Select(i => (i.Id!, i.Answer ?? "", i.Ms));

    return Results.Ok(Pscg.Submit(body.DeviceId ?? "", items));
});

app.MapGet("/api/pscg/wrong", (string? deviceId, string? subject, int? limit) =>
    Results.Ok(Pscg.Wrong(deviceId ?? "", subject, limit ?? 50)));

app.MapPost("/api/pscg/wrong/clear", (PscgClearBody? body) =>
{
    if (body?.Ids is null || body.Ids.Count == 0)
        return Results.BadRequest(new { ok = false, error = "没有指定题目" });

    return Results.Ok(Pscg.ClearWrong(body.DeviceId ?? "", body.Ids));
});

// 题库管理：列表 / 新增或修改 / 删除 / 批量导入 / 统计
app.MapGet("/api/pscg/admin/questions", (HttpContext ctx, string? key, string? keyword,
    string? subject, int? page, int? size) =>
{
    if (!IsFeedbackAdmin(ctx, key)) return Results.Unauthorized();
    return Results.Ok(Pscg.AdminList(keyword, subject, page ?? 1, size ?? 20));
});

app.MapPost("/api/pscg/admin/questions", (HttpContext ctx, string? key, PscgQuestion q) =>
{
    if (!IsFeedbackAdmin(ctx, key)) return Results.Unauthorized();
    return Results.Ok(Pscg.Save(q, out _));
});

app.MapDelete("/api/pscg/admin/questions/{id}", (HttpContext ctx, string id, string? key) =>
{
    if (!IsFeedbackAdmin(ctx, key)) return Results.Unauthorized();
    return Results.Ok(Pscg.Delete(id));
});

app.MapPost("/api/pscg/admin/import", (HttpContext ctx, string? key, PscgImportBody? body) =>
{
    if (!IsFeedbackAdmin(ctx, key)) return Results.Unauthorized();
    if (string.IsNullOrWhiteSpace(body?.Text))
        return Results.BadRequest(new { ok = false, error = "没有可导入的内容" });
    return Results.Ok(Pscg.Import(body.Text, body.Replace));
});

app.MapGet("/api/pscg/admin/stats", (HttpContext ctx, string? key) =>
{
    if (!IsFeedbackAdmin(ctx, key)) return Results.Unauthorized();
    return Results.Ok(Pscg.AdminStats());
});

// 短地址，方便口头告诉家长 / 打印在二维码里
app.MapGet("/download", () => Results.Redirect("/download.html"));
app.MapGet("/docs", () => Results.Redirect("/docs.html"));
app.MapGet("/server", () => Results.Redirect("/docs.html"));
app.MapGet("/login", () => Results.Redirect("/login.html"));
app.MapGet("/admin", () => Results.Redirect("/admin.html"));
app.MapGet("/logs", () => Results.Redirect("/logs.html"));
app.MapGet("/analytics", () => Results.Redirect("/logs-analytics.html"));

// ── 受控儿童内容 API（仅返回人工审核、安全的目录，不引用任何第三方）──
app.MapGet("/api/content/audio", () => Results.Ok(ContentSeed.Audio()));
app.MapGet("/api/content/video", () => Results.Ok(ContentSeed.Video()));
app.MapGet("/api/content/articles", () => Results.Ok(ContentSeed.Articles()));

// ── 电子课本：wwwroot/books/ 下放清单与原版 PDF，页图由构建时预先渲染 ──
// 为什么不直接给客户端 PDF：安卓 WebView 自己不会渲染 PDF，塞 20MB 原件给手机也慢。
// 这里把每页做成 jpg（120 DPI，约 115KB），客户端只按页取图，翻页快、可离线缓存。
var webRoot = app.Environment.WebRootPath
              ?? Path.Combine(app.Environment.ContentRootPath, "wwwroot");

app.MapGet("/api/books", () =>
{
    var all = TextbookCatalog.All(webRoot);
    var editions = TextbookCatalog.Editions(webRoot)
        .Select(e => new
        {
            id = e.Id,
            name = e.Name,
            @short = e.Short,
            subject = e.Subject,
            subjectName = e.SubjectName,
            maxGrade = e.MaxGrade,
            books = all.Where(b => b.Edition == e.Id).ToList()
        })
        .Where(e => e.books.Count > 0)   // 一本页图都没有的版本不列出来，免得点开是空的
        .ToList();

    // 科目层：页面先选科目，再选版本。editions 仍然扁平返回，老客户端不受影响（全列出来）。
    var subjects = TextbookCatalog.Subjects(webRoot)
        .Select(s =>
        {
            var mine = all.Where(b => b.Subject == s.Id).ToList();
            return new
            {
                id = s.Id,
                name = s.Name,
                icon = s.Icon,
                total = mine.Count,
                current = mine.Count(b => !b.Legacy),
                editions = editions.Where(e => e.subject == s.Id).Select(e => e.id).ToList()
            };
        })
        .Where(s => s.total > 0)
        .ToList();

    return Results.Ok(new
    {
        ok = true,
        total = all.Count,
        current = all.Count(b => !b.Legacy),
        subjects,
        editions
    });
});

app.MapGet("/api/books/{id}", (string id) =>
{
    var book = TextbookCatalog.Find(webRoot, id);
    return book is null
        ? Results.NotFound(new { ok = false, error = "没有这本课本：" + id })
        : Results.Ok(new { ok = true, book });
});

// eBook 目录页（家长用电脑浏览器也能直接翻）
app.MapGet("/books", () => Results.Redirect("/books.html"));

// ── 故事大全（mxnzp）代理：密钥在服务端，统一缓存 + 限流，归一化后下发 ──
const string StoryUnavailable = "故事服务暂不可用：请确认家长设置中已开启在线内容，且服务器能访问外网。";

app.MapGet("/api/story/types", async (MxnzpStoryService svc) =>
{
    var data = await svc.GetTypesAsync();
    if (data is null) return Results.Problem(StoryUnavailable, statusCode: 503);
    return Results.Ok(new
    {
        Categories = data.Select(x => new { Id = x.type_id, Name = x.name }).ToList()
    });
});

app.MapGet("/api/story/list", async (MxnzpStoryService svc, int typeId, int page = 1) =>
{
    if (page < 1) page = 1;
    var data = await svc.GetListAsync(typeId, page);
    if (data is null) return Results.Problem(StoryUnavailable, statusCode: 503);
    return Results.Ok(new
    {
        Items = data.Select(x => new
        {
            Id = x.storyId,
            x.title,
            x.type,
            x.length,
            x.readTime,
            x.shortDesc
        }).ToList(),
        Page = page,
        HasMore = data.Count >= 10
    });
});

app.MapGet("/api/story/detail", async (MxnzpStoryService svc, long storyId) =>
{
    var d = await svc.GetDetailAsync(storyId);
    if (d is null) return Results.Problem(StoryUnavailable, statusCode: 503);
    return Results.Ok(new
    {
        Id = d.storyId,
        d.title,
        d.type,
        d.length,
        d.readTime,
        d.content
    });
});

app.MapGet("/api/story/search", async (MxnzpStoryService svc, string keyword, int page = 1) =>
{
    if (page < 1) page = 1;
    var data = await svc.SearchAsync(keyword, page);
    if (data is null) return Results.Problem(StoryUnavailable, statusCode: 503);
    return Results.Ok(new
    {
        Items = data.Select(x => new
        {
            Id = x.storyId,
            x.title,
            x.type,
            x.length,
            x.readTime,
            x.shortDesc
        }).ToList(),
        Page = page,
        HasMore = data.Count >= 10
    });
});

// ── 用户反馈 / 满意度 / 问卷 ─────────────────────────────────────────────
// 三端（Windows / Android / Linux / 鸿蒙）与官网共用这一组接口：
//   POST /api/feedback/submit   提交（幂等：同 id 重发不会多算一份）
//   GET  /api/feedback/stats    汇总（官网「数据看板」与提交页的成功提示都读它）
//   GET  /api/feedback/quotes   官网展示的匿名留言（只有勾选了「同意展示」的）
//   GET  /api/feedback/list     管理端明细（需要 AdminKey 或 owner 令牌）
//   GET  /api/feedback/export.csv  导出（Excel 可直接打开）
//   DELETE /api/feedback/{id}   按用户要求删除
//
// 隐私边界写死在接口里：不存 IP、不存设备号、不存账号；联系方式只有管理端能看到。

app.MapPost("/api/feedback/submit", (FeedbackItem body, HttpContext ctx) =>
{
    // nginx 反代后 RemoteIpAddress 全是 127.0.0.1，必须优先看 X-Forwarded-For，
    // 否则限流会变成「全站共享 60 条/天」，正常用户第二天就提交不了了。
    var forwarded = ctx.Request.Headers["X-Forwarded-For"].ToString();
    var ip = !string.IsNullOrWhiteSpace(forwarded)
        ? forwarded.Split(',')[0].Trim()
        : ctx.Connection.RemoteIpAddress?.ToString() ?? "unknown";

    var isLocal = ip is "127.0.0.1" or "::1" or "unknown";
    if (!feedbackLimiter.Allow(ip, isLocal ? 60 : 12, isLocal ? 600 : 60))
        return Results.Json(new { ok = false, error = "提交有点频繁，休息一会儿再试" }, statusCode: 429);

    if (!feedback.TryAdd(body, out var error, out var duplicate))
        return Results.Json(new { ok = false, error }, statusCode: 400);

    return Results.Ok(new { ok = true, duplicate, id = body.Id });
});

app.MapGet("/api/feedback/stats", (int? days, HttpContext ctx) =>
{
    var window = Math.Clamp(days ?? 90, 0, 3650);
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.Ok(feedback.Stats(window));
});

app.MapGet("/api/feedback/quotes", (int? limit, HttpContext ctx) =>
{
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.Ok(new { ok = true, items = feedback.PublicQuotes(limit ?? 6) });
});

app.MapGet("/api/feedback/list", (string? kind, int? days, int? limit, int? offset, string? key, HttpContext ctx) =>
{
    if (!IsFeedbackAdmin(ctx, key))
        return Results.Json(new { ok = false, error = "需要管理密钥" }, statusCode: 401);

    var window = Math.Clamp(days ?? 0, 0, 3650);
    ctx.Response.Headers.CacheControl = "no-store";
    return Results.Ok(new
    {
        ok = true,
        total = feedback.CountOf(kind, window),
        items = feedback.Query(kind, window, limit ?? 100, offset ?? 0)
    });
});

app.MapGet("/api/feedback/export.csv", (string? kind, int? days, string? key, HttpContext ctx) =>
{
    if (!IsFeedbackAdmin(ctx, key))
        return Results.Json(new { ok = false, error = "需要管理密钥" }, statusCode: 401);

    var csv = feedback.ToCsv(kind, Math.Clamp(days ?? 0, 0, 3650));
    // BOM 不能省：没有它 Excel 会把 UTF-8 中文按 GBK 解，整列问号
    var bytes = System.Text.Encoding.UTF8.GetPreamble()
        .Concat(System.Text.Encoding.UTF8.GetBytes(csv)).ToArray();
    return Results.File(bytes, "text/csv; charset=utf-8",
        $"kidssafe-feedback-{DateTime.Now:yyyyMMdd-HHmm}.csv");
});

app.MapDelete("/api/feedback/{id}", (string id, string? key, HttpContext ctx) =>
{
    if (!IsFeedbackAdmin(ctx, key))
        return Results.Json(new { ok = false, error = "需要管理密钥" }, statusCode: 401);

    if (!feedback.TryDelete(id, out var error))
        return Results.Json(new { ok = false, error }, statusCode: 404);
    return Results.Ok(new { ok = true, id });
});

// 监听所有网卡，方便局域网内其他设备访问。
// 默认 5180；同一个项目要开第二个实例做验证时，用环境变量 KS_URLS=http://127.0.0.1:5199 换端口，
// 免得和自己的调试进程抢端口（app.Urls 一旦 Add 就会盖掉 ASPNETCORE_URLS / --urls）。
var urls = Environment.GetEnvironmentVariable("KS_URLS");
app.Urls.Add(string.IsNullOrWhiteSpace(urls) ? "http://0.0.0.0:5180" : urls);

// 启动提示：很多人第一次运行时不知道密码是什么，直接在控制台说清楚
var lan = app.Urls.FirstOrDefault() ?? "http://127.0.0.1:5180";
Console.WriteLine("──────────────────────────────────────────────");
Console.WriteLine($" 拾光儿童守护 · 家长服务端 {Releases.ServerVersion}");
Console.WriteLine($"  账号存储：{(string.IsNullOrWhiteSpace(accountsConn) ? "JSON (data/accounts.json)" : "MySQL 8.0")}");
Console.WriteLine($"  后台地址：{lan}/  （登录页 {lan}/login.html）");
Console.WriteLine(auth.Store.Count == 0
    ? $"  还没有家长账号：打开网页注册；也可以先用老密码 {authOptions.AdminPin} 登录"
    : $"  已注册 {auth.Store.Count} 个家长账号：请用账号密码登录；(老密码登录已{(auth.PinLoginEnabled ? "开启" : "关闭")})");
Console.WriteLine($"  已收到用户反馈 {feedback.Count} 条" + (string.IsNullOrWhiteSpace(feedbackAdminKey)
    ? "（未配置 Feedback:AdminKey，管理端只能用 owner 账号令牌访问）"
    : "（管理端：/api/feedback/list?key=<AdminKey>）"));
Console.WriteLine($"  客户端日志 {logs.Count} 行（{logs.Mode}）　管理页：/logs.html　分析页：/logs-analytics.html");
Console.WriteLine("──────────────────────────────────────────────");

app.Run();

public record LoginRequest(string? Pin, string? Username = null, string? Password = null, string? Code = null, string? Device = null);

public record RegisterRequest(string? Username, string? Password, string? DisplayName);

public record PasswordRequest(string? OldPassword, string? NewPassword);

public record ProfileRequest(string? DisplayName);

// 账号管理后台（/admin.html）的请求体
public record AdminCreateAccountRequest(string? Username, string? Password, string? DisplayName = null, string? Role = null);

public record AdminPasswordRequest(string? Password);

public record AdminRoleRequest(string? Role);
