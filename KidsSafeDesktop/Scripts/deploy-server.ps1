<#
.SYNOPSIS
    把家长服务端（KidsSafeServer）部署到服务器，一条命令搞定。

.DESCRIPTION
    做四件事：发布 → 打包（排除体积巨大的 books/downloads）→ 上传解压 → 重启容器 + 健康检查。

    为什么用容器：目标机是 CentOS 7（glibc 2.17），.NET 8+ 的自包含程序在那上面起不来
    （报 GLIBC_2.28 not found）。镜像里自带 glibc，绕开系统版本问题，也不用在服务器上装 SDK。

    访问方式：容器只监听 127.0.0.1:5180，由 nginx 反代 /api/ 与 /patches/。
    2026-11-30 起接口挂在独立域名 https://api.siguangblog.cc（HTTPS，Let's Encrypt 证书）；
    客户端「家长服务器」地址填这个域名。官网 kids.siguangblog.cc 只放页面，
    它的反馈/评论页也直接请求 api 域名（服务端 AllowAnyOrigin）。

.PARAMETER Server
    root@1.2.3.4。省略时读 Scripts\deploy.config.json 的 server。

.PARAMETER Key
    SSH 私钥路径。省略时读配置里的 key。

.PARAMETER SkipPublish
    不重新发布，直接用上次的产物重传（只调服务器上的东西时用）。

.EXAMPLE
    .\Scripts\deploy-server.ps1
    .\Scripts\deploy-server.ps1 -Server root@43.153.192.19 -SkipPublish
#>

[CmdletBinding()]
param(
    [string]$Server,
    [int]$Port = 0,
    [string]$Key,
    [string]$RemoteDir = '/opt/kidssafe-server',
    [switch]$SkipPublish,
    [string]$ConfigPath = '',
    [string]$AdminKey = '',
    [string]$ReleaseFeedToken = ''
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Step([string]$text) { Write-Host ""; Write-Host "  ▸ $text" -ForegroundColor Cyan }
function Ok([string]$text) { Write-Host "    ✓ $text" -ForegroundColor Green }
function Fail([string]$text) { Write-Host ""; Write-Host "  ✗ $text" -ForegroundColor Red; exit 1 }

$repoRoot = Split-Path -Parent $PSScriptRoot
if (-not $ConfigPath) { $ConfigPath = Join-Path $PSScriptRoot 'deploy.config.json' }

if (Test-Path $ConfigPath) {
    $cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    if (-not $Server) { $Server = $cfg.server }
    if (-not $Key) { $Key = $cfg.key }
    if ($Port -eq 0) { $Port = if ($cfg.port) { [int]$cfg.port } else { 22 } }
    if (-not $ReleaseFeedToken -and $cfg.releaseFeedToken) { $ReleaseFeedToken = $cfg.releaseFeedToken }
}
if (-not $ReleaseFeedToken -and $env:GITEE_TOKEN) { $ReleaseFeedToken = $env:GITEE_TOKEN }
if ($Port -eq 0) { $Port = 22 }
if (-not $Server) { Fail '没给服务器地址：-Server root@1.2.3.4，或在 deploy.config.json 里配 server' }
if (-not $Key) { Fail '没给 SSH 私钥：-Key C:\path\id_rsa' }
if (-not (Test-Path $Key)) { Fail "私钥不存在：$Key" }

$sshArgs = @('-i', $Key, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=no', '-p', $Port)
$scpArgs = @('-i', $Key, '-o', 'StrictHostKeyChecking=no', '-P', $Port)

$buildDir = Join-Path $repoRoot '_release\server'
$tarball = Join-Path $repoRoot '_release\server.tar.gz'

if (-not $SkipPublish) {
    # 网页游戏不在安装包里，客户端只从服务端下整包（/api/playland/bundle）。
    # 这一步必须在 publish 之前：publish 会把 KidsSafeServer/wwwroot 整个复制到
    # _release 目录，先同步再发布，打进去的才是最新版。
    Step '同步游戏资源到服务端'
    $syncPy = Join-Path $PSScriptRoot 'sync_playland.py'
    if (Test-Path $syncPy) {
        & python $syncPy
        if ($LASTEXITCODE -ne 0) { Fail '同步游戏资源失败（python Scripts\sync_playland.py）' }
        Ok 'wwwroot/playland 已是最新'
    }

    Step '发布服务端（框架依赖，跑在 aspnet:10.0 镜像里）'
    # 服务端工程是仓库里的兄弟目录（KidsSafeDesktop/..\KidsSafeServer），不是本工程的子目录
    $project = Join-Path $repoRoot '..\KidsSafeServer\KidsSafeServer.csproj'
    $project = [System.IO.Path]::GetFullPath($project)
    if (-not (Test-Path $project)) { Fail "找不到服务端工程：$project" }

    if (Test-Path $buildDir) { Remove-Item $buildDir -Recurse -Force }
    & dotnet publish $project -c Release -o $buildDir -v q --nologo
    if ($LASTEXITCODE -ne 0) { Fail 'dotnet publish 失败' }
    Ok "发布完成：$buildDir"

    Step '打包（排除 wwwroot\books、wwwroot\downloads 与线上配置）'
    if (Test-Path $tarball) { Remove-Item $tarball -Force }
    Push-Location $buildDir
    try {
        # appsettings.json 必须排除：服务器上那份是「真配置」（Mxnzp 密钥、AdminPin、
        # Feedback:AdminKey 都在里面）。发布目录里的同名文件来自仓库，内容往往不一样，
        # 打进去就会在解压时把线上配置整个覆盖掉 —— 2026-11-24 实际踩过一次。
        & tar -czf $tarball --exclude=./wwwroot/books --exclude=./wwwroot/downloads --exclude=./appsettings.json .
        if ($LASTEXITCODE -ne 0) { Fail 'tar 打包失败' }
    }
    finally { Pop-Location }
    Ok ("包大小 {0:N1} MB" -f ((Get-Item $tarball).Length / 1MB))
}

if (-not (Test-Path $tarball)) { Fail "没有可用的包：$tarball（去掉 -SkipPublish 重新发布）" }

Step "上传到 $Server"
& scp @scpArgs $tarball "${Server}:/tmp/kidssafe-server.tar.gz"
if ($LASTEXITCODE -ne 0) { Fail 'scp 失败' }
Ok '上传完成'

Step '解压并重启容器'

# 反馈管理密钥优先用参数：给了就用环境变量覆盖配置文件，
# 不给就沿用服务器 appsettings.json 里已有的 Feedback:AdminKey。
$envArgs = '-e ASPNETCORE_URLS=http://0.0.0.0:5180 -e ASPNETCORE_ENVIRONMENT=Production'
if ($AdminKey) { $envArgs += " -e Feedback__AdminKey=$AdminKey" }
# Gitee 匿名 API 会按 IP 限流（403 Rate Limit Exceeded），发布页自动检测要靠 token 才稳定。
# 只放进运行容器的环境变量，不写进仓库；本机来源优先级：-ReleaseFeedToken > 环境变量 GITEE_TOKEN > deploy.config.json。
if ($ReleaseFeedToken) { $envArgs += " -e ReleaseFeed__Token=$ReleaseFeedToken" }

$remote = @'
set -e
mkdir -p __REMOTE_DIR__/app
tar xzf /tmp/kidssafe-server.tar.gz -C __REMOTE_DIR__/app
rm -f /tmp/kidssafe-server.tar.gz
mkdir -p __REMOTE_DIR__/app/wwwroot/patches __REMOTE_DIR__/app/data

# 账号库在 MySQL 8.0 容器里，两个容器走同一个 docker 网络。
# 连接串（含密码）只放服务器本地 __REMOTE_DIR__/mysql.env（chmod 600），
# 不进仓库、不进部署包；没有这个文件时服务端自动退回 data/accounts.json。
NET=kidssafe-net
docker network inspect $NET >/dev/null 2>&1 || docker network create $NET >/dev/null
ENV_FILE=__REMOTE_DIR__/mysql.env
DB_ENV=""
if [ -f "$ENV_FILE" ]; then
  set -a; . "$ENV_FILE"; set +a
  # 注意整段要加引号：连接串里有分号和空格，不加引号会被 shell 拆成多个参数
  DB_ENV="ConnectionStrings__Accounts=Server=$KIDSSAFE_DB_HOST;Port=3306;Database=$KIDSSAFE_DB_NAME;User ID=$KIDSSAFE_DB_USER;Password=$KIDSSAFE_DB_PASS;CharSet=utf8mb4;SslMode=None;AllowPublicKeyRetrieval=true"
  if ! docker ps --format '{{.Names}}' | grep -qx kidssafe-mysql; then
    echo "!! kidssafe-mysql 没在运行：账号接口会连不上库，先 docker start kidssafe-mysql"
  fi
fi

docker rm -f kidssafe-server >/dev/null 2>&1 || true
docker run -d --name kidssafe-server --restart unless-stopped \
  --network $NET \
  -p 127.0.0.1:5180:5180 \
  -v __REMOTE_DIR__/app:/app \
  __ENV_ARGS__ ${DB_ENV:+-e "$DB_ENV"} \
  -w /app \
  mcr.microsoft.com/dotnet/aspnet:10.0 dotnet KidsSafeServer.dll >/dev/null
sleep 6
echo '--- health ---'
curl -sS --max-time 8 http://127.0.0.1:5180/api/health || (docker logs --tail 30 kidssafe-server; exit 1)
'@
$remote = $remote.Replace('__REMOTE_DIR__', $RemoteDir).Replace('__ENV_ARGS__', $envArgs)

# 这段脚本必须当**文件**传，不能塞进 ssh 的最后一个参数里。
# 它里面有多层双引号（数据库连接串、${DB_ENV:+-e "$DB_ENV"}），
# 拼成一行后远端 shell 会把它拆断，报 `unexpected EOF while looking for matching "`。
# 那次失败发生在 tar 已经解压、容器还没重建之间 —— 线上会短暂没有服务端，
# 所以不能用「再试一次」的心态放过它。
$shPath = Join-Path ([IO.Path]::GetTempPath()) 'kidssafe-restart.sh'
[IO.File]::WriteAllText($shPath, ($remote -replace "`r`n", "`n"),
    (New-Object System.Text.UTF8Encoding($false)))

& scp @scpArgs $shPath "${Server}:/tmp/kidssafe-restart.sh"
if ($LASTEXITCODE -ne 0) { Fail '上传重启脚本失败' }

& ssh @sshArgs $Server 'bash /tmp/kidssafe-restart.sh'
if ($LASTEXITCODE -ne 0) { Fail '远端部署失败，看上面 docker logs' }
Ok '容器已重启'

Step '从公网验证（走接口域名、IP 与官网域名）'
$hostOnly  = ($Server -split '@')[-1]
$apiDomain = 'api.siguangblog.cc'
$siteDomain = 'kids.siguangblog.cc'
if ($cfg) {
    if ($cfg.apiDomain) { $apiDomain  = $cfg.apiDomain }
    if ($cfg.domain)    { $siteDomain = $cfg.domain }
}

# 接口域名优先；IP 与官网域名各留一条兜底，顺便确认老地址还能用。
$bases = @("https://$apiDomain", "http://$hostOnly", "https://$siteDomain")
$verified = $false
foreach ($base in $bases) {
    try {
        $health = Invoke-RestMethod -Uri "$base/api/health" -TimeoutSec 12
        Ok ("{0}/api/health ok，服务端 {1}，账号 {2} 个，补丁 windows={3} android={4}" -f `
            $base, $health.serverVersion, $health.accountCount, $health.patchVersion.windows, $health.patchVersion.android)
        $verified = $true
        break
    }
    catch {
        Write-Host "    ! $base 访问失败：$($_.Exception.Message)" -ForegroundColor Yellow
    }
}
if (-not $verified) {
    Write-Host '      容器本身已起来的话，检查 nginx 的 location /api/ 与安全组是否放行 80/443。' -ForegroundColor Yellow
}

Write-Host ""
Write-Host "  客户端「家长服务器」地址填：https://$apiDomain" -ForegroundColor Cyan
Write-Host "  反馈管理页：https://$siteDomain/feedback-admin.html（密钥见服务器 appsettings.json 的 Feedback:AdminKey）" -ForegroundColor Cyan
Write-Host "  发补丁：build-patch.bat … 然后把输出目录同步到 $RemoteDir/app/wwwroot/patches/<平台>/current" -ForegroundColor Cyan
Write-Host ""
