/* synced from extension/src/content/soften.js — do not edit */
/* 同频 SameWave · 排版软化（纯 DOM 模块，可在普通网页直接引入）
 *
 * 只做三件很轻的事，原文一个字都不改：
 *   1. 字距 +0.045em、词距 +0.08em、行高 1.62（通过 CSS 变量交给样式表）；
 *   2. 句首锚点加粗（中文默认 2 字；句首是「因此/重点/定义…」时扩到 4 字）；
 *   3. 长段呼吸分组（≥140 字的长段按语义切成 ≤84 字的组，组间 0.16em 停顿）。
 *
 * 安全约定：
 *   - 完全幂等：块上打 data-sw / data-sw-anchor 标记，重复 apply 不新增节点；
 *   - textContent 前后完全一致（测试项）；
 *   - 不动表单控件、可编辑区、aria-hidden、隐藏元素、链接、代码块；
 *   - 单次最多 300 块，requestIdleCallback 分片；任何异常都撤销半成品，不把页面改坏。
 */
(function (global) {
  'use strict';

  var MAX_BLOCKS = 300;
  var INLINE_TAGS = { SPAN: true, B: true, I: true, EM: true, STRONG: true, BR: true };
  var SKIP_INLINE_TAGS = 'a, code, pre, svg, canvas, input, textarea, button, select';
  var CUE_WORDS = ['因此', '所以', '重点', '注意', '定义', '结论', '关键', '本质', '首先', '第一步'];
  var SENTENCE_END = '。！？!?；;';
  var CLOSING_CHARS = '\u201d"\u300f\u300d\u3011\uff09)\u2026'; // ” 」 」 】 ） ) …
  var CLAUSE_SEPARATORS = '\uff0c,\u3001\uff1a:'; // ， , 、 ： :
  var SHOW_TEXT = 4;   // NodeFilter.SHOW_TEXT
  var SHOW_ELEMENT = 1; // NodeFilter.SHOW_ELEMENT

  var DEFAULTS = {
    letterSpacingEm: 0.045,
    wordSpacingEm: 0.08,
    lineHeight: 1.62,
    anchors: true,
    anchorChars: 2,
    cueAnchorChars: 4,
    breathing: {
      enabled: true,
      minChars: 140,
      maxGroupChars: 84,
      blockGapEm: 0.16
    },
    maxBlocks: MAX_BLOCKS
  };

  function deepFreeze(node) {
    if (!node || typeof node !== 'object') return node;
    Object.keys(node).forEach(function (key) {
      deepFreeze(node[key]);
    });
    return Object.freeze(node);
  }

  function numberInRange(value, min, max, fallback) {
    var n = typeof value === 'number' ? value : parseFloat(value);
    if (!isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function integerInRange(value, min, max, fallback) {
    return Math.round(numberInRange(value, min, max, fallback));
  }

  /** 把「设置对象」或「扁平选项」收敛成排版参数。 */
  function normalizeOptions(options) {
    options = options && typeof options === 'object' ? options : {};
    var soften = options.soften && typeof options.soften === 'object' ? options.soften : options;
    var breathing = options.breathing && typeof options.breathing === 'object' ? options.breathing : {};
    return {
      letterSpacingEm: numberInRange(soften.letterSpacingEm, 0, 0.2, DEFAULTS.letterSpacingEm),
      wordSpacingEm: numberInRange(soften.wordSpacingEm, 0, 0.3, DEFAULTS.wordSpacingEm),
      lineHeight: numberInRange(soften.lineHeight, 1, 2.6, DEFAULTS.lineHeight),
      anchors: soften.anchors !== false,
      anchorChars: integerInRange(soften.anchorChars, 1, 6, DEFAULTS.anchorChars),
      cueAnchorChars: integerInRange(soften.cueAnchorChars, 1, 8, DEFAULTS.cueAnchorChars),
      breathing: {
        enabled: breathing.enabled !== false,
        minChars: integerInRange(breathing.minChars, 80, 600, DEFAULTS.breathing.minChars),
        maxGroupChars: integerInRange(breathing.maxGroupChars, 40, 160, DEFAULTS.breathing.maxGroupChars),
        blockGapEm: numberInRange(breathing.blockGapEm, 0, 1, DEFAULTS.breathing.blockGapEm)
      },
      maxBlocks: integerInRange(options.maxBlocks, 1, MAX_BLOCKS, MAX_BLOCKS),
      targets: options.targets
    };
  }

  /* ------------------------------------------------------------ 目标解析 */

  function autoCollectTargets(doc) {
    var selectors = [
      'article p', 'article li', 'article blockquote',
      'main p', 'main li', 'main blockquote',
      '.prose p', '.prose li',
      '[role="document"] p', '[role="document"] li'
    ];
    var out = [];
    selectors.forEach(function (selector) {
      var nodes;
      try {
        nodes = doc.querySelectorAll(selector);
      } catch (e) {
        return;
      }
      for (var i = 0; i < nodes.length; i++) {
        if (out.indexOf(nodes[i]) === -1) out.push(nodes[i]);
      }
    });
    return out;
  }

  function resolveTargets(doc, opts) {
    var targets = [];
    var provided = opts.targets;
    if (provided && typeof provided.length === 'number') {
      for (var i = 0; i < provided.length; i++) targets.push(provided[i]);
    } else {
      targets = autoCollectTargets(doc);
    }
    return targets.slice(0, opts.maxBlocks);
  }

  /* ------------------------------------------------------------ 目标过滤 */

  /** 只允许行内元素（span/b/i/em/strong/br）作为后代；其余一律跳过。 */
  function hasOnlyInlineContent(el, doc) {
    var walker;
    try {
      walker = doc.createTreeWalker(el, SHOW_ELEMENT, null);
    } catch (e) {
      return false;
    }
    var node = null;
    while ((node = walker.nextNode())) {
      if (!INLINE_TAGS[node.tagName]) return false;
      if (node.tagName === 'BR') continue;
      if (node.hasAttribute('contenteditable')) return false;
      if (node.hasAttribute('aria-hidden') && node.getAttribute('aria-hidden') === 'true') return false;
      try {
        if (node.matches(SKIP_INLINE_TAGS)) return false;
      } catch (e) {
        return false;
      }
    }
    return true;
  }

  function computedStyleOf(el, doc) {
    var view = (doc && doc.defaultView) || global;
    try {
      return view.getComputedStyle(el);
    } catch (e) {
      return null;
    }
  }

  /**
   * 判断一个目标是否可以软化。
   * 返回 null 表示可以；返回字符串表示跳过原因（便于统计 skipped）。
   */
  function skipReasonOf(el, doc) {
    if (!el || el.nodeType !== 1) return 'not-element';
    if (el.hasAttribute('data-sw') || el.hasAttribute('data-sw-anchor')) return 'already-processed';
    var text = String(el.textContent || '');
    if (text.replace(/\s+/g, '').length < 24) return 'too-short';
    if (el.isContentEditable) return 'editable';
    try {
      if (el.closest('input, textarea, button, select, a, code, pre, svg, canvas, [contenteditable], [aria-hidden="true"]')) {
        return 'excluded-context';
      }
    } catch (e) {
      return 'excluded-context';
    }
    if (el.getClientRects && el.getClientRects().length === 0) return 'hidden';
    var computed = computedStyleOf(el, doc);
    if (!computed) return 'no-style';
    if (computed.display === 'none' || computed.visibility !== 'visible') return 'hidden';
    // 只用 block / list-item 承载行高与分组；flex/grid/inline 容器交给页面自己
    if (computed.display !== 'block' && computed.display !== 'list-item') return 'display';
    if (!hasOnlyInlineContent(el, doc)) return 'structure';
    return null;
  }

  /* ------------------------------------------------------ 文字节点映射 */

  /** 收集元素内全部非空文本节点，并把 el.textContent 的字符偏移映射到 (node, offset)。 */
  function textNodeMap(el, doc) {
    var items = [];
    var total = 0;
    var walker;
    try {
      walker = doc.createTreeWalker(el, SHOW_TEXT, null);
    } catch (e) {
      return { items: items, total: 0 };
    }
    var node = null;
    while ((node = walker.nextNode())) {
      var data = node.data || '';
      if (!data.length) continue;
      items.push({ node: node, start: total, end: total + data.length, length: data.length });
      total += data.length;
    }
    return { items: items, total: total };
  }

  function locateStart(map, offset) {
    var items = map.items;
    if (!items.length) return null;
    if (offset <= 0) return { node: items[0].node, offset: 0 };
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (offset < item.start + item.length) {
        return { node: item.node, offset: Math.max(0, offset - item.start) };
      }
    }
    var last = items[items.length - 1];
    return { node: last.node, offset: last.length };
  }

  function locateEnd(map, offset) {
    var items = map.items;
    if (!items.length) return null;
    if (offset <= 0) return { node: items[0].node, offset: 0 };
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (offset <= item.start + item.length) {
        return { node: item.node, offset: Math.min(offset - item.start, item.length) };
      }
    }
    var last = items[items.length - 1];
    return { node: last.node, offset: last.length };
  }

  /** 用 Range 把 el 内 [start, end) 的字符包成一个新元素；失败返回 null（绝不半途抛错）。 */
  function wrapRange(doc, el, start, end, tagName, className) {
    if (!(end > start)) return null;
    var map = textNodeMap(el, doc);
    if (!map.items.length) return null;
    var from = locateStart(map, start);
    var to = locateEnd(map, end);
    if (!from || !to) return null;
    var range;
    try {
      range = doc.createRange();
      range.setStart(from.node, from.offset);
      range.setEnd(to.node, to.offset);
    } catch (e) {
      return null;
    }
    if (range.collapsed) return null;
    var wrapper = doc.createElement(tagName || 'span');
    if (className) wrapper.className = className;
    try {
      var fragment = range.extractContents();
      range.insertNode(wrapper);
      wrapper.appendChild(fragment);
    } catch (e) {
      return null;
    }
    if (!wrapper.textContent || !wrapper.firstChild) {
      unwrap(wrapper);
      return null;
    }
    return wrapper;
  }

  function unwrap(el) {
    var parent = el.parentNode;
    if (!parent) return;
    while (el.firstChild) parent.insertBefore(el.firstChild, el);
    parent.removeChild(el);
  }

  /* ------------------------------------------------------------ 语义切分 */

  function trimSpan(text, span) {
    var start = span.start;
    var end = span.end;
    while (start < end && /\s/.test(text.charAt(start))) start++;
    while (end > start && /\s/.test(text.charAt(end - 1))) end--;
    span.start = start;
    span.end = end;
    return span;
  }

  /** 按句号/分号/问号/感叹号 + 换行切句，逐句去掉首尾空白。 */
  function splitSentences(text) {
    var spans = [];
    var start = 0;
    var i = 0;
    while (i < text.length) {
      var ch = text.charAt(i);
      if (ch === '\n') {
        spans.push(trimSpan(text, { start: start, end: i }));
        start = i + 1;
        i += 1;
        continue;
      }
      if (SENTENCE_END.indexOf(ch) !== -1) {
        var end = i + 1;
        while (end < text.length && CLOSING_CHARS.indexOf(text.charAt(end)) !== -1) end++;
        spans.push(trimSpan(text, { start: start, end: end }));
        start = end;
        i = end;
        continue;
      }
      i += 1;
    }
    if (start < text.length) spans.push(trimSpan(text, { start: start, end: text.length }));
    return spans.filter(function (span) {
      return span.end > span.start;
    });
  }

  /** 单句超过 maxGroupChars 时，先按逗号/顿号/冒号继续切，再按字数均分硬切。 */
  function splitClauses(text, span, maxGroupChars) {
    if (span.end - span.start <= maxGroupChars) return [span];
    var pieces = [];
    var clauseStart = span.start;
    for (var i = span.start; i < span.end; i++) {
      if (CLAUSE_SEPARATORS.indexOf(text.charAt(i)) !== -1) {
        pieces.push({ start: clauseStart, end: i + 1 });
        clauseStart = i + 1;
      }
    }
    if (clauseStart < span.end) pieces.push({ start: clauseStart, end: span.end });

    var out = [];
    pieces.forEach(function (piece) {
      trimSpan(text, piece);
      if (piece.end <= piece.start) return;
      var length = piece.end - piece.start;
      if (length <= maxGroupChars) {
        out.push(piece);
        return;
      }
      // 均分而不是「满 84 再余 2」，避免出现单字孤行
      var chunks = Math.ceil(length / maxGroupChars);
      var size = Math.ceil(length / chunks);
      var cursor = piece.start;
      while (cursor < piece.end) {
        out.push({ start: cursor, end: Math.min(cursor + size, piece.end) });
        cursor += size;
      }
    });
    return out;
  }

  /** 把长段按语义拼成 ≤ maxGroupChars 的呼吸组。 */
  function buildBreathGroups(text, maxGroupChars) {
    var sentences = splitSentences(text);
    var clauses = [];
    sentences.forEach(function (sentence) {
      splitClauses(text, sentence, maxGroupChars).forEach(function (clause) {
        clauses.push(clause);
      });
    });
    var groups = [];
    var current = null;
    clauses.forEach(function (clause) {
      if (!current) {
        current = { start: clause.start, end: clause.end };
        return;
      }
      if (clause.end - current.start <= maxGroupChars) {
        current.end = clause.end;
        return;
      }
      groups.push(current);
      current = { start: clause.start, end: clause.end };
    });
    if (current) groups.push(current);
    return groups;
  }

  function startsWithCue(text, start) {
    for (var i = 0; i < CUE_WORDS.length; i++) {
      var cue = CUE_WORDS[i];
      if (text.substr(start, cue.length) === cue) return true;
    }
    return false;
  }

  /* ------------------------------------------------------------ 单块处理 */

  function wrapAnchors(el, doc, opts, text) {
    var sentences = splitSentences(text);
    var count = 0;
    sentences.forEach(function (sentence) {
      var length = sentence.end - sentence.start;
      if (length <= 0) return;
      var cue = startsWithCue(text, sentence.start);
      var anchorLength = Math.min(length, cue ? opts.cueAnchorChars : opts.anchorChars);
      if (anchorLength < 1) return;
      if (wrapRange(doc, el, sentence.start, sentence.start + anchorLength, 'b', 'sw-anchor')) count++;
    });
    return count;
  }

  function wrapBreathing(el, doc, opts, text) {
    var groups = buildBreathGroups(text, opts.breathing.maxGroupChars);
    if (groups.length < 2) return 0; // 组数不足 2 就保持连续段落
    var count = 0;
    groups.forEach(function (group) {
      if (wrapRange(doc, el, group.start, group.end, 'span', 'sw-breath')) count++;
    });
    return count;
  }

  /** 撤销单个块上的全部「同频」痕迹（异常兜底用）。 */
  function revertBlock(el) {
    if (!el || el.nodeType !== 1) return;
    var wrappers = el.querySelectorAll ? el.querySelectorAll('.sw-anchor, .sw-breath') : [];
    for (var i = wrappers.length - 1; i >= 0; i--) unwrap(wrappers[i]);
    if (el.classList) el.classList.remove('sw-soften');
    el.removeAttribute('data-sw');
    el.removeAttribute('data-sw-anchor');
  }

  function applyToTarget(el, opts, doc) {
    if (!el || el.nodeType !== 1) return { skipped: true };
    var reason = skipReasonOf(el, doc);
    if (reason) return { skipped: true, reason: reason };
    var original = String(el.textContent || '');
    var anchors = 0;
    var breathGroups = 0;
    try {
      el.classList.add('sw-soften');
      if (opts.anchors) anchors = wrapAnchors(el, doc, opts, original);
      if (opts.breathing.enabled && original.length >= opts.breathing.minChars) {
        breathGroups = wrapBreathing(el, doc, opts, original);
      }
      el.setAttribute('data-sw', breathGroups >= 2 ? 'breath' : 'softened');
      if (anchors > 0) el.setAttribute('data-sw-anchor', '1');
    } catch (e) {
      revertBlock(el);
      return { skipped: true, reason: 'exception' };
    }
    return { skipped: false, anchors: anchors, breathGroups: breathGroups };
  }

  function applyDocumentVars(doc, opts) {
    var root = doc.documentElement;
    if (!root || !root.style) return;
    root.classList.add('sw-active');
    root.style.setProperty('--sw-ls', opts.letterSpacingEm + 'em');
    root.style.setProperty('--sw-ws', opts.wordSpacingEm + 'em');
    root.style.setProperty('--sw-lh', String(opts.lineHeight));
    root.style.setProperty('--sw-breath-gap', opts.breathing.blockGapEm + 'em');
  }

  /* --------------------------------------------------------------- 对外 */

  /** 同步应用：测试与演示站用；扩展里请用 applyAsync 以免打断主线程。 */
  function apply(doc, options) {
    doc = doc && doc.nodeType === 9 ? doc : global.document;
    var stats = { blocks: 0, anchors: 0, breathGroups: 0, skipped: 0 };
    if (!doc || !doc.body) return stats;
    var opts = normalizeOptions(options);
    applyDocumentVars(doc, opts);
    var targets = resolveTargets(doc, opts);
    for (var i = 0; i < targets.length; i++) {
      var outcome = applyToTarget(targets[i], opts, doc);
      if (outcome.skipped) {
        stats.skipped++;
        continue;
      }
      stats.blocks += 1;
      stats.anchors += outcome.anchors;
      stats.breathGroups += outcome.breathGroups;
    }
    return stats;
  }

  /**
   * 分片应用：每帧最多处理 CHUNK 块，用完即走，不长时间占用主线程。
   * 返回 { cancel(), isDone(), stats }，便于页面切换/关闭时取消。
   */
  function applyAsync(doc, options, callback) {
    doc = doc && doc.nodeType === 9 ? doc : global.document;
    var opts = normalizeOptions(options);
    var stats = { blocks: 0, anchors: 0, breathGroups: 0, skipped: 0 };
    var finished = false;
    var cancelled = false;
    var index = 0;
    var CHUNK = 24;
    var targets = [];
    if (doc && doc.body) {
      applyDocumentVars(doc, opts);
      targets = resolveTargets(doc, opts);
    }
    var win = (doc && doc.defaultView) || global;
    var requestIdle = typeof win.requestIdleCallback === 'function' ? win.requestIdleCallback.bind(win) : null;

    function finish() {
      if (finished) return;
      finished = true;
      if (typeof callback === 'function') callback(stats);
    }

    function step() {
      if (cancelled) return;
      var end = Math.min(index + CHUNK, targets.length);
      for (; index < end; index++) {
        var outcome = applyToTarget(targets[index], opts, doc);
        if (outcome.skipped) {
          stats.skipped++;
          continue;
        }
        stats.blocks += 1;
        stats.anchors += outcome.anchors;
        stats.breathGroups += outcome.breathGroups;
      }
      if (index >= targets.length) {
        finish();
        return;
      }
      schedule();
    }

    function schedule() {
      if (typeof requestIdle === 'function') {
        try {
          requestIdle(step, { timeout: 1000 });
          return;
        } catch (e) {
          /* 退回 setTimeout */
        }
      }
      win.setTimeout(step, 16);
    }

    var token = {
      cancel: function () {
        cancelled = true;
      },
      isDone: function () {
        return finished;
      },
      stats: stats
    };
    schedule();
    return token;
  }

  /** 完整撤销：拆包层、去 class、清标记、还原 html 上的激活状态。 */
  function revert(doc) {
    doc = doc && doc.nodeType === 9 ? doc : global.document;
    var stats = { blocks: 0, anchors: 0, breathGroups: 0, skipped: 0 };
    if (!doc || !doc.querySelectorAll) return stats;

    var guard = 0;
    while (guard++ < 12) {
      var wrappers = doc.querySelectorAll('[data-sw-anchor] .sw-anchor, [data-sw] .sw-breath');
      if (!wrappers.length) break;
      for (var i = wrappers.length - 1; i >= 0; i--) {
        if (wrappers[i].classList.contains('sw-anchor')) stats.anchors++;
        else stats.breathGroups++;
        unwrap(wrappers[i]);
      }
    }

    var blocks = doc.querySelectorAll('.sw-soften');
    for (var j = 0; j < blocks.length; j++) {
      blocks[j].classList.remove('sw-soften');
      stats.blocks++;
    }
    // 兜底：清理可能残留的标记（中途异常时也不会留脏）
    var marked = doc.querySelectorAll('[data-sw], [data-sw-anchor]');
    for (var k = 0; k < marked.length; k++) {
      marked[k].removeAttribute('data-sw');
      marked[k].removeAttribute('data-sw-anchor');
    }

    var root = doc.documentElement;
    if (root) {
      root.classList.remove('sw-active');
      if (root.style) {
        root.style.removeProperty('--sw-ls');
        root.style.removeProperty('--sw-ws');
        root.style.removeProperty('--sw-lh');
        root.style.removeProperty('--sw-breath-gap');
      }
    }
    return stats;
  }

  global.SameWaveSoften = {
    VERSION: '0.1.0',
    DEFAULTS: deepFreeze(DEFAULTS),
    apply: apply,
    applyAsync: applyAsync,
    revert: revert
  };
})(typeof window !== 'undefined' ? window : globalThis);
