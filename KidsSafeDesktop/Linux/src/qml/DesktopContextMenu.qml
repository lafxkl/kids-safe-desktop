import QtQuick
import QtQuick.Layouts

/*
 * 桌面右键菜单。
 *
 * 形状照着真桌面的右键菜单做：分组之间一条淡分隔线、每项左侧一个图标、
 * 有勾选项、有带子菜单的项、靠近屏幕边缘时自动翻转不越界、点别处或按 Esc
 * 收起。差别只有配色 —— 整套界面是暖奶油色（#FFF8EC 壁纸 + 深棕字），
 * 抄一张 KDE 深色菜单会像在纸上贴了一块黑胶布。
 *
 * 为什么不用 QtQuick.Controls 的 Menu：
 *   1. Menu 会自己开一个 Popup 层，z 序跟着 overlay 走，我们要它压在窗口
 *      （z 400）和顶栏（z 900）之上、又不盖住启动遮罩（z 1200），自己管更省事；
 *   2. 子菜单的开合时机这些细节，自己写反而比改 Popup 的默认行为更短。
 *
 * 用法（见 DesktopPage.qml）：
 *   menu.items = [{ action, label, glyph, enabled, checked, submenu }, { separator: true }]
 *   menu.popup(x, y)            // 相对本组件的坐标
 *   onTriggered: (action) => …  // 菜单已经自己收起了，外面只管做事
 *
 * 子菜单只支持一层。桌面右键没有「二级下面还有三级」的需求，真做递归会让
 * 定位和 hover 判定复杂好几倍，收益为零。
 *
 * 子菜单用**点击**展开而不是悬停：悬停展开要处理「鼠标跨过父行右边界的
 * 那一帧」，父行 hover 变 false → 子菜单消失 → 里面的 hover 也失效，
 * 表现为子菜单疯狂闪烁。点击展开没有这个边界问题，对还在练鼠标的孩子
 * 也更稳（悬停要求停在一条 34px 高的细带子上）。
 */
Item {
    id: menu

    /// 菜单项数组，见头注释。改这个属性会立刻重排（高度是按它算的）。
    property var items: []

    /// 打开 / 收起。外部只改这一个，动画和可见性自己跟上。
    property bool open: false

    /// 当前展开的子菜单属于哪一项（存 action）。空串 = 都收起。
    property string openSubAction: ""

    /// 弹出位置（相对本组件，也就是整个桌面）。popup() 会写这两个值。
    property real anchorX: 0
    property real anchorY: 0

    /// 用户点了某一项。菜单已收起，动作由调用方执行。
    signal triggered(string action)
    /// 在菜单外面又点了一次右键 —— 请在新位置重新弹出。
    signal contextRequested(real x, real y)

    anchors.fill: parent

    /*
     * 收起时要等淡出跑完才让开（visible 绑 opacity 阈值），不能直接把
     * visible 设成 open：那样收起动画会被截断，而且一块透明的全屏 Item
     * 留在桌面上会吃掉鼠标 —— 最难查的一类 bug。
     */
    visible: open || opacity > 0.001
    opacity: open ? 1 : 0
    scale: open ? 1 : 0.985
    transformOrigin: Item.TopLeft

    Behavior on opacity {
        NumberAnimation { duration: open ? 90 : 70; easing.type: Easing.OutCubic }
    }
    Behavior on scale {
        NumberAnimation { duration: 110; easing.type: Easing.OutCubic }
    }

    onOpenChanged: {
        if (!open) {
            openSubAction = "";
        }
    }

    // ---- 尺寸：改这里就能整体变胖变瘦 ----
    readonly property int itemHeight: 34
    readonly property int subItemHeight: 31
    readonly property int panelWidth: 236
    readonly property int subPanelWidth: 168
    readonly property int padX: 7          // 面板内左右留白
    readonly property int padY: 6

    readonly property real contentHeight: {
        let h = padY * 2;
        for (let i = 0; i < items.length; ++i) {
            h += items[i].separator ? 9 : itemHeight;
        }
        return h;
    }

    /*
     * 贴边翻转。
     *
     * 横向夹取、纵向翻转：菜单本身就有 300 多像素高，在屏幕下半部分右键时
     * 夹取会让它整个盖住鼠标，翻转才是人预期的 —— 菜单从鼠标上方长出来。
     */
    readonly property real panelX: Math.max(8, Math.min(anchorX, width - panelWidth - 8))
    readonly property real panelY: {
        if (anchorY + contentHeight + 8 <= height) {
            return anchorY;
        }
        return Math.max(8, anchorY - contentHeight);
    }

    function popup(x, y) {
        anchorX = x;
        anchorY = y;
        openSubAction = "";
        open = true;
    }

    function dismiss() {
        open = false;
    }

    function fire(action) {
        open = false;
        triggered(action);
    }

    // Esc 收起。用 Shortcut 而不是 Keys：菜单不该抢键盘焦点 —— 抢了以后，
    // 收起菜单时终端窗口里那条光标就没了，孩子得再点一下才能继续打字。
    Shortcut {
        sequence: "Esc"
        enabled: menu.open
        onActivated: menu.dismiss()
    }

    // ------------------------------------------------------------------
    // 点菜单外面：左键收起，右键在新位置重开
    // ------------------------------------------------------------------
    MouseArea {
        anchors.fill: parent
        acceptedButtons: Qt.LeftButton | Qt.RightButton
        onPressed: (mouse) => {
            if (mouse.button === Qt.RightButton) {
                menu.contextRequested(mouse.x, mouse.y);
            } else {
                menu.dismiss();
            }
        }
    }

    // ------------------------------------------------------------------
    // 面板
    // ------------------------------------------------------------------
    Rectangle {
        id: panel

        x: Math.round(menu.panelX)
        y: Math.round(menu.panelY)
        width: menu.panelWidth
        height: menu.contentHeight
        radius: 12
        color: "#FDFAF4"
        border.width: 1
        border.color: "#E6DCCB"

        // 两层投影：大而淡的一层做「浮起来」，小而深的一层压住边缘
        Rectangle {
            anchors.fill: parent
            anchors.margins: -10
            z: -2
            radius: parent.radius + 10
            color: "#12000000"
        }

        Rectangle {
            anchors.fill: parent
            anchors.margins: -3
            z: -1
            radius: parent.radius + 3
            color: "#1F000000"
        }

        // 吞掉落在面板留白处的点击，否则会穿到下面那层「点外面收起」
        TapHandler {
            acceptedButtons: Qt.LeftButton | Qt.RightButton
        }

        Column {
            id: rows

            anchors.fill: parent
            anchors.topMargin: menu.padY
            anchors.bottomMargin: menu.padY
            anchors.leftMargin: menu.padX
            anchors.rightMargin: menu.padX
            spacing: 0

            Repeater {
                model: menu.items

                delegate: Item {
                    id: row

                    required property var modelData

                    readonly property bool isSeparator: modelData.separator === true
                    readonly property bool usable: !isSeparator && modelData.enabled !== false
                    readonly property bool isChecked: !isSeparator && modelData.checked === true
                    readonly property bool hasSub: !isSeparator
                                                     && (modelData.submenu || []).length > 0
                    readonly property bool subOpen: hasSub
                                                    && menu.openSubAction === modelData.action

                    // 展开子菜单的这行压在同列其他行上面，否则子菜单会被
                    // 后面的行盖掉一半。
                    z: subOpen ? 10 : 0

                    width: rows.width
                    height: isSeparator ? 9 : menu.itemHeight

                    // ---- 分隔线 ----
                    Rectangle {
                        anchors.verticalCenter: parent.verticalCenter
                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.leftMargin: 4
                        anchors.rightMargin: 4
                        height: 1
                        visible: row.isSeparator
                        color: "#1A4A3B32"
                    }

                    // ---- 高亮底 ----
                    Rectangle {
                        anchors.fill: parent
                        radius: 7
                        visible: !row.isSeparator
                        color: row.usable ? "#F1E5D3" : "transparent"
                        opacity: (rowHover.hovered || row.subOpen) && row.usable ? 1 : 0

                        Behavior on opacity {
                            NumberAnimation { duration: 90 }
                        }
                    }

                    // ---- 一行内容 ----
                    RowLayout {
                        anchors.fill: parent
                        anchors.leftMargin: 9
                        anchors.rightMargin: 10
                        spacing: 9
                        visible: !row.isSeparator

                        // 图标槽固定 15px：没有图标的项（子菜单里的壁纸名之类）
                        // 文字也能和上面几行对齐，不会一列菜单里参差不齐
                        Item {
                            Layout.preferredWidth: 15
                            Layout.preferredHeight: 15
                            Layout.alignment: Qt.AlignVCenter

                            GlyphIcon {
                                anchors.fill: parent
                                name: row.modelData.glyph || ""
                                visible: (row.modelData.glyph || "").length > 0
                                color: row.usable ? "#7A6759" : "#C3B5A6"
                            }
                        }

                        Text {
                            Layout.fillWidth: true
                            Layout.alignment: Qt.AlignVCenter
                            text: row.modelData.label || ""
                            font.pixelSize: 14
                            color: row.usable ? "#4A3B32" : "#B5A697"
                            elide: Text.ElideRight
                        }

                        Text {
                            Layout.alignment: Qt.AlignVCenter
                            visible: row.isChecked
                            text: "✓"
                            font.pixelSize: 14
                            font.weight: Font.Bold
                            color: row.usable ? "#E08B2D" : "#C3B5A6"
                        }

                        Text {
                            Layout.alignment: Qt.AlignVCenter
                            visible: row.hasSub
                            text: "›"
                            font.pixelSize: 16
                            color: row.usable ? "#9B8A7B" : "#C3B5A6"
                        }
                    }

                    HoverHandler {
                        id: rowHover
                        enabled: !row.isSeparator

                        onHoveredChanged: {
                            if (hovered && row.hasSub) {
                                hoverOpen.restart();
                            } else {
                                hoverOpen.stop();
                            }
                        }
                    }

                    /*
                     * 悬停 380ms 自动展开子菜单（真桌面就是这样）。
                     *
                     * 只做「展开」、不做「离开就收起」：鼠标一挪开就把子菜单
                     * 收掉的话，孩子从父行移到子菜单中间手抖一下，目标就没了。
                     * 收起交给「点别处 / Esc / 点了子菜单里的项」。
                     */
                    Timer {
                        id: hoverOpen
                        interval: 380

                        onTriggered: {
                            if (rowHover.hovered && row.hasSub) {
                                menu.openSubAction = row.modelData.action || "";
                            }
                        }
                    }

                    TapHandler {
                        acceptedButtons: Qt.LeftButton
                        enabled: row.usable

                        onTapped: {
                            if (row.hasSub) {
                                // 有子菜单：点一下只是「打开它」，不执行动作。
                                // 已经是打开状态就不再切换成关闭 —— 悬停已经把
                                // 它展开了，这时再点一下却收起来，人会以为点错了。
                                menu.openSubAction = row.modelData.action || "";
                            } else {
                                menu.fire(row.modelData.action || "");
                            }
                        }
                    }

                    // ---------------- 子菜单 ----------------
                    Item {
                        id: sub

                        visible: row.subOpen
                        z: 20
                        width: menu.subPanelWidth
                        height: subColumn.implicitHeight + menu.padY * 2 + 2

                        /*
                         * 默认贴在父行右侧（和父行重叠 6px，视觉上是连着的）；
                         * 右边放不下就翻到左侧。纵向尽量对齐父行顶部，但底部
                         * 不够时整体上移 —— 否则最后一项的子菜单会掉出屏幕。
                         */
                        x: (menu.panelX + menu.panelWidth + menu.subPanelWidth + 8 > menu.width)
                           ? -menu.subPanelWidth + 6
                           : row.width - 6
                        y: {
                            const wanted = -menu.padY;
                            const bottom = menu.panelY + menu.padY + row.y + wanted + height;
                            if (bottom + 8 <= menu.height) {
                                return wanted;
                            }
                            return Math.max(-(row.height - 6),
                                            menu.height - 8 - height - menu.panelY
                                            - menu.padY - row.y);
                        }

                        Rectangle {
                            anchors.fill: parent
                            radius: 10
                            color: "#FDFAF4"
                            border.width: 1
                            border.color: "#E6DCCB"

                            Rectangle {
                                anchors.fill: parent
                                anchors.margins: -8
                                z: -1
                                radius: parent.radius + 8
                                color: "#16000000"
                            }

                            Column {
                                id: subColumn

                                anchors.fill: parent
                                anchors.margins: menu.padY
                                spacing: 0

                                Repeater {
                                    model: row.modelData.submenu || []

                                    delegate: Rectangle {
                                        id: subRow

                                        required property var modelData

                                        readonly property bool usable: modelData.enabled !== false

                                        width: subColumn.width
                                        height: menu.subItemHeight
                                        radius: 6
                                        color: subHover.hovered && usable ? "#F1E5D3" : "transparent"

                                        Text {
                                            anchors.verticalCenter: parent.verticalCenter
                                            anchors.left: parent.left
                                            anchors.leftMargin: 10
                                            anchors.right: checkText.left
                                            anchors.rightMargin: 6
                                            text: subRow.modelData.label || ""
                                            // font.pixelSize 是整型。写 13.5 会让整个
                                            // 组件「Invalid property assignment: int
                                            // expected」，引用它的桌面页跟着整页建不起来
                                            // （现象是开机白屏、退回全部应用）。
                                            font.pixelSize: 14
                                            color: subRow.usable ? "#4A3B32" : "#B5A697"
                                            elide: Text.ElideRight
                                        }

                                        Text {
                                            id: checkText

                                            anchors.verticalCenter: parent.verticalCenter
                                            anchors.right: parent.right
                                            anchors.rightMargin: 10
                                            visible: subRow.modelData.checked === true
                                            text: "✓"
                                            font.pixelSize: 13
                                            font.weight: Font.Bold
                                            color: "#E08B2D"
                                        }

                                        HoverHandler {
                                            id: subHover
                                        }

                                        TapHandler {
                                            acceptedButtons: Qt.LeftButton
                                            enabled: subRow.usable
                                            onTapped: menu.fire(subRow.modelData.action || "")
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
