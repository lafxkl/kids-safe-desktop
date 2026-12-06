#!/bin/bash
# 上传安装包到官网 downloads 目录（可断点续传）
#
# 背景：这台服务器的 sshd 只提供 aes*-ctr，用 aes128-gcm@openssh.com 会
#       "no matching cipher found" 直接断开；链路上行约 37 KB/s，
#       230 MB 直传必断，所以按远端已有字节数续传。
#
# 用法： bash Scripts/upload-downloads.sh 1.23

set -u

VER="${1:-}"
if [ -z "$VER" ]; then echo "用法: $0 <版本号，如 1.23>"; exit 2; fi

KEY="C:/Users/Administrator/.ssh/id_rsa_49"
HOST="root@43.153.192.19"
WEBDIR="/www/wwwroot/kids.siguangblog.cc/downloads"
APPDIR="/opt/kidssafe-server/app/wwwroot/downloads"
LOCAL="D:/WorkBuddy/KidsSafeDesktop/Website/downloads"

# 明确指定 aes256-ctr：这台服务器的 sshd 只提供 aes*-ctr，协商 gcm 会直接被拒
SSHOPTS="-i $KEY -c aes256-ctr -o StrictHostKeyChecking=no -o ServerAliveInterval=15 -o ServerAliveCountMax=6 -o ConnectTimeout=20"

ssh_() { ssh $SSHOPTS $HOST "$@"; }

if ! ssh_ "true" 2>/dev/null; then echo "[x] 连不上服务器"; exit 1; fi
echo "[i] 连通，开始上传 $VER"

push_one() {
  local f="$1" name="$2"
  local total rsize tries=0
  total=$(stat -c %s "$f")
  echo "[>] $name  $total B"
  while :; do
    rsize=$(ssh_ "stat -c %s '$WEBDIR/$name' 2>/dev/null || echo 0" | tr -d '\r')
    [ -z "$rsize" ] && rsize=0
    if [ "$rsize" -ge "$total" ]; then break; fi
    tries=$((tries+1))
    if [ "$tries" -gt 400 ]; then echo "[x] $name 放弃（重试 $tries 次）"; return 1; fi
    echo "    $name  续传 $rsize/$total（第 $tries 次）"
    tail -c +$((rsize + 1)) "$f" | ssh_ "cat >> '$WEBDIR/$name'"
    sleep 2
  done
  local got
  got=$(ssh_ "stat -c %s '$WEBDIR/$name'" | tr -d '\r')
  if [ "$got" != "$total" ]; then echo "[x] $name 大小不符 $got/$total"; return 1; fi
  echo "[ok] $name 上传完成"
  return 0
}

declare -a FILES=(
  "KidsSafeDesktop-$VER.apk"
  "KidsSafeDesktop-$VER-setup.exe"
  "KidsSafeDesktop-$VER-win.zip"
)

fail=0
for n in "${FILES[@]}"; do
  if [ ! -f "$LOCAL/$n" ]; then echo "[x] 本地缺 $n"; fail=1; continue; fi
  push_one "$LOCAL/$n" "$n" || fail=1
done

[ $fail -ne 0 ] && { echo "[x] 有文件没传完，重跑本脚本可继续"; exit 1; }

echo "[i] 校验 SHA-256 + 修权限 + 硬链接到服务端"
for n in "${FILES[@]}"; do
  ssh_ "cd '$WEBDIR' && sha256sum '$n'" | tr -d '\r'
done

# 注意：文件名是 KidsSafeDesktop-1.23.apk（点号），不是 1.23-apk（连字符）。
# 这里必须逐个列出来，别用 KidsSafeDesktop-$VER-* 这种 glob —— 匹配不到任何文件。
LIST="KidsSafeDesktop-$VER.apk KidsSafeDesktop-$VER-setup.exe KidsSafeDesktop-$VER-win.zip"
ssh_ "cd '$WEBDIR' && chown www:www $LIST && chmod 644 $LIST && \
      rm -f '$APPDIR'/KidsSafeDesktop-$VER.* && \
      for f in $LIST; do ln -f '$WEBDIR'/\$f '$APPDIR'/\$f; done; \
      echo '--- web ---'; ls -l '$WEBDIR'/KidsSafeDesktop-$VER.*; \
      echo '--- app ---'; ls -l '$APPDIR'/KidsSafeDesktop-$VER.*" | tr -d '\r'

echo "[i] 完成。如需清理旧版本，手动删除 KidsSafeDesktop-<旧版本>.*"
