using System.Security.Cryptography;
using System.Text.Json;
using MySqlConnector;

namespace KidsSafeServer.Auth;

/// <summary>
/// MySQL 8.0 账号存储。
///
/// 为什么不用 EF Core：账号表只有两张、字段也稳定，手写 SQL 的依赖更少、
/// 启动更快，部署时不用带 migrations（容器里跑 `dotnet KidsSafeServer.dll` 即可自建表）。
///
/// 表结构在 <see cref="EnsureSchema"/> 里用 CREATE TABLE IF NOT EXISTS 建，
/// 首次连上空库就能用；已有 accounts.json 的机器会自动导入一次（见 <see cref="TryImportLegacy"/>）。
/// </summary>
public sealed class MySqlAccountStore : IAccountStore
{
    private readonly string _connStr;

    public MySqlAccountStore(string connectionString, string? legacyJsonPath = null)
    {
        if (string.IsNullOrWhiteSpace(connectionString))
            throw new ArgumentException("MySQL 连接串为空", nameof(connectionString));

        _connStr = connectionString;

        // 容器刚起来时 MySQL 可能还在初始化，给 30 秒重试窗口，避免服务端直接崩在启动阶段。
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                EnsureSchema();
                break;
            }
            catch (MySqlException) when (attempt < 10)
            {
                Thread.Sleep(3000);
            }
        }

        TryImportLegacy(legacyJsonPath);
    }

    // ── 建表 ─────────────────────────────────────────────────────────────

    private MySqlConnection Open()
    {
        var conn = new MySqlConnection(_connStr);
        conn.Open();
        return conn;
    }

    private void EnsureSchema()
    {
        const string sql = """
            CREATE TABLE IF NOT EXISTS `accounts` (
                `id`               VARCHAR(32)  NOT NULL,
                `username`         VARCHAR(32)  NOT NULL,
                `display_name`     VARCHAR(64)  NOT NULL,
                `password_hash`    VARCHAR(256) NOT NULL,
                `salt`             VARCHAR(128) NOT NULL,
                `password_version` INT          NOT NULL DEFAULT 1,
                `role`             VARCHAR(16)  NOT NULL DEFAULT 'parent',
                `created_at`       DATETIME(6)  NOT NULL,
                `last_login_at`    DATETIME(6)  NULL,
                `pair_code`        VARCHAR(8)   NULL,
                `pair_code_expires_at` DATETIME(6) NULL,
                PRIMARY KEY (`id`),
                UNIQUE KEY `uk_accounts_username` (`username`),
                KEY `idx_accounts_pair_code` (`pair_code`, `pair_code_expires_at`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

            CREATE TABLE IF NOT EXISTS `account_devices` (
                `id`           VARCHAR(32) NOT NULL,
                `account_id`   VARCHAR(32) NOT NULL,
                `name`         VARCHAR(64) NOT NULL,
                `paired_at`    DATETIME(6) NOT NULL,
                `last_seen_at` DATETIME(6) NULL,
                PRIMARY KEY (`id`),
                KEY `idx_devices_account` (`account_id`),
                CONSTRAINT `fk_devices_account` FOREIGN KEY (`account_id`)
                    REFERENCES `accounts` (`id`) ON DELETE CASCADE
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

            CREATE TABLE IF NOT EXISTS `account_meta` (
                `k` VARCHAR(64)  NOT NULL,
                `v` VARCHAR(255) NOT NULL,
                PRIMARY KEY (`k`)
            ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
            """;

        using var conn = Open();
        using var cmd = new MySqlCommand(sql, conn);
        cmd.ExecuteNonQuery();
    }

    /// <summary>
    /// 老机器升级：accounts.json 存在且 MySQL 里一个账号都没有时，整份导进来，
    /// 连 BootstrapAccountId 一起搬 —— 老设备的固定令牌才不会失效。
    /// </summary>
    private void TryImportLegacy(string? jsonPath)
    {
        if (string.IsNullOrWhiteSpace(jsonPath) || !File.Exists(jsonPath)) return;
        if (Count > 0) return;

        AccountDatabase? db;
        try
        {
            db = JsonSerializer.Deserialize<AccountDatabase>(
                File.ReadAllText(jsonPath),
                new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });
        }
        catch
        {
            return; // 文件坏了就别导，保持空库让家长重新注册
        }
        if (db is null || db.Accounts.Count == 0) return;

        foreach (var a in db.Accounts)
        {
            Add(a);
        }
        BootstrapAccountId = db.BootstrapAccountId ?? db.Accounts[0].Id;
    }

    // ── 查询 ─────────────────────────────────────────────────────────────

    private const string Columns = """
        `id`, `username`, `display_name`, `password_hash`, `salt`, `password_version`,
        `role`, `created_at`, `last_login_at`, `pair_code`, `pair_code_expires_at`
        """;

    public int Count
    {
        get
        {
            using var conn = Open();
            using var cmd = new MySqlCommand("SELECT COUNT(*) FROM `accounts`", conn);
            return Convert.ToInt32(cmd.ExecuteScalar());
        }
    }

    public string? BootstrapAccountId
    {
        get
        {
            using var conn = Open();
            using var cmd = new MySqlCommand("SELECT `v` FROM `account_meta` WHERE `k`='bootstrap_account_id'", conn);
            var v = cmd.ExecuteScalar() as string;
            // 空串等价于「没有映射」：否则登录路径会把它当成一个存在的 Id 去查
            return string.IsNullOrWhiteSpace(v) ? null : v;
        }
        set
        {
            using var conn = Open();
            if (string.IsNullOrWhiteSpace(value))
            {
                using var del = new MySqlCommand("DELETE FROM `account_meta` WHERE `k`='bootstrap_account_id'", conn);
                del.ExecuteNonQuery();
                return;
            }

            using var cmd = new MySqlCommand("""
                INSERT INTO `account_meta` (`k`, `v`) VALUES ('bootstrap_account_id', @v)
                ON DUPLICATE KEY UPDATE `v` = VALUES(`v`)
                """, conn);
            cmd.Parameters.AddWithValue("@v", value);
            cmd.ExecuteNonQuery();
        }
    }

    public List<Account> All()
    {
        using var conn = Open();
        using var cmd = new MySqlCommand($"SELECT {Columns} FROM `accounts` ORDER BY `created_at`", conn);
        using var r = cmd.ExecuteReader();

        var list = new List<Account>();
        while (r.Read()) list.Add(ReadAccount(r));
        r.Close();

        foreach (var a in list) a.Devices = LoadDevices(conn, a.Id);
        return list;
    }

    public Account? Find(string id)
    {
        using var conn = Open();
        var account = QueryOne(conn, "`id`=@key", id);
        if (account is not null) account.Devices = LoadDevices(conn, account.Id);
        return account;
    }

    public Account? FindByUsername(string username)
    {
        var key = (username ?? "").Trim().ToLowerInvariant();
        if (key.Length == 0) return null;

        using var conn = Open();
        var account = QueryOne(conn, "`username`=@key", key);
        if (account is not null) account.Devices = LoadDevices(conn, account.Id);
        return account;
    }

    public Account? FindByPairCode(string code)
    {
        using var conn = Open();
        using var cmd = new MySqlCommand(
            $"SELECT {Columns} FROM `accounts` WHERE `pair_code`=@key AND `pair_code_expires_at` > UTC_TIMESTAMP(6) LIMIT 1",
            conn);
        cmd.Parameters.AddWithValue("@key", code);
        using var r = cmd.ExecuteReader();
        if (!r.Read()) return null;

        var account = ReadAccount(r);
        r.Close();
        account.Devices = LoadDevices(conn, account.Id);
        return account;
    }

    private static Account? QueryOne(MySqlConnection conn, string where, string key)
    {
        using var cmd = new MySqlCommand($"SELECT {Columns} FROM `accounts` WHERE {where} LIMIT 1", conn);
        cmd.Parameters.AddWithValue("@key", key);
        using var r = cmd.ExecuteReader();
        return r.Read() ? ReadAccount(r) : null;
    }

    private static List<DeviceEntry> LoadDevices(MySqlConnection conn, string accountId)
    {
        using var cmd = new MySqlCommand("""
            SELECT `id`, `name`, `paired_at`, `last_seen_at`
            FROM `account_devices` WHERE `account_id`=@id ORDER BY `paired_at`
            """, conn);
        cmd.Parameters.AddWithValue("@id", accountId);
        using var r = cmd.ExecuteReader();

        var list = new List<DeviceEntry>();
        while (r.Read())
        {
            list.Add(new DeviceEntry
            {
                Id = r.GetString(0),
                Name = r.GetString(1),
                PairedAt = AsUtc(r.GetDateTime(2)),
                LastSeenAt = r.IsDBNull(3) ? null : AsUtc(r.GetDateTime(3))
            });
        }
        return list;
    }

    private static Account ReadAccount(MySqlDataReader r) => new()
    {
        Id = r.GetString(0),
        Username = r.GetString(1),
        DisplayName = r.GetString(2),
        PasswordHash = r.GetString(3),
        Salt = r.GetString(4),
        PasswordVersion = r.GetInt32(5),
        Role = r.GetString(6),
        CreatedAt = AsUtc(r.GetDateTime(7)),
        LastLoginAt = r.IsDBNull(8) ? null : AsUtc(r.GetDateTime(8)),
        PairCode = r.IsDBNull(9) ? null : r.GetString(9),
        PairCodeExpiresAt = r.IsDBNull(10) ? null : AsUtc(r.GetDateTime(10))
    };

    /// <summary>DATETIME 没有时区，读出来统一按 UTC 解释（写进去的也是 UTC）。</summary>
    private static DateTimeOffset AsUtc(DateTime dt) =>
        new(DateTime.SpecifyKind(dt, DateTimeKind.Utc));

    // ── 写入 ─────────────────────────────────────────────────────────────

    public void Add(Account account)
    {
        using var conn = Open();
        using var tx = conn.BeginTransaction();
        try
        {
            InsertAccount(conn, tx, account);
            foreach (var d in account.Devices) UpsertDevice(conn, tx, account.Id, d);
            tx.Commit();
        }
        catch (MySqlException ex) when (ex.Number == 1062) // Duplicate entry
        {
            tx.Rollback();
            throw new InvalidOperationException("该账号已被使用");
        }
        catch
        {
            tx.Rollback();
            throw;
        }
    }

    public void Update(Account account)
    {
        using var conn = Open();
        using var tx = conn.BeginTransaction();
        try
        {
            using (var cmd = new MySqlCommand("""
                UPDATE `accounts` SET
                    `username`=@username, `display_name`=@display, `password_hash`=@hash,
                    `salt`=@salt, `password_version`=@ver, `role`=@role,
                    `last_login_at`=@last, `pair_code`=@pair, `pair_code_expires_at`=@pairExp
                WHERE `id`=@id
                """, conn, tx))
            {
                BindAccount(cmd, account);
                if (cmd.ExecuteNonQuery() == 0) InsertAccount(conn, tx, account);
            }

            // 设备列表整体覆盖：账号下的设备只有个位数，删了重插比算差异简单可靠。
            using (var del = new MySqlCommand("DELETE FROM `account_devices` WHERE `account_id`=@id", conn, tx))
            {
                del.Parameters.AddWithValue("@id", account.Id);
                del.ExecuteNonQuery();
            }
            foreach (var d in account.Devices) UpsertDevice(conn, tx, account.Id, d);

            tx.Commit();
        }
        catch (MySqlException ex) when (ex.Number == 1062)
        {
            tx.Rollback();
            throw new InvalidOperationException("该账号已被使用");
        }
        catch
        {
            tx.Rollback();
            throw;
        }
    }

    /// <summary>
    /// 删除账号。设备表有 ON DELETE CASCADE，一条 DELETE 就够；
    /// bootstrap 映射由调用方（AuthService）改到别的账号。
    /// </summary>
    public void Remove(string id)
    {
        using var conn = Open();
        using var cmd = new MySqlCommand("DELETE FROM `accounts` WHERE `id`=@id", conn);
        cmd.Parameters.AddWithValue("@id", id);
        cmd.ExecuteNonQuery();
    }

    private static void InsertAccount(MySqlConnection conn, MySqlTransaction tx, Account account)
    {
        using var cmd = new MySqlCommand("""
            INSERT INTO `accounts`
                (`id`, `username`, `display_name`, `password_hash`, `salt`, `password_version`,
                 `role`, `created_at`, `last_login_at`, `pair_code`, `pair_code_expires_at`)
            VALUES
                (@id, @username, @display, @hash, @salt, @ver,
                 @role, @created, @last, @pair, @pairExp)
            """, conn, tx);
        BindAccount(cmd, account);
        cmd.Parameters.AddWithValue("@created", account.CreatedAt.UtcDateTime);
        cmd.ExecuteNonQuery();
    }

    private static void BindAccount(MySqlCommand cmd, Account a)
    {
        cmd.Parameters.AddWithValue("@id", a.Id);
        cmd.Parameters.AddWithValue("@username", a.Username);
        cmd.Parameters.AddWithValue("@display", a.DisplayName);
        cmd.Parameters.AddWithValue("@hash", a.PasswordHash);
        cmd.Parameters.AddWithValue("@salt", a.Salt);
        cmd.Parameters.AddWithValue("@ver", a.PasswordVersion);
        cmd.Parameters.AddWithValue("@role", a.Role);
        cmd.Parameters.AddWithValue("@last", (object?)a.LastLoginAt?.UtcDateTime ?? DBNull.Value);
        cmd.Parameters.AddWithValue("@pair", (object?)a.PairCode ?? DBNull.Value);
        cmd.Parameters.AddWithValue("@pairExp", (object?)a.PairCodeExpiresAt?.UtcDateTime ?? DBNull.Value);
    }

    private static void UpsertDevice(MySqlConnection conn, MySqlTransaction tx, string accountId, DeviceEntry d)
    {
        using var cmd = new MySqlCommand("""
            INSERT INTO `account_devices` (`id`, `account_id`, `name`, `paired_at`, `last_seen_at`)
            VALUES (@id, @account, @name, @paired, @seen)
            ON DUPLICATE KEY UPDATE
                `account_id`=VALUES(`account_id`), `name`=VALUES(`name`),
                `paired_at`=VALUES(`paired_at`), `last_seen_at`=VALUES(`last_seen_at`)
            """, conn, tx);
        cmd.Parameters.AddWithValue("@id", d.Id);
        cmd.Parameters.AddWithValue("@account", accountId);
        cmd.Parameters.AddWithValue("@name", d.Name);
        cmd.Parameters.AddWithValue("@paired", d.PairedAt.UtcDateTime);
        cmd.Parameters.AddWithValue("@seen", (object?)d.LastSeenAt?.UtcDateTime ?? DBNull.Value);
        cmd.ExecuteNonQuery();
    }

    // ── 生成 Id / 配对码 ─────────────────────────────────────────────────

    public string NewId()
    {
        using var conn = Open();
        using var cmd = new MySqlCommand("SELECT 1 FROM `accounts` WHERE `id`=@id", conn);
        var p = cmd.Parameters.Add("@id", MySqlDbType.VarChar);

        while (true)
        {
            var id = "u_" + Convert.ToHexString(RandomNumberGenerator.GetBytes(4)).ToLowerInvariant();
            p.Value = id;
            if (cmd.ExecuteScalar() is null) return id;
        }
    }

    public string NewPairCode()
    {
        using var conn = Open();
        using var cmd = new MySqlCommand("""
            SELECT 1 FROM `accounts`
            WHERE `pair_code`=@code AND `pair_code_expires_at` > UTC_TIMESTAMP(6)
            """, conn);
        var p = cmd.Parameters.Add("@code", MySqlDbType.VarChar);

        while (true)
        {
            var code = RandomNumberGenerator.GetInt32(100000, 1000000).ToString();
            p.Value = code;
            if (cmd.ExecuteScalar() is null) return code;
        }
    }
}
