本目录已停用（v1.27 起）：

  官网不再托管安装包直链，下载统一走 Gitee / GitHub 的 Release 发布页：
    https://gitee.com/lafxluc/kids-safe-desktop/releases
    https://github.com/lafxkl/kids-safe-desktop/releases

  新版本产物由 Scripts\release.ps1 输出到 KidsSafeDesktop\dist\ ：
    KidsSafeDesktop-<版本>.apk          ← Android 直装包
    KidsSafeDesktop-<版本>-win.zip      ← Windows 免安装版（解压即用，不写注册表）
    KidsSafeDesktop-<版本>-setup.exe    ← Windows 安装版（build-installer.bat 产出）

  发版后把上面三个文件上传到 Gitee / GitHub 对应 tag 的 Release 附件即可。
  这里残留的旧版本文件只是历史归档，不再被官网页面引用，也不再随官网部署。
