using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;
using MySqlConnector;

namespace KidsSafeServer;

/// <summary>
/// 客户端日志上报：一行日志 = 一条记录。
///
/// 为什么要拆行入库，而不是整包存成文件：
///  · 排障时最常问的是「最近 7 天有多少 E」「哪个分类错得最多」「哪台设备出问题」——
///    这些都要 SQL 聚合，整包文件只能靠人肉翻；
///  · 拆行后可以按级别/分类/设备建索引，几万行也是毫秒级；
///  · 代价是行数多，但家长端日志一天也就几百行，家用规模完全撑得住。
///
/// 幂等：以客户端生成的 batchId 为主键，重复上报直接返回 duplicate，不重复计数。
/// 客户端按字节 offset 推进，正常情况下不该重复；重复说明上次响应丢了（比如超时但服务端已写入），
/// 这时候「静默成功」比「报错让客户端重试」正确 —— 数据已经在库里了。
/// </summary>
public sealed class LogLineIn
{
    /// <summary>客户端本地时间（ISO 8601，带偏移，如 2026-12-01T08:30:12.123+08:00）。</summary>
    public string? t { get; set; }
    /// <summary>0=Trace 1=Info 2=Warn 3=Error。</summary>
    public int level { get; set; }
    public string? category { get; set; }
    public string? message { get; set; }
    /// <summary>异常堆栈（多行），只有 E 级通常才有。</summary>
    public string? stack { get; set; }
}

public sealed class LogUploadRequest
{
    /// <summary>客户端首次启动生成的随机标识（不是设备硬件号，卸载重装会变）。</summary>
    public string? deviceId { get; set; }
    public string? platform { get; set; }
    public string? appVersion { get; set; }
    public string? os { get; set; }
    public string? model { get; set; }
    public string? batchId { get; set; }
    public string? sessionStart { get; set; }
    public List<LogLineIn>? lines { get; set; }
}

/// <summary>
/// 崩溃的判定规则，全库只此一处。
///
/// 原来散在统计里写成 `Category.Contains("崩溃")`：一是「崩溃恢复」「防崩溃」这类分类会被误算，
/// 二是改客户端分类文案时没有任何地方会提醒你要同步改服务端 —— 崩溃数就这么静默归零了。
/// 现在客户端 `AppLog.CrashCategory` 与本类的常量必须同时改，改错那一侧会立刻在
/// 「崩溃数」上显示成 0，而不是悄悄漂移。
///
/// 仍然依赖一个字符串，是因为日志是纯文本行、上传协议里没有字段位；
/// 真要彻底结构化，得给上传报文加 `crash` 布尔位并给表加列，那是下一版的事。
/// </summary>
public static class LogRules
{
    /// <summary>崩溃分类名。与客户端 <c>AppLog.CrashCategory</c> 必须一致。</summary>
    public const string CrashCategory = "崩溃";

    /// <summary>这条日志算不算崩溃：E 级 + 分类**精确等于**「崩溃」。</summary>
    public static bool IsCrash(ClientLogRecord r) =>
        r.Level == 3 && string.Equals(r.Category, CrashCategory, StringComparison.Ordinal);
}

/// <summary>一条入库日志。字段冗余了设备信息，列表页就不用再 join 批次表。</summary>
public sealed class ClientLogRecord
{
    public long Id { get; set; }
    public string BatchId { get; set; } = "";
    public string DeviceId { get; set; } = "";
    public string? AccountId { get; set; }
    public string? Platform { get; set; }
    public string? AppVersion { get; set; }
    public string? Os { get; set; }
    public string? Model { get; set; }
    public int Level { get; set; }
    public string? Category { get; set; }
    public string? Message { get; set; }
    public string? Stack { get; set; }
    /// <summary>客户端发生时间（UTC）。解析失败时退回接收时间。</summary>
    public DateTime OccurredAt { get; set; }
    public DateTime ReceivedAt { get; set; }
}

/// <summary>一批上报的元信息，设备列表与「最近上报」用它。</summary>
public sealed class LogBatchInfo
{
    public string Id { get; set; } = "";
    public string DeviceId { get; set; } = "";
    public string? Platform { get; set; }
    public string? AppVersion { get; set; }
    public string? Os { get; set; }
    public string? Model { get; set; }
    public int LineCount { get; set; }
    public int ErrorCount { get; set; }
    public int Bytes { get; set; }
    public DateTime ReceivedAt { get; set; }
}

/// <summary>列表查询条件。</summary>
public sealed class LogQuery
{
    /// <summary>最近多少天（滚动窗口，按 UTC 算）。</summary>
    public int Days { get; set; } = 7;
    /// <summary>-1 全部；0..3 对应 T/I/W/E。</summary>
    public int Level { get; set; } = -1;
    public string? Category { get; set; }
    public string? Device { get; set; }
    public string? Q { get; set; }
    public int Limit { get; set; } = 100;
    public int Offset { get; set; }
}

/// <summary>
/// 日志仓库：MySQL 优先，没配连接串时退回按月 JSONL（本地开发不用装库）。
///
/// 查询与统计刻意共用一套内存聚合逻辑（<see cref="BuildStats"/>）：
/// 如果 SQL 分支一套口径、文件分支另一套，两边的「故障率」迟早对不上。
/// MySQL 只负责过滤与取数，聚合永远在 C# 里做。
/// </summary>
public sealed class LogStore
{
    /// <summary>单批上限。正常情况下客户端 30 分钟一次，几百行就够。</summary>
    public const int MaxLinesPerBatch = 500;

    /// <summary>单行消息/堆栈上限，防止有人塞整本书把库撑爆。</summary>
    private const int MaxMessageChars = 4000;
    private const int MaxStackChars = 8000;

    /// <summary>统计取数上限。14 天几万行也够，再多的老数据对趋势没意义。</summary>
    private const int StatsRowCap = 40000;

    private readonly string? _connStr;
    private readonly string _dir;
    private readonly bool _mysql;

    /// <summary>文件分支的内存索引（也用于 MySQL 不可用时的临时兜底）。</summary>
    private readonly List<ClientLogRecord> _mem = new();
    private readonly List<LogBatchInfo> _batches = new();
    private readonly object _gate = new();

    private long _memId;

    public LogStore(string? connectionString, string dataDir)
    {
        _connStr = string.IsNullOrWhiteSpace(connectionString) ? null : connectionString;
        _dir = Path.Combine(dataDir, "logs");
        Directory.CreateDirectory(_dir);
        _mysql = _connStr is not null;

        if (_mysql) EnsureSchema();
        else LoadFileStore();
    }

    public string Mode => _mysql ? "mysql" : "file";

    public int Count
    {
        get
        {
            if (!_mysql) { lock (_gate) return _mem.Count; }
            try
            {
                using var conn = Open();
                using var cmd = new MySqlCommand("SELECT COUNT(*) FROM `client_logs`", conn);
                return Convert.ToInt32(cmd.ExecuteScalar());
            }
            catch { return 0; }
        }
    }

    private MySqlConnection Open()
    {
        var conn = new MySqlConnection(_connStr);
        conn.Open();
        return conn;
    }

    // ───────────────────────── 建表 ─────────────────────────

    private void EnsureSchema()
    {
        using var conn = Open();
        using var cmd = new MySqlCommand("""
            CREATE TABLE IF NOT EXISTS `log_batches` (
              `id`           VARCHAR(48) NOT NULL PRIMARY KEY,
              `device_id`    VARCHAR(48) NOT NULL,
              `account_id`   VARCHAR(48) NULL,
              `platform`     VARCHAR(16) NULL,
              `app_version`  VARCHAR(32) NULL,
              `os`           VARCHAR(48) NULL,
              `model`        VARCHAR(80) NULL,
              `line_count`   INT NOT NULL DEFAULT 0,
              `error_count`  INT NOT NULL DEFAULT 0,
              `bytes`        INT NOT NULL DEFAULT 0,
              `session_start` VARCHAR(40) NULL,
              `received_at`  DATETIME NOT NULL,
              KEY `idx_batch_recv` (`received_at`),
              KEY `idx_batch_dev`  (`device_id`, `received_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

            CREATE TABLE IF NOT EXISTS `client_logs` (
              `id`          BIGINT AUTO_INCREMENT PRIMARY KEY,
              `batch_id`    VARCHAR(48) NOT NULL,
              `device_id`   VARCHAR(48) NOT NULL,
              `account_id`  VARCHAR(48) NULL,
              `platform`    VARCHAR(16) NULL,
              `app_version` VARCHAR(32) NULL,
              `os`          VARCHAR(48) NULL,
              `model`       VARCHAR(80) NULL,
              `level`       TINYINT NOT NULL DEFAULT 1,
              `category`    VARCHAR(48) NULL,
              `message`     TEXT NULL,
              `stack`       TEXT NULL,
              `occurred_at` DATETIME NOT NULL,
              `received_at` DATETIME NOT NULL,
              KEY `idx_occ`       (`occurred_at`),
              KEY `idx_dev_occ`   (`device_id`, `occurred_at`),
              KEY `idx_level_occ` (`level`, `occurred_at`),
              KEY `idx_cat_occ`   (`category`, `occurred_at`),
              KEY `idx_batch`     (`batch_id`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
            """, conn);
        cmd.ExecuteNonQuery();
    }

    // ───────────────────────── 写入 ─────────────────────────

    /// <summary>写入一批。返回（是否成功, 是否重复批次, 错误说明）。</summary>
    public (bool ok, bool duplicate, string? error) AddBatch(LogUploadRequest req, string? accountId, int rawBytes)
    {
        var deviceId = CleanDevice(req.deviceId);
        if (deviceId is null) return (false, false, "deviceId 不合法（8–48 位字母数字、短横线或下划线）");

        var lines = req.lines;
        if (lines is null || lines.Count == 0) return (false, false, "没有日志行");

        if (lines.Count > MaxLinesPerBatch)
            return (false, false, $"单批最多 {MaxLinesPerBatch} 行，收到 {lines.Count} 行");

        var batchId = CleanBatchId(req.batchId) ?? ("b_" + Guid.NewGuid().ToString("n")[..16]);
        var now = DateTime.UtcNow;

        var records = new List<ClientLogRecord>(lines.Count);
        foreach (var line in lines)
        {
            var msg = Trim(line.message, MaxMessageChars);
            if (string.IsNullOrWhiteSpace(msg)) continue;   // 空行没有诊断价值

            records.Add(new ClientLogRecord
            {
                BatchId = batchId,
                DeviceId = deviceId,
                AccountId = accountId,
                Platform = Clip(req.platform, 16),
                AppVersion = Clip(req.appVersion, 32),
                Os = Clip(req.os, 48),
                Model = Clip(req.model, 80),
                Level = Math.Clamp(line.level, 0, 3),
                Category = Clip(line.category, 48),
                Message = msg,
                Stack = Trim(line.stack, MaxStackChars),
                OccurredAt = ParseTime(line.t) ?? now,
                ReceivedAt = now,
            });
        }

        if (records.Count == 0) return (false, false, "没有有效日志行");

        var batch = new LogBatchInfo
        {
            Id = batchId,
            DeviceId = deviceId,
            Platform = Clip(req.platform, 16),
            AppVersion = Clip(req.appVersion, 32),
            Os = Clip(req.os, 48),
            Model = Clip(req.model, 80),
            LineCount = records.Count,
            ErrorCount = records.Count(r => r.Level == 3),
            Bytes = rawBytes,
            ReceivedAt = now,
        };

        return _mysql ? AddBatchMySql(batch, records) : AddBatchFile(batch, records);
    }

    private (bool, bool, string?) AddBatchMySql(LogBatchInfo batch, List<ClientLogRecord> records)
    {
        try
        {
            using var conn = Open();
            using var tx = conn.BeginTransaction();

            using (var dup = new MySqlCommand("SELECT 1 FROM `log_batches` WHERE `id`=@id LIMIT 1", conn, tx))
            {
                dup.Parameters.AddWithValue("@id", batch.Id);
                if (dup.ExecuteScalar() is not null) return (true, true, null);
            }

            using (var b = new MySqlCommand("""
                INSERT INTO `log_batches`
                  (`id`,`device_id`,`account_id`,`platform`,`app_version`,`os`,`model`,
                   `line_count`,`error_count`,`bytes`,`session_start`,`received_at`)
                VALUES (@id,@dev,@acc,@pf,@ver,@os,@model,@lines,@errs,@bytes,@sess,@recv)
                """, conn, tx))
            {
                b.Parameters.AddWithValue("@id", batch.Id);
                b.Parameters.AddWithValue("@dev", batch.DeviceId);
                b.Parameters.AddWithValue("@acc", (object?)records[0].AccountId ?? DBNull.Value);
                b.Parameters.AddWithValue("@pf", (object?)batch.Platform ?? DBNull.Value);
                b.Parameters.AddWithValue("@ver", (object?)batch.AppVersion ?? DBNull.Value);
                b.Parameters.AddWithValue("@os", (object?)batch.Os ?? DBNull.Value);
                b.Parameters.AddWithValue("@model", (object?)batch.Model ?? DBNull.Value);
                b.Parameters.AddWithValue("@lines", batch.LineCount);
                b.Parameters.AddWithValue("@errs", batch.ErrorCount);
                b.Parameters.AddWithValue("@bytes", batch.Bytes);
                b.Parameters.AddWithValue("@sess", DBNull.Value);
                b.Parameters.AddWithValue("@recv", batch.ReceivedAt);
                b.ExecuteNonQuery();
            }

            // 多值 INSERT：500 行 × 13 参数 = 6500 个参数，分 100 行一批更稳
            foreach (var chunk in Chunk(records, 100))
            {
                var sb = new StringBuilder(4096);
                sb.Append("INSERT INTO `client_logs` (`batch_id`,`device_id`,`account_id`,`platform`,`app_version`,`os`,`model`,`level`,`category`,`message`,`stack`,`occurred_at`,`received_at`) VALUES ");
                using var cmd = new MySqlCommand { Connection = conn, Transaction = tx };
                for (var i = 0; i < chunk.Count; i++)
                {
                    if (i > 0) sb.Append(',');
                    sb.Append("(@b").Append(i).Append(",@d").Append(i).Append(",@a").Append(i)
                      .Append(",@p").Append(i).Append(",@v").Append(i).Append(",@o").Append(i)
                      .Append(",@m").Append(i).Append(",@l").Append(i).Append(",@c").Append(i)
                      .Append(",@t").Append(i).Append(",@s").Append(i).Append(",@oc").Append(i)
                      .Append(",@rc").Append(i).Append(')');

                    var r = chunk[i];
                    cmd.Parameters.AddWithValue($"@b{i}", r.BatchId);
                    cmd.Parameters.AddWithValue($"@d{i}", r.DeviceId);
                    cmd.Parameters.AddWithValue($"@a{i}", (object?)r.AccountId ?? DBNull.Value);
                    cmd.Parameters.AddWithValue($"@p{i}", (object?)r.Platform ?? DBNull.Value);
                    cmd.Parameters.AddWithValue($"@v{i}", (object?)r.AppVersion ?? DBNull.Value);
                    cmd.Parameters.AddWithValue($"@o{i}", (object?)r.Os ?? DBNull.Value);
                    cmd.Parameters.AddWithValue($"@m{i}", (object?)r.Model ?? DBNull.Value);
                    cmd.Parameters.AddWithValue($"@l{i}", r.Level);
                    cmd.Parameters.AddWithValue($"@c{i}", (object?)r.Category ?? DBNull.Value);
                    cmd.Parameters.AddWithValue($"@t{i}", (object?)r.Message ?? DBNull.Value);
                    cmd.Parameters.AddWithValue($"@s{i}", (object?)r.Stack ?? DBNull.Value);
                    cmd.Parameters.AddWithValue($"@oc{i}", r.OccurredAt);
                    cmd.Parameters.AddWithValue($"@rc{i}", r.ReceivedAt);
                }
                cmd.CommandText = sb.ToString();
                cmd.ExecuteNonQuery();
            }

            tx.Commit();
            return (true, false, null);
        }
        catch (Exception ex)
        {
            return (false, false, "写入日志失败：" + ex.Message);
        }
    }

    private (bool, bool, string?) AddBatchFile(LogBatchInfo batch, List<ClientLogRecord> records)
    {
        lock (_gate)
        {
            if (_batches.Any(b => b.Id == batch.Id)) return (true, true, null);

            try
            {
                var path = Path.Combine(_dir, batch.ReceivedAt.ToString("yyyy-MM") + ".jsonl");
                var sb = new StringBuilder();
                foreach (var r in records)
                {
                    r.Id = ++_memId;
                    _mem.Add(r);
                    sb.Append(JsonSerializer.Serialize(r, JsonOpts)).Append('\n');
                }
                File.AppendAllText(path, sb.ToString(), new UTF8Encoding(false));
                _batches.Add(batch);
                TrimMemory();
                return (true, false, null);
            }
            catch (Exception ex)
            {
                return (false, false, "写入日志文件失败：" + ex.Message);
            }
        }
    }

    // ───────────────────────── 窗口 ─────────────────────────

    /// <summary>
    /// 时间窗口起点，**统一按 UTC 自然日对齐**。
    ///
    /// 之前取数用滚动窗口（now 往前推 N×24 小时）、柱子用自然日窗口（N-1 天前的 00:00），
    /// 两条线差半天：比如 now 是 12-01 02:37、days=7，取数从 11-24 02:37 开始，
    /// 柱子从 11-25 00:00 开始 —— 中间 21 小时的日志进了 totals 和列表总数，
    /// 却没有对应的柱子，页面上「共 N 条」和柱子的和对不上。
    ///
    /// 现在三处（列表 / 统计 / 趋势）都从这里取起点，days 的含义统一成
    /// 「含今天在内一共几天」：days=7 → 6 天前的 00:00 起。
    /// </summary>
    private static DateTime WindowStart(int days)
    {
        days = Math.Clamp(days, 1, 3650);
        return DateTime.UtcNow.Date.AddDays(-(days - 1));
    }

    // ───────────────────────── 查询 ─────────────────────────

    public (List<ClientLogRecord> items, int total) Query(LogQuery q)
    {
        q.Days = Math.Clamp(q.Days, 0, 3650);
        q.Limit = Math.Clamp(q.Limit, 1, 500);
        q.Offset = Math.Max(0, q.Offset);
        var from = WindowStart(q.Days);

        return _mysql ? QueryMySql(q, from) : QueryMemory(q, from);
    }

    private (List<ClientLogRecord>, int) QueryMySql(LogQuery q, DateTime from)
    {
        try
        {
            using var conn = Open();
            var where = new StringBuilder("WHERE `occurred_at` >= @from");
            using var cmd = new MySqlCommand { Connection = conn };
            cmd.Parameters.AddWithValue("@from", from);

            if (q.Level >= 0) { where.Append(" AND `level` = @lv"); cmd.Parameters.AddWithValue("@lv", q.Level); }
            if (!string.IsNullOrWhiteSpace(q.Category)) { where.Append(" AND `category` = @cat"); cmd.Parameters.AddWithValue("@cat", q.Category.Trim()); }
            if (!string.IsNullOrWhiteSpace(q.Device)) { where.Append(" AND `device_id` = @dev"); cmd.Parameters.AddWithValue("@dev", q.Device.Trim()); }
            if (!string.IsNullOrWhiteSpace(q.Q))
            {
                // 关键字走 LIKE：家用规模几千行，没必要上全文索引
                where.Append(" AND (`message` LIKE @kw OR `category` LIKE @kw OR `stack` LIKE @kw)");
                cmd.Parameters.AddWithValue("@kw", "%" + q.Q.Trim() + "%");
            }

            cmd.CommandText = "SELECT COUNT(*) FROM `client_logs` " + where;
            var total = Convert.ToInt32(cmd.ExecuteScalar());

            cmd.CommandText =
                "SELECT `id`,`batch_id`,`device_id`,`account_id`,`platform`,`app_version`,`os`,`model`," +
                "`level`,`category`,`message`,`stack`,`occurred_at`,`received_at` " +
                "FROM `client_logs` " + where +
                " ORDER BY `occurred_at` DESC, `id` DESC LIMIT @take OFFSET @skip";
            cmd.Parameters.AddWithValue("@take", q.Limit);
            cmd.Parameters.AddWithValue("@skip", q.Offset);

            var list = new List<ClientLogRecord>(q.Limit);
            using var rd = cmd.ExecuteReader();
            while (rd.Read()) list.Add(ReadRecord(rd));
            return (list, total);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("[logs] 查询失败：" + ex.Message);
            return (new List<ClientLogRecord>(), 0);
        }
    }

    private (List<ClientLogRecord>, int) QueryMemory(LogQuery q, DateTime from)
    {
        lock (_gate)
        {
            IEnumerable<ClientLogRecord> rows = _mem.Where(r => r.OccurredAt >= from);
            if (q.Level >= 0) rows = rows.Where(r => r.Level == q.Level);
            if (!string.IsNullOrWhiteSpace(q.Category)) rows = rows.Where(r => r.Category == q.Category.Trim());
            if (!string.IsNullOrWhiteSpace(q.Device)) rows = rows.Where(r => r.DeviceId == q.Device.Trim());
            if (!string.IsNullOrWhiteSpace(q.Q))
            {
                var kw = q.Q.Trim();
                rows = rows.Where(r =>
                    (r.Message?.Contains(kw, StringComparison.OrdinalIgnoreCase) ?? false) ||
                    (r.Category?.Contains(kw, StringComparison.OrdinalIgnoreCase) ?? false) ||
                    (r.Stack?.Contains(kw, StringComparison.OrdinalIgnoreCase) ?? false));
            }

            var ordered = rows.OrderByDescending(r => r.OccurredAt).ThenByDescending(r => r.Id).ToList();
            return (ordered.Skip(q.Offset).Take(q.Limit).ToList(), ordered.Count);
        }
    }

    private static ClientLogRecord ReadRecord(MySqlDataReader rd) => new()
    {
        Id = rd.GetInt64(0),
        BatchId = rd.GetString(1),
        DeviceId = rd.GetString(2),
        AccountId = rd.IsDBNull(3) ? null : rd.GetString(3),
        Platform = rd.IsDBNull(4) ? null : rd.GetString(4),
        AppVersion = rd.IsDBNull(5) ? null : rd.GetString(5),
        Os = rd.IsDBNull(6) ? null : rd.GetString(6),
        Model = rd.IsDBNull(7) ? null : rd.GetString(7),
        Level = rd.GetInt32(8),
        Category = rd.IsDBNull(9) ? null : rd.GetString(9),
        Message = rd.IsDBNull(10) ? null : rd.GetString(10),
        Stack = rd.IsDBNull(11) ? null : rd.GetString(11),
        OccurredAt = DateTime.SpecifyKind(rd.GetDateTime(12), DateTimeKind.Utc),
        ReceivedAt = DateTime.SpecifyKind(rd.GetDateTime(13), DateTimeKind.Utc),
    };

    /// <summary>统计取数：最近 N 天（自然日窗口，与查询、趋势同一口径），最多 StatsRowCap 行。</summary>
    private List<ClientLogRecord> Snapshot(int days)
    {
        var from = WindowStart(days);
        if (!_mysql)
        {
            lock (_gate)
                return _mem.Where(r => r.OccurredAt >= from)
                           .OrderByDescending(r => r.OccurredAt)
                           .Take(StatsRowCap)
                           .ToList();
        }

        try
        {
            using var conn = Open();
            using var cmd = new MySqlCommand("""
                SELECT `id`,`batch_id`,`device_id`,`account_id`,`platform`,`app_version`,`os`,`model`,
                       `level`,`category`,`message`,`stack`,`occurred_at`,`received_at`
                FROM `client_logs` WHERE `occurred_at` >= @from
                ORDER BY `occurred_at` DESC LIMIT @cap
                """, conn);
            cmd.Parameters.AddWithValue("@from", from);
            cmd.Parameters.AddWithValue("@cap", StatsRowCap);

            var list = new List<ClientLogRecord>();
            using var rd = cmd.ExecuteReader();
            while (rd.Read()) list.Add(ReadRecord(rd));
            return list;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("[logs] 统计取数失败：" + ex.Message);
            return new List<ClientLogRecord>();
        }
    }

    // ───────────────────────── 分析 ─────────────────────────

    /// <summary>
    /// 日志分析 + 故障率分析（两者共用一份数据，页面也放在一页）。
    ///
    /// 口径（页面必须原样写出来，否则「故障率 30%」会被误读成「30% 的启动会崩」）：
    ///  · 故障率 = 出现过至少 1 条 E 级日志的**设备** ÷ 有日志上报的设备
    ///  · 错误率 = E 级行数 ÷ 总行数
    ///  · 崩溃数 = 分类为「崩溃」的 E 级行数
    /// </summary>
    public object Stats(int days)
    {
        days = Math.Clamp(days, 1, 90);
        var rows = Snapshot(days);
        return BuildStats(rows, days);
    }

    /// <summary>
    /// 趋势图数据：跟日志列表共用同一套筛选条件（设备 / 级别 / 关键字），按自然日聚合。
    ///
    /// 单独开一个接口而不是给 <see cref="Stats"/> 加参数，是因为 Stats 的故障率分母是
    /// 「有上报的设备数」——一旦按设备筛过，故障率只会是 0% 或 100%，那个数会被人当真读。
    /// 趋势图只关心「这段时间每天多少行」，语义干净很多。
    /// </summary>
    public object Trend(int days, int level, string? device, string? q)
    {
        days = Math.Clamp(days, 1, 90);

        var rows = Snapshot(days);

        if (level >= 0) rows = rows.Where(r => r.Level == level).ToList();

        if (!string.IsNullOrWhiteSpace(device))
        {
            var dev = device.Trim();
            rows = rows.Where(r => string.Equals(r.DeviceId, dev, StringComparison.OrdinalIgnoreCase)).ToList();
        }

        if (!string.IsNullOrWhiteSpace(q))
        {
            var kw = q.Trim();
            rows = rows.Where(r =>
                (r.Message?.Contains(kw, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (r.Category?.Contains(kw, StringComparison.OrdinalIgnoreCase) ?? false) ||
                (r.Stack?.Contains(kw, StringComparison.OrdinalIgnoreCase) ?? false)).ToList();
        }

        // 先按天分桶再填窗口：90 天 × 4 万行的逐日扫描没必要，分一次组就够
        var byDay = rows.GroupBy(r => r.OccurredAt.Date).ToDictionary(g => g.Key, g => new
        {
            lines = g.Count(),
            errors = g.Count(r => r.Level == 3),
            warns = g.Count(r => r.Level == 2),
            infos = g.Count(r => r.Level == 1),
            traces = g.Count(r => r.Level == 0),
            devices = g.Select(r => r.DeviceId).Distinct().Count(),
        });

        // 与取数窗口同一个起点（WindowStart），否则首日会多算半天
        var startDay = WindowStart(days);
        var daily = new List<object>(days);
        for (var d = startDay; d <= DateTime.UtcNow.Date; d = d.AddDays(1))
        {
            byDay.TryGetValue(d, out var hit);
            daily.Add(new
            {
                date = d.ToString("yyyy-MM-dd"),
                lines = hit?.lines ?? 0,
                errors = hit?.errors ?? 0,
                warns = hit?.warns ?? 0,
                infos = hit?.infos ?? 0,
                traces = hit?.traces ?? 0,
                devices = hit?.devices ?? 0,
            });
        }

        return new
        {
            ok = true,
            days,
            generatedAt = Iso(DateTime.UtcNow),
            filter = new
            {
                level,
                device = string.IsNullOrWhiteSpace(device) ? null : device.Trim(),
                q = string.IsNullOrWhiteSpace(q) ? null : q.Trim(),
            },
            // 取数有 4 万行上限，超了要让页面说一声「图被截断了」，不能假装是全量
            truncated = rows.Count >= StatsRowCap,
            totals = new
            {
                lines = rows.Count,
                errors = rows.Count(r => r.Level == 3),
                warns = rows.Count(r => r.Level == 2),
                infos = rows.Count(r => r.Level == 1),
                devices = rows.Select(r => r.DeviceId).Distinct().Count(),
            },
            daily,
        };
    }

    private static object BuildStats(List<ClientLogRecord> rows, int days)
    {
        var total = rows.Count;
        var errors = rows.Count(r => r.Level == 3);
        var warns = rows.Count(r => r.Level == 2);
        var infos = rows.Count(r => r.Level == 1);
        var traces = rows.Count(r => r.Level == 0);

        // ── 设备维度：故障率的分母与分子都从这里来 ──
        var byDevice = rows.GroupBy(r => r.DeviceId).Select(g =>
        {
            var errs = g.Count(r => r.Level == 3);
            var last = g.Max(r => r.OccurredAt);
            var meta = g.OrderByDescending(r => r.OccurredAt).First();
            return new
            {
                deviceId = g.Key,
                platform = meta.Platform,
                appVersion = meta.AppVersion,
                os = meta.Os,
                model = meta.Model,
                lines = g.Count(),
                errors = errs,
                warns = g.Count(r => r.Level == 2),
                lastAt = Iso(last),
                faulty = errs > 0,
            };
        }).OrderByDescending(d => d.errors).ThenByDescending(d => d.lastAt).ToList();

        var deviceCount = byDevice.Count;
        var faultyDevices = byDevice.Count(d => d.faulty);

        // 分母为 0 时给 null，不给 0：
        // 「一台设备都没上报」和「上报了但都没出错」是两件事，前者显示 0% 会被读成零故障。
        // 页面已经把 null 渲染成「—」，null 才是这里唯一诚实的结果。
        double? failureRate = deviceCount == 0 ? null : Math.Round(faultyDevices * 100.0 / deviceCount, 1);
        double? errorRate = total == 0 ? null : Math.Round(errors * 100.0 / total, 2);

        // ── 趋势：按自然日（UTC），起点与取数窗口对齐 ──
        var startDay = WindowStart(days);
        var daily = new List<object>(days);
        for (var d = startDay; d <= DateTime.UtcNow.Date; d = d.AddDays(1))
        {
            var dayRows = rows.Where(r => r.OccurredAt.Date == d).ToList();
            daily.Add(new
            {
                date = d.ToString("yyyy-MM-dd"),
                lines = dayRows.Count,
                errors = dayRows.Count(r => r.Level == 3),
                warns = dayRows.Count(r => r.Level == 2),
                devices = dayRows.Select(r => r.DeviceId).Distinct().Count(),
            });
        }

        // ── Top 错误：先归一化再聚合，否则「失败 3 次」「失败 5 次」会被拆成两条 ──
        var topErrors = rows.Where(r => r.Level == 3)
            .GroupBy(r => new
            {
                title = Normalize(r.Category, r.Message),
                level = r.Level,
            })
            .Select(g => new
            {
                title = g.Key.title,
                category = g.First().Category,
                count = g.Count(),
                devices = g.Select(r => r.DeviceId).Distinct().Count(),
                lastAt = Iso(g.Max(r => r.OccurredAt)),
                sample = Clip(g.OrderByDescending(r => r.OccurredAt).First().Message, 180),
            })
            .OrderByDescending(x => x.count)
            .Take(15)
            .ToList();

        // ── 分类分布 ──
        var categories = rows.GroupBy(r => string.IsNullOrWhiteSpace(r.Category) ? "(未分类)" : r.Category!)
            .Select(g => new
            {
                category = g.Key,
                lines = g.Count(),
                errors = g.Count(r => r.Level == 3),
                warns = g.Count(r => r.Level == 2),
                errorRate = g.Count() == 0 ? 0 : Math.Round(g.Count(r => r.Level == 3) * 100.0 / g.Count(), 1),
            })
            .OrderByDescending(x => x.errors)
            .ThenByDescending(x => x.lines)
            .Take(20)
            .ToList();

        // ── 平台分布 ──
        var platforms = rows.GroupBy(r => string.IsNullOrWhiteSpace(r.Platform) ? "(未知)" : r.Platform!)
            .Select(g => new
            {
                platform = g.Key,
                devices = g.Select(r => r.DeviceId).Distinct().Count(),
                lines = g.Count(),
                errors = g.Count(r => r.Level == 3),
                failureRate = g.Select(r => r.DeviceId).Distinct().Count() == 0
                    ? 0
                    : Math.Round(
                        g.Where(r => r.Level == 3).Select(r => r.DeviceId).Distinct().Count() * 100.0
                        / g.Select(r => r.DeviceId).Distinct().Count(), 1),
            })
            .OrderByDescending(x => x.lines)
            .ToList();

        // ── 版本分布（同一平台多版本并存时，能看出新版本有没有引入新错）──
        var versions = rows.GroupBy(r => (r.Platform ?? "?", r.AppVersion ?? "?"))
            .Select(g => new
            {
                platform = g.Key.Item1,
                version = g.Key.Item2,
                devices = g.Select(r => r.DeviceId).Distinct().Count(),
                lines = g.Count(),
                errors = g.Count(r => r.Level == 3),
            })
            .OrderByDescending(x => x.lines)
            .Take(12)
            .ToList();

        // 崩溃只认「E 级 + 分类精确等于崩溃」，规则在 LogRules.IsCrash 里
        var crashCount = rows.Count(LogRules.IsCrash);

        return new
        {
            ok = true,
            days,
            generatedAt = Iso(DateTime.UtcNow),
            totals = new
            {
                lines = total,
                errors,
                warns,
                infos,
                traces,
                devices = deviceCount,
                faultyDevices,
                failureRate,
                errorRate,
                crashCount,
            },
            daily,
            topErrors,
            categories,
            platforms,
            versions,
            devices = byDevice.Take(50),
        };
    }

    // ───────────────────────── 设备 / 删除 / 导出 ─────────────────────────

    /// <summary>有上报的设备清单（从日志行聚合，不依赖批次表是否被清过）。</summary>
    public List<object> Devices(int days)
    {
        days = Math.Clamp(days, 1, 365);
        var from = WindowStart(days);

        if (!_mysql)
        {
            lock (_gate)
            {
                return _mem.Where(r => r.OccurredAt >= from)
                    .GroupBy(r => r.DeviceId)
                    .Select(g => (object)new
                    {
                        deviceId = g.Key,
                        platform = g.OrderByDescending(r => r.OccurredAt).First().Platform,
                        appVersion = g.OrderByDescending(r => r.OccurredAt).First().AppVersion,
                        os = g.OrderByDescending(r => r.OccurredAt).First().Os,
                        model = g.OrderByDescending(r => r.OccurredAt).First().Model,
                        lines = g.Count(),
                        errors = g.Count(r => r.Level == 3),
                        firstAt = Iso(g.Min(r => r.OccurredAt)),
                        lastAt = Iso(g.Max(r => r.OccurredAt)),
                    })
                    .OrderByDescending(x => ((dynamic)x).lastAt)
                    .ToList();
            }
        }

        try
        {
            using var conn = Open();
            // 别名不能用 lines / rows 这类词：lines 是 MySQL 8.0 的保留字（LOAD DATA ... LINES），
            // 写成 AS lines 会直接 1064。别名一律加反引号并避开关键字。
            using var cmd = new MySqlCommand("""
                SELECT `device_id`,
                       MAX(`platform`)    AS `platform`,
                       MAX(`app_version`) AS `app_version`,
                       MAX(`os`)          AS `os`,
                       MAX(`model`)       AS `model`,
                       COUNT(*)           AS `line_count`,
                       SUM(`level` = 3)   AS `error_count`,
                       MIN(`occurred_at`) AS `first_at`,
                       MAX(`occurred_at`) AS `last_at`
                FROM `client_logs` WHERE `occurred_at` >= @from
                GROUP BY `device_id` ORDER BY `last_at` DESC LIMIT 200
                """, conn);
            cmd.Parameters.AddWithValue("@from", from);

            var list = new List<object>();
            using var rd = cmd.ExecuteReader();
            while (rd.Read())
            {
                list.Add(new
                {
                    deviceId = rd.GetString(0),
                    platform = rd.IsDBNull(1) ? null : rd.GetString(1),
                    appVersion = rd.IsDBNull(2) ? null : rd.GetString(2),
                    os = rd.IsDBNull(3) ? null : rd.GetString(3),
                    model = rd.IsDBNull(4) ? null : rd.GetString(4),
                    lines = Convert.ToInt32(rd.GetValue(5)),
                    errors = Convert.ToInt32(rd.GetValue(6)),
                    firstAt = Iso(DateTime.SpecifyKind(rd.GetDateTime(7), DateTimeKind.Utc)),
                    lastAt = Iso(DateTime.SpecifyKind(rd.GetDateTime(8), DateTimeKind.Utc)),
                });
            }
            return list;
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine("[logs] 设备列表失败：" + ex.Message);
            return new List<object>();
        }
    }

    /// <summary>
    /// 删除。必须带条件 —— 无条件的「清空」要在调用方显式传 all=true，
    /// 免得页面上一个误点就把全部日志抹了。
    /// </summary>
    public (int deleted, string? error) Delete(string? device, int? olderThanDays, bool all)
    {
        if (!all && string.IsNullOrWhiteSpace(device) && olderThanDays is null)
            return (0, "必须指定 device、olderThanDays 或 all=true");

        var cutoff = olderThanDays is > 0 ? DateTime.UtcNow.AddDays(-olderThanDays.Value) : (DateTime?)null;

        if (!_mysql)
        {
            lock (_gate)
            {
                var before = _mem.Count;
                _mem.RemoveAll(r =>
                    (all || string.IsNullOrWhiteSpace(device) || r.DeviceId == device!.Trim()) &&
                    (cutoff is null || r.OccurredAt < cutoff));
                var deleted = before - _mem.Count;

                // 文件是追加写的，就地删行要重写整个月文件；家用规模直接重写
                if (deleted > 0) RewriteFiles();
                return (deleted, null);
            }
        }

        try
        {
            using var conn = Open();
            using var cmd = new MySqlCommand { Connection = conn };
            var where = new StringBuilder("WHERE 1=1");
            if (!all && !string.IsNullOrWhiteSpace(device))
            {
                where.Append(" AND `device_id` = @dev");
                cmd.Parameters.AddWithValue("@dev", device.Trim());
            }
            if (cutoff is not null)
            {
                where.Append(" AND `occurred_at` < @cut");
                cmd.Parameters.AddWithValue("@cut", cutoff.Value);
            }

            cmd.CommandText = "DELETE FROM `client_logs` " + where;
            var deleted = cmd.ExecuteNonQuery();

            cmd.CommandText = "DELETE FROM `log_batches` " + where;
            cmd.ExecuteNonQuery();

            return (deleted, null);
        }
        catch (Exception ex)
        {
            return (0, ex.Message);
        }
    }

    /// <summary>导出 CSV。只导出指定时间窗内、最多 2 万行，避免一次拉爆浏览器。</summary>
    public string ToCsv(LogQuery q)
    {
        q.Limit = 20000;
        q.Offset = 0;
        var (items, _) = Query(q);

        var sb = new StringBuilder(64 * 1024);
        sb.Append('\uFEFF');   // BOM：Excel 打开中文不乱码
        sb.AppendLine("时间(UTC),级别,分类,平台,版本,设备,消息,堆栈");

        foreach (var r in items)
        {
            sb.Append(Csv(Iso(r.OccurredAt))).Append(',')
              .Append(Csv(LevelName(r.Level))).Append(',')
              .Append(Csv(r.Category ?? "")).Append(',')
              .Append(Csv(r.Platform ?? "")).Append(',')
              .Append(Csv(r.AppVersion ?? "")).Append(',')
              .Append(Csv(r.DeviceId)).Append(',')
              .Append(Csv(r.Message ?? "")).Append(',')
              .Append(Csv(r.Stack ?? ""))
              .AppendLine();
        }
        return sb.ToString();
    }

    private static string Csv(string s)
    {
        if (s.IndexOfAny(['"', ',', '\n', '\r']) < 0) return s;
        return '"' + s.Replace("\"", "\"\"") + '"';
    }

    public static string LevelName(int level) => level switch
    {
        3 => "E",
        2 => "W",
        0 => "T",
        _ => "I",
    };

    // ───────────────────────── 文件分支的维护 ─────────────────────────

    private static readonly JsonSerializerOptions JsonOpts = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = System.Text.Json.Serialization.JsonIgnoreCondition.WhenWritingNull
    };

    /// <summary>把 3 个月的 jsonl 读进内存（本地开发用，不追求规模）。</summary>
    private void LoadFileStore()
    {
        try
        {
            var since = DateTime.UtcNow.AddDays(-90);
            foreach (var file in Directory.EnumerateFiles(_dir, "*.jsonl").OrderBy(f => f, StringComparer.Ordinal))
            {
                foreach (var line in File.ReadLines(file))
                {
                    if (string.IsNullOrWhiteSpace(line)) continue;
                    try
                    {
                        var r = JsonSerializer.Deserialize<ClientLogRecord>(line, JsonOpts);
                        if (r is null) continue;
                        if (r.OccurredAt < since) continue;
                        r.Id = ++_memId;
                        _mem.Add(r);
                    }
                    catch { /* 单行坏掉不影响其它行 */ }
                }
            }
        }
        catch { /* 读不到就当空库 */ }
    }

    private void TrimMemory()
    {
        const int cap = 60000;
        if (_mem.Count <= cap) return;
        _mem.Sort((a, b) => a.OccurredAt.CompareTo(b.OccurredAt));
        _mem.RemoveRange(0, _mem.Count - cap);
    }

    private void RewriteFiles()
    {
        try
        {
            foreach (var file in Directory.EnumerateFiles(_dir, "*.jsonl")) File.Delete(file);
            foreach (var g in _mem.GroupBy(r => r.ReceivedAt.ToString("yyyy-MM")))
            {
                var sb = new StringBuilder();
                foreach (var r in g) sb.Append(JsonSerializer.Serialize(r, JsonOpts)).Append('\n');
                File.WriteAllText(Path.Combine(_dir, g.Key + ".jsonl"), sb.ToString(), new UTF8Encoding(false));
            }
        }
        catch { /* 重写失败不影响查询（内存里已经是对的） */ }
    }

    // ───────────────────────── 小工具 ─────────────────────────

    private static IEnumerable<List<T>> Chunk<T>(List<T> src, int size)
    {
        for (var i = 0; i < src.Count; i += size)
            yield return src.GetRange(i, Math.Min(size, src.Count - i));
    }

    private static string? Clip(string? s, int max)
    {
        if (string.IsNullOrEmpty(s)) return s;
        return s.Length <= max ? s : s[..max];
    }

    private static string? Trim(string? s, int max)
    {
        if (string.IsNullOrWhiteSpace(s)) return null;
        s = s.Trim();
        return s.Length <= max ? s : s[..max] + "…(已截断)";
    }

    /// <summary>设备标识：只允许字母数字、短横线、下划线，长度 8–48。</summary>
    private static string? CleanDevice(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw.Trim();
        if (s.Length is < 8 or > 48) return null;
        foreach (var c in s)
            if (!char.IsLetterOrDigit(c) && c != '-' && c != '_') return null;
        return s;
    }

    private static string? CleanBatchId(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        var s = raw.Trim();
        if (s.Length is < 6 or > 48) return null;
        foreach (var c in s)
            if (!char.IsLetterOrDigit(c) && c != '-' && c != '_') return null;
        return s;
    }

    /// <summary>解析客户端时间：优先 ISO 8601，失败退回「MM-dd HH:mm:ss.fff」（runtime.log 原生格式）。</summary>
    private static DateTime? ParseTime(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return null;
        raw = raw.Trim();

        if (DateTimeOffset.TryParse(raw, System.Globalization.CultureInfo.InvariantCulture,
                System.Globalization.DateTimeStyles.AssumeUniversal, out var dto))
            return dto.UtcDateTime;

        return null;
    }

    private static string Iso(DateTime utc) =>
        DateTime.SpecifyKind(utc, DateTimeKind.Utc).ToString("yyyy-MM-ddTHH:mm:ss.fffZ");

    private static readonly Regex RxGuid = new(@"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}", RegexOptions.Compiled);
    private static readonly Regex RxHex = new(@"\b[0-9a-fA-F]{16,}\b", RegexOptions.Compiled);
    private static readonly Regex RxNum = new(@"\d+(\.\d+)?", RegexOptions.Compiled);
    private static readonly Regex RxQuoted = new(@"'[^']{0,80}'|""[^""]{0,80}""", RegexOptions.Compiled);

    /// <summary>
    /// 把「同一类错误、不同参数」归成一条：
    /// 「保存失败：磁盘满（剩余 3 KB）」「保存失败：磁盘满（剩余 512 KB）」→ 同一条。
    /// 归一化只用于聚合展示，原始消息仍完整保留在库里。
    /// </summary>
    public static string Normalize(string? category, string? message)
    {
        var msg = string.IsNullOrWhiteSpace(message) ? "(空消息)" : message!;
        msg = RxGuid.Replace(msg, "<guid>");
        msg = RxHex.Replace(msg, "<hex>");
        msg = RxQuoted.Replace(msg, "'<str>'");
        msg = RxNum.Replace(msg, "<n>");
        if (msg.Length > 120) msg = msg[..120];

        var cat = string.IsNullOrWhiteSpace(category) ? "(未分类)" : category!;
        return $"[{cat}] {msg}";
    }
}
