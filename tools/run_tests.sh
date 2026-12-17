#!/usr/bin/env bash
# 同频 SameWave · 扩展自测脚本
#
# 做六件事，全部通过才 exit 0：
#   1. node --check 全部 JS；
#   2. 校验 manifest.json 是否符合 SPEC §3.1（无 action / 仅 storage / 无 host_permissions / all_urls ...）；
#   3. 校验三档图标存在且尺寸正确；
#   4. 隐私静态扫描：产品代码里不允许出现 fetch / XHR / WebSocket / sendBeacon / 外链 URL / console 输出；
#   5. 起本地 http server（8791，只监听 127.0.0.1），用 headless Chrome --dump-dom 跑 harness，解析 PASS/FAIL；
#   6. 用 file:// 直接打开 options 页，确认「chrome.storage 不可用」时页面照常渲染、不报错。
#
# 结果写入 extension/test/last-run.txt。只使用本机 loopback，不访问任何外部网络。
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

PORT=8791
BASE_URL="http://127.0.0.1:${PORT}"
HARNESS_URL="${BASE_URL}/extension/test/harness.html"
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
RESULT_FILE="$ROOT/extension/test/last-run.txt"
TMP_DIR="$(mktemp -d)"
SERVER_PID=""
SERVER_REUSED=0
SERVER_READY=0
FAILURES=0

cleanup() {
  if [ -n "$SERVER_PID" ]; then
    kill "$SERVER_PID" 2>/dev/null
    wait "$SERVER_PID" 2>/dev/null
  fi
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

LOG="$TMP_DIR/run.log"
: > "$LOG"
say() { printf '%s\n' "$*" | tee -a "$LOG"; }
fail() { FAILURES=$((FAILURES + 1)); say "  ✗ $*"; }

say "同频 SameWave · 扩展自测"
say "时间: $(date '+%Y-%m-%d %H:%M:%S')"
say "项目: $ROOT"
say "Chrome: $CHROME"
say ""

# ---------------------------------------------------------------- 0. 依赖
say "[0/7] 检查本地依赖"
for tool in node python3 curl unzip; do
  if command -v "$tool" >/dev/null 2>&1; then
    say "  OK  $tool ($(command -v "$tool"))"
  else
    say "  ERR 缺少 $tool"; FAILURES=$((FAILURES + 1))
  fi
done
if [ -x "$CHROME" ]; then
  say "  OK  Chrome ($("$CHROME" --version 2>/dev/null | head -1))"
else
  say "  ERR 找不到 Chrome: $CHROME"; FAILURES=$((FAILURES + 1))
fi
say ""

# ------------------------------------------------------------- 1. JS 语法
say "[1/7] node --check 全部 JS"
JS_FAIL=0
while IFS= read -r file; do
  if node --check "$file" >/dev/null 2>"$TMP_DIR/node-check.err"; then
    say "  OK  $file"
  else
    say "  ERR $file"
    sed 's/^/      /' "$TMP_DIR/node-check.err" >> "$LOG"
    JS_FAIL=1
  fi
done < <(find extension -type f -name '*.js' | sort)
if [ "$JS_FAIL" -eq 0 ]; then
  say "  → 全部 JS 语法通过"
else
  fail "存在 JS 语法错误"
fi
say ""

# --------------------------------------------------------------- 2. manifest
say "[2/7] manifest.json 结构（SPEC §3.1）"
MANIFEST_RESULT="$(python3 - <<'PY'
import json
import sys

try:
    manifest = json.load(open('extension/manifest.json', encoding='utf-8'))
except Exception as error:  # noqa: BLE001
    print('FAIL')
    print('  - manifest.json 无法解析: %s' % error)
    sys.exit(1)

errors = []
if manifest.get('manifest_version') != 3:
    errors.append('manifest_version 应为 3')
if manifest.get('name') != '同频 SameWave':
    errors.append('name 应为「同频 SameWave」')
if manifest.get('version') != '0.1.0':
    errors.append('version 应为 0.1.0')
if 'action' in manifest:
    errors.append('不允许出现 action 字段（不应有工具栏图标）')
if manifest.get('permissions') != ['storage']:
    errors.append('permissions 应仅为 ["storage"]')
if 'host_permissions' in manifest:
    errors.append('不允许出现 host_permissions')

content_scripts = (manifest.get('content_scripts') or [{}])[0]
if content_scripts.get('matches') != ['<all_urls>']:
    errors.append('content_scripts.matches 应为 ["<all_urls>"]')
if content_scripts.get('all_frames') is not False:
    errors.append('all_frames 应为 false')
if content_scripts.get('run_at') != 'document_idle':
    errors.append('run_at 应为 document_idle')
expected_js = [
    'src/settings.js',
    'src/content/detect.js',
    'src/content/soften.js',
    'src/content/silent-read.js',
    'src/content/main.js',
]
if content_scripts.get('js') != expected_js:
    errors.append('content_scripts.js 顺序不符: %r' % (content_scripts.get('js'),))
if content_scripts.get('css') != ['src/content/soften.css', 'src/content/halo.css']:
    errors.append('content_scripts.css 不符')

background = manifest.get('background') or {}
if background.get('service_worker') != 'src/background.js':
    errors.append('background.service_worker 不符')
if 'type' in background:
    errors.append('background 不应声明 module（需用 importScripts）')

options_ui = manifest.get('options_ui') or {}
if options_ui.get('page') != 'src/options/options.html':
    errors.append('options_ui.page 不符')
if options_ui.get('open_in_tab') is not True:
    errors.append('options_ui.open_in_tab 应为 true')

commands = (manifest.get('commands') or {}).get('toggle-site') or {}
if commands.get('suggested_key', {}).get('default') != 'Alt+Shift+9':
    errors.append('commands.toggle-site 默认快捷键应为 Alt+Shift+9')
if not commands.get('description'):
    errors.append('commands.toggle-site 缺少 description')

if manifest.get('minimum_chrome_version') != '116':
    errors.append('minimum_chrome_version 应为 116')

icons = manifest.get('icons') or {}
for size in ('16', '48', '128'):
    if size not in icons:
        errors.append('icons 缺少 %s' % size)

if errors:
    print('FAIL')
    for error in errors:
        print('  - ' + error)
    sys.exit(1)

print('OK')
print('  → 无 action / permissions 仅 storage / 无 host_permissions / all_urls 内容脚本 / Alt+Shift+9')
PY
)"
if [ "$(printf '%s\n' "$MANIFEST_RESULT" | head -1)" = "OK" ]; then
  printf '%s\n' "$MANIFEST_RESULT" | tail -n +2 | while IFS= read -r line; do say "$line"; done
else
  fail "manifest 结构不符合 SPEC"
  printf '%s\n' "$MANIFEST_RESULT" | tail -n +2 | while IFS= read -r line; do say "$line"; done
fi
say ""

# ---------------------------------------------------------------- 3. 图标
say "[3/7] 三档图标"
ICON_RESULT="$(python3 - <<'PY'
import os
import sys

from PIL import Image

ok = True
for size in (16, 48, 128):
    path = 'extension/icons/icon%d.png' % size
    if not os.path.exists(path):
        print('  MISSING %s' % path)
        ok = False
        continue
    try:
        with Image.open(path) as image:
            if image.size != (size, size):
                print('  ERR %s 尺寸为 %r' % (path, image.size))
                ok = False
            else:
                print('  OK  %s %dx%d (%d bytes)' % (path, size, size, os.path.getsize(path)))
    except Exception as error:  # noqa: BLE001
        print('  ERR 无法打开 %s: %s' % (path, error))
        ok = False
sys.exit(0 if ok else 1)
PY
)"
printf '%s\n' "$ICON_RESULT" | while IFS= read -r line; do say "$line"; done
if printf '%s\n' "$ICON_RESULT" | grep -q 'ERR\|MISSING'; then
  fail "图标不完整"
fi
say ""

# ---------------------------------------------------------------- 4. 隐私扫描
say "[4/7] 隐私静态扫描（产品代码）"
PRODUCT_FILES="$TMP_DIR/product-files.txt"
{
  find extension/src -type f \( -name '*.js' -o -name '*.css' -o -name '*.html' \)
  printf '%s\n' extension/manifest.json
} | sort > "$PRODUCT_FILES"

# 逐文件 grep（不能把文件列表本身当成输入）
scan_product() {
  local label="$1"
  local pattern="$2"
  local out="$3"
  local file=""
  local found=""
  local hits=""
  : > "$out"
  while IFS= read -r file; do
    found="$(grep -nE "$pattern" "$file" 2>/dev/null || true)"
    if [ -n "$found" ]; then
      printf '%s\n' "$found" >> "$out"
      hits="1"
    fi
  done < "$PRODUCT_FILES"
  if [ -n "$hits" ]; then
    say "  ✗ $label："
    sed 's/^/      /' "$out" | while IFS= read -r line; do say "$line"; done
    return 1
  fi
  say "  OK  $label"
  return 0
}

if ! scan_product "无 fetch / XMLHttpRequest / sendBeacon / WebSocket / http(s) 外链" \
  'fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|https?://' "$TMP_DIR/privacy.log"; then
  fail "隐私静态扫描未通过（网络调用或外链）"
fi
if ! scan_product "console 无输出" \
  'console\.(log|info|debug|warn|error)' "$TMP_DIR/privacy-console.log"; then
  fail "隐私静态扫描未通过（console 输出）"
fi
if ! scan_product "无外链 script/link/img" \
  '<(script|link|img)[^>]+(src|href)="[a-z]+://' "$TMP_DIR/privacy-tags.log"; then
  fail "隐私静态扫描未通过（外链资源）"
fi

# 三个纯 DOM 模块不允许出现 chrome.*（它们要能在普通网页直接运行）
MODULE_CHROME_HITS="$(grep -nE 'chrome\.' extension/src/content/detect.js extension/src/content/soften.js extension/src/content/silent-read.js 2>/dev/null || true)"
if [ -n "$MODULE_CHROME_HITS" ]; then
  say "  ✗ 纯 DOM 模块出现 chrome.* API："
  printf '%s\n' "$MODULE_CHROME_HITS" | sed 's/^/      /' | while IFS= read -r line; do say "$line"; done
  fail "detect / soften / silent-read 必须保持纯 DOM"
else
  say "  OK  纯 DOM 模块（detect / soften / silent-read）无 chrome.* 依赖"
fi
say ""
say ""

# ------------------------------------------------- 5. harness（headless Chrome）
say "[5/7] headless Chrome 运行 harness"
if curl -s -o /dev/null --max-time 1 "$HARNESS_URL"; then
  SERVER_REUSED=1
  SERVER_READY=1
  say "  端口 $PORT 已有本地 server，直接复用（未重复启动）"
else
  python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$ROOT" >"$TMP_DIR/server.log" 2>&1 &
  SERVER_PID=$!
  READY=0
  for _ in $(seq 1 50); do
    if curl -s -o /dev/null --max-time 1 "$HARNESS_URL"; then READY=1; break; fi
    sleep 0.1
  done
  if [ "$READY" -eq 1 ]; then
    SERVER_READY=1
    say "  本地 server 已就绪（pid $SERVER_PID，127.0.0.1:${PORT}）"
  else
    say "  ✗ 本地 server 启动失败"
    sed 's/^/      /' "$TMP_DIR/server.log" >> "$LOG" 2>/dev/null
    FAILURES=$((FAILURES + 1))
  fi
fi

if [ "$SERVER_READY" -eq 1 ]; then
  DUMP="$TMP_DIR/harness-dump.html"
  CHROME_EXIT=0
  "$CHROME" \
    --headless=new \
    --disable-gpu \
    --no-first-run \
    --no-default-browser-check \
    --hide-scrollbars \
    --disable-background-networking \
    --disable-component-update \
    --user-data-dir="$TMP_DIR/chrome-profile" \
    --virtual-time-budget=15000 \
    --dump-dom "$HARNESS_URL" > "$DUMP" 2>"$TMP_DIR/chrome.err" || CHROME_EXIT=$?

  HARNESS_LINE="$(grep -o 'ALL PASS · [0-9]*/[0-9]*' "$DUMP" 2>/dev/null | head -1)"
  if [ -z "$HARNESS_LINE" ]; then
    HARNESS_LINE="$(grep -o 'FAILED · [0-9]* 项失败 · [0-9]*/[0-9]*' "$DUMP" 2>/dev/null | head -1)"
  fi
  TITLE="$(grep -o '<title>[^<]*</title>' "$DUMP" 2>/dev/null | head -1 | sed -e 's/<title>//' -e 's/<\/title>//')"
  if [ "$CHROME_EXIT" -ne 0 ]; then
    say "  ✗ Chrome 退出码 $CHROME_EXIT"
    tail -5 "$TMP_DIR/chrome.err" | sed 's/^/      /' | while IFS= read -r line; do say "$line"; done
    fail "headless Chrome 运行失败"
  elif [ -z "$HARNESS_LINE" ]; then
    say "  ✗ 没有解析到 PASS/FAIL 摘要（页面可能没有执行测试）"
    FAILURES=$((FAILURES + 1))
  elif printf '%s' "$HARNESS_LINE" | grep -q '^ALL PASS'; then
    say "  OK  $HARNESS_LINE"
    say "  页面标题: $TITLE"
    # 打印每一条断言，便于复核
    grep -o 'PASS  [0-9][0-9]\. [^<]*' "$DUMP" | sed 's/^/      /' | while IFS= read -r line; do say "$line"; done
  else
    say "  ✗ $HARNESS_LINE"
    grep -o 'FAIL  [0-9][0-9]\. [^<]*' "$DUMP" | sed 's/^/      /' | while IFS= read -r line; do say "$line"; done
    FAILURES=$((FAILURES + 1))
  fi
  if grep -q 'FAIL  [0-9][0-9]\.' "$DUMP" 2>/dev/null; then
    fail "存在失败的断言"
  fi
fi
say ""

# ----------------------------------------- 6. options 页 file:// 降级渲染
say "[6/7] options 页降级渲染（file://，无 chrome.storage）"
OPTIONS_DUMP="$TMP_DIR/options-dump.html"
OPTIONS_EXIT=0
"$CHROME" \
  --headless=new \
  --disable-gpu \
  --no-first-run \
  --no-default-browser-check \
  --user-data-dir="$TMP_DIR/chrome-profile-options" \
  --virtual-time-budget=5000 \
  --dump-dom "file://$ROOT/extension/src/options/options.html" > "$OPTIONS_DUMP" 2>"$TMP_DIR/chrome-options.err" || OPTIONS_EXIT=$?
if [ "$OPTIONS_EXIT" -ne 0 ]; then
  say "  ✗ options 页 Chrome 退出码 $OPTIONS_EXIT"
  FAILURES=$((FAILURES + 1))
else
  if grep -q '同频 SameWave · 设置' "$OPTIONS_DUMP"; then
    say "  OK  标题渲染正常"
  else
    say "  ✗ 页面标题未渲染"
  fi
  if grep -q '设置已就绪' "$OPTIONS_DUMP"; then
    say "  OK  设置状态渲染正常（无 chrome.storage 时自动降级）"
  else
    say "  ✗ 设置状态未渲染（降级路径可能报错）"
    FAILURES=$((FAILURES + 1))
  fi
  if grep -q '设置模块未加载' "$OPTIONS_DUMP"; then
    say "  ✗ settings.js 未加载"
    FAILURES=$((FAILURES + 1))
  fi
fi
say ""

# --------------------------------------- 7. 实机加载尝试（可选，不阻塞）
say "[7/7] 实机加载尝试（--load-extension，可选）"
LOAD_DUMP="$TMP_DIR/load-extension-dump.html"
LOAD_EXIT=0
"$CHROME" \
  --headless=new \
  --disable-gpu \
  --no-first-run \
  --no-default-browser-check \
  --hide-scrollbars \
  --disable-background-networking \
  --disable-component-update \
  --user-data-dir="$TMP_DIR/chrome-profile-load" \
  --load-extension="$ROOT/extension" \
  --disable-extensions-except="$ROOT/extension" \
  --virtual-time-budget=12000 \
  --dump-dom "$BASE_URL/extension/test/fixture-classroom.html" > "$LOAD_DUMP" 2>"$TMP_DIR/chrome-load.err" || LOAD_EXIT=$?
if [ "$SERVER_READY" -ne 1 ]; then
  say "  - 跳过：本地 server 不可用"
elif [ "$LOAD_EXIT" -ne 0 ]; then
  say "  - 未验证：Chrome 退出码 $LOAD_EXIT（不阻塞，不谎报）"
elif grep -q 'class="sw-soften' "$LOAD_DUMP" 2>/dev/null; then
  INJECTED=$(grep -o 'class="sw-[a-z]*"' "$LOAD_DUMP" | wc -l | tr -d ' ')
  say "  OK  实机加载成功：content script 已注入并在页面上产生 $INJECTED 处同频痕迹"
  grep -q 'data-sw="' "$LOAD_DUMP" && say "      DOM 证据: data-sw 标记已写入"
  grep -q 'sw-breath' "$LOAD_DUMP" && say "      DOM 证据: 呼吸分组已生成"
  LOAD_EVIDENCE="PASS（headless 实机加载并注入成功）"
else
  say "  - 未验证：当前 Chrome（$("$CHROME" --version 2>/dev/null | head -1)）在 headless 下不加载扩展，"
  say "    --load-extension 没有注入 content script；这不代表扩展有问题，需要在正常窗口手动加载验证。"
  say "    （本项按 SPEC §3.9 记为不阻塞的可选项，不谎报成功）"
  LOAD_EVIDENCE="SKIPPED（headless Chrome 不加载扩展，未验证）"
fi
if [ "$SERVER_READY" -ne 1 ] || [ "$LOAD_EXIT" -ne 0 ] || ! grep -q 'class="sw-soften' "$LOAD_DUMP" 2>/dev/null; then
  if [ -z "${LOAD_EVIDENCE+x}" ]; then LOAD_EVIDENCE="SKIPPED（headless Chrome 不加载扩展，未验证）"; fi
fi
say ""

# ---------------------------------------------------------------- 汇总
if [ "$FAILURES" -eq 0 ]; then
  VERDICT="PASS"
  say "结论: PASS · 全部检查通过"
else
  VERDICT="FAIL"
  say "结论: FAIL · $FAILURES 项检查未通过"
fi

{
  echo "# 同频 SameWave · 扩展自测报告（自动生成，请勿手改）"
  echo "# 命令: bash tools/run_tests.sh"
  echo "# 结论: $VERDICT"
  echo "# 实机加载: ${LOAD_EVIDENCE:-未验证}"
  echo
  cat "$LOG"
} > "$RESULT_FILE"

say ""
say "报告已写入: extension/test/last-run.txt"
say "（报告尾部）"
tail -n 6 "$RESULT_FILE" | sed 's/^/  /'

[ "$VERDICT" = "PASS" ] && exit 0
exit 1
