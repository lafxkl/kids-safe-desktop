.pragma library

/*
 * 口算出题器 —— KidsSafeShared/Models/OralTraining.cs 的 1:1 移植。
 *
 * 只搬一～四年级：C# 端五年级起改由 SQL 题库供题（小数 / 分数 / 有理数 / 方程），
 * Linux 版还没有那套题库，硬出题只会把「初二」的标签贴在四年级算式上，
 * 所以调用方只会传 1..4，其它年级由界面自己灰掉并说明原因。
 *
 * 与 C# 一致的两条硬约束：
 *   1. 答案在出题时就用手算好的表达式算出来，之后不再解析字符串
 *      （「(12 + 30) × 7」这种带括号的式子，靠正则拆运算符迟早出错）；
 *   2. 减法一律保证被减数 ≥ 减数，除法一律有余数不超过除数，
 *      小学一～四年级不出现负数与假分数。
 */

var Grade1 = 1;
var Grade2 = 2;
var Grade3 = 3;
var Grade4 = 4;

var TopicAll = "all";
var TopicAdd = "add";
var TopicSub = "sub";
var TopicMul = "mul";
var TopicDiv = "div";
var TopicMixed = "mixed";

function rint(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
}

function gradeTitle(g) {
    switch (g) {
    case 1: return "一年级";
    case 2: return "二年级";
    case 3: return "三年级";
    case 4: return "四年级";
    case 5: return "五年级";
    case 6: return "六年级";
    case 7: return "初一";
    case 8: return "初二";
    case 9: return "初三";
    default: return "一年级";
    }
}

// ── 一～四年级的题型表 ──────────────────────────────────────
//
// 每组是一个 { cat, gen }：cat 是显示给孩子的题型（也用于筛选题型），
// gen() 返回 { expr, ans, rem }，rem 为 null 表示整除。
function kindsFor(grade) {
    switch (grade) {
    case 1:
        return [
            { cat: "加法", gen: add20 },
            { cat: "加法", gen: add100nc },
            { cat: "减法", gen: sub20 },
            { cat: "减法", gen: sub100nb }
        ];
    case 2:
        return [
            { cat: "加法", gen: addCarry },
            { cat: "减法", gen: subCarry },
            { cat: "乘法", gen: mulTable },
            { cat: "除法", gen: divTable },
            { cat: "除法", gen: divRem },
            { cat: "混合", gen: mix2AddMul },
            { cat: "混合", gen: mix2MulAdd },
            { cat: "混合", gen: mix2MulSub },
            { cat: "混合", gen: mix2DivAdd }
        ];
    case 3:
        return [
            { cat: "加法", gen: addBig },
            { cat: "减法", gen: subBig },
            { cat: "乘法", gen: mulDigit },
            { cat: "乘法", gen: mul2x2 },
            { cat: "除法", gen: div1DigitExact },
            { cat: "除法", gen: div1DigitRem },
            { cat: "混合", gen: mix3ParenMul },
            { cat: "混合", gen: mix3AddMul }
        ];
    case 4:
        return [
            { cat: "加法", gen: addBig },
            { cat: "减法", gen: subBig },
            { cat: "乘法", gen: mul3x2 },
            { cat: "除法", gen: div2DigitExact },
            { cat: "除法", gen: div2DigitRem },
            { cat: "混合", gen: mix4ParenMul },
            { cat: "混合", gen: mix4ParenSubMul },
            { cat: "混合", gen: mix4MulSub },
            { cat: "混合", gen: mix4AddMul },
            { cat: "混合", gen: mix4DivAdd }
        ];
    default:
        // 调用方不该走到这里；真走到了也给一组能做的一年级题，别抛异常
        return [
            { cat: "加法", gen: add20 },
            { cat: "减法", gen: sub20 }
        ];
    }
}

function matchesTopic(cat, topic) {
    if (!topic || topic === TopicAll) {
        return true;
    }
    switch (topic) {
    case TopicAdd: return cat.indexOf("加法") >= 0;
    case TopicSub: return cat.indexOf("减法") >= 0;
    case TopicMul: return cat === "乘法";
    case TopicDiv: return cat.indexOf("除法") >= 0;
    case TopicMixed: return cat === "混合";
    default: return true;
    }
}

/// 出一套题。grade 1..4，topic 见常量，count 建议 6/8/10。
function generate(grade, topic, count) {
    const kinds = kindsFor(grade);
    const has = kinds.some(function (k) { return matchesTopic(k.cat, topic); });
    const pool = has
        ? kinds.filter(function (k) { return matchesTopic(k.cat, topic); })
        : kinds;   // 「三年级没有纯加法」这类空筛选退回全表，至少能出题

    const list = [];
    for (let i = 0; i < count; i++) {
        const kind = pool[rint(0, pool.length - 1)];
        const r = kind.gen();
        list.push({
            expr: r.expr,
            answer: r.ans,
            category: kind.cat,
            rem: r.rem         // null 或整数
        });
    }
    return list;
}

/// 正确结果的可读形式（含「余 N」）。
function answerText(p) {
    if (p.rem === null || p.rem === undefined) {
        return String(p.answer);
    }
    return p.answer + " 余 " + p.rem;
}

// ── 一年级：20 以内 + 100 以内不进位 / 不借位 ────────────────
function add20() {
    const a = rint(1, 19);
    const b = rint(1, 20 - a);
    return { expr: a + " + " + b + " = ?", ans: a + b, rem: null };
}

function add100nc() {
    const t1 = rint(1, 8), o1 = rint(0, 9);
    const t2 = rint(1, 9 - t1), o2 = rint(0, 9 - o1);
    const a = 10 * t1 + o1, b = 10 * t2 + o2;
    return { expr: a + " + " + b + " = ?", ans: a + b, rem: null };
}

function sub20() {
    const a = rint(2, 20);
    const b = rint(1, a);
    return { expr: a + " - " + b + " = ?", ans: a - b, rem: null };
}

function sub100nb() {
    const ta = rint(1, 9), oa = rint(0, 9);
    const tb = rint(0, ta);
    const ob = tb < ta ? rint(0, 9) : rint(0, oa);
    const a = 10 * ta + oa, b = 10 * tb + ob;
    return { expr: a + " - " + b + " = ?", ans: a - b, rem: null };
}

// ── 二年级：100 以内进退位、表内乘除、有余数、两步混合 ──────
function addCarry() {
    const a = rint(10, 89);
    const b = rint(10, 100 - a);
    return { expr: a + " + " + b + " = ?", ans: a + b, rem: null };
}

function subCarry() {
    const a = rint(20, 99);
    const b = rint(11, a - 1);
    return { expr: a + " - " + b + " = ?", ans: a - b, rem: null };
}

function mulTable() {
    const a = rint(2, 9), b = rint(2, 9);
    return { expr: a + " × " + b + " = ?", ans: a * b, rem: null };
}

function divTable() {
    const q = rint(2, 9), b = rint(2, 9);
    return { expr: (q * b) + " ÷ " + b + " = ?", ans: q, rem: null };
}

function divRem() {
    const divisor = rint(2, 9), q = rint(1, 9);
    const rem = rint(1, divisor - 1);
    return { expr: (divisor * q + rem) + " ÷ " + divisor + " = ?", ans: q, rem: rem };
}

function mix2AddMul() {
    const a = rint(2, 9), b = rint(2, 9), c = rint(1, 20);
    return { expr: a + " × " + b + " + " + c + " = ?", ans: a * b + c, rem: null };
}

function mix2MulAdd() {
    const a = rint(2, 40), b = rint(2, 9), c = rint(1, 20);
    return { expr: a + " + " + b + " × " + c + " = ?", ans: a + b * c, rem: null };
}

function mix2MulSub() {
    const a = rint(2, 9), b = rint(2, 9);
    const p = a * b, c = rint(1, p);
    return { expr: a + " × " + b + " - " + c + " = ?", ans: p - c, rem: null };
}

function mix2DivAdd() {
    const n = rint(2, 9), q = rint(2, 9);
    const m = n * q, k = rint(1, 20);
    return { expr: m + " ÷ " + n + " + " + k + " = ?", ans: q + k, rem: null };
}

// ── 三年级：万以内加减、多位数乘、一位数除、两步混合 ────────
function addBig() {
    const a = rint(100, 9999), b = rint(10, 9999);
    return { expr: a + " + " + b + " = ?", ans: a + b, rem: null };
}

function subBig() {
    const a = rint(100, 9999), b = rint(10, a);
    return { expr: a + " - " + b + " = ?", ans: a - b, rem: null };
}

function mulDigit() {
    const a = rint(10, 999), b = rint(2, 9);
    return { expr: a + " × " + b + " = ?", ans: a * b, rem: null };
}

function mul2x2() {
    const a = rint(10, 99), b = rint(10, 99);
    return { expr: a + " × " + b + " = ?", ans: a * b, rem: null };
}

function div1DigitExact() {
    const b = rint(2, 9), q = rint(2, 99);
    return { expr: (b * q) + " ÷ " + b + " = ?", ans: q, rem: null };
}

function div1DigitRem() {
    const divisor = rint(2, 9), q = rint(2, 30);
    const rem = rint(1, divisor - 1);
    return { expr: (divisor * q + rem) + " ÷ " + divisor + " = ?", ans: q, rem: rem };
}

function mix3ParenMul() {
    const a = rint(2, 40), b = rint(2, 40), c = rint(2, 9);
    return { expr: "(" + a + " + " + b + ") × " + c + " = ?", ans: (a + b) * c, rem: null };
}

function mix3AddMul() {
    const a = rint(10, 99), b = rint(2, 9), c = rint(1, 30);
    return { expr: a + " + " + b + " × " + c + " = ?", ans: a + b * c, rem: null };
}

// ── 四年级：大数、三位数乘两位数、两位数除、四则混合 ────────
function mul3x2() {
    const a = rint(100, 999), b = rint(10, 99);
    return { expr: a + " × " + b + " = ?", ans: a * b, rem: null };
}

function div2DigitExact() {
    const b = rint(11, 99), q = rint(2, 12);
    return { expr: (b * q) + " ÷ " + b + " = ?", ans: q, rem: null };
}

function div2DigitRem() {
    const divisor = rint(11, 99), q = rint(2, 12);
    const rem = rint(1, divisor - 1);
    return { expr: (divisor * q + rem) + " ÷ " + divisor + " = ?", ans: q, rem: rem };
}

function mix4ParenMul() {
    const a = rint(2, 50), b = rint(2, 50), c = rint(2, 9);
    return { expr: "(" + a + " + " + b + ") × " + c + " = ?", ans: (a + b) * c, rem: null };
}

function mix4ParenSubMul() {
    const a = rint(20, 99), b = rint(2, a - 1), c = rint(2, 9);
    return { expr: "(" + a + " - " + b + ") × " + c + " = ?", ans: (a - b) * c, rem: null };
}

function mix4MulSub() {
    const a = rint(10, 99), b = rint(2, 9);
    const p = a * b, c = rint(1, p);
    return { expr: a + " × " + b + " - " + c + " = ?", ans: p - c, rem: null };
}

function mix4AddMul() {
    const a = rint(50, 999), b = rint(2, 12), c = rint(1, 50);
    return { expr: a + " + " + b + " × " + c + " = ?", ans: a + b * c, rem: null };
}

function mix4DivAdd() {
    const n = rint(11, 99), q = rint(2, 12);
    const m = n * q, k = rint(1, 30);
    return { expr: m + " ÷ " + n + " + " + k + " = ?", ans: q + k, rem: null };
}
