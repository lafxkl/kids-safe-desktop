import QtQuick
import QtQuick.Layouts
import QtQuick.Controls
import QtQuick.Window
import KidsSafe 1.0
import "OralGenerator.js" as Oral

/*
 * 口算练习：出题 → 作答 → 即时批改 → 成绩与错题回顾。
 *
 * 对应 Windows 端的 OralPracticePage + OralPracticeViewModel，逻辑逐条对齐：
 *   · 答对 +10 分，答错或不答都记进错题本；
 *   · 一题的答案判对后锁定，防止连点「确定」刷分；
 *   · 没输入的题按「未作答」记错题，而不是悄悄跳过。
 *
 * 与 C# 的两处不同，都是有意的：
 *   1. 输入走自绘数字键盘，不依赖系统软键盘 —— 儿童桌面上多半是鼠标或触摸屏，
 *      弹出系统输入法会盖住半个页面，还得家长帮着收；
 *      同时保留一个可编辑的输入框，接物理键盘的家庭可以直接敲数字和回车。
 *   2. 没有「±」以外的负号需求：一～四年级的题保证不出负数（见 OralGenerator.js），
 *      但按钮仍然留着 —— 初一以上的题接进来时就不用再改这层。
 */
Item {
    id: page

    readonly property var navWin: Window.window

    // 由 LearnWorldPage 通过 pushPage 注入
    property int grade: 1
    property int count: 8
    property string topic: Oral.TopicAll

    // ---- 运行状态 ----
    property var deck: []
    property int index: 0
    property int score: 0
    property int correct: 0
    property bool finished: false

    /// 本题已答对：锁定输入与「确定」，只等「下一题」。
    property bool locked: false
    property string input: ""
    property string feedback: ""
    property bool feedbackOk: false
    property bool showAnswer: false
    property string correctText: ""

    /// 错题：{ expr, correct, your }
    property var wrongs: []

    property double startedAt: 0
    property int elapsedSec: 0
    property string resultText: ""

    readonly property var current: (deck.length > 0 && index < deck.length) ? deck[index] : null
    readonly property string gradeName: Oral.gradeTitle(grade)

    // ── 生命周期 ────────────────────────────────────────────────
    Component.onCompleted: start()

    function start() {
        deck = Oral.generate(grade, topic, count);
        index = 0;
        score = 0;
        correct = 0;
        wrongs = [];
        finished = false;
        resultText = "";
        startedAt = Date.now();
        loadCurrent();
    }

    function loadCurrent() {
        locked = false;
        input = "";
        feedback = "";
        feedbackOk = false;
        showAnswer = false;
        correctText = "";
        speakCurrent();
    }

    function submit() {
        if (locked || finished || !current) {
            return;
        }

        const text = String(input).replace(/−/g, "-").replace(/。/g, ".").trim();
        if (text.length === 0) {
            feedback = "先写一个数字吧～";
            feedbackOk = false;
            return;
        }
        const val = Number(text);
        if (isNaN(val)) {
            feedback = "只能写数字哦～";
            feedbackOk = false;
            return;
        }

        // 与 C# 相同的容差：题面是整数，但五年级起会有小数，先按 1e-4 判等
        if (Math.abs(val - current.answer) < 0.0001) {
            correct += 1;
            score += 10;
            locked = true;
            feedbackOk = true;
            feedback = "答对啦！🌟";
            Speech.say("真棒");
        } else {
            feedbackOk = false;
            feedback = "再想想～ 正确答案在下面哦";
            showAnswer = true;
            correctText = "正确答案：" + Oral.answerText(current);
            Speech.say("不对哦");
        }
    }

    function next() {
        if (finished || !current) {
            return;
        }

        // 没答对（答错或没答）记进错题本 —— 与 C# 一致
        if (!locked) {
            wrongs = wrongs.concat([{
                expr: current.expr,
                correct: Oral.answerText(current),
                your: input.trim().length ? input.trim() : "（未作答）"
            }]);
        }

        index += 1;
        if (index >= deck.length) {
            finish();
            return;
        }
        loadCurrent();
    }

    function finish() {
        finished = true;
        elapsedSec = Math.max(0, Math.round((Date.now() - startedAt) / 1000));

        const total = deck.length;
        const acc = total === 0 ? 0 : Math.round(100 * correct / total);
        if (correct === total) {
            resultText = "🎉 全对啦！你是口算小状元！";
        } else if (acc >= 80) {
            resultText = "🌟 很棒！再练练就能全对！";
        } else {
            resultText = "💪 不错哦，多练习会更厉害！";
        }
        Speech.say(correct === total ? "全对啦，真厉害" : "做完了，正确率" + acc + "%");
    }

    function replay() {
        start();
    }

    function setTopic(t) {
        if (topic === t) {
            return;
        }
        topic = t;
        start();
    }

    function tapKey(k) {
        if (locked || finished) {
            return;
        }
        if (k === "del") {
            input = input.slice(0, -1);
        } else if (k === "sign") {
            input = input.startsWith("-") ? input.slice(1) : "-" + input;
        } else {
            // 只允许一个负号、最多 6 位：答案最大是四位数相乘（99999），够用且不会撑爆卡片
            if (input.length >= 6) {
                return;
            }
            input = input === "0" ? String(k) : input + k;
        }
    }

    // ── 朗读 ────────────────────────────────────────────────────

    /// 0..9999 转中文（「105」→「一百零五」）。
    function toZh(n) {
        const d = "零一二三四五六七八九";
        if (n === 0) {
            return "零";
        }
        const th = Math.floor(n / 1000);
        const h = Math.floor((n % 1000) / 100);
        const t = Math.floor((n % 100) / 10);
        const o = n % 10;

        let s = "";
        if (th > 0) {
            s += d[th] + "千";
        }
        if (h > 0) {
            s += d[h] + "百";
        } else if (th > 0 && (t > 0 || o > 0)) {
            s += "零";
        }
        if (t > 0) {
            // 「12」读十二，不读「一十二」；但 110 要读「一百一十」，所以百位以上保留「一」
            s += (t === 1 && th === 0 && h === 0) ? "十" : d[t] + "十";
        } else if (h > 0 && o > 0) {
            s += "零";
        }
        if (o > 0) {
            s += d[o];
        }
        return s;
    }

    /// 算式转口语：「(12 + 30) × 7 = ?」→「括号十二加三十括号乘七等于多少」。
    function speakExpr(expr) {
        const num = [];
        function flush() {
            if (num.length === 0) {
                return;
            }
            const t = num.join("");
            const text = t.indexOf(".") >= 0
                ? t.split(".").map(function (part, i) {
                      return i === 0 ? toZh(parseInt(part, 10)) : "点" + part.split("").map(function (c) {
                          return "零一二三四五六七八九"[parseInt(c, 10)];
                      }).join("");
                  }).join("")
                : toZh(parseInt(t, 10));
            parts.push(text);
            num.length = 0;
        }

        const parts = [];
        let prev = " ";
        for (let i = 0; i < expr.length; i++) {
            const ch = expr.charAt(i);
            if ((ch >= "0" && ch <= "9") || ch === ".") {
                num.push(ch);
                prev = ch;   // 必须更新：否则「1005 - 8」的减号会被当成负号读「负」
                continue;
            }
            flush();
            switch (ch) {
            case " ": break;
            case "+": parts.push("加"); break;
            case "-":
                // 「-」在操作数后面读「减」，在开头读「负」
                parts.push(/[0-9)²³]/.test(prev) ? "减" : "负");
                break;
            case "×": parts.push("乘"); break;
            case "÷": parts.push("除以"); break;
            case "=": parts.push("等于"); break;
            case "?": parts.push("多少"); break;
            case "(": parts.push("括号"); break;
            case ")": parts.push("括号"); break;
            default: parts.push(ch); break;
            }
            if (ch !== " ") {
                prev = ch;
            }
        }
        flush();
        return parts.join(" ");
    }

    function speakCurrent() {
        if (!current || !Speech.available) {
            return;
        }
        Speech.say(speakExpr(current.expr));
    }

    // ── 界面 ────────────────────────────────────────────────────
    Backdrop {
        anchors.fill: parent
    }

    Flickable {
        anchors.fill: parent
        anchors.margins: 26
        contentWidth: width
        contentHeight: content.implicitHeight
        clip: true
        boundsBehavior: Flickable.StopAtBounds

        ColumnLayout {
            id: content

            width: parent.width
            spacing: 14

            // ---- 顶栏 ----
            RowLayout {
                Layout.fillWidth: true
                spacing: 14

                Rectangle {
                    Layout.preferredWidth: backLabel2.implicitWidth + 36
                    Layout.preferredHeight: 48
                    radius: 24
                    color: "#FFFFFF"
                    border.color: "#F2E1CD"
                    border.width: 1

                    Text {
                        id: backLabel2

                        anchors.centerIn: parent
                        text: "‹ " + Settings.t("common.back")
                        font.pixelSize: 17
                        font.weight: Font.DemiBold
                        color: "#7A6759"
                    }

                    TapHandler {
                        onTapped: page.navWin.popPage()
                    }
                }

                Text {
                    text: page.gradeName + " · 口算练习"
                    font.pixelSize: 24
                    font.weight: Font.Bold
                    color: "#4A3B32"
                }

                Item {
                    Layout.fillWidth: true
                }

                Rectangle {
                    Layout.preferredWidth: 108
                    Layout.preferredHeight: 44
                    radius: 22
                    color: "#FFF3E0"

                    Text {
                        anchors.centerIn: parent
                        text: "⭐ " + page.score
                        font.pixelSize: 17
                        font.weight: Font.Bold
                        color: "#E65100"
                    }
                }
            }

            // ================= 练习中 =================
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 14
                visible: !page.finished

                // 进度
                Text {
                    Layout.leftMargin: 6
                    text: page.current
                          ? "第 " + (page.index + 1) + " / " + page.deck.length + " 题 · " + page.current.category
                          : ""
                    font.pixelSize: 16
                    color: "#0277BD"
                }

                // 题型 chips
                RowLayout {
                    spacing: 8

                    Repeater {
                        model: [
                            { "label": "全部", "value": "all" },
                            { "label": "加法", "value": "add" },
                            { "label": "减法", "value": "sub" },
                            { "label": "乘法", "value": "mul" },
                            { "label": "除法", "value": "div" },
                            { "label": "混合", "value": "mixed" }
                        ]

                        Rectangle {
                            required property var modelData

                            Layout.preferredWidth: chipLabel.implicitWidth + 30
                            Layout.preferredHeight: 40
                            radius: 20
                            color: page.topic === modelData.value ? "#29B6F6" : "#FFFFFF"
                            border.color: page.topic === modelData.value ? "#29B6F6" : "#F2E1CD"
                            border.width: 1

                            Text {
                                id: chipLabel

                                anchors.centerIn: parent
                                text: modelData.label
                                font.pixelSize: 15
                                font.weight: Font.DemiBold
                                color: page.topic === modelData.value ? "white" : "#7A6759"
                            }

                            TapHandler {
                                onTapped: page.setTopic(modelData.value)
                            }
                        }
                    }
                }

                // 题目卡
                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 268
                    radius: 26
                    color: "#FFFFFF"
                    border.color: "#B3E5FC"
                    border.width: 1

                    ColumnLayout {
                        anchors.centerIn: parent
                        width: parent.width - 48
                        spacing: 14

                        Text {
                            Layout.fillWidth: true
                            text: page.current ? page.current.expr : ""
                            font.pixelSize: 46
                            font.weight: Font.Bold
                            color: "#01579B"
                            horizontalAlignment: Text.AlignHCenter
                            wrapMode: Text.WrapAtWordBoundaryOrAnywhere
                        }

                        RowLayout {
                            Layout.fillWidth: true
                            spacing: 10

                            TextField {
                                id: answerField

                                Layout.fillWidth: true
                                Layout.preferredHeight: 60
                                font.pixelSize: 32
                                horizontalAlignment: TextInput.AlignHCenter
                                placeholderText: "点下面写答案"
                                text: page.input
                                enabled: !page.locked

                                // 物理键盘直接输入；同时写回 page.input，
                                // 这样点「确定」和敲回车走的是同一条判定。
                                onTextEdited: page.input = text
                                onAccepted: page.submit()
                                Component.onCompleted: forceActiveFocus()
                            }

                            // 负数开关：一～四年级用不到，留着是为了将来接初一以上
                            Rectangle {
                                Layout.preferredWidth: 62
                                Layout.preferredHeight: 60
                                radius: 18
                                color: "#E1F5FE"

                                Text {
                                    anchors.centerIn: parent
                                    text: "±"
                                    font.pixelSize: 26
                                    font.weight: Font.Bold
                                    color: "#0277BD"
                                }

                                TapHandler {
                                    onTapped: page.tapKey("sign")
                                }
                            }
                        }

                        Text {
                            Layout.fillWidth: true
                            visible: page.feedback.length > 0
                            text: page.feedback
                            font.pixelSize: 20
                            font.weight: Font.Bold
                            color: page.feedbackOk ? "#2E7D32" : "#E53935"
                            horizontalAlignment: Text.AlignHCenter
                        }

                        Text {
                            Layout.fillWidth: true
                            visible: page.showAnswer
                            text: page.correctText
                            font.pixelSize: 18
                            color: "#E53935"
                            horizontalAlignment: Text.AlignHCenter
                        }
                    }
                }

                // 数字键盘：3 列 × 4 行，最后一格是确定
                GridLayout {
                    Layout.alignment: Qt.AlignHCenter
                    columns: 3
                    columnSpacing: 10
                    rowSpacing: 10

                    Repeater {
                        model: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "ok"]

                        Rectangle {
                            required property var modelData

                            Layout.preferredWidth: 96
                            Layout.preferredHeight: 54
                            radius: 16
                            color: modelData === "ok"
                                   ? (page.locked ? "#C8E6C9" : "#43A047")
                                   : (modelData === "del" ? "#FFE0B2" : "#FFFFFF")
                            border.width: 1
                            border.color: modelData === "ok" ? "transparent" : "#EFE3D4"

                            GlyphIcon {
                                anchors.centerIn: parent
                                visible: modelData === "del"
                                width: 24
                                height: 24
                                name: "back"
                                color: "#E65100"
                            }

                            Text {
                                anchors.centerIn: parent
                                visible: modelData !== "del"
                                text: modelData === "ok" ? "确定" : modelData
                                font.pixelSize: modelData === "ok" ? 20 : 26
                                font.weight: Font.DemiBold
                                color: modelData === "ok" ? "white" : "#4A3B32"
                            }

                            TapHandler {
                                onTapped: {
                                    if (modelData === "ok") {
                                        page.submit();
                                    } else {
                                        page.tapKey(modelData);
                                    }
                                }
                            }
                        }
                    }
                }

                // 读题 / 下一题
                RowLayout {
                    Layout.fillWidth: true
                    spacing: 14

                    Rectangle {
                        Layout.preferredWidth: 110
                        Layout.preferredHeight: 58
                        radius: 22
                        color: Speech.available ? "#FFB300" : "#EDE3D6"

                        Text {
                            anchors.centerIn: parent
                            text: Speech.available ? "🔊 读题" : "无语音"
                            font.pixelSize: 17
                            color: Speech.available ? "white" : "#A99C8D"
                        }

                        TapHandler {
                            onTapped: page.speakCurrent()
                        }
                    }

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 58
                        radius: 22
                        color: "#29B6F6"

                        Text {
                            anchors.centerIn: parent
                            text: "下一题 ➡️"
                            font.pixelSize: 21
                            font.weight: Font.DemiBold
                            color: "white"
                        }

                        TapHandler {
                            onTapped: page.next()
                        }
                    }
                }
            }

            // ================= 成绩报告 =================
            ColumnLayout {
                Layout.fillWidth: true
                spacing: 14
                visible: page.finished

                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: 236
                    radius: 26
                    color: "#FFFFFF"
                    border.color: "#B3E5FC"
                    border.width: 1

                    ColumnLayout {
                        anchors.centerIn: parent
                        width: parent.width - 48
                        spacing: 10

                        Text {
                            Layout.fillWidth: true
                            text: page.resultText
                            font.pixelSize: 26
                            font.weight: Font.Bold
                            color: "#0277BD"
                            horizontalAlignment: Text.AlignHCenter
                            wrapMode: Text.WrapAtWordBoundaryOrAnywhere
                        }

                        Text {
                            Layout.fillWidth: true
                            text: "共 " + page.deck.length + " 题，答对 " + page.correct + " 题"
                            font.pixelSize: 20
                            color: "#5D4037"
                            horizontalAlignment: Text.AlignHCenter
                        }

                        Text {
                            Layout.fillWidth: true
                            text: "正确率 " + (page.deck.length === 0 ? 0 : Math.round(100 * page.correct / page.deck.length)) + "%"
                            font.pixelSize: 22
                            font.weight: Font.Bold
                            color: "#2E7D32"
                            horizontalAlignment: Text.AlignHCenter
                        }

                        Text {
                            Layout.fillWidth: true
                            text: "⭐ " + page.score + "　⏱ 用时 " + page.elapsedSec + " 秒"
                            font.pixelSize: 18
                            color: "#E65100"
                            horizontalAlignment: Text.AlignHCenter
                        }
                    }
                }

                // 错题回顾
                Rectangle {
                    Layout.fillWidth: true
                    Layout.preferredHeight: wrongCol.childrenRect.height + 40
                    visible: page.wrongs.length > 0
                    radius: 22
                    color: "#FFF3E0"

                    ColumnLayout {
                        id: wrongCol

                        anchors.left: parent.left
                        anchors.right: parent.right
                        anchors.top: parent.top
                        anchors.margins: 20
                        spacing: 8

                        Text {
                            text: "📋 错题回顾"
                            font.pixelSize: 20
                            font.weight: Font.Bold
                            color: "#E65100"
                        }

                        Repeater {
                            model: page.wrongs

                            Rectangle {
                                required property var modelData

                                Layout.fillWidth: true
                                Layout.preferredHeight: 76
                                radius: 14
                                color: "#FFFFFF"
                                border.color: "#FFCCBC"
                                border.width: 1

                                ColumnLayout {
                                    anchors.fill: parent
                                    anchors.margins: 12
                                    spacing: 2

                                    Text {
                                        text: modelData.expr
                                        font.pixelSize: 18
                                        font.weight: Font.Bold
                                        color: "#5D4037"
                                    }

                                    Text {
                                        text: "正确答案：" + modelData.correct + "　　你的答案：" + modelData.your
                                        font.pixelSize: 14
                                        color: "#8D6E63"
                                        elide: Text.ElideRight
                                        Layout.fillWidth: true
                                    }
                                }
                            }
                        }
                    }
                }

                RowLayout {
                    Layout.fillWidth: true
                    spacing: 14

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 58
                        radius: 22
                        color: "#43A047"

                        Text {
                            anchors.centerIn: parent
                            text: "🔄 再来一组"
                            font.pixelSize: 20
                            font.weight: Font.DemiBold
                            color: "white"
                        }

                        TapHandler {
                            onTapped: page.replay()
                        }
                    }

                    Rectangle {
                        Layout.fillWidth: true
                        Layout.preferredHeight: 58
                        radius: 22
                        color: "#9575CD"

                        Text {
                            anchors.centerIn: parent
                            text: "↩ 换个年级"
                            font.pixelSize: 20
                            font.weight: Font.DemiBold
                            color: "white"
                        }

                        TapHandler {
                            onTapped: page.navWin.popPage()
                        }
                    }
                }
            }
        }
    }

    // 键盘输入后把焦点还给输入框，避免点完软键盘要点两次才能继续打字
    onInputChanged: {
        if (answerField.text !== input) {
            answerField.text = input;
        }
    }
}
