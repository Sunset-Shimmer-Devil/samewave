# 同频 SameWave · 加载与自测

一款**没有工具栏图标**的浏览器扩展：检测到课堂 / 长文阅读页面后，安静地把排版变「软」——
字距与行高微调、句首轻轻加粗、长段切成可呼吸的短组；选中一段话时，右缘亮起一条极淡的光晕、
一条 2px 细光标跟着阅读速度走。

没有图标、没有弹窗、没有提示音、没有云端 API，也不保存任何阅读内容。

- 支持：Chrome / Edge（MV3，`minimum_chrome_version: 116`）
- 版本：0.1.0
- 本目录即扩展根目录（打包后顶层目录为 `samewave-extension/`）

---

## 一、安装（Chrome / Edge）

1. 拿到 `samewave-extension-v0.1.0.zip`，解压。
2. Chrome 地址栏打开 `chrome://extensions`（Edge 打开 `edge://extensions`）。
3. 打开右上角「开发者模式」。
4. 点「加载已解压的扩展程序」，选择解压出来的 **`samewave-extension` 文件夹**（不是里面的 src）。
5. 安装完成后：**工具栏上不会出现任何图标**，这是设计的一部分。

打开一个课堂页面或长文页面（比如云课直播、飞书文档、课程讲义），扩展会在本地完成场景判断，
命中后 1 秒内页面排版开始变软。想确认它是否在工作，可以看：

- 页面文字的句首两个字是否被轻轻加粗；
- 长段落是否被切成 2–4 行的短组；
- 用鼠标选中任意一句（2–600 字），右缘是否亮起一条极淡的暖色光晕、出现一条细光标。

想临时关掉当前页面：按 `Alt + Shift + 9`（可在 `chrome://extensions/shortcuts` 里改键），
再按一次恢复。设置页在 `chrome://extensions` → 同频 SameWave → 详情 → 扩展程序选项。

---

## 二、本地自测

在项目根目录（`samewave/`）执行：

```bash
bash tools/run_tests.sh
```

脚本会做七件事，前六项**全部通过才返回 0**（第七项为可选、不阻塞、如实记录）：

1. `node --check` 检查全部 JS；
2. 校验 `manifest.json` 是否符合规格（无 `action`、`permissions` 仅 `storage`、无 `host_permissions`、
   内容脚本 `<all_urls>`、快捷键 `Alt+Shift+9` 等）；
3. 校验三档图标存在且尺寸正确（16 / 48 / 128）；
4. 隐私静态扫描：产品代码里不允许出现 `fetch` / `XMLHttpRequest` / `sendBeacon` / `WebSocket` /
   `http(s)://` 外链 / `console` 输出；
5. 起一个**只监听 127.0.0.1** 的本地 http server（端口 8791），用 headless Chrome 打开
   `extension/test/harness.html`，运行 24 条断言并解析 PASS/FAIL；
6. 用 `file://` 直接打开设置页，确认「`chrome.storage` 不可用」时页面仍能正常渲染（自动降级）；
7. （可选、不阻塞）尝试用 headless Chrome `--load-extension` 实机加载扩展，并打开
   `test/fixture-classroom.html` 检查 content script 是否真的注入。

   > 诚实说明：本机 Chrome 157 的 headless 模式**不加载扩展**（`--load-extension` 不生效），
   > 因此这一项在自动化里只能记为「未验证」，不会伪报成功。真实加载验证请按第一节在
   > 正常窗口的 Chrome / Edge 里手动完成。

结果会写入 `extension/test/last-run.txt`，例如：

```
# 同频 SameWave · 扩展自测报告（自动生成，请勿手改）
# 结论: PASS
# 实机加载: SKIPPED（headless Chrome 不加载扩展，未验证）
[5/7] headless Chrome 运行 harness
  OK  ALL PASS · 24/24
  ...
  结论: PASS · 全部检查通过
```

其他工具命令（都在项目根目录执行）：

```bash
# 重新生成三档图标（系统 python3 + Pillow）
python3 tools/make_icons.py

# 打包成 dist/samewave-extension-v0.1.0.zip（顶层目录 samewave-extension/）
bash tools/package_extension.sh
```

也可以手动打开测试页复查（需要本地 http server，因为测试会加载同目录的 CSS/JS）：

```bash
cd samewave
python3 -m http.server 8791 --bind 127.0.0.1 --directory .
# 浏览器打开：127.0.0.1:8791/extension/test/harness.html
```

测试覆盖：课堂检测 / 文档检测 / PDF 检测 / 登录页不激活 / 考试页不激活 / 密码框不激活 /
文字太少不激活 / 已临时关闭站点不激活 / 句首锚点 2 字与提示词 4 字 / 长段呼吸分组 ≤84 字 /
短段不分组 / 字距词距行高生效 / 幂等 / `textContent` 前后一致 / `revert` 完全还原 /
表单与可编辑区不被改 / 链接与代码块不被改 / 隐藏与 aria-hidden 不被改 / 单次最多 300 块 /
空 targets 不改页面 / 无声朗读 start-stop / 过短文本与过短选区不触发 / 正常选区触发且不改选区 /
capture 模式无过渡 / 默认值与规格一致 / 零界面（无按钮无浮层）/ PDF 阅读带只在 pdf 场景出现。

---

## 三、权限解释

`manifest.json` 里的权限只有一条：

| 权限 | 用途 |
| --- | --- |
| `storage` | 保存你调整的开关、字距/词距/行高、以及「临时关闭的站点」名单。仅存在本机 `chrome.storage.local`，不上传。 |

**为什么内容脚本匹配 `<all_urls>`，却没有 `host_permissions`？**

- `content_scripts.matches` 决定「在哪些页面注入排版引擎」，它需要覆盖课堂与文档站点，
  因此使用 `<all_urls>`；
- `host_permissions` 授予的是「跨域读取页面内容 / 发起请求」的能力，同频完全不需要，
  所以刻意不申请；
- 内容脚本只在**当前页面自己的 DOM** 里做样式与结构微调，不读取、不发送页面内容。
  安装时 Chrome 会显示「读取和更改您在所有网站上的数据」这类通用提示，这是 `<all_urls>`
  内容脚本的固定提示；同频没有任何网络权限，也没有后台请求。

**为什么没有 `action` 字段？**

- `action` 就是浏览器工具栏上的那个图标按钮。同频刻意不声明它——没有图标、没有弹出面板。
  这是产品原则：被看见的帮助，有时候比困难本身更重。

没有使用的权限：`tabs`、`activeTab`、`scripting`、`webRequest`、`cookies`、`history`、`downloads`……
一个都没有申请。快捷键只向当前标签页发送一条本地消息（只取 tab id，不读取 URL）。

---

## 四、隐私自证（3 分钟）

1. **网络面板**：在课堂上打开 DevTools（`F12`）→ Network 面板 → 清空 → 刷新页面 →
   页面会加载它自己的资源；扩展**不会产生任何请求**。在过滤框输入 `samewave`，结果应为 0 条。
2. **触发无声朗读再观察**：选中一段话，让光晕亮起来，Network 面板仍然没有任何新请求；
   Console 也没有任何输出（扩展不打印页面文字）。
3. **存储检查**：DevTools → Application → Storage，扩展域下只有 `samewave.settings.v1`
   这一条偏好设置，不含任何页面文字、URL 或阅读时长。
4. **代码级自证**（在项目根目录执行，应无输出）：

   ```bash
   grep -rnE 'fetch\s*\(|XMLHttpRequest|sendBeacon|WebSocket|https?://' \
     extension/src extension/manifest.json
   grep -rnE 'console\.(log|info|debug|warn|error)' extension/src extension/manifest.json
   ```

5. **本地语音**：无声朗读只挑 `voice.localService === true` 的系统本地语音，
   且 `volume = 0`（默认静音，只借语音时间轴移动光标）；找不到本地语音时按
   260 字/分钟 × rate 的阅读速度计时降级，绝不上传文字、绝不调用云端 TTS。

---

## 五、已知限制（诚实清单）

- **PDF**：Chrome 内置 PDF 阅读器属于受限页面，扩展通常无法注入；只有在可注入的 PDF 包装页
  （如 pdf.js 类阅读器）上生效，且 **PDF 只启用无声朗读 + 阅读带，不改排版**。
- **平台差异**：场景检测是本地启发式（URL 白名单 + DOM 信号 + 负向一票否决），
  不是对每个学习平台的精确适配。未覆盖的站点不会生效，也不会乱改页面。
- **中英混排**：呼吸分组按中文标点（。！？；）与逗号做启发式切分；无标点长句、中英混排的
  切分效果可能不理想。
- **布局边界**：为避免破坏页面，扩展只处理 `display: block / list-item` 且子元素仅为行内元素的
  文字块；flex / grid 容器会跳过。极端布局（多列、绝对定位）下呼吸组的 `width: 100%` 可能改变节奏。
- **语音时间轴**：部分系统没有本地中文语音，或本地语音不触发 `boundary` 事件时，
  光标按估算速度移动，可能略快或略慢。
- **顶层页面**：`all_frames: false`，iframe 内的内容暂不处理（避免破坏嵌入式控件）。
- **快捷键**：`chrome://`、`edge://`、扩展页等受限页面上不可用。
- **自动化验证边界**：本机 Chrome 157 的 headless 模式不加载扩展，自动化只能验证三个纯 DOM 模块、
  manifest 结构、隐私约束与设置页降级；「真实加载扩展」这一步需要在正常窗口按第一节手动验证。
- **真实用户测试**：尚未完成目标用户（读写困难学生）的可用性测试。下一步计划邀请 10 位同学
  试用并记录偏好；在此之前不发布任何效果数据。

---

## 六、目录结构

```
samewave-extension/
├── manifest.json               # MV3；无 action；permissions 仅 storage；无 host_permissions
├── icons/                      # 16 / 48 / 128 三档（Pillow 生成）
├── src/
│   ├── background.js           # Service Worker：默认设置 + Alt+Shift+9 转发
│   ├── settings.js             # chrome.storage → localStorage → 内存 三档降级
│   ├── content/
│   │   ├── detect.js           # 场景检测（纯 DOM，本地启发式）
│   │   ├── soften.js           # 排版软化（纯 DOM，幂等、textContent 不变）
│   │   ├── silent-read.js      # 无声朗读（纯 DOM，本地语音时间轴 / 字速降级）
│   │   ├── main.js             # 调度：检测 → 软化 → 装选中监听
│   │   ├── soften.css          # 字距 / 行高 / 锚点 / 呼吸组
│   │   └── halo.css            # 右缘光晕 / 2px 细光标 / PDF 阅读带
│   └── options/                # 品牌化设置页（无 chrome.storage 时自动降级）
└── test/
    ├── harness.html            # 断言 + 结果面板
    └── fixtures.js             # 本地固定 DOM 夹具
```

三个纯 DOM 模块（`detect.js` / `soften.js` / `silent-read.js`）不依赖任何 `chrome.*` API，
可以被普通网页直接 `<script>` 引入——演示站用的就是同一套引擎。
