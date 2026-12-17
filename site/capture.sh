#!/usr/bin/env bash
# =========================================================================
# 同频 SameWave · 演示站截图脚本
#   用法：bash site/capture.sh            （在 samewave/ 目录执行）
#   输出：site/assets/screenshots/*.png
#         01–06、08 为 1440×900；07 为 1440×2200 长图
#   依赖：python3（http.server）、Google Chrome（headless=new）
#   零网络：本地 127.0.0.1 预览，页面本身不请求任何外部资源
#
# 说明（与 SPEC §4.3 的差异）：
#   - 端口 8792 在本机被其他本地服务占用，统一改用 8795。
#   - 08-options.png 截的是扩展设置页（file://），窗口 1440×1000。
#   - demo 页里由 JS 计算坐标的「原理标注框 / 朗读光标」只依赖宽度排版，
#     不依赖视口高度（矮视口压缩样式只对 iframe 嵌入生效，见 styles.css），
#     因此按 SPEC 的 1440×900 窗口截图时，布局位置是稳定可复现的。
# =========================================================================
set -euo pipefail

SITE_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(cd "$SITE_DIR/.." && pwd)"
OUT_DIR="$SITE_DIR/assets/screenshots"
PORT="8795"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
BASE="http://127.0.0.1:$PORT"

if [ ! -x "$CHROME" ]; then
  echo "找不到 Chrome：$CHROME" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
rm -f "$OUT_DIR"/*.png

python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$SITE_DIR" >/dev/null 2>&1 &
SERVER_PID=$!
cleanup() {
  kill "$SERVER_PID" 2>/dev/null || true
  wait "$SERVER_PID" 2>/dev/null || true
}
trap cleanup EXIT

for _ in $(seq 1 60); do
  if curl -sf "$BASE/index.html" >/dev/null 2>&1; then break; fi
  sleep 0.1
done

# shot <文件名> <URL> <窗口>（默认 1440,900）
shot() {
  local name="$1"
  local url="$2"
  local size="${3:-1440,900}"
  local tmpdir
  tmpdir="$(mktemp -d)"
  "$CHROME" \
    --headless=new \
    --disable-gpu \
    --hide-scrollbars \
    --force-device-scale-factor=1 \
    --window-size="$size" \
    --virtual-time-budget=6000 \
    --user-data-dir="$tmpdir" \
    --no-first-run \
    --no-default-browser-check \
    --disable-features=Translate,MediaRouter \
    --screenshot="$OUT_DIR/$name" \
    "$url" >/dev/null 2>&1
  rm -rf "$tmpdir"
  if [ -s "$OUT_DIR/$name" ]; then
    echo "  OK   $name  ($(du -h "$OUT_DIR/$name" | cut -f1))"
  else
    echo "  FAIL $name" >&2
    return 1
  fi
}

echo "→ 截图输出目录：$OUT_DIR"
echo "→ 本地预览：$BASE"

shot "01-classroom-before.png"    "$BASE/demo.html?state=before&capture=1"
shot "02-classroom-after.png"     "$BASE/demo.html?state=after&capture=1"
shot "03-classroom-annotated.png" "$BASE/demo.html?state=after&annotate=1&capture=1"
shot "04-silent-reading.png"      "$BASE/demo.html?state=after&read=1&capture=1"
shot "05-document-before.png"     "$BASE/demo.html?mode=document&state=before&capture=1"
shot "06-document-after.png"      "$BASE/demo.html?mode=document&state=after&capture=1"
shot "07-site-home.png"           "$BASE/index.html?capture=1" "1440,2200"
shot "08-options.png"             "file://$ROOT_DIR/extension/src/options/options.html" "1440,1000"

echo
echo "完成：$(ls -1 "$OUT_DIR"/*.png | wc -l | tr -d ' ') 张 → $OUT_DIR"
