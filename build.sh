#!/usr/bin/env bash
# 同频 SameWave · 一键构建（Lead 维护）
# 用法：bash build.sh
# 产物：dist/samewave-extension-v0.1.0.zip、site/engine/*、site/download/samewave-extension.zip
set -euo pipefail

cd "$(dirname "$0")"
ROOT="$(pwd)"
echo "== SameWave build @ $(date '+%Y-%m-%d %H:%M:%S') =="
echo "root: $ROOT"

# 1) 扩展源码自检与测试（若脚本已就绪）
if [ -f tools/run_tests.sh ]; then
  echo "== [1/4] 运行扩展 DOM 测试 =="
  bash tools/run_tests.sh
else
  echo "!! 缺少 tools/run_tests.sh，跳过测试"
fi

# 2) 打包扩展
if [ -f tools/package_extension.sh ]; then
  echo "== [2/4] 打包扩展 =="
  bash tools/package_extension.sh
else
  echo "!! 缺少 tools/package_extension.sh，跳过打包"
fi

# 3) 同步同源引擎到演示站
echo "== [3/4] 同步引擎到 site/engine =="
mkdir -p site/engine
for f in detect.js soften.js silent-read.js; do
  src="extension/src/content/$f"
  dst="site/engine/$f"
  if [ -f "$src" ]; then
    {
      echo "/* synced from extension/src/content/$f — do not edit */"
      cat "$src"
    } > "$dst"
    echo "  synced $f"
  else
    echo "!! 缺少 $src"
  fi
done
for f in soften.css halo.css; do
  src="extension/src/content/$f"
  dst="site/engine/$f"
  if [ -f "$src" ]; then
    {
      echo "/* synced from extension/src/content/$f — do not edit */"
      cat "$src"
    } > "$dst"
    echo "  synced $f"
  else
    echo "!! 缺少 $src"
  fi
done

# 4) 复制扩展 zip 到演示站下载目录
echo "== [4/4] 复制扩展 zip 到 site/download =="
mkdir -p site/download
ZIP="dist/samewave-extension-v0.1.0.zip"
if [ -f "$ZIP" ]; then
  cp "$ZIP" site/download/samewave-extension.zip
  echo "  site/download/samewave-extension.zip ($(du -h "$ZIP" | cut -f1))"
else
  echo "!! 未找到 $ZIP"
fi

echo
echo "== 构建完成 =="
echo "扩展 zip : $ZIP"
echo "演示站   : site/index.html（本地预览：python3 -m http.server 8795 --bind 127.0.0.1 --directory site）"
echo "截图     : bash site/capture.sh（若存在）"
