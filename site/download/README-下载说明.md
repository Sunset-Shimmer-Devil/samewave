# site/download · 扩展安装包

本目录放可下载的扩展安装包：`samewave-extension.zip`（当前版本 v0.1.0，72 KB）。

- 构建来源：`samewave/dist/samewave-extension-v0.1.0.zip`（由 `tools/package_extension.sh` 生成）
- 集成方式：在项目根执行 `bash build.sh`，第 4 步会把 zip 复制到这里并改名为 `samewave-extension.zip`
- 校验：`dist/` 与 `site/download/` 两份文件 sha256 一致（2026-11-23 集成：`997e86ed…3145`）
- 首页「五步用起来 · Step 01」的下载链接指向 `download/samewave-extension.zip`

> 注意：这是未上架商店的开发者包，用户需要解压后在 `chrome://extensions` 里「加载已解压的扩展程序」。
> 安装步骤与工具栏无图标说明见扩展目录下的 `README-加载与自测.md`。
