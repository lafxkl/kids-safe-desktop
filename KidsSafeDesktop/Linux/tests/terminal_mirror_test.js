/*
 * terminal.cpp 里那套「屏幕镜像」的等价实现，只用来验证一件事：
 * 敲完命令、按退格删干净之后，**提示符还在**。
 *
 * 背景：bash 的 readline 删字符不是「退格 + 空格」，而是
 * 「退格把光标挪回去，再发 \e[K 擦到行尾」。以前 \e[K 被当成「清掉整行」，
 * 于是孩子把打错的命令删干净时连 `kidsafe:~$` 一起没了，屏幕只剩一个光标，
 * 再按回车 bash 重新打一遍提示符，看着就像「按回车才出现用户名」。
 *
 * 跑法：node Linux/tests/terminal_mirror_test.js
 */

const PROMPT = 'kidsafe:~$ ';

class Mirror {
    constructor() {
        this.text = [];   // 当前行的字符（颜色先不管，本测试只关心字和位置）
        this.col = 0;
        this.lines = [];
        this.state = 'normal';
        this.seq = '';
    }

    length() {
        return this.text.length;
    }

    truncate(col) {
        if (col < 0) col = 0;
        if (this.text.length > col) this.text.length = col;
        if (this.col > col) this.col = col;
    }

    put(str) {
        if (this.col > this.text.length) {
            this.col = this.text.length;
        } else if (this.col < this.text.length) {
            this.truncate(this.col);
        }
        for (const ch of str) this.text.push(ch);
        this.col += str.length;
    }

    eraseAt(col, count) {
        this.text.splice(col, count);
        if (this.col > this.text.length) this.col = this.text.length;
    }

    newLine() {
        this.lines.push(this.text.join(''));
        this.text = [];
        this.col = 0;
    }

    csi(final) {
        const arg = (fallback) => {
            if (this.seq === '') return fallback;
            const v = parseInt(this.seq, 10);
            return Number.isNaN(v) ? fallback : v;
        };
        switch (final) {
            case 'K': {
                const mode = arg(0);
                if (mode === 2) {
                    this.text = [];
                    this.col = 0;
                } else if (mode !== 1) {
                    this.truncate(this.col);
                }
                break;
            }
            case 'J': {
                const mode = arg(0);
                if (mode === 2 || mode === 3) {
                    this.lines = [];
                    this.text = [];
                    this.col = 0;
                } else if (mode !== 1) {
                    this.truncate(this.col);
                }
                break;
            }
            case 'C':
                this.col = Math.min(this.length(), this.col + Math.max(1, arg(1)));
                break;
            case 'D':
                this.col = Math.max(0, this.col - Math.max(1, arg(1)));
                break;
            case 'G':
                this.col = Math.min(Math.max(0, arg(1) - 1), this.length());
                break;
            case 'P':
                this.eraseAt(this.col, Math.max(1, arg(1)));
                break;
            default:
                break;
        }
    }

    feed(s) {
        for (const ch of s) {
            if (this.state === 'escape') {
                if (ch === '[') {
                    this.state = 'csi';
                    this.seq = '';
                } else if (ch === ']') {
                    this.state = 'osc';
                    this.seq = '';
                } else {
                    this.state = 'normal';
                }
                continue;
            }
            if (this.state === 'csi') {
                const code = ch.charCodeAt(0);
                if (code >= 0x30 && code <= 0x3f) {
                    this.seq += ch;
                    continue;
                }
                if (code >= 0x40 && code <= 0x7e) {
                    this.csi(ch);
                    this.state = 'normal';
                }
                continue;
            }
            if (this.state === 'osc') {
                if (ch === '\x07' || ch === '\x1b') this.state = 'normal';
                continue;
            }

            switch (ch) {
                case '\x1b': this.state = 'escape'; break;
                case '\n': this.newLine(); break;
                case '\r': this.col = 0; break;          // 回行首，不清行
                case '\b': if (this.col > 0) --this.col; break;  // 左移，不删字
                case '\x07': break;
                default:
                    if (ch >= ' ' && ch !== '\x7f') this.put(ch);
                    break;
            }
        }
    }

    screen() {
        return this.lines.concat([this.text.join('') + '█']).join('\n');
    }
}

let failed = 0;

function check(name, got, want) {
    const ok = got === want;
    if (!ok) {
        failed++;
        console.log(`✗ ${name}\n  期望: ${JSON.stringify(want)}\n  实际: ${JSON.stringify(got)}`);
    } else {
        console.log(`✓ ${name}`);
    }
}

/* 1. 正常敲一条命令、回车：新行里有完整的「提示符 + 命令」 */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('ls -l\r\n');
    check('敲命令后新起一行', m.screen(), `${PROMPT}ls -l\n█`);
}

/* 2. 敲错、退格删干净（readline 发「退格 + \e[K」）：提示符必须还在 */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('lss');
    for (let i = 0; i < 3; i++) m.feed('\b\x1b[K');
    check('退格删干净后提示符还在', m.text.join(''), PROMPT);
    check('光标停在提示符末尾', m.col, PROMPT.length);
}

/* 3. 只删一个字：删掉的那个字不能留在屏上 */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('lsx');
    m.feed('\b\x1b[K');
    check('退一格删一个字', m.text.join(''), `${PROMPT}ls`);
}

/* 4. readline 用「退格 + 空格 + 退格」擦除的老写法也要对 */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('lsx');
    m.feed('\b \b');
    // 多出来的是被空格盖掉的残位，看不见；光标停在它左边
    check('退格+空格+退格：提示符不受影响', m.text.join('').startsWith(PROMPT), true);
    check('退格+空格+退格：光标回到正确位置', m.col, PROMPT.length + 2);
}

/* 5. 终端声明了 dc 能力时走 DCH（\e[P]），删的字要从屏上消失 */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('lsx');
    m.feed('\b\x1b[1P');
    check('DCH 删掉光标处那个字', m.text.join(''), `${PROMPT}ls`);
}

/* 6. \r 后重画一整行（readline 改了行宽会这么干）：旧内容要被新内容替换 */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('verylongcommand');
    m.feed('\r' + PROMPT + 'ls');
    check('回车重绘整行', m.text.join(''), `${PROMPT}ls`);
}

/* 7. \r\n 这种空回车不能把整行抹掉（以前修过的坑，别修回去） */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('echo hi\r\n');
    check('\\r\\n 不吃掉这一行', m.lines[0], `${PROMPT}echo hi`);
}

/* 8. 删到底之后接着敲新命令，不能和旧内容串在一起 */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('lss');
    for (let i = 0; i < 3; i++) m.feed('\b\x1b[K');
    m.feed('pwd');
    check('删干净后接着敲', m.text.join(''), `${PROMPT}pwd`);
}

/* 9. 中间删字：readline 把后面几个字往前挪，然后擦到行尾 */
{
    const m = new Mirror();
    m.feed(PROMPT);
    m.feed('abcd');
    m.feed('\b\b\b');          // 光标退到 b 前面
    m.feed('cd');              // 重打后半段
    m.feed('\x1b[K');
    check('行中删字后重画后半段', m.text.join(''), `${PROMPT}acd`);
}

console.log(failed === 0 ? '\n全部通过' : `\n${failed} 条失败`);
process.exit(failed === 0 ? 0 : 1);
