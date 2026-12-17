# site/engine · 引擎同步说明

本目录存放**演示站与浏览器扩展共用的同一套排版引擎**，已由任务 T2b 从
`samewave/extension/src/content/` 同步完成（2026-11-23，T1 冻结后），**不要在演示站里手改**。

同步内容（5 个文件，内容与源文件一致，只多一行 `/* synced from extension — do not edit */` 文件头注释）：

| 演示站文件 | 扩展源文件 |
| --- | --- |
| `engine/detect.js` | `extension/src/content/detect.js` |
| `engine/soften.js` | `extension/src/content/soften.js` |
| `engine/silent-read.js` | `extension/src/content/silent-read.js` |
| `engine/soften.css` | `extension/src/content/soften.css` |
| `engine/halo.css` | `extension/src/content/halo.css` |

说明：

- 这三个 JS 模块是**纯 DOM 模块**（`window.SameWaveDetect` / `window.SameWaveSoften` /
  `window.SameWaveRead`），不依赖 `chrome.*`，所以能直接被普通网页 `<script>` 引入。
- `demo.html` 里「安装前 / 安装后」的差异，全部由这套引擎真实产生；页面上如实标注
  「与浏览器扩展同一套排版引擎」。
- 若引擎文件缺失，`demo.js` 会降级显示「引擎同步中」的说明，不会伪装效果。
- 复验命令（内容除首行注释外应完全一致）：

```bash
cd samewave
for f in detect.js soften.js silent-read.js soften.css halo.css; do
  tail -n +2 "site/engine/$f" | diff - "extension/src/content/$f" >/dev/null \
    && echo "OK  $f" || echo "DIFF $f"
done
```
