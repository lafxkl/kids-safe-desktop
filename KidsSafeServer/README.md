# KidsSafeServer · 家长管理服务器

一个几十 MB 的 ASP.NET Core（Minimal API）服务：家长在浏览器里管配置，孩子设备长轮询取变更。**它是可选的**——不装服务端，客户端就是一个完全离线的儿童桌面；装了，才有多设备远程管理。

```
浏览器（家长后台 / 登录页） ──┐
                             ├── HTTP :5180 ── data/ 下 JSON 文件
孩子端 / 家长端 App ─────────┘
```

## 运行

```bash
cp appsettings.sample.json appsettings.json   # 至少改掉 AdminPin，填自己的 Mxnzp 密钥（可留空）
dotnet run
```

默认监听 `http://0.0.0.0:5180`（写在 `Program.cs` 末尾，用 `KS_URLS` 环境变量可覆盖，便于同机开第二个实例做验证）。

首次使用：

1. 浏览器打开 `http://localhost:5180` → 没有账号时自动跳 `login.html` 的注册页
2. 注册家长账号。**第一个账号是管理员**，注册时会把老的 `data/profile.json` 复制成 `data/profiles/{id}.json` 并接管它
3. 后台「👤 账号与设备」→ 生成 6 位配对码 → 在孩子端的服务器设置里填地址 + 这 6 位数字

## 三种身份

| 谁 | 凭证 | 权限 |
|---|---|---|
| 家长 | 用户名 + 密码（PBKDF2-SHA256，10 万次迭代、16 字节盐） | 读写配置、生成配对码、移除设备、改密码 |
| 儿童设备 | 6 位配对码（10 分钟有效、一次性） | **只读**；`PUT/POST /api/settings` 返回 403 |
| 老客户端 | 老的固定令牌 / `AdminPin` | 过渡期可用；有账号后老密码通道自动关闭 |

令牌格式 `v1.payload.sig`，HMAC-SHA256 自签，密钥落 `data/auth.key`（首次启动自动生成，重启不掉线）。

三个设计点，改动时别破坏：

1. **`Account.PasswordVersion`**：改密码时 +1，令牌里的 `ver` 对不上就 401 —— 改密码即踢掉所有家长会话。设备令牌 `ver=0` 不参与校验，所以改密码不会把孩子平板踢下线。
2. **`BootstrapAccountId`**：第一个注册的账号。老的固定令牌映射到它，于是已经装在孩子设备上的旧版本**升级后不用重新配对**。
3. **`WatchSignal` 按账号分桶**：每个账号独立的版本号，否则 A 家保存会唤醒 B 家的设备。

## 接口

令牌可放查询串 `?token=`（老客户端）或 `Authorization: Bearer` 头。

| 分组 | 端点 |
|---|---|
| 账号 | `GET /api/auth/status`、`POST /api/auth/register`、`POST /api/auth/login`、`GET /api/auth/me`、`POST /api/auth/logout`、`POST /api/auth/password`、`PUT /api/auth/profile` |
| 设备 | `GET /api/auth/paircode`、`GET /api/auth/devices`、`DELETE /api/auth/devices/{id}` |
| 配置 | `GET/PUT/POST /api/settings`、`GET /api/watch?since=`（长轮询，挂起 25 秒） |
| 发布 | `GET /api/app/release`、`/release/latest`、`/release/{version}`、`/changelog`、`/update-check?versionCode=&platform=` |

> 版本清单（发布接口的数据）由 `ReleaseCatalog.cs` 提供：内置 `Releases.cs` 打底，启动时及每
> `ReleaseFeed:RefreshMinutes`（默认 10）分钟从 Gitee 发布页 `lafxluc/kids-safe-desktop` 拉 Release，
> 自动识别比内置更新的正式版本并下发给客户端（`versionCode` 取正文 `versionCode N`，没有则顺延）。
> 配置在 `appsettings.json` 的 `ReleaseFeed` 节；`Token` 可留空匿名调用，线上可用环境变量
> `ReleaseFeed__Token` / `GITEE_TOKEN` 注入。拉取失败自动回退缓存 `data/release-feed.json` 或内置清单，
> `/api/app/update-check?refresh=1` 可强制立刻核对一次；`/api/health` 的 `releaseFeed` 字段可看当前来源与错误。
| 内容 | `GET /api/content/audio`（另有 `video`、`articles`）、`GET /api/books`、`/api/books/{id}` |
| 故事代理 | `GET /api/story/types`、`…/list`、`…/detail`、`…/search`（第三方密钥只在服务端） |
| 用户反馈 | `POST /api/feedback/submit`、`GET /api/feedback/stats`、`GET /api/feedback/quotes`；管理端 `GET /api/feedback/list`、`/export.csv`、`DELETE /api/feedback/{id}`（需 `Feedback:AdminKey` 或 owner 令牌） |
| 账号管理 | `GET /api/admin/overview`、`POST /api/admin/accounts`、`POST /api/admin/accounts/{id}/password`、`/role`、`/profile`、`DELETE /api/admin/accounts/{id}`、`DELETE /api/admin/accounts/{id}/devices/{deviceId}`（**仅 owner 令牌**；页面 `/admin.html`） |
| 客户端日志 | `POST /api/logs/upload`（任意有效令牌，单批 ≤500 行）；`GET /api/logs/query`、`/stats`、`/devices`、`/export.csv`、`DELETE /api/logs`（**仅 owner 令牌**；页面 `/logs.html`、`/logs-analytics.html`） |
| 运维 | `GET /api/health`、`GET /api/download/list` |

`/api/health` 返回 `serverVersion`、`uptimeSeconds`、`accountCount`（0 表示还没注册账号）、`watchVersion`、
`logLines` 与 `logStore`（`mysql` / `file`），排障先看这个。

## 数据目录

```
data/
├── accounts.json          JSON 后端的账号列表（配了 MySQL 连接串后不再使用，仅首次导入）
├── auth.key               令牌签名密钥（自动生成）
├── profile.json           老的全局配置，未注册时给 default 账号用
├── profiles/{id}.json     每个账号一份配置
└── feedback/YYYY-MM.jsonl 用户反馈 / 满意度 / 问卷，一行一条（UTF-8 无 BOM）
```

**账号有两种存法**：配了 `ConnectionStrings:Accounts` 就用 MySQL 8.0（线上默认，表 `accounts` /
`account_devices` / `account_meta`，启动时自动建表并导入一次 `accounts.json`）；没配就退回
`data/accounts.json`，开发机不装 MySQL 也能跑。

**整个 `data/` 目录拷走就是完整备份**。它被 `.gitignore` 排除，不要提交。

## 配置项

| 键 | 默认 | 说明 |
|---|---|---|
| `AdminPin` | `1234` | 老的登录密码。只做兼容，有账号后自动失效 |
| `ConnectionStrings:Accounts` | 空 | MySQL 8.0 连接串。空 = 用 `data/accounts.json`；线上通过环境变量 `ConnectionStrings__Accounts` 注入 |
| `Auth:AllowRegister` | `true` | 关掉后登录页只剩登录（已经注册过账号时建议关） |
| `Auth:AllowPinLogin` | `null` | 是否还接受老密码 / 配对码登录。`null` = 服务器还没有账号时接受，注册后自动关闭 |
| `Auth:Secret` | 空 | 令牌签名密钥；留空则自动生成到 `data/auth.key` |
| `Site:DownloadUrl` | 空 | 官网/应用市场下载地址，空表示暂不提供公网下载 |
| `Site:ReleasePage` | `changelog.html` | 更新日志页路径 |
| `Mxnzp:AppId` / `AppSecret` | 空 | 第三方故事大全 API。留空则 `/api/story/*` 返回错误，客户端降级到内置故事 |
| `Feedback:AdminKey` | 空 | 反馈管理密钥。官网 `feedback-admin.html` 用它看明细、导 CSV；留空则只有 owner 账号令牌能访问 |

## 安全边界

**这个服务端是为家庭局域网设计的，不要直接暴露到公网。**

- 没有 HTTPS，令牌与密码明文过网。需要公网访问请在前面挂 Nginx / Caddy 做 TLS 与访问控制。
- CORS 全开（`AllowAnyOrigin`），因为家长可能用手机浏览器从任意来源访问后台。
- 只有登录接口与反馈提交接口有频率限制（登录：同 IP 连续 5 次失败锁 60 秒；反馈：同 IP 10 分钟 12 条、24 小时 60 条），其余接口没有限流。
- 反馈数据不存 IP、账号、设备标识；联系方式只有管理端可见，公开统计接口永远不带。
- 静态目录直接暴露 `wwwroot`。别把私密文件放进去。
- 令牌是自签格式，不是标准 JWT，没有过期时间——退出登录只清客户端，不吊销令牌；改密码才会让家长令牌失效。

## 部署

```bash
dotnet publish KidsSafeServer.csproj -c Release -o out
# 把 out/ 整个拷到服务器，dotnet out/KidsSafeServer.dll
```

Windows 上也可以直接 `dotnet run -c Release`。想开机自启，用 systemd（Linux）或「任务计划程序」（Windows），把工作目录设为 `out/`。

## 电子课本

`wwwroot/books/` 下的教材 PDF 与页图**不随仓库分发**（版权归出版社），仓库只保留 `books.json` 书目元数据。没有页图时 `/api/books` 会过滤掉空版本，客户端书架为空，不影响其他功能。要自己用，把 PDF 按 `Scripts/BookRender` 的方式渲成页图放进 `books/pages/`。
