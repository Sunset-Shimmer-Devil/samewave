/* 同频 SameWave · 测试夹具
 *
 * 所有夹具都是本地静态 DOM，不加载任何外部资源；通过 document.body.innerHTML 渲染到 harness 页里，
 * 每一条断言渲染自己的夹具，互不干扰。
 */
(function (global) {
  'use strict';

  /* 假 location：只给 hostname / pathname / search / hash，避免夹带任何真实或示例 URL 字符串 */
  var LOC = {
    classroom: { hostname: 'example.com', pathname: '/classroom/12', search: '', hash: '' },
    document: { hostname: 'example.com', pathname: '/notes/12', search: '', hash: '' },
    login: { hostname: 'example.com', pathname: '/login', search: '', hash: '' },
    exam: { hostname: 'example.com', pathname: '/exam/42', search: '', hash: '' },
    platform: { hostname: 'meeting.tencent.com', pathname: '/course/8', search: '', hash: '' }
  };

  function render(html) {
    document.body.innerHTML = html;
    return document.body;
  }

  /** 假课堂：16:9 幻灯片舞台 + 实时字幕面板（字幕 > 200 字） */
  function classroom() {
    return '' +
      '<header class="sw-fixture-head" style="max-width:960px">' +
        '<h1>云课 · 直播中｜《中国现当代文学》第 12 讲：鲁迅的叙事视角</h1>' +
        '<p>老师：林教授 · 3,842 人在线 · 课程回放将在下课后生成</p>' +
      '</header>' +
      '<section style="display:flex;gap:24px;max-width:1200px;margin-top:16px">' +
        '<div data-slide-stage="1" class="slide-stage" style="width:760px;aspect-ratio:16/9;padding:24px;border:1px solid #ddd;background:#fff">' +
          '<h2>鲁迅的叙事视角</h2>' +
          '<ul>' +
            '<li>第一人称叙事把读者放在“我”的位置上，叙述距离却让真相始终隔着一层。</li>' +
            '<li>反讽在《阿Q正传》里层层叠加：言语反讽、情境反讽与结构反讽同时出现。</li>' +
            '<li>看客形象是最冷的一层背景：围观者既不参与，也不离开，只是看着。</li>' +
          '</ul>' +
        '</div>' +
        '<aside class="transcript" role="log" aria-label="实时字幕">' +
          '<h2>实时字幕 · 自动生成</h2>' +
          '<p>因此，叙事视角不是一个技术问题，而是一个伦理问题：谁在讲、讲给谁听、谁被看见、谁被省略，决定了一篇小说的重量。</p>' +
          '<p>重点在于“叙述距离”。鲁迅常常先用第一人称把读者拉近，再用反讽把读者推开，于是同情与批判在同一段文字里同时发生。</p>' +
          '<p>定义一下：所谓“看客”，指的是那些在场却不行动的人。他们不是恶人，却构成了最日常的残忍；《药》里的茶馆、《孔乙己》里的酒客都是这样。</p>' +
          '<p>所以，当我们读鲁迅时，要留意叙述者有没有在替我们说话。很多时候，那句听起来最诚恳的话，正是反讽的起点；而真正被同情的人，反而没有台词。</p>' +
        '</aside>' +
      '</section>';
  }

  /** 假课堂 + 密码框（负向：不该激活） */
  function classroomWithPassword() {
    return classroom() + '<form style="margin-top:16px"><label>教务系统登录 <input type="password" value=""></label></form>';
  }

  /** 长文文档：7 段、正文超过 1200 字、栏宽 720px */
  function documentFixture() {
    return '' +
      '<article style="max-width:720px;margin:0 auto;padding:24px">' +
        '<h1>课程讲义：鲁迅的叙事视角</h1>' +
        '<p>鲁迅的叙事视角并不是一个单纯的技巧问题。第一人称的“我”把读者放在一个具体的位置上，但这个位置未必可靠：叙述者可能不知道全部事实，也可能不愿意说出全部事实。于是读者在阅读的过程中，既要跟着“我”往前走，又要不断怀疑“我”的判断，这种双重的阅读姿态，正是鲁迅小说最容易被忽略的入口。</p>' +
        '<p>叙述距离是理解鲁迅小说的另一把钥匙。所谓距离，指的是叙述者与人物、与读者之间的远近。距离太近，读者会完全认同叙述者，失去批判的空间；距离太远，读者又会失去共情的入口。鲁迅常常在同一段文字里把距离推近又拉远，让同情与批判同时发生，让读者在两种情绪之间来回摆荡。</p>' +
        '<p>反讽在《阿Q正传》里层层叠加。言语反讽是说话人说的和想的不一样；情境反讽是人物以为的与读者看到的相反；结构反讽则是整篇小说的安排让结局与期待形成落差。三种反讽同时工作，读者才会在笑过之后感到冷，才会意识到自己刚才笑的其实是自己。</p>' +
        '<p>看客形象是鲁迅笔下最冷的一层背景。《药》里的茶馆茶客、《孔乙己》里的酒客、《祝福》里听祥林嫂讲故事的人们，他们并不邪恶，只是既不参与也不离开。这种“在场的不行动”，比明确的恶意更让人难受，因为它太日常了，日常到我们每个人都可能在某个时刻成为其中的一员。</p>' +
        '<p>因此，读鲁迅时不妨多问一句：这句话是谁在说？他说给谁听？他希望我相信什么？当我们开始留意叙述视角，小说就不再是一个完整的故事，而是一场精心安排的观看：有人被看见，有人被省略，有人被安排成看客，而读者站在最外层，被邀请去辨认这一切。</p>' +
        '<p>所以，叙事视角的练习可以从改写开始。把一段第一人称的叙述改成第三人称，看看哪些信息消失了；再把一段第三人称改成第一人称，看看哪些情绪被放大了。改写不是为了替代阅读，而是为了让阅读多一层自觉，让那些原本自动滑过的句子重新变得可见。</p>' +
        '<p>最后要提醒的是，视角分析并不等于寻找作者的真实意图。我们不需要知道鲁迅当时在想什么，只需要看清楚文本让读者站在哪里、看见什么、忽略什么。把这个位置看清楚，阅读就从“接受结论”变成了“参与判断”，这也是文学课最想留下的能力。</p>' +
        '<p>课后练习因此分成三步。第一步，找出小说里所有“我”出现的位置，标出每一次“我”知道什么、不知道什么。第二步，把其中一段改写成第三人称，观察哪些信息必须补充，哪些语气必须放弃。第三步，比较两个版本，写下修改前后读者与人物之间的距离变化。</p>' +
        '<p>完成练习时不必追求标准答案。视角分析的价值不在于得出唯一正确的解释，而在于让读者意识到：任何叙述都经过安排，任何安排都会产生立场。当我们能看见叙述者的位置，也就开始能看见自己的位置，这正是阅读最朴素也最有用的自觉。</p>' +
        '<p>如果时间允许，还可以把同一段文字交给同学朗读，比较每个人停顿的位置。停顿是理解的外化，它往往比笔记更能暴露读者在哪里卡住、在哪里犹豫、在哪里被触动。听见别人的停顿，也是听见另一种阅读方式。这也是我们把这门课放在大一的原因：越早学会看叙述，越不容易被叙述带走。</p>' +
      '</article>';
  }

  /** PDF 阅读器外壳（只启用无声朗读，不改排版） */
  function pdf() {
    var text = '' +
      'PDF 阅读器里的段落用于验证：同频只启用无声朗读与阅读带，不改动 PDF 的排版。' +
      '这里继续放一些足够长的文字，让页面的可读文字数量超过三百字，从而不会触发“文字太少”的负向判定。' +
      '真实场景中，浏览器内置的 PDF 阅读器是受限页面，扩展通常无法注入，所以这条路径只是能力的兜底。' +
      '另外，阅读带只在指针移动时出现，两秒无操作会自动淡出，不会在页面上留下任何额外界面或按钮。';
    return '' +
      '<div style="max-width:900px;padding:24px">' +
        '<div id="viewer" class="pdfViewer" style="width:700px;border:1px solid #ccc;padding:16px">' +
          '<div data-page-number="1">' +
            '<p>第一页 · 讲义原文</p>' +
            '<p>' + text + '</p>' +
            '<p>' + text + '</p>' +
          '</div>' +
        '</div>' +
      '</div>';
  }

  /** 文字太少：不该激活 */
  function tiny() {
    return '<main><p>只有一句话。</p></main>';
  }

  /** 短语料：锚点 / 呼吸分组 / 幂等 / 还原测试共用 */
  function paragraphs() {
    return '' +
      '<main style="max-width:720px">' +
        '<p id="swp-long">因此，阅读并不是把每个字都看清楚，而是让眼睛在句子之间找到可以停下来的地方。长段落之所以让人疲惫，往往不是因为字数多，而是因为缺少呼吸的节拍；当一句话一口气说了太多事情，读者就会在句尾迷失方向。我们把长段切成小组，就是为了给阅读留出换气的机会。所以，排版上的每一次停顿，都是在替读者省一点力气：让眼睛知道哪里可以休息，让理解有机会追上文字。</p>' +
        '<p id="swp-short">阅读是一种需要耐心的活动，它要求我们把注意力留在句子上。</p>' +
        '<p id="swp-cue">因此我们在阅读时需要放慢速度，让眼睛跟上句子的节奏。</p>' +
        '<p id="swp-normal">慢下来并不等于读得慢，而是让理解跟上眼睛的速度。</p>' +
      '</main>';
  }

  /** 表单 / 可编辑区 / 链接 / 代码块 / 隐藏元素：都不该被碰 */
  function forms() {
    return '' +
      '<main style="max-width:720px">' +
        '<form id="sw-form">' +
          '<label>姓名 <input id="sw-input" type="text" value="张三"></label>' +
          '<div id="sw-editable" contenteditable="true">这是可编辑区域里的文字，同频不应该碰它，也不应该给它加任何样式。</div>' +
        '</form>' +
        '<pre id="sw-pre"><code>const x = 1; // 代码块不处理</code></pre>' +
        '<p id="sw-link-holder">这是一段普通文字，但里面包含 <a href="#" id="sw-link">一个链接</a>，所以整段都应该被跳过，避免改动链接。</p>' +
        '<p id="sw-plain">这是一段正常的段落文字，长度超过二十四个字，应该被正常软化处理。</p>' +
        '<p id="sw-hidden" style="display:none">隐藏段落里的文字不应该被处理，虽然长度也超过二十四个字。</p>' +
        '<p id="sw-aria" aria-hidden="true">aria-hidden 的段落不应该被处理，虽然它的长度也超过二十四个字。</p>' +
      '</main>';
  }

  /** 大量段落：验证单次最多处理 300 块 */
  function bulk(count) {
    var html = '<main id="sw-bulk">';
    for (var i = 0; i < count; i++) {
      html += '<p>第 ' + (i + 1) + ' 段用于验证单次处理上限的文字，长度已经超过二十四个字，因此应该进入候选列表。</p>';
    }
    return html + '</main>';
  }

  /** 无声朗读夹具 */
  function readFixture() {
    return '' +
      '<main style="max-width:720px">' +
        '<p id="sw-read-target">雨是最寻常的，一下就是三两天。可别恼。看，像牛毛，像花针，像细丝，密密地斜织着，人家屋顶上全笼着一层薄烟。</p>' +
        '<p id="sw-short-target">短</p>' +
      '</main>';
  }

  global.SWFixtures = {
    LOC: LOC,
    render: render,
    loc: function (name) {
      return LOC[name] || LOC.classroom;
    },
    classroom: classroom,
    classroomWithPassword: classroomWithPassword,
    documentFixture: documentFixture,
    pdf: pdf,
    tiny: tiny,
    paragraphs: paragraphs,
    forms: forms,
    bulk: bulk,
    readFixture: readFixture
  };
})(window);
