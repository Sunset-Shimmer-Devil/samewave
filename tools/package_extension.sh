#!/usr/bin/env bash
# 同频 SameWave · 扩展打包脚本
#
# 产物：dist/samewave-extension-v0.1.0.zip
# 要求：zip 内顶层目录是 samewave-extension/（用户解压后选该文件夹「加载已解压的扩展程序」）。
# 做法：只按白名单逐个复制交付文件到暂存目录，天然排除 .DS_Store、last-run.txt、dist 自身；
#       压缩用 python3 zipfile 完成，确保中文文件名带 UTF-8 标记（macOS 自带 zip 会丢失该标记）。
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1

VERSION="0.1.0"
DIST="$ROOT/dist"
ZIP="$DIST/samewave-extension-v${VERSION}.zip"
STAGE_ROOT="$(mktemp -d)"
STAGE="$STAGE_ROOT/samewave-extension"

fail() {
  echo "打包失败：$*" >&2
  rm -rf "$STAGE_ROOT"
  exit 1
}

cleanup() { rm -rf "$STAGE_ROOT"; }
trap cleanup EXIT

command -v unzip >/dev/null 2>&1 || fail "系统缺少 unzip 命令"

# ---------------------------------------------------------------- 白名单
MANIFEST="extension/manifest.json"
ICONS=(extension/icons/icon16.png extension/icons/icon48.png extension/icons/icon128.png)
SRC_TOP=(extension/src/background.js extension/src/settings.js)
SRC_CONTENT=(
  extension/src/content/detect.js
  extension/src/content/soften.js
  extension/src/content/silent-read.js
  extension/src/content/main.js
  extension/src/content/soften.css
  extension/src/content/halo.css
)
SRC_OPTIONS=(
  extension/src/options/options.html
  extension/src/options/options.css
  extension/src/options/options.js
)
TEST_FILES=(
  extension/test/harness.html
  extension/test/fixtures.js
  extension/test/fixture-classroom.html
)
README_FILE="extension/README-加载与自测.md"

for file in "$MANIFEST" "${ICONS[@]}" "${SRC_TOP[@]}" "${SRC_CONTENT[@]}" "${SRC_OPTIONS[@]}" "${TEST_FILES[@]}" "$README_FILE"; do
  [ -f "$file" ] || fail "缺少文件: $file"
done
python3 -c "import json; json.load(open('extension/manifest.json'))" || fail "manifest.json 不是合法 JSON"

# ---------------------------------------------------------------- 组装
mkdir -p "$STAGE/icons" "$STAGE/src/content" "$STAGE/src/options" "$STAGE/test" "$DIST"
cp "$MANIFEST" "$STAGE/manifest.json"
cp "${ICONS[@]}" "$STAGE/icons/"
cp "${SRC_TOP[@]}" "$STAGE/src/"
cp "${SRC_CONTENT[@]}" "$STAGE/src/content/"
cp "${SRC_OPTIONS[@]}" "$STAGE/src/options/"
cp "${TEST_FILES[@]}" "$STAGE/test/"
cp "$README_FILE" "$STAGE/README-加载与自测.md"

# ---------------------------------------------------------------- 打包 + 校验
mkdir -p "$DIST"
rm -f "$ZIP"

python3 - "$STAGE" "$ZIP" <<'PY' || fail "zip 打包/校验失败"
import os
import sys
import zipfile

stage, zip_path = sys.argv[1], sys.argv[2]
base = os.path.dirname(stage)
if not os.path.isdir(stage):
    print('  暂存目录不存在: %s' % stage)
    sys.exit(1)
if os.path.exists(zip_path):
    os.remove(zip_path)

entries = []
with zipfile.ZipFile(zip_path, 'w', zipfile.ZIP_DEFLATED) as archive:
    for dirpath, dirnames, filenames in os.walk(stage):
        dirnames.sort()
        filenames.sort()
        relative_dir = os.path.relpath(dirpath, base)
        archive.write(dirpath, relative_dir + '/')
        for filename in filenames:
            full_path = os.path.join(dirpath, filename)
            archive.write(full_path, os.path.join(relative_dir, filename))
    entries = archive.namelist()

# ---- 结构校验 ----
errors = []
top = set()
for name in entries:
    parts = name.split('/')
    top.add(parts[0])
if top != {'samewave-extension'}:
    errors.append('zip 顶层目录不是唯一的 samewave-extension/：%r' % sorted(top))
if 'samewave-extension/' not in entries:
    errors.append('缺少顶层目录条目 samewave-extension/')
required = [
    'samewave-extension/manifest.json',
    'samewave-extension/README-加载与自测.md',
    'samewave-extension/icons/icon16.png',
    'samewave-extension/icons/icon48.png',
    'samewave-extension/icons/icon128.png',
    'samewave-extension/src/background.js',
    'samewave-extension/src/settings.js',
    'samewave-extension/src/content/detect.js',
    'samewave-extension/src/content/soften.js',
    'samewave-extension/src/content/silent-read.js',
    'samewave-extension/src/content/main.js',
    'samewave-extension/src/content/soften.css',
    'samewave-extension/src/content/halo.css',
    'samewave-extension/src/options/options.html',
    'samewave-extension/src/options/options.css',
    'samewave-extension/src/options/options.js',
    'samewave-extension/test/harness.html',
    'samewave-extension/test/fixtures.js',
]
for name in required:
    if name not in entries:
        errors.append('zip 缺少 %s' % name)
if any(name.endswith('last-run.txt') for name in entries):
    errors.append('test/last-run.txt 不应被打进 zip')
if any('.DS_Store' in name for name in entries):
    errors.append('zip 里不应出现 .DS_Store')

if errors:
    print('打包失败：')
    for error in errors:
        print('  - ' + error)
    sys.exit(1)

print('  OK  顶层目录: samewave-extension/')
print('  OK  文件数: %d（含目录条目）' % len(entries))
for name in entries:
    print('    ' + name)
PY

# ---------------------------------------------------------------- 汇总
SIZE="$(du -h "$ZIP" | cut -f1 | tr -d ' ')"
FILE_COUNT="$(unzip -Z1 "$ZIP" | wc -l | tr -d ' ')"
echo ""
echo "已生成: dist/samewave-extension-v${VERSION}.zip"
echo "大小:   $SIZE"
echo "条目数: $FILE_COUNT"
echo "校验通过：顶层目录为 samewave-extension/，manifest / icons / src / test / README 齐全，"
echo "          未包含 last-run.txt 与 .DS_Store；中文文件名带 UTF-8 标记。"
