namespace KidsSafeDesktop.Models;

/// <summary>开源引用清单中的一条。</summary>
/// <param name="Emoji">卡片图标。</param>
/// <param name="Name">项目名（或作者给的名称）。</param>
/// <param name="Origin">出处：仓库地址 / 作者 / 哪个平台。</param>
/// <param name="License">许可证，或「未声明」。</param>
/// <param name="LicenseTone">徽章颜色：ok=许可证清楚，warn=需注意，todo=待补授权。</param>
/// <param name="Role">在我们产品里的作用。</param>
/// <param name="Changed">我们改了什么。</param>
/// <param name="Duty">我们必须履行的义务。</param>
/// <param name="Url">可点的出处链接；没有核实到就留空。</param>
/// <param name="UrlLabel">按钮文字。</param>
public sealed record OpenSourceItem(
    string Emoji,
    string Name,
    string Origin,
    string License,
    string LicenseTone,
    string Role,
    string Changed,
    string Duty,
    string? Url = null,
    string UrlLabel = "查看上游仓库 ›")
{
    /// <summary>有没有可点的上游地址。模板里用它控制按钮显隐。</summary>
    public bool HasUrl => !string.IsNullOrWhiteSpace(Url);
}

/// <summary>
/// 「关于 → 开源引用」的正文。
///
/// 维护约定：这里的条目必须与 <c>Website/opensource.html</c>、
/// <c>Docs/开源引用.md</c> 三处一致——官网上是给访客看的详版，
/// 这里是给家长在应用内查的简版，内容口径不能有出入。
///
/// 写作立场：只写能核实的东西。链接没核实到就不写死一个可能失效的地址，
/// 宁可写「仓库名可查、链接未固定」，也不要编一个看起来像真的 URL。
/// </summary>
public static class OpenSourceContent
{
    /// <summary>页首说明。</summary>
    public const string Intro =
        "游戏乐园里的汤圆小游戏、占城棋、扫雷，以及首页的「题库练习」，来自下面四个开源项目（或开源设计）。\n\n" +
        "这一页写清三件事：用的是谁的、我们改了什么、按许可证我们欠人家什么。改不掉的义务不藏着。";

    /// <summary>许可边界说明。</summary>
    public const string Boundary =
        "本应用自身代码按 MIT 授权，但这条边界只覆盖我们自己写的部分。\n\n" +
        "上面这些项目仍各自按原许可证授权，不会因为我们把它们打包进应用、或重新构建了产物，就变成我们的 MIT。\n\n" +
        "运行环境同样按各自上游许可：.NET / .NET MAUI（MIT）、ASP.NET Core（MIT）、" +
        "Windows 端 Microsoft Edge WebView2（Microsoft 软件许可条款）、Android / 鸿蒙 / iOS 按各平台 SDK 条款。";

    /// <summary>联系我们的话术。</summary>
    public const string Contact =
        "以上任何一条写错了、漏了署名，或者你就是作者但不希望被内置——发一封邮件到 2279125469@qq.com，" +
        "写明项目名和你希望的署名方式，我们会在 24 小时内改正或直接移除。";

    public static readonly OpenSourceItem[] Items =
    {
        new("🍡",
            "汤圆小游戏（tangyuan-games）",
            "本地网页小游戏合集 · 作者未在项目内署名，也没有公开仓库",
            "未声明许可",
            "todo",
            "游戏乐园「汤圆小游戏」入口，24 款纯 HTML + Canvas 小游戏（小猫、五子棋、钢琴、台球、消消乐、贪吃蛇……），" +
            "目录页就是它原始的 index.html。",
            "没改代码。只把整个目录原样搬进应用与网页游戏包，并把加载方式从「起本地服务」改成 file:// 相对路径，以便离线可玩。",
            "项目里没有 LICENSE 文件，也没有作者署名或仓库地址，所以它不属于任何公开发布的许可。" +
            "我们按「保留原样 + 不收费 + 可随时下线」的方式内置，并在这里公开说明来源。" +
            "作者本人要求的话，我们会补署名，或直接把这个合集从安装包里移除。"),

        new("🏯",
            "占城棋 OCCUPY",
            "Gitee · OCCUPY-DEV-TEAM 团队 · 原创回合制棋",
            "AGPL-3.0",
            "ok",
            "游戏乐园「占城棋」入口，单文件 pages/occupy.html（138 KB），72×72 格棋盘，走子、吃子、占城、攻城、围城。",
            "一个字都没改：内置副本与上游 index.html 的 md5 完全一致（48ab1bdd3cc662277be470bbc8feaf07），可以逐字节比对。",
            "AGPL 是「网络使用也算分发」的强著佐权许可，义务是把对应源码交给使用者——上面那个 Gitee 仓库就是完整源码，" +
            "内置副本与它完全相同，不存在「改过的部分没公开」。占城棋本身仍按 AGPL-3.0 授权，不会因为打包进本应用就变成我们的 MIT。",
            "https://gitee.com/OCCUPY-DEV-TEAM/OCCUPY"),

        new("💣",
            "扫雷 saolei",
            "Gitee 仓库「刘普/saolei」· 作者 刘普（liupu）· © 2026 liupu · 原为 TapTap H5 小游戏",
            "MIT",
            "warn",
            "游戏乐园「扫雷」入口，pages/saolei/index.html + game.js：五档难度、棋盘缩放平移、长按滑动扫雷、通关记录。",
            "只动了构建方式，没动玩法：原项目用 Vite 打成 ES module，module 脚本在 file:// 下会被 CORS 拦掉，" +
            "我们改用 format: iife 重新构建，并把标签写成 <script defer>。src/ 下的 TypeScript 一行没改。",
            "MIT 的义务是保留版权声明与许可全文：作者的 MIT 声明（Copyright (c) 2026 liupu）已随副本放在 " +
            "pages/saolei/LICENSE.txt，游戏页头部也留了说明，重新构建不会把署名抹掉。" +
            "另外，作者在 Gitee 上的仓库显示名是「刘普/saolei」，但个人空间路径与显示名不同，我们没核实到稳定的仓库 URL，" +
            "所以这里不写死一个可能失效的地址；需要源码可以向我们索取原件。"),

        new("✏️",
            "题库练习 PSCG",
            "GitHub · a1313445566 · 功能设计与交互流程来源",
            "CC BY-NC 4.0",
            "ok",
            "首页「题库练习」：选科目年级 → 抽题 → 计时作答 → 立刻看到对错、正确答案与解析 → 错题自动进错题本；" +
            "家长可在管理页导题（CSV / JSON）、改题、看正确率。",
            "没有复用它的代码。原项目是 Vue 3 + Express + MySQL，带登录、班级、排行榜、AI 助手，与「装在家长自己电脑上、离线优先、不设账号」" +
            "的前提直接冲突，所以按它验证过的流程用 C# 重写了服务端（9 个接口，数据落本地 JSON），学生端与教师端也是重写的单页，" +
            "登录、班级、AI 全部砍掉。保留下来的是交互设计与题型划分。",
            "CC BY-NC 4.0 有两条义务：① 署名——就是这一段，写明设计来自 PSCG 及作者；② 非商业——本应用完全免费，" +
            "无广告、无内购、无付费解锁。将来若出现收费版本，会先取得作者的商业授权，或把这个模块从付费版里去掉。",
            "https://github.com/a1313445566/PSCG"),
    };
}
