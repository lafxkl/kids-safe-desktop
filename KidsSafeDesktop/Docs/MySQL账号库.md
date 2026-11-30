# 账号库：MySQL 8.0 + 客户端登录

> 2026-11-30 落地。服务端账号从 `data/accounts.json` 换成 MySQL 8.0；
> 客户端（Windows / Android / iOS 共用的 MAUI 工程）新增首屏登录/注册页，可跳过离线使用。

---

## 一、线上长什么样

| 项 | 值 |
| --- | --- |
| 数据库 | MySQL **8.0.46**，Docker 容器 `kidssafe-mysql`（`mysql:8.0`） |
| 网络 | 自建 bridge `kidssafe-net`；`kidssafe-server` 与 `kidssafe-mysql` 都接在这张网里 |
| 库/用户 | `kidsafe` / `kidsafe`（密码在服务器 `/opt/kidssafe-server/mysql.env`，`chmod 600`，不进仓库） |
| 数据卷 | `/opt/kidssafe-mysql` → 容器 `/var/lib/mysql` |
| 连接串 | 部署时以环境变量 `ConnectionStrings__Accounts` 注入，不落进 appsettings |
| 内存 | 机器 2 GB，已加 2 GB swap；MySQL 调成 `innodb-buffer-pool-size=128M`、关 performance_schema |
| 对外 | 只通过 `https://api.siguangblog.cc/api/auth/*`，MySQL 不映射宿主机端口 |

没有连接串时服务端自动退回 `data/accounts.json`，本地开发不用装 MySQL。

## 二、表结构

启动时 `MySqlAccountStore.EnsureSchema()` 自动执行（`CREATE TABLE IF NOT EXISTS`），空库即可用：

```sql
CREATE TABLE accounts (
  id VARCHAR(32) PRIMARY KEY,
  username VARCHAR(32) NOT NULL UNIQUE,   -- 统一小写
  display_name VARCHAR(64) NOT NULL,
  password_hash VARCHAR(256) NOT NULL,    -- PBKDF2
  salt VARCHAR(128) NOT NULL,
  password_version INT NOT NULL DEFAULT 1,-- 改密码 +1，旧令牌立刻失效
  role VARCHAR(16) NOT NULL DEFAULT 'parent', -- 首个账号是 owner
  created_at DATETIME(6) NOT NULL,
  last_login_at DATETIME(6) NULL,
  pair_code VARCHAR(8) NULL,              -- 6 位儿童设备配对码
  pair_code_expires_at DATETIME(6) NULL
);

CREATE TABLE account_devices (
  id VARCHAR(32) PRIMARY KEY,
  account_id VARCHAR(32) NOT NULL,
  name VARCHAR(64) NOT NULL,
  paired_at DATETIME(6) NOT NULL,
  last_seen_at DATETIME(6) NULL,
  FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE TABLE account_meta (k VARCHAR(64) PRIMARY KEY, v VARCHAR(255) NOT NULL);
-- bootstrap_account_id：老客户端固定令牌映射到哪个账号
```

时间字段一律存 UTC（`DATETIME(6)` 无时区，读写时按 UTC 解释）。

## 三、从旧 JSON 迁移

`MySqlAccountStore` 构造时如果发现：

1. `data/accounts.json` 存在，且
2. `accounts` 表里 0 行，

就把整份 JSON（含设备、配对码、BootstrapAccountId）导入 MySQL。导入只做一次；之后 JSON 不再参与。
回滚：停容器、把连接串去掉/清空，服务端会重新读 JSON（迁移期间不要两边同时写）。

## 四、部署 / 重建

```bash
# 1) 网络
docker network create kidssafe-net

# 2) MySQL 8（密码只写本地 env 文件）
cat > /opt/kidssafe-server/mysql.env <<'EOF'
KIDSSAFE_DB_HOST=kidssafe-mysql
KIDSSAFE_DB_NAME=kidsafe
KIDSSAFE_DB_USER=kidsafe
KIDSSAFE_DB_PASS=<随机密码>
EOF
chmod 600 /opt/kidssafe-server/mysql.env

set -a; . /opt/kidssafe-server/mysql.env; set +a
docker run -d --name kidssafe-mysql --restart unless-stopped \
  --network kidssafe-net \
  -e MYSQL_ROOT_PASSWORD="$KIDSSAFE_DB_PASS" \
  -e MYSQL_DATABASE="$KIDSSAFE_DB_NAME" \
  -e MYSQL_USER="$KIDSSAFE_DB_USER" \
  -e MYSQL_PASSWORD="$KIDSSAFE_DB_PASS" \
  -v /opt/kidssafe-mysql:/var/lib/mysql \
  mysql:8.0 \
  --character-set-server=utf8mb4 --collation-server=utf8mb4_unicode_ci \
  --innodb-buffer-pool-size=128M --performance-schema=OFF --max-connections=100 --skip-log-bin

# 3) 服务端（deploy-server.ps1 已内置这段）
DB_ENV="ConnectionStrings__Accounts=Server=$KIDSSAFE_DB_HOST;Port=3306;Database=$KIDSSAFE_DB_NAME;User ID=$KIDSSAFE_DB_USER;Password=$KIDSSAFE_DB_PASS;CharSet=utf8mb4;SslMode=None;AllowPublicKeyRetrieval=true"
docker run -d --name kidssafe-server --restart unless-stopped \
  --network kidssafe-net -p 127.0.0.1:5180:5180 \
  -v /opt/kidssafe-server/app:/app \
  -e ASPNETCORE_URLS=http://0.0.0.0:5180 -e ASPNETCORE_ENVIRONMENT=Production \
  -e "$DB_ENV" -w /app \
  mcr.microsoft.com/dotnet/aspnet:10.0 dotnet KidsSafeServer.dll
```

坑：

- 连接串**必须整体加引号**（有分号和空格），否则 `docker run` 会把 `User ID=...` 拆成两个参数，报
  `invalid reference format`。
- 连接串的键名前缀是 `ConnectionStrings__Accounts`（双下划线对应 `:`）。
- 机器内存小的时候先加 swap，否则 MySQL 8 首次初始化可能被 OOM 杀掉。
- Docker 报 `Unable to enable SKIP DNAT rule` 是 iptables 链被刷了，`systemctl restart docker` 即可。

## 五、客户端登录流程

- 首屏：`SplashPage` 初始化完成后，若「没走过引导」且「没做过登录选择」→ 进 `LoginPage`；
  否则按原逻辑进 `OnboardingPage` / `HomePage`。
- `LoginPage`（`KidsSafeShared/Pages/LoginPage.xaml`）：
  - 服务器地址默认 `https://api.siguangblog.cc`；
  - 登录 / 注册两种模式，注册可填家庭名称；
  - **「跳过，先离线使用」**：只写 `Preferences["login_choice_made"]=true`，不碰任何服务器设置；
  - 成功后写 `ServerUrl` / `ServerToken` / `ServerAccount`，并用服务器显示名覆盖本机昵称（≤8 字）。
- 离线模式完全保留：账号、时长、白名单、游戏全部本地生效；之后可在「家长中心 → 我的账号」再登录。
- 地址规范化：`ServerSyncService.Normalize` 对公网域名默认补 `https://`（nginx 的 80 是 301，
  HttpClient 跟随 301 会把 POST 变 GET，登录会失败）；`localhost` / `127.` / `192.168.` / `10.` /
  `172.16-31` / `.local` / `.lan` 仍补 `http://`。

## 六、验证

```bash
curl -s https://api.siguangblog.cc/api/auth/status
# {"ok":true,"hasAccounts":false,"accountCount":0,"registrationOpen":true,...}

curl -s -X POST https://api.siguangblog.cc/api/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"username":"parent01","password":"secret123","displayName":"小明家"}'

curl -s -X POST https://api.siguangblog.cc/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"parent01","password":"secret123"}'

curl -s "https://api.siguangblog.cc/api/auth/me?token=<token>"

# 库内确认
docker exec kidssafe-mysql mysql -u"$KIDSSAFE_DB_USER" -p"$KIDSSAFE_DB_PASS" -D kidsafe \
  -e "SELECT id,username,role,last_login_at FROM accounts;"
```

**第一个注册的账号是 owner**，联调时不要用正式账号名；测完记得 `DELETE FROM accounts` 并清掉
`account_meta` 里的 `bootstrap_account_id`，否则正式家长注册时就不是 owner 了。

## 七、账号管理后台

浏览器打开 **`https://api.siguangblog.cc/admin.html`**（或 `…/admin` 跳转），
用 **owner（管理员）账号**登录。页面是同域名静态文件，和接口一起由容器提供，
不需要单独部署。

能做的事：

| 操作 | 说明 | 关键约束 |
|---|---|---|
| 总览 | 账号数、管理员数、儿童设备数、7 天内登录、近 30 天新增 | 一次请求 `GET /api/admin/overview` 拿全 |
| 搜索 | 按账号 / 家庭名 / 设备名过滤 | 纯前端过滤 |
| 新建账号 | 填账号、初始密码（可一键随机）、家庭名、角色 | 注册开关关着也能建 |
| 重置密码 | 不校验原密码，直接设新密码，结果只显示一次 | `PasswordVersion++`，旧令牌全部失效 |
| 改角色 | 管理员 ⇄ 家长 | 不允许降级最后一个管理员 |
| 改家庭名 | 只改显示名，登录名不变 | 上限 20 字 |
| 移除设备 | 踢掉某台儿童设备 | 该设备令牌立即失效，需重新配对 |
| 删除账号 | 输入账号名二次确认 | 不能删自己；不能删最后一个管理员；配置与设备记录一起删 |

配对码区块只显示**当前仍有效**的 6 位码，方便家长在电话里报给孩子。

接口鉴权：`SessionOf(...) is { Role: "owner" }`，普通家长（parent）与设备令牌一律
`401 {"ok":false,"error":"需要管理员账号登录"}`。接口清单见
`KidsSafeServer/README.md` 的「接口」表。

```bash
# 冒烟：不带令牌必须 401
curl -s https://api.siguangblog.cc/api/admin/overview
# {"ok":false,"error":"需要管理员账号登录"}

# 带 owner 令牌看总览
curl -s "https://api.siguangblog.cc/api/admin/overview?token=<owner token>"
```
