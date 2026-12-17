# 演示站 · 预览与截图

同频 SameWave 的静态演示站。目标：可以直接把 `site/` 整个目录部署到 **Qoder Sites**，
同时作为截图素材来源与评委可交互体验入口。

- 纯静态、零构建、零外链、可离线（相对路径）。
- 品牌：纸色 `#FAF8F3` / 墨 `#151A1E` / 青绿 `#0F6B5F` / 暖光 `#FFD194`；
  标题宋体（Songti SC），正文苹方（PingFang SC），标签等宽（SF Mono）。
- 所有「安装后」的差异都来自 `site/engine/`（与浏览器扩展同一套引擎），不是预设图片。
- `site/engine/` 已从 `extension/src/content/` 同步完成（2026-11-23 T2b），
  除文件头一行同步注释外逐字节一致，可用下方命令自证。

## 本地预览

```bash
cd samewave
python3 -m http.server 8795 --bind 127.0.0.1 --directory site
# 打开 http://127.0.0.1:8795/
```

离线打开也可以直接双击 `site/index.html`（`file://`），但用 http server 更接近部署环境。

## 页面

| 路径 | 说明 |
| --- | --- |
| `index.html` | 首页：Hero（内嵌 demo 浏览框）、洞察、三个能力、20 秒对比、架构图、隐私四卡、五步使用、Qoder 复刻时间线（占位）、边界与下一步 |
| `demo.html` | 假课堂演示页：课堂视图 / 文档视图，演示控件明确标注「演示控件 · 非插件界面」 |
| `styles.css` | 全站样式（设计与品牌 token 见文件头注释） |
| `app.js` | 首页脚本：入场动效、Hero 与对比区通过 postMessage 控制 demo |
| `demo.js` | 演示页脚本：查询参数、演示控件、把 `site/engine/` 的真实引擎接进来 |
| `engine/` | 从 `extension/src/content/` 同步的同一套引擎（已同步，勿手改） |
| `assets/architecture.svg` | 手写架构图（零外链） |
| `assets/screenshots/` | 8 张规范截图（1440×900 PNG；07 为长图） |
| `download/samewave-extension.zip` | 扩展打包产物，由 Lead 集成时从 `dist/` 复制进来 |

## demo.html 查询参数

| 参数 | 取值 | 作用 |
| --- | --- | --- |
| `state` | `before` / `after`（默认 `after`） | 安装前 / 安装后 |
| `annotate` | `1` | 显示原理标注层（虚线框 + 编号标签） |
| `read` | `1` | 自动选中示例句并启动无声朗读（光晕 + 细光标） |
| `capture` | `1` | 禁用一切过渡/动画，立即呈现最终态，供截图使用 |
| `embed` | `1` | 隐藏演示控件，供 iframe 嵌入 |
| `mode` | `document` | 切到「课程讲义」文档阅读视图（6 段、`article`、max-width 720px） |

示例：

```
/demo.html?state=before&capture=1
/demo.html?state=after&annotate=1&capture=1
/demo.html?state=after&read=1&capture=1
/demo.html?mode=document&state=after&capture=1
```

## postMessage 协议（index ↔ demo iframe）

父页面 → demo：

```js
iframe.contentWindow.postMessage(
  { type: "samewave:demo", state: "before" | "after" | "toggle", annotate: true, read: false },
  "*"
);
```

demo → 父页面（每次状态变化与首次就绪时）：

```js
{ type: "samewave:demo:ready", mode: "classroom" | "document", state: "before" | "after" }
```

首页 Hero 的「安装前 / 安装后」开关与 20 秒对比区的控件都走这套协议；
两边都是同源静态页，不涉及任何网络请求。

## 截图复现

```bash
cd samewave
bash site/capture.sh
```

脚本会：起 `127.0.0.1:8795` 本地 server → 用 headless Chrome 逐张截图 → 结束 server。
输出到 `site/assets/screenshots/`：

| 文件 | URL | 尺寸 |
| --- | --- | --- |
| `01-classroom-before.png` | `demo.html?state=before&capture=1` | 1440×900 |
| `02-classroom-after.png` | `demo.html?state=after&capture=1` | 1440×900 |
| `03-classroom-annotated.png` | `demo.html?state=after&annotate=1&capture=1` | 1440×900 |
| `04-silent-reading.png` | `demo.html?state=after&read=1&capture=1` | 1440×900 |
| `05-document-before.png` | `demo.html?mode=document&state=before&capture=1` | 1440×900 |
| `06-document-after.png` | `demo.html?mode=document&state=after&capture=1` | 1440×900 |
| `07-site-home.png` | `index.html?capture=1`（长图，展示 Hero + 洞察 + 能力首屏） | 1440×2200 |
| `08-options.png` | `file://…/extension/src/options/options.html` | 1440×1000 |

Chrome 命令关键参数（与 SPEC §4.3 一致）：
`--headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1
--window-size=1440,900 --virtual-time-budget=6000 --user-data-dir=<mktemp -d>`。

> 每张截图都由 demo-lab 用 `read_image` 亲自检查过断行、裁切、对比度、光晕可见度与
> 标注位置；检查结论见下文「截图自检记录」。

## 引擎同步自证

```bash
cd samewave
for f in detect.js soften.js silent-read.js soften.css halo.css; do
  tail -n +2 "site/engine/$f" | diff - "extension/src/content/$f" >/dev/null \
    && echo "OK   $f" || echo "DIFF $f"
done
```

## 截图自检记录（2026-11-23）

| 截图 | 检查结论 |
| --- | --- |
| 01-classroom-before | 顶栏 54px、16:9 舞台、字幕面板、目录进度条完整；控件条完整可见，「安装前」高亮 |
| 02-classroom-after | 真实引擎：字距/行高/句首加粗/呼吸分组四类差异均可见，正文无遮挡 |
| 03-classroom-annotated | ①②③④ 虚线框分别落在首条要点、第一段、第二段锚点、长段第二呼吸组；编号徽标移到段落左侧外边（不压正文），图例在面板左下、控件面板在右下，互不重叠 |
| 04-silent-reading | 选中高亮 + 右缘暖色光晕带 + 2px 细光标均可见；像素自证：右缘 100px 与 01 的平均差异 R/G/B = 13.7/16.4/22.3（≥3，确实拍到）。演示页光晕透明度 0.65，与扩展默认值一致（控件条标注「默认值」） |
| 05-document-before | 文档视图正常排版（720px 栏宽、6 段） |
| 06-document-after | 长段落呼吸分组、字距与锚点差异明显；正文可继续滚动 |
| 07-site-home | 1440×2200 长图：Hero（内嵌实时 demo）、洞察、能力区首屏，切点位于分区之间可接受 |
| 08-options | 设置页正常渲染：4 个开关 + 3 个滑杆 + 品牌与隐私说明；`file://` 下无 chrome.storage 时回退内存默认值，无控制台错误 |

## 已知限制

1. **扩展安装包**：`site/download/samewave-extension.zip` 由扩展构建任务产出、
   Lead 集成时复制进来；在复制之前，「下载 zip」链接会 404，这是预期的集成占位。
2. **Qoder 相关素材**：首页「用 Qoder 打造」的 3 个截图位与 Sites 链接、Qoder 账号
   均为显式 **TODO 占位**（HTML 注释 `TODO(Qoder复刻)`），本轮不伪造。
3. **08-options.png** 截的是扩展设置页 `file://` 页面（1440×1000）；设置页比 1000px
   略长，底部继续滚动属于正常页面结构。
4. **光晕透明度**：扩展默认 `haloOpacity = 0.65`（`extension/src/settings.js` DEFAULTS），
   演示页 `demo.js` 使用同一默认值，不再做截图增强；演示控件面板第二行标注「光晕强度 0.65（默认值）」。
   如需更淡/更明显，可改 `shared` 设置（后续可在设置页暴露滑杆）。
5. **演示控件面板**：两行小面板固定在右下——第一行「安装前 / 安装后」+「原理标注」+「无声朗读/停止朗读」，第二行小字标注「演示控件 · 非插件界面」；320px 定宽，不压字幕正文，390px 宽下自动换行。
6. **headless 截图与视口高度**：macOS 的 headless Chrome 窗口高度比布局视口多 87px，
   截图瞬间视口会变化。为保证由 JS 计算坐标的标注框/光标不错位，demo 的「矮视口压缩」
   样式只对 `html.is-embed`（iframe 嵌入）生效，页面本体不随视口高度改排版；
   因此按 SPEC 的 1440×900 窗口截图即可稳定复现。
7. **移动端**：390px 宽下单列可用；如需自查：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu \
  --hide-scrollbars --force-device-scale-factor=1 --window-size=390,900 \
  --virtual-time-budget=4000 --user-data-dir="$(mktemp -d)" \
  --screenshot=/tmp/samewave-mobile.png "http://127.0.0.1:8795/index.html?capture=1"
```

6. **不是真实课堂页面**：`demo.html` 里的课程、老师、在线人数、讲义全部为演示用虚构内容，
   页面上已标注为演示；手机端（窄视口）会压缩为课堂舞台 + 字幕的上下布局。

## 无障碍与动效

- 骨架屏以外的所有动效（入场淡入、20 秒自动对比）在
  `prefers-reduced-motion: reduce` 下关闭。
- 键盘可 Tab 到全部按钮与链接；`skip` 链接可直接跳到正文。
- 无 emoji、无外部字体、无外部图片；全站只有 `index.html` 里的两个 iframe 引用同目录
  `demo.html`。
