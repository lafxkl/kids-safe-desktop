import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import QtQuick.Window
import KidsSafe 1.0

/*
 * 儿童桌面 —— 本应用的主页（页面栈的栈底）。
 *
 * 一张壁纸、几个图标、一个程序坞，以及三扇能同时开着、能拖、能最大化的窗口
 * （文件管理器 / 终端 / 任务管理器）。故事屋、游戏乐园、安全学堂这些「内容
 * 功能」不摆在桌面上，统一收进「全部应用」抽屉（AppDrawer.qml）—— 桌面只放
 * 工具，和真电脑的分工一致。
 *
 * 为什么不做成「点图标全屏切页面」——那本质上还是一个应用，不是桌面。
 * 孩子第一次用电脑，最需要建立的概念是「同时可以有好几件事开着」：
 * 一边看文件一边敲命令，窗口能重叠、能挪开。全屏栈做不出这个。
 *
 * kiosk 会话里没有窗口管理器（不启 plasmashell / kwin），所以这里不开
 * 真的顶层窗口 —— 开了没人管，盖满屏幕还拖不动。所有「窗口」都是画在
 * 这个页面里的卡片，z 序、拖动、最大化由本页统一管（详见 DesktopWindow.qml）。
 *
 * 几层结构，从下往上：
 *   1. 壁纸（渐变 + 太阳 + 山丘 + 飘动的云），纯装饰，不接收鼠标；
 *   2. 桌面图标（左列，工具 + 全部应用 + 桌面目录里的文件夹）与窗口工作区；
 *   3. 「全部应用」抽屉（z 890）—— 盖住窗口，但在顶栏/程序坞下面；
 *   4. 顶部状态条与底部程序坞（z 900）—— 窗口最大化、抽屉展开后也够得着，
 *      否则一展开孩子就再也点不到「家长」和「全部应用」了；
 *   5. 右键菜单（z 1000）—— 压在一切之上，但低于外部应用的启动遮罩（1200）。
 *
 * 计时（ScreenTime）由本页负责起停：它是常驻的栈底，一开机就在；挂在
 * 按需打开的东西上（比如以前挂在 HomePage）会出现「一直待在桌面却一点
 * 时间没扣」。外部应用的拉起和等待遮罩也在本页，因为「点应用」发生在这里。
 */
Item {
    id: desk

    readonly property var navWin: Window.window

    /*
     * 三个内置工具。dock 和桌面图标都从这一份数据生成，加第四个工具只改这里。
     *
     * w / h 是默认窗口大小，实际开窗时还要按工作区尺寸收一次（大屏幕上
     * 960×620 挺合适，1280×800 上再大一档就会顶到程序坞）。
     */
    readonly property var tools: [
        {
            "id": "files",
            "label": "文件管理器",
            "glyph": "folder",
            "accent": "#3B82F6",
            "w": 980,
            "h": 620
        },
        {
            "id": "terminal",
            "label": "终端",
            "glyph": "terminal",
            "accent": "#0F766E",
            "w": 840,
            "h": 540
        },
        {
            "id": "tasks",
            "label": "任务管理器",
            "glyph": "chip",
            "accent": "#8B5CF6",
            "w": 920,
            "h": 600
        }
    ]

    // ------------------------------------------------------------------
    // 壁纸：三套配色
    // ------------------------------------------------------------------
    /*
     * 换壁纸是右键菜单里唯一的纯外观选项，也是孩子第一次意识到「这台电脑
     * 是我的」的地方 —— 所以它必须真的能记住（id 存在 Settings 里）。
     *
     * 三张都刻意保持「浅」：桌面上的字是深棕、图标底座是半透明白，换成
     * 深色壁纸就得把所有文字颜色、图标底座、状态条重新配一遍 —— 那是换
     * 主题，不是换壁纸。孩子要的是「换一个天空」，不是「换一个世界」。
     *
     * 颜色写在 QML 里、设置里只存 id：改某一套的配色不用动配置文件。
     */
    readonly property var wallpapers: [
        {
            "id": "morning", "name": "晨曦",
            "sky": ["#FFF8EC", "#FFEFD8", "#FFDDB6"],
            "sunOuter": "#FFCE8A", "sunInner": "#FFC46B",
            "hillFar": "#FFE7C6", "hillMid": "#FFD9AC", "hillNear": "#F7C58F"
        },
        {
            "id": "noon", "name": "午后",
            "sky": ["#F4FBFF", "#DEF0FE", "#C6E5FA"],
            "sunOuter": "#FFECA6", "sunInner": "#FFD977",
            "hillFar": "#DEEDDD", "hillMid": "#C7E1C6", "hillNear": "#AED0AE"
        },
        {
            "id": "dusk", "name": "黄昏",
            "sky": ["#FFF2DF", "#FFDBB4", "#F8BE92"],
            "sunOuter": "#FFA166", "sunInner": "#FF8046",
            "hillFar": "#F9CDA0", "hillMid": "#F1AE80", "hillNear": "#E48F67"
        }
    ]

    readonly property var wallpaper: {
        const id = Settings.wallpaperId;
        for (let i = 0; i < desk.wallpapers.length; ++i) {
            if (desk.wallpapers[i].id === id) {
                return desk.wallpapers[i];
            }
        }
        return desk.wallpapers[0];
    }

    /// 右下角那块「点左边的图标打开工具」的说明牌。右键菜单里可以关掉，
    /// 这一项只活在本次会话里 —— 它是提示，不是设置，重启回来继续提示是对的。
    property bool showTips: true

    /*
     * 桌面目录。
     *
     * 取自 Files.places 里 glyph == "desktop" 那一条 —— 它已经是
     * QStandardPaths::DesktopLocation 换算过的结果（中文系统里真的叫「桌面」，
     * 不是 ~/Desktop）。没有这一条就返回空串，右键菜单里跟目录相关的几项
     * 会置灰：宁可不给，也不要给一个点下去报错的按钮。
     */
    readonly property string desktopDir: {
        const places = Files.places || [];
        for (let i = 0; i < places.length; ++i) {
            if (places[i].glyph === "desktop") {
                return places[i].path;
            }
        }
        return "";
    }

    /*
     * 右键落在某个桌面文件夹上时，这一对记的是那个文件夹。
     *
     * 只记路径（外加名字给对话框显示）：菜单弹出到用户点确认之间可能过去
     * 好几秒，期间目录被 watcher 重读过，行号就会指向别的东西 —— 那样删掉
     * 的会是另一个文件夹。所以动手前用 DesktopFiles.rowOf(路径) 重新换行号。
     *
     * 空串 = 现在弹的是「桌面空白处」那份菜单。
     */
    property string menuTargetPath: ""
    property string menuTargetName: ""

    // ------------------------------------------------------------------
    // 时钟：状态条右上角。10 秒刷一次就够 —— 只显示到分钟，秒针是多余的。
    // ------------------------------------------------------------------
    property string nowTime: ""
    property string nowDate: ""

    /*
     * 抽屉里的应用清单。
     *
     * 顺序 = 摆放顺序：先自家内容（孩子用得最多），再家长放行的外部应用。
     *
     * 用 JS 拼而不是写死在 AppDrawer 里：外部应用是运行期从设置里读的，
     * 家长在后台勾一个，这里要立刻多一格；把两项数据拼在一个数组里，
     * 抽屉那边就只认「一个列表」，不用区分内置/外部两套 delegate。
     *
     * 外部应用没有 glyph 名字，靠 iconName 走 image://theme/；拿不到图标时
     * DesktopIcon 会退回 glyph（这里给 "star"）+ 首字兜底，不会出现空方块。
     */
    readonly property var drawerApps: {
        const list = [
            { "label": Settings.t("banner.story"), "glyph": "book", "accent": "#8E7CFF",
              "url": "StoryHousePage.qml" },
            { "label": Settings.t("banner.media"), "glyph": "music", "accent": "#F06292",
              "url": "MediaHubPage.qml" },
            { "label": Settings.t("banner.safety"), "glyph": "shield", "accent": "#FF9F6B",
              "url": "SafetyWorldPage.qml" },
            { "label": Settings.t("banner.games"), "glyph": "gamepad", "accent": "#5AC8E8",
              "url": "GamesHubPage.qml" },
            { "label": Settings.t("banner.eye"), "glyph": "eye", "accent": "#7E57C2",
              "url": "EyeExercisePage.qml" }
        ];

        const ext = Settings.allowedApps || [];
        for (let i = 0; i < ext.length; ++i) {
            list.push({
                "label": ext[i].name || "",
                "name": ext[i].name || "",
                "glyph": "star",
                "iconName": ext[i].icon || "",
                "accent": ext[i].accent || "#4C8BF5",
                "exec": ext[i].exec || ""
            });
        }
        return list;
    }

    function tickClock() {
        const d = new Date();
        desk.nowTime = Qt.formatTime(d, "HH:mm");
        const week = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];
        desk.nowDate = week[d.getDay()] + " " + (d.getMonth() + 1) + "月" + d.getDate() + "日";
    }

    Timer {
        interval: 10000
        running: true
        repeat: true
        onTriggered: desk.tickClock()
    }

    // ------------------------------------------------------------------
    // 窗口管理
    // ------------------------------------------------------------------
    property int nextKey: 1
    property int activeKey: 0

    ListModel {
        id: openWindows
    }

    function metaOf(appId) {
        for (let i = 0; i < desk.tools.length; ++i) {
            if (desk.tools[i].id === appId) {
                return desk.tools[i];
            }
        }
        return null;
    }

    // appId → 页面组件。用函数查而不是把 Component 塞进 ListModel：
    // ListModel 的 role 只能是基础类型，存不了 Component / QObject。
    function compFor(appId) {
        if (appId === "files") {
            return fileManagerPage;
        }
        if (appId === "terminal") {
            return terminalPage;
        }
        if (appId === "tasks") {
            return taskManagerPage;
        }
        return null;
    }

    function isOpen(appId) {
        for (let i = 0; i < openWindows.count; ++i) {
            if (openWindows.get(i).appId === appId) {
                return true;
            }
        }
        return false;
    }

    function focusWindow(key) {
        desk.activeKey = key;
    }

    /*
     * 打开（或切到）一个工具。
     *
     * 已经开着就不再开第二个 —— 同一个程序开两份窗口对孩子没有意义，
     * 而且终端开两份会是两条独立的 shell，容易搞混「我刚才在哪敲的」。
     * 这里改成把它提到最前，和真实系统的 dock 行为一致。
     */
    function launch(appId) {
        for (let i = 0; i < openWindows.count; ++i) {
            const row = openWindows.get(i);
            if (row.appId === appId) {
                desk.focusWindow(row.key);
                return;
            }
        }

        const m = desk.metaOf(appId);
        if (!m) {
            return;
        }

        // 层叠摆放：每开一个就往右下错开一点，三个窗口的标题栏都露在外面，
        // 一眼能看出「开了三个」。错开到第四轮回到原点，避免一直往外跑。
        const shift = (openWindows.count % 4) * 34;
        const w = Math.min(m.w, workArea.width - 32);
        const h = Math.min(m.h, workArea.height - 24);
        const x = Math.max(8, Math.min(workArea.width - w - 8, 44 + shift));
        const y = Math.max(6, Math.min(workArea.height - h - 8, 18 + shift));

        const k = desk.nextKey++;

        openWindows.append({
            "appId": appId,
            "winTitle": m.label,
            "winGlyph": m.glyph,
            "winAccent": String(m.accent),
            "key": k,
            "spawnX": x,
            "spawnY": y,
            "spawnW": w,
            "spawnH": h
        });

        desk.activeKey = k;
    }

    function closeWindow(key) {
        for (let i = 0; i < openWindows.count; ++i) {
            if (openWindows.get(i).key === key) {
                openWindows.remove(i);
                break;
            }
        }
        if (desk.activeKey === key) {
            // 关掉当前窗口后，把焦点交给最后剩下的那个（通常就是刚被它盖住的）
            desk.activeKey = openWindows.count > 0
                    ? openWindows.get(openWindows.count - 1).key : 0;
        }
    }

    /*
     * 打开「全部应用」抽屉。
     *
     * 这里以前是 push HomePage.qml —— 整页换成一个问候语 + 天气 + 彩色横幅的
     * 页面，和桌面完全两套长相，孩子会以为点进了另一个软件。现在改成从底部
     * 升起一层抽屉，桌面还在背后（见 AppDrawer.qml 的注释）。
     */
    function openAllApps() {
        appDrawer.open = true;
    }

    /*
     * 抽屉里点了某一项。
     *
     * 先把抽屉收起来再走：不收的话，内置页面 push 上来会盖住一个还在滑回去
     * 的抽屉（露一半很怪），外部应用启动遮罩也会和抽屉叠在一起。
     * 外部应用看 exec（.desktop 的 Exec，也可能是家长填的网址，统一交给
     * AppLauncher），内置页面看 url。
     */
    function activateDrawerApp(entry) {
        if (!entry) {
            return;
        }
        appDrawer.open = false;

        if (entry.exec !== undefined && entry.exec !== "") {
            AppLauncher.launch(entry.exec, entry.name || entry.label || "");
            return;
        }
        if (entry.url && desk.navWin) {
            desk.navWin.pushPage(Qt.resolvedUrl(entry.url));
        }
    }

    /// 家长入口：先验密码，验过才进后台。和首页那颗「家长」同一个流程。
    function openParent() {
        if (!desk.navWin) {
            return;
        }
        desk.navWin.pushPage(Qt.resolvedUrl("ParentGatePage.qml"), {
            "purpose": "dashboard"
        });
    }

    // ------------------------------------------------------------------
    // 桌面右键菜单
    // ------------------------------------------------------------------

    /*
     * 菜单内容。
     *
     * 一个原则：**每一项都得真的能点、真的有用**。真桌面菜单里那些
     * 「粘贴 / 全选 / 排列图标 / 排序方式」在这里没有对应概念（我们不
     * 维护选中状态、桌面图标是自动排的），照抄过来就是一排点了没反应的
     * 灰条 —— 孩子会以为电脑坏了。少几项、但每项都灵，比长得像重要。
     *
     * 返回的是普通 JS 数组，DesktopContextMenu 只负责画。
     */
    function contextItems() {
        // 右键落在某个文件夹上：换成那个文件夹的菜单
        if (desk.menuTargetPath.length > 0) {
            return desk.itemContextItems();
        }

        const wp = [];
        for (let i = 0; i < desk.wallpapers.length; ++i) {
            const w = desk.wallpapers[i];
            wp.push({
                "action": "wallpaper:" + w.id,
                "label": w.name,
                "checked": Settings.wallpaperId === w.id
            });
        }

        // 没有桌面目录时，跟目录有关的三项统一置灰
        const hasDesk = desk.desktopDir.length > 0;

        return [
            { "action": "allApps", "label": "打开「全部应用」", "glyph": "grid" },
            { "separator": true },
            { "action": "newFolder", "label": "新建文件夹", "glyph": "plus",
              "enabled": hasDesk },
            { "action": "openDesktop", "label": "在文件管理器中打开桌面", "glyph": "folder",
              "enabled": hasDesk },
            { "action": "terminalDesktop", "label": "在终端中打开桌面", "glyph": "terminal",
              "enabled": hasDesk },
            { "separator": true },
            { "action": "wallpaper", "label": "更换壁纸", "glyph": "palette",
              "submenu": wp },
            { "action": "toggleTips", "label": "显示桌面提示", "glyph": "eye",
              "checked": desk.showTips },
            { "separator": true },
            { "action": "refresh", "label": "刷新桌面", "glyph": "refresh" },
            { "separator": true },
            { "action": "parent", "label": "家长设置…", "glyph": "guard" }
        ];
    }

    /*
     * 右键落在桌面文件夹上时的菜单。
     *
     * 和空白处那份分开，因为这里每一项都作用于**某一个**文件夹：改的是眼前
     * 这个东西，所以「打开 / 重命名 / 删除」排前面；桌面级的「新建 / 刷新」
     * 放后面当顺手的入口。真桌面也是这个排法。
     *
     * 删除只删文件夹、走回收站（FileModel::removeItem 是 rename 进
     * ~/.local/share/Trash，不是 unlink），所以「手滑删了」还能捞回来。
     * 桌面上的固定工具（文件管理器 / 终端 / 任务管理器 / 全部应用）根本
     * 不接右键，它们不是磁盘上的东西，没有「重命名」可言。
     */
    function itemContextItems() {
        return [
            { "action": "itemOpen", "label": "打开", "glyph": "folder" },
            { "separator": true },
            { "action": "itemRename", "label": "重命名", "glyph": "pencil" },
            { "action": "itemDelete", "label": "删除", "glyph": "trash" },
            { "separator": true },
            { "action": "newFolder", "label": "新建文件夹", "glyph": "plus" },
            { "action": "refresh", "label": "刷新桌面", "glyph": "refresh" }
        ];
    }

    /*
     * 在文件夹图标旁边弹出它的菜单。
     *
     * 位置取图标自身的 55% / 35% 处（不是左上角）：菜单盖住图标一角，
     * 一眼能看出「这份菜单说的是这个图标」，比弹在鼠标精确坐标更像桌面。
     */
    function showItemMenu(item, name, path) {
        desk.menuTargetName = name;
        desk.menuTargetPath = path;
        const p = item.mapToItem(desk, item.width * 0.55, item.height * 0.35);
        contextMenu.popup(p.x, p.y);
    }

    function handleContextAction(action) {
        // 先取出来再处理：动作里可能又去改这些属性（比如刷新后重新点菜单）
        const targetPath = desk.menuTargetPath;
        const targetName = desk.menuTargetName;

        if (action === "itemOpen") {
            desk.openFilesAt(targetPath);
        } else if (action === "itemRename") {
            itemDialog.askRename(targetPath, targetName);
        } else if (action === "itemDelete") {
            itemDialog.askDelete(targetPath, targetName);
        } else if (action === "allApps") {
            desk.openAllApps();
        } else if (action === "newFolder") {
            itemDialog.askCreate();
        } else if (action === "openDesktop") {
            desk.openFilesAt(desk.desktopDir);
        } else if (action === "terminalDesktop") {
            desk.openTerminalAt(desk.desktopDir);
        } else if (action === "toggleTips") {
            desk.showTips = !desk.showTips;
        } else if (action === "refresh") {
            desk.tickClock();
            DesktopFiles.refresh();
            if (desk.navWin) {
                desk.navWin.flashTip("桌面已经刷新啦");
            }
        } else if (action === "parent") {
            desk.openParent();
        } else if (action.indexOf("wallpaper:") === 0) {
            Settings.wallpaperId = action.substring(10);
            if (desk.navWin) {
                desk.navWin.flashTip("换好壁纸了");
            }
        }
    }

    /*
     * 新建文件夹走的是 itemDialog.askCreate()：**先起名、再建目录**。
     *
     * 早先的版本是「先 mkpath 一个叫『新建文件夹』的，再右键改名」，等于把
     * 命名这一步推给用户另做一次 —— 桌面上先多出一个同名图标，改完名还可能
     * 留下一个没改的。现在起名对话框里一次说清，确认后才有目录落下，取消就
     * 什么也不建（取消不该在桌面上留垃圾）。
     *
     * 建目录用的是 DesktopFiles（专门盯着桌面目录的那份模型），不是 Files：
     * Files 是文件管理器当前目录的模型，借它建文件夹会把文件管理器正在看的
     * 位置一起拽到桌面来。建完 watcher 会自己 reload，图标立刻出现。
     */

    /// 打开文件管理器并跳到 path（右键「在文件管理器中打开桌面」）。
    function openFilesAt(path) {
        if (!path) {
            return;
        }
        const err = Files.navigate(path);
        desk.launch("files");
        if (err && err.length > 0 && desk.navWin) {
            desk.navWin.flashTip(err);
        }
    }

    /// 打开终端并 cd 到 path。已经开着就直接在那条 shell 里执行。
    function openTerminalAt(path) {
        desk.launch("terminal");
        if (!path) {
            return;
        }
        // 路径里可能有空格或中文，交给 shell 之前用单引号包起来；
        // 路径本身若带单引号，按 shell 的规矩拆成 '\''。
        // 不用正则（/'/g）：QML 里正则和字符串引号混在一行，读的人容易数错。
        const safe = "'" + path.split("'").join("'\\''") + "'";
        Term.runWhenReady("cd " + safe);
    }

    // ==================================================================
    // 1. 壁纸
    // ==================================================================
    Rectangle {
        anchors.fill: parent

        // 颜色来自 desk.wallpaper：右键「更换壁纸」改 Settings.wallpaperId，
        // 这里的绑定会自动重算，三套配色的过渡是瞬时切换（不做渐变淡入：
        // 壁纸淡入的那半秒里，桌面图标会浮在两张壁纸中间，很怪）。
        gradient: Gradient {
            GradientStop { position: 0.00; color: desk.wallpaper.sky[0] }
            GradientStop { position: 0.45; color: desk.wallpaper.sky[1] }
            GradientStop { position: 1.00; color: desk.wallpaper.sky[2] }
        }
    }

    // 偏右上的太阳。两层同心圆，外层当光晕、内层当本体 ——
    // 直接画一个大圆会像一颗贴在纸上的球，两层才像「发光的」。
    Rectangle {
        x: parent.width * 0.62
        y: -parent.width * 0.09
        width: parent.width * 0.30
        height: width
        radius: width / 2
        color: desk.wallpaper.sunOuter
        opacity: 0.34
    }

    Rectangle {
        x: parent.width * 0.70
        y: -parent.width * 0.04
        width: parent.width * 0.16
        height: width
        radius: width / 2
        color: desk.wallpaper.sunInner
        opacity: 0.42
    }

    // 远处的山：Canvas 画三层，越靠下越深，做出空气透视
    Canvas {
        id: hills

        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        height: Math.max(200, parent.height * 0.34)
        renderStrategy: Canvas.Cooperative

        /*
         * Canvas 不会因为「里面读到的属性」变了就自己重画 —— onPaint 只认
         * 显式的 requestPaint()。所以把壁纸 id 抄成一个属性，靠它的变化事件
         * 触发重绘；直接读 desk.wallpaper.hillFar 的话，换壁纸后山还是旧颜色。
         */
        property string tone: desk.wallpaper.id
        onToneChanged: requestPaint()

        onPaint: {
            const ctx = hills.getContext("2d");
            if (!ctx) {
                return;
            }
            ctx.reset();
            const w = width;
            const h = height;

            // 第一层：最远、最浅
            ctx.beginPath();
            ctx.moveTo(0, h);
            ctx.lineTo(0, h * 0.62);
            ctx.quadraticCurveTo(w * 0.16, h * 0.20, w * 0.34, h * 0.56);
            ctx.quadraticCurveTo(w * 0.50, h * 0.88, w * 0.68, h * 0.46);
            ctx.quadraticCurveTo(w * 0.84, h * 0.10, w, h * 0.50);
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fillStyle = desk.wallpaper.hillFar;
            ctx.fill();

            // 第二层：稍微靠近、稍微深一点，峰谷与第一层错开
            ctx.beginPath();
            ctx.moveTo(0, h);
            ctx.lineTo(0, h * 0.82);
            ctx.quadraticCurveTo(w * 0.22, h * 0.44, w * 0.44, h * 0.78);
            ctx.quadraticCurveTo(w * 0.66, h * 1.06, w * 0.82, h * 0.70);
            ctx.quadraticCurveTo(w * 0.92, h * 0.54, w, h * 0.66);
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fillStyle = desk.wallpaper.hillMid;
            ctx.fill();

            // 第三层：最近的一道缓坡，压住画面底部
            ctx.beginPath();
            ctx.moveTo(0, h);
            ctx.lineTo(0, h * 0.92);
            ctx.quadraticCurveTo(w * 0.40, h * 0.74, w * 0.74, h * 0.90);
            ctx.quadraticCurveTo(w * 0.90, h * 0.97, w, h * 0.90);
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fillStyle = desk.wallpaper.hillNear;
            ctx.fill();
        }

        onWidthChanged: requestPaint()
        onHeightChanged: requestPaint()
    }

    // 两朵慢慢飘的云。动画周期很长（60 秒走一趟），目的是「活着」而不是
    // 吸引注意力 —— 桌面上的动态一旦快起来，孩子就会盯着看而不去用。
    Rectangle {
        width: 190
        height: 44
        radius: 22
        color: "#FFFFFF"
        opacity: 0.55
        y: hills.y * 0.34

        SequentialAnimation on x {
            loops: Animation.Infinite
            NumberAnimation { from: -200; to: desk.width + 40; duration: 72000; easing.type: Easing.Linear }
        }
    }

    Rectangle {
        width: 130
        height: 32
        radius: 16
        color: "#FFFFFF"
        opacity: 0.42
        y: hills.y * 0.12

        SequentialAnimation on x {
            loops: Animation.Infinite
            NumberAnimation { from: desk.width * 0.55; to: -160; duration: 96000; easing.type: Easing.Linear }
        }
    }

    /*
     * 桌面图标。
     *
     * 用 Grid（列优先）而不是原来的 Column：桌面目录里可能有孩子自己建的
     * 文件夹，多出来的图标要往**右**长第二列，而不是一直往下钻到程序坞
     * 底下看不见 —— 真桌面的图标也是先铺满一列再开下一列。
     * rows 按可用高度算：窗口矮的时候一列只放得下四个，正好是固定工具的
     * 数量，桌面文件夹从第二列开始。
     */
    Grid {
        id: desktopIcons

        x: 20
        y: topBar.height + 22
        spacing: 12
        z: 2

        flow: Grid.TopToBottom
        // 132 = 程序坞（74 + 底边 16）+ 图标到底边留的 42
        rows: Math.max(1, Math.floor((desk.height - y - 132) / 116))

        /*
         * 右键菜单开着的时候禁掉图标。
         *
         * HoverHandler 不吃鼠标，所以全屏的菜单层拦不住「鼠标划过下面的图标
         * 让它放大」—— 菜单开着、图标在背后一张张弹起来，很乱。enabled: false
         * 会让 HoverHandler 和 TapHandler 一起停掉，外观不变（DesktopIcon 不按
         * enabled 改颜色），菜单一收起立刻恢复。
         */
        enabled: !contextMenu.open

        Repeater {
            model: desk.tools

            DesktopIcon {
                required property var modelData

                label: modelData.label
                glyph: modelData.glyph
                accent: modelData.accent

                onActivated: desk.launch(modelData.id)
            }
        }

        // 「全部应用」入口。桌面只放工具，故事屋 / 游戏乐园 / 安全学堂 / 眼保健操
        // 和外部应用都在抽屉里 —— 和真电脑一样，桌面上摆的是常用的，
        // 其余的进「开始菜单」找。
        DesktopIcon {
            label: "全部应用"
            glyph: "grid"
            accent: "#8A7565"
            onActivated: desk.openAllApps()
        }

        /*
         * 桌面目录里的文件夹。
         *
         * 只显示文件夹，不显示文件：文件要按类型配图标、双击要决定「用哪个
         * 程序打开」，那是文件管理器的活。文件夹只有一件事可做 —— 进去看看，
         * 而我们有现成的文件管理器。这也让右键「新建文件夹」有了落点：
         * 建完立刻在这里出现一个图标，孩子看得见结果。
         *
         * 没有桌面目录时 DesktopFiles 会停在家目录，所以这里必须再判断一次
         * isDir —— 不能只靠「模型里有什么」。
         */
        Repeater {
            model: DesktopFiles

            DesktopIcon {
                id: folderIcon

                required property string name
                required property string filePath
                required property bool isDir

                // 两道条件缺一不可：isDir 过滤掉文件；desktopDir 为空时
                // DesktopFiles 会停在家目录（构造函数默认），不拦住的话
                // 家目录里的一堆文件夹会跑到桌面上来。
                visible: isDir && desk.desktopDir.length > 0
                label: name
                glyph: "folder"
                accent: "#E0A23C"

                onActivated: desk.openFilesAt(filePath)

                // 右键：重命名 / 删除 / 打开。传图标自己进去，菜单才能弹在
                // 图标边上；菜单只记路径，不记行号（见 menuTargetPath 的注释）。
                onContextRequested: desk.showItemMenu(folderIcon, name, filePath)
            }
        }
    }

    // 右下角一块淡淡的提示牌，第一次进桌面时告诉孩子怎么用。
    // 没有任何交互，纯粹是「说明书」，所以做成半透明不抢注意力。
    Rectangle {
        z: 2
        anchors.right: parent.right
        anchors.bottom: dock.top
        anchors.rightMargin: 34
        anchors.bottomMargin: 18
        width: tips.implicitWidth + 36
        height: tips.implicitHeight + 26
        radius: 16
        color: "#40FFFFFF"
        border.width: 1
        border.color: "#4DFFFFFF"
        visible: desk.showTips && openWindows.count === 0

        Text {
            id: tips

            anchors.centerIn: parent
            text: "点左边的图标打开工具\n窗口可以拖动，右上角能放大"
            font.pixelSize: 13
            lineHeight: 1.5
            color: "#8A7565"
        }
    }

    // ==================================================================
    // 3. 窗口工作区
    //
    // 单独一层而不是把窗口直接挂在根上：最大化要铺满「去掉状态条和程序坞」
    // 的那块矩形，给窗口一个尺寸确定的 parent 最省事 —— DesktopWindow 的
    // toggleMaximize() 用的就是 parent.width / parent.height。
    // ==================================================================
    Item {
        id: workArea

        anchors.top: topBar.bottom
        anchors.left: parent.left
        anchors.right: parent.right
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 106
        anchors.leftMargin: 8
        anchors.rightMargin: 8
        z: 5

        Repeater {
            model: openWindows

            DesktopWindow {
                id: winItem

                required property int index
                required property int key
                required property string appId
                required property string winTitle
                required property string winGlyph
                required property string winAccent
                required property real spawnX
                required property real spawnY
                required property real spawnW
                required property real spawnH

                x: spawnX
                y: spawnY
                width: spawnW
                height: spawnH

                title: winTitle
                glyph: winGlyph
                accent: winAccent
                page: desk.compFor(appId)
                activeWindow: desk.activeKey === key
                // 当前窗口压在最上面；其余按打开顺序叠。
                // 不用「点一次 +1」的计数器：计数会溢出，而且关窗后不回收。
                z: desk.activeKey === key ? 400 : 100 + index

                onRequestActivate: desk.focusWindow(winItem.key)
                onRequestClose: winItem.playClose()

                // 关闭时先播一段 110ms 的淡出再删，直接 remove 会「啪」地消失，
                // 孩子会以为程序崩了。
                function playClose() {
                    exitAnim.start();
                }

                ParallelAnimation {
                    id: exitAnim

                    NumberAnimation {
                        target: winItem
                        property: "opacity"
                        to: 0
                        duration: 110
                    }
                    NumberAnimation {
                        target: winItem
                        property: "scale"
                        to: 0.98
                        duration: 110
                    }
                    onFinished: desk.closeWindow(winItem.key)
                }
            }
        }
    }

    // ==================================================================
    // 3.5 桌面右键（空白处）
    //
    // 单独一层 MouseArea，只认右键，z 压在桌面图标（2）**之下**、壁纸之上：
    //   · 右键落在文件夹图标上 —— 图标自己的 TapHandler 先接住，弹的是
    //     「打开 / 重命名 / 删除」那份菜单，不会掉到这里来；
    //   · 右键落在固定工具上 —— 它们没有右键处理，事件继续往下走，弹桌面菜单；
    //   · 右键落在窗口里 —— 窗口在 z 5，事件在那一层就被窗口自己的控件接走了；
    //   · 只声明 Qt.RightButton，所以左键完全不经过它，图标照常单击打开。
    //     （MouseArea 对「没声明接受的按钮」会 ignore，事件继续往下传。）
    // ==================================================================
    MouseArea {
        anchors.fill: parent
        z: 1
        acceptedButtons: Qt.RightButton

        // 用 onPressed 而不是 onClicked：右键菜单在真桌面上是「按下就出来」，
        // 等松手才弹会有一拍延迟；而且按下后如果手抖挪了两像素，clicked
        // 就不触发了 —— 菜单干脆不出来。
        onPressed: (mouse) => {
            // 抽屉展开时右键：不弹菜单。抽屉本身是模态的一块，在它上面再叠
            // 一层菜单，两个浮层抢焦点，点哪儿都像没反应。
            if (appDrawer.open) {
                return;
            }
            // 空白处 = 「桌面」这份菜单。清掉图标目标，否则会把上一次那个
            // 文件夹的菜单又弹一遍。
            desk.menuTargetPath = "";
            desk.menuTargetName = "";
            contextMenu.popup(mouse.x, mouse.y);
        }
    }

    // ==================================================================
    // 3.6 右键菜单本体
    //
    // z 1000：压过窗口（≤400）、抽屉（890）、顶栏和程序坞（900），但仍然
    // 低于外部应用的启动遮罩（1200）—— 遮罩出来的时候，屏幕上不该还有
    // 一张可以点的菜单。
    // ==================================================================
    DesktopContextMenu {
        id: contextMenu

        z: 1000
        items: desk.contextItems()

        onTriggered: (action) => desk.handleContextAction(action)

        // 在菜单外面又点了一次右键：换个位置重开。真桌面就是这个行为 ——
        // 菜单跟着鼠标走，不用先点一下把旧的关掉。这里要顺手清掉图标目标：
        // 菜单外面是桌面空白处，弹的应该是「桌面」那份，不是刚才那个文件夹的。
        onContextRequested: (x, y) => {
            desk.menuTargetPath = "";
            desk.menuTargetName = "";
            contextMenu.popup(x, y);
        }
    }

    // ==================================================================
    // 3.7 新建 / 重命名 / 删除 的小对话框
    //
    // 三个操作都落在磁盘上，所以要挡住整页、要一次明确的确认：
    //   · 新建：先起名、再建目录。名字预填「新建文件夹」并全选，直接敲字就
    //     能替换掉；点取消什么都没建（不给桌面留一个待改名的空壳）。
    //   · 重命名：输入框预填原名、全选，打开就能直接打新的（改名的常规操作）；
    //   · 删除：只给「取消 / 放回收站」，按钮上写清后果 —— 删除走的是
    //     FileModel::removeItem，也就是 ~/.local/share/Trash，不是真的抹掉，
    //     家长还能从回收站找回来。
    //
    // z 1100：在右键菜单（1000）之上 —— 菜单已经收起，但它淡出的那一帧
    // 还在，对话框必须压过去；低于外部应用的启动遮罩（1200）。
    // ==================================================================
    Item {
        id: itemDialog

        anchors.fill: parent
        z: 1100
        visible: mode.length > 0

        property string mode: ""      // "create" | "rename" | "delete"
        property string path: ""
        property string draft: ""
        // 名字不合规时的一句话提醒，显示在输入框下面；一改字就清掉
        property string hint: ""

        // 需要打字的那两种模式（新建 / 改名）共用同一个输入框
        readonly property bool typing: mode === "create" || mode === "rename"

        function askCreate() {
            mode = "create";
            path = desk.desktopDir;
            draft = "新建文件夹";
            hint = "";
            // 等输入框真正可见再抢焦点：模式和文本都刚变，这一帧还没布局好，
            // forceActiveFocus 会落空（重命名当初就踩过这个）。
            Qt.callLater(function () {
                nameBox.takeFocus(true);
            });
        }

        function askRename(targetPath, currentName) {
            mode = "rename";
            path = targetPath;
            draft = currentName;
            hint = "";
            Qt.callLater(function () {
                nameBox.takeFocus(true);
            });
        }

        function askDelete(targetPath, currentName) {
            mode = "delete";
            path = targetPath;
            draft = currentName;
            hint = "";
        }

        function close() {
            mode = "";
            path = "";
            draft = "";
            hint = "";
        }

        /*
         * 新建：名字先过一遍，过了才真的建目录。
         *
         * 和重名撞车**不**悄悄变成「名字 (2)」（makeFolderAt 内部是这么兜底
         * 的，连点两下时有用，但在这里是「我明明起了名字，结果出来另一个」）。
         * 对话框开着、输入框就在眼前，让用户自己换个名字比背着他改名好。
         */
        function commitCreate() {
            const name = draft.trim();
            if (name.length === 0) {
                hint = "先给它起个名字吧";
                nameBox.takeFocus(false);
                return;
            }
            if (name.indexOf("/") >= 0) {
                hint = "名字里不能有斜杠";
                nameBox.takeFocus(false);
                return;
            }

            const dir = desk.desktopDir;
            if (dir.length === 0) {
                close();
                if (desk.navWin) {
                    desk.navWin.flashTip("找不到桌面目录，先在文件管理器里看看");
                }
                return;
            }

            // 已经有一个同名的：就停在对话框里，别建出「名字 (2)」
            const full = (dir.charAt(dir.length - 1) === "/" ? dir : dir + "/") + name;
            if (DesktopFiles.rowOf(full) >= 0) {
                hint = "桌面上已经有一个叫「" + name + "」的了，换个名字吧";
                nameBox.takeFocus(false);
                return;
            }

            const err = DesktopFiles.makeFolderAt(dir, name);
            if (err.length > 0) {
                hint = err;
                return;
            }
            close();
            if (desk.navWin) {
                desk.navWin.flashTip("建好了「" + name + "」");
            }
        }

        function confirm() {
            if (mode === "create") {
                commitCreate();
                return;
            }
            if (path.length === 0) {
                close();
                return;
            }
            // 重新换行号：菜单弹出到这里可能已经过了几秒，行号早就不作数了。
            const row = DesktopFiles.rowOf(path);
            if (row < 0) {
                close();
                if (desk.navWin) {
                    desk.navWin.flashTip("这个文件夹已经不在了");
                }
                return;
            }

            const renaming = (mode === "rename");
            const err = renaming ? DesktopFiles.renameItem(row, draft)
                                 : DesktopFiles.removeItem(row);
            close();
            if (desk.navWin) {
                desk.navWin.flashTip(err.length > 0
                                     ? err
                                     : (renaming ? "改好名字了" : "放进回收站了"));
            }
        }

        // 遮罩：点外面 = 取消。右键也一起吃掉，否则会穿到桌面上再弹一张菜单。
        Rectangle {
            anchors.fill: parent
            color: "#593A2C1F"

            TapHandler {
                acceptedButtons: Qt.LeftButton | Qt.RightButton
                onTapped: itemDialog.close()
            }
        }

        Rectangle {
            id: dialogCard

            anchors.centerIn: parent
            width: 400
            height: dialogColumn.implicitHeight + 46
            radius: 22
            color: "#FFFDF8"
            border.width: 1
            border.color: "#EBDCC8"

            Rectangle {
                anchors.fill: parent
                anchors.margins: -6
                z: -1
                radius: parent.radius + 6
                color: "#1F000000"
            }

            ColumnLayout {
                id: dialogColumn

                anchors.fill: parent
                anchors.margins: 24
                spacing: 12

                Text {
                    Layout.fillWidth: true
                    text: itemDialog.mode === "create" ? "新文件夹叫什么？"
                          : (itemDialog.mode === "rename" ? "给它起个新名字"
                                                          : "要删掉它吗？")
                    font.pixelSize: 19
                    font.weight: Font.Bold
                    color: "#4A3B32"
                }

                Text {
                    Layout.fillWidth: true
                    visible: itemDialog.mode === "create"
                    text: "名字起好了才会建出来，桌面上马上就能看到它。"
                    font.pixelSize: 13
                    lineHeight: 1.4
                    color: "#8A7565"
                    wrapMode: Text.WordWrap
                }

                Text {
                    Layout.fillWidth: true
                    visible: itemDialog.mode === "delete"
                    text: "「" + itemDialog.draft + "」会被放进回收站，\n家长可以从回收站把它找回来。"
                    font.pixelSize: 13
                    lineHeight: 1.4
                    color: "#8A7565"
                    wrapMode: Text.WordWrap
                }

                TextInputBox {
                    id: nameBox

                    Layout.fillWidth: true
                    Layout.topMargin: 2
                    visible: itemDialog.typing
                    text: itemDialog.typing ? itemDialog.draft : ""
                    placeholder: "文件夹名字"
                    fontSize: 15
                    onEdited: (content) => {
                        itemDialog.draft = content;
                        // 一改字就把上一次的抱怨收掉：提示留在那儿会像新的错误
                        itemDialog.hint = "";
                    }
                }

                // 名字不合规 / 撞名时的提醒。占一行位置会撑高卡片，所以只在
                // 真有问题时出现（ColumnLayout 会自己重排）。
                Text {
                    Layout.fillWidth: true
                    visible: itemDialog.hint.length > 0
                    text: itemDialog.hint
                    font.pixelSize: 12
                    color: "#D8452F"
                    wrapMode: Text.WordWrap
                }

                RowLayout {
                    Layout.fillWidth: true
                    Layout.topMargin: 8
                    spacing: 10

                    Item {
                        Layout.fillWidth: true
                        implicitHeight: 1
                    }

                    // 取消：次要按钮，描边不填色
                    Rectangle {
                        Layout.preferredWidth: 92
                        Layout.preferredHeight: 40
                        radius: 14
                        color: cancelHover.hovered ? "#F3EADF" : "transparent"
                        border.width: 1
                        border.color: "#E3D3BF"

                        Text {
                            anchors.centerIn: parent
                            text: "取消"
                            font.pixelSize: 15
                            color: "#7A6759"
                        }

                        HoverHandler {
                            id: cancelHover
                        }

                        TapHandler {
                            acceptedButtons: Qt.LeftButton
                            onTapped: itemDialog.close()
                        }
                    }

                    // 确认：删除用警示红，新建 / 改名用品牌橙 —— 两件事严重
                    // 程度不一样，长得一样会让人手快按错。
                    Rectangle {
                        Layout.preferredWidth: 108
                        Layout.preferredHeight: 40
                        radius: 14
                        color: (itemDialog.mode === "delete")
                               ? (okHover.hovered ? "#D8452F" : "#E2603D")
                               : (okHover.hovered ? "#E08B2D" : "#EBA640")

                        Text {
                            anchors.centerIn: parent
                            text: itemDialog.mode === "delete" ? "放回收站"
                                  : (itemDialog.mode === "create" ? "建好了" : "改好了")
                            font.pixelSize: 15
                            font.weight: Font.DemiBold
                            color: "white"
                        }

                        HoverHandler {
                            id: okHover
                        }

                        TapHandler {
                            acceptedButtons: Qt.LeftButton
                            onTapped: itemDialog.confirm()
                        }
                    }
                }
            }
        }

        // 键盘也能走完：回车确认、Esc 取消。Shortcut 比 TextEdit 先拿到键，
        // 所以在改名框里按回车是「提交」，不会变成插入一个换行。
        Shortcut {
            sequence: "Return"
            enabled: itemDialog.visible
            onActivated: itemDialog.confirm()
        }

        Shortcut {
            sequence: "Enter"
            enabled: itemDialog.visible
            onActivated: itemDialog.confirm()
        }

        Shortcut {
            sequence: "Esc"
            enabled: itemDialog.visible
            onActivated: itemDialog.close()
        }
    }

    // ==================================================================
    // 4. 「全部应用」抽屉
    //
    // z 压在顶栏/程序坞（900）下面、窗口（≤400）上面：遮罩把桌面和窗口压暗，
    // 顶栏和程序坞留在最前面 —— 抽屉升起来的时候，「家长」和程序坞照样能点。
    // 详见图纸 AppDrawer.qml 的头注释。
    // ==================================================================
    AppDrawer {
        id: appDrawer

        z: 890
        apps: desk.drawerApps
        // 形参必须显式声明：靠「信号参数自动注入」的写法在 Qt 6 里已废弃，
        // 日志会刷一行 Injection of parameters into signal handlers is deprecated
        onActivated: (entry) => desk.activateDrawerApp(entry)
    }

    /*
     * 拉起外部应用时的等待遮罩。
     *
     * 这段原来在 HomePage 里；抽屉接管「点应用」之后，启动就发生在本页，
     * 遮罩也得跟过来，否则点完图标什么反馈都没有（外部应用起来要一两秒）。
     * z 高于一切：这期间屏幕上不该还有别的东西在动。
     */
    Rectangle {
        id: launchingOverlay

        anchors.fill: parent
        z: 1200
        visible: AppLauncher.running
        color: "#EEFFF8EE"

        ColumnLayout {
            anchors.centerIn: parent
            spacing: 18

            BusyIndicator {
                Layout.alignment: Qt.AlignHCenter
                Layout.preferredWidth: 56
                Layout.preferredHeight: 56
                running: launchingOverlay.visible
            }

            Text {
                Layout.alignment: Qt.AlignHCenter
                text: "正在打开 " + AppLauncher.runningName
                font.pixelSize: 23
                font.weight: Font.DemiBold
                color: "#4A3B32"
            }

            Text {
                Layout.alignment: Qt.AlignHCenter
                text: "玩完记得回来哦"
                font.pixelSize: 15
                color: "#9B8574"
            }
        }
    }

    // ==================================================================
    // 5. 顶部状态条
    // ==================================================================
    Rectangle {
        id: topBar

        z: 900
        anchors.top: parent.top
        anchors.left: parent.left
        anchors.right: parent.right
        height: 46

        gradient: Gradient {
            GradientStop { position: 0.0; color: "#4DFFFFFF" }
            GradientStop { position: 1.0; color: "#00FFFFFF" }
        }

        // 吃掉落在状态条上的右键。不吃的话事件会穿到下面那层桌面右键，
        // 在孩子点「家长」旁边时弹出一张桌面菜单，位置和场合都不对。
        TapHandler {
            acceptedButtons: Qt.RightButton
        }

        RowLayout {
            anchors.fill: parent
            anchors.leftMargin: 20
            anchors.rightMargin: 18
            spacing: 10

            Rectangle {
                Layout.preferredWidth: 26
                Layout.preferredHeight: 26
                radius: 13
                color: "#FFFFFF"

                GlyphIcon {
                    anchors.centerIn: parent
                    name: "bear"
                    width: 22
                    height: 22
                }
            }

            Text {
                text: "小朋友的电脑"
                font.pixelSize: 14
                font.weight: Font.DemiBold
                color: "#4A3B32"
            }

            Item {
                Layout.fillWidth: true
            }

            /*
             * 天气：只剩状态条里的一个小胶囊。
             *
             * 原来首页有一整条带逐小时预报的卡片（WeatherCard.qml），首页并进
             * 桌面后那条卡片就没了去处 —— 但天气本身不能凭空消失。桌面上要的
             * 是「一眼看到几度」，逐小时属于「想看才看」，所以这里只留
             * 图标 + 温度，完整卡片留给 HomePage（启动兜底页）继续用。
             *
             * 家长在后台关掉天气、或者没有数据时整块隐藏，不留空位。
             */
            RowLayout {
                Layout.alignment: Qt.AlignVCenter
                spacing: 5
                visible: Settings.weatherEnabled && Weather.available

                GlyphIcon {
                    Layout.preferredWidth: 16
                    Layout.preferredHeight: 16
                    name: Weather.glyph
                    // 统一用状态条这套棕，不按天气换色：这条上已经有时钟和
                    // 剩余时间两块，再来一个彩色图标会显得乱。
                    color: "#8A6A3A"
                }

                Text {
                    text: Weather.tempText
                    font.pixelSize: 13
                    font.weight: Font.DemiBold
                    color: "#6B5A4C"
                }
            }

            Text {
                text: desk.nowDate + "  " + desk.nowTime
                font.pixelSize: 13
                color: "#7A6759"
            }

            // 剩余时间。
            //
            // 这块原来是首页那颗橙色胶囊，桌面变主页之后**不能丢**：孩子要在
            // 第一眼就看得到「今天还能玩多久」，时间快用完时才有心理准备；
            // 家长也靠它一眼判断要不要进后台加时长。做成窄胶囊，够一行放下
            // 「还能玩 25:00」，不和右上角那颗「家长」抢位置。
            Rectangle {
                Layout.preferredHeight: 30
                Layout.preferredWidth: timeChip.implicitWidth + 28
                radius: 15
                color: ScreenTime.lockedOut ? "#FFD9D2" : "#FFE0B2"
                border.width: 1
                border.color: ScreenTime.lockedOut ? "#F5B7B1" : "#FFCC94"

                RowLayout {
                    id: timeChip

                    anchors.centerIn: parent
                    spacing: 6

                    GlyphIcon {
                        Layout.preferredWidth: 14
                        Layout.preferredHeight: 14
                        name: "hourglass"
                        color: ScreenTime.lockedOut ? "#C0392B" : "#E65100"
                    }

                    Text {
                        text: ScreenTime.lockedOut
                              ? "今天的时间用完啦"
                              : ("还能玩 " + ScreenTime.remainingText)
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                        color: ScreenTime.lockedOut ? "#C0392B" : "#E65100"
                    }
                }
            }

            // 家长入口。
            //
            // 这个位置原来是「回主页」——桌面成了主页以后它就没事可做了
            // （点了还是这一页）。正好留给家长：右上角、够显眼但不刺眼，
            // 孩子看得到、进不去。
            //
            // 交互和首页那颗「家长」完全一样：先走 ParentGatePage 验密码
            // （purpose = dashboard），验过才进家长后台。别在这里做成「直接
            // 进后台」或者「长按 3 秒」之类的隐藏手势 —— 家长换个鼠标就没辙，
            // 而孩子迟早会试出来。
            Rectangle {
                Layout.preferredWidth: parentRow.implicitWidth + 28
                Layout.preferredHeight: 30
                radius: 15
                color: parentHover.hovered ? "#FFFFFF" : "#D9FFFFFF"
                border.width: 1
                border.color: "#66FFFFFF"

                RowLayout {
                    id: parentRow

                    anchors.centerIn: parent
                    spacing: 6

                    // 小盾牌：一眼看出「这是大人用的」，比只写「家长」更明确
                    GlyphIcon {
                        Layout.preferredWidth: 14
                        Layout.preferredHeight: 14
                        name: "guard"
                        color: "#8A7565"
                    }

                    Text {
                        id: parentText

                        text: "家长"
                        font.pixelSize: 13
                        font.weight: Font.DemiBold
                        color: "#4A3B32"
                    }
                }

                HoverHandler {
                    id: parentHover
                }

                TapHandler {
                    onTapped: desk.openParent()
                }
            }
        }
    }

    // ==================================================================
    // 6. 底部程序坞
    // ==================================================================
    Rectangle {
        id: dock

        z: 900
        anchors.horizontalCenter: parent.horizontalCenter
        anchors.bottom: parent.bottom
        anchors.bottomMargin: 16
        width: dockRow.implicitWidth + 30
        height: 74
        radius: 24
        color: "#D9FFFFFF"
        border.width: 1
        border.color: "#73FFFFFF"

        // 和状态条一样：程序坞上的右键不该弹桌面菜单
        TapHandler {
            acceptedButtons: Qt.RightButton
        }

        // 投影：坞是浮在壁纸上的，没有阴影会和背景糊在一起
        Rectangle {
            anchors.fill: parent
            anchors.margins: -2
            z: -1
            radius: parent.radius + 2
            color: "#14000000"
        }

        Row {
            id: dockRow

            anchors.centerIn: parent
            spacing: 8

            Repeater {
                model: desk.tools

                DockButton {
                    required property var modelData

                    glyph: modelData.glyph
                    accent: modelData.accent
                    tip: modelData.label
                    running: desk.isOpen(modelData.id)

                    onActivated: desk.launch(modelData.id)
                }
            }

            Rectangle {
                width: 1
                height: 32
                anchors.verticalCenter: parent.verticalCenter
                color: "#26000000"
            }

            DockButton {
                glyph: "grid"
                accent: "#8A7565"
                tip: "全部应用"
                onActivated: desk.openAllApps()
            }
        }
    }

    // ==================================================================
    // 三个工具的页面（懒加载：真的打开窗口时才实例化）
    // ==================================================================
    Component {
        id: fileManagerPage

        FileManagerPage {}
    }

    Component {
        id: terminalPage

        TerminalPage {}
    }

    Component {
        id: taskManagerPage

        TaskManagerPage {}
    }

    // ==================================================================
    // 计时：屏幕上这块时间归本页管
    //
    // 这段原来在 HomePage 里。现在 HomePage 只剩启动兜底，平时根本不实例化，
    // 计时交给它会出现「今天一直待在桌面，时间却一点没扣」。
    // 桌面是栈底、开机就在，起停放在这里才靠得住。
    // ==================================================================
    Connections {
        target: AppLauncher

        function onRunningChanged() {
            // 外部应用占着屏幕时暂停计时：那段时间算在那个应用上，
            // 但总账是同一本，所以这里只是暂停结束后的自动恢复点。
            if (AppLauncher.running) {
                ScreenTime.pause();
            } else {
                Kiosk.toFront();
                ScreenTime.start();
            }
        }

        /*
         * 外部应用没起来（Exec 写错、程序被卸载、家长填的网址打不开）时
         * 说一句。原来这条在 HomePage 里，抽屉接管启动之后必须跟过来 ——
         * 否则点完图标，遮罩退掉、什么都没发生，孩子只会一直点。
         */
        function onLaunchFailed(reason) {
            if (desk.navWin) {
                desk.navWin.flashNavError(reason);
            }
        }
    }

    Connections {
        target: ScreenTime

        function onLimitReached() {
            // 只推一次：桌面常驻，HomePage 之类被弹走的页面已经不管这事了，
            // 不会出现两层锁定页叠在一起。
            if (desk.navWin) {
                desk.navWin.pushPage(Qt.resolvedUrl("LockoutPage.qml"));
            }
        }
    }

    /*
     * 启动收尾：先校一次时钟，再看要不要开始计时。
     *
     * 注意：这个文件里 **只能有这一个** Component.onCompleted。同一个对象对
     * 同一个属性赋两次值，QML 只给一行 `Property value set multiple times`，
     * 看着像无害告警，实测却是整页都没建起来 —— StackView 拿不到初始页，
     * 开机就是一片空窗口（踩过一次）。以后要加启动逻辑，写进这里，
     * 别在文件别处再开一个。
     */
    Component.onCompleted: {
        tickClock();

        // 引导还没走完时，这一页只是垫在引导盖层下面（见 Main.qml），
        // 那时候不该开始扣时间。
        if (Settings.onboardingDone) {
            ScreenTime.start();
        }
    }
}
