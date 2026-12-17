/* synced from extension/src/content/detect.js — do not edit */
/* 同频 SameWave · 场景检测器（纯 DOM 模块，可在普通网页直接引入）
 *
 * 职责：判断当前页面是不是「值得放软」的读写场景，并给出可处理的文字块。
 * 全部是本地启发式打分，不做任何网络请求，也不读取/保存页面文字内容（只统计长度与数量）。
 *
 * 用法：
 *   var r = SameWaveDetect.detect(document, location, settings);
 *   // r = { active, kind: 'classroom'|'document'|'pdf'|null, confidence, reasons, targets }
 *
 * 设计约定：
 *   - 负向信号一票否决（登录/考试/支付/表单页、密码框、文字太少、用户临时关闭的站点）；
 *   - 正向信号累加，confidence = 信号和 / 7（封顶 1）；
 *   - kind 优先级 classroom > pdf > document；
 *   - targets 只保留最深的文字块，最多 300 个；pdf 不改排版，targets 为空。
 */
(function (global) {
  'use strict';

  var MAX_SIGNAL = 7;
  var MAX_TARGETS = 300;
  var MAX_CANDIDATES = 900;
  var MAX_SCOPES = 16;

  /* 登录 / 考试 / 支付类 URL：出现即保持安静，一票否决 */
  var NEGATIVE_URL_TOKENS = ['login', 'signin', 'signup', 'password', 'oauth', 'sso', 'exam', 'quiz', 'proctor', 'checkout', 'pay'];
  var NEGATIVE_URL_RE = new RegExp(
    '(^|[\\/?#&=._-])(' + NEGATIVE_URL_TOKENS.join('|') + ')([\\/?#&=._-]|$)',
    'i'
  );

  /* 课堂 / 文档类平台白名单（+3）。hostSuffix 匹配自身及其子域名。 */
  var PLATFORM_RULES = [
    { kind: 'classroom', label: '课堂平台', hosts: ['meeting.tencent.com'] },
    { kind: 'classroom', label: '飞书课堂', hosts: ['feishu.cn', 'larksuite.com'] },
    { kind: 'classroom', label: '钉钉课堂', hosts: ['dingtalk.com'] },
    { kind: 'classroom', label: '超星学习通', hosts: ['chaoxing.com'] },
    { kind: 'classroom', label: '雨课堂', hosts: ['yuketang.cn'] },
    { kind: 'classroom', label: '智慧树', hosts: ['zhihuishu.com'] },
    { kind: 'classroom', label: '中国大学 MOOC', hosts: ['icourse163.org'] },
    { kind: 'classroom', label: '学堂在线', hosts: ['xuetangx.com'] },
    { kind: 'classroom', label: 'Google Classroom', hosts: ['classroom.google.com'] },
    { kind: 'classroom', label: '在线会议', hosts: ['zoom.us', 'teams.microsoft.com'] },
    { kind: 'classroom', label: 'Google Slides', hosts: [], hostPath: { host: 'docs.google.com', pathPrefix: '/presentation' } },
    { kind: 'document', label: '在线文档', hosts: ['notion.site', 'yuque.com'] }
  ];

  var CLASSROOM_STAGE_SELECTOR =
    '[data-slide-stage], .slide-stage, .ppt-stage, .presentation, ' +
    '[class*="slide" i][class*="stage" i], [class*="slides" i][class*="view" i]';

  var TRANSCRIPT_SELECTOR =
    '[data-transcript], .transcript, [class*="subtitle" i], [class*="caption" i], [role="log"]';

  var DOCUMENT_CONTAINER_SELECTOR =
    'article, main, [role="main"], [role="document"], .prose, .article-body, ' +
    '.entry-content, .post-content, [class*="article" i][class*="body" i]';

  var CLASSROOM_BLOCK_SELECTOR = 'p, li, blockquote, .line, .caption-line, .bullet';
  var DOCUMENT_BLOCK_SELECTOR = 'p, li, blockquote';

  var SKIP_CLOSEST =
    'input, textarea, button, select, a, code, pre, svg, canvas, ' +
    '[contenteditable], [aria-hidden="true"]';

  var KIND_PRIORITY = { classroom: 3, pdf: 2, document: 1 };

  /* ------------------------------------------------------------------ 工具 */

  function stringOf(value) {
    return typeof value === 'string' ? value : '';
  }

  function queryAll(root, selector) {
    if (!root || typeof root.querySelectorAll !== 'function') return [];
    try {
      return Array.prototype.slice.call(root.querySelectorAll(selector));
    } catch (e) {
      return [];
    }
  }

  function firstMatch(root, selector) {
    if (!root || typeof root.querySelector !== 'function') return null;
    try {
      return root.querySelector(selector) || null;
    } catch (e) {
      return null;
    }
  }

  /** 折叠空白后的文字，只用于长度/数量判断，不保存。 */
  function collapsedText(node) {
    if (!node) return '';
    return String(node.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function hostOf(loc) {
    var host = stringOf(loc && loc.hostname).toLowerCase();
    if (host) return host;
    var href = stringOf(loc && loc.href);
    var match = /^[a-z][a-z0-9+.-]*:\/\/([^\/?#]+)/i.exec(href);
    return match ? match[1].split(':')[0].toLowerCase() : '';
  }

  function pathnameOf(loc) {
    var pathname = stringOf(loc && loc.pathname);
    if (pathname) return pathname;
    var href = stringOf(loc && loc.href);
    var match = /^[a-z][a-z0-9+.-]*:\/\/[^\/?#]+([^?#]*)/i.exec(href);
    return match ? match[1] || '/' : '';
  }

  function isHostDisabled(host, disabledHosts) {
    if (!host || !Array.isArray(disabledHosts)) return false;
    for (var i = 0; i < disabledHosts.length; i++) {
      var item = String(disabledHosts[i] || '').toLowerCase();
      if (!item) continue;
      if (host === item || host.slice(-(item.length + 1)) === '.' + item) return true;
    }
    return false;
  }

  function countVisibleInputs(doc) {
    var inputs = queryAll(doc, 'input');
    var count = 0;
    for (var i = 0; i < inputs.length; i++) {
      var el = inputs[i];
      var type = String(el.getAttribute('type') || 'text').toLowerCase();
      if (type === 'hidden') continue;
      if (!el.getClientRects || el.getClientRects().length === 0) continue;
      count++;
    }
    return count;
  }

  function matchPlatform(host, pathname) {
    for (var i = 0; i < PLATFORM_RULES.length; i++) {
      var rule = PLATFORM_RULES[i];
      if (rule.hostPath) {
        if (host === rule.hostPath.host && pathname.indexOf(rule.hostPath.pathPrefix) === 0) return rule;
        continue;
      }
      for (var j = 0; j < rule.hosts.length; j++) {
        var suffix = rule.hosts[j];
        if (host === suffix || host.slice(-(suffix.length + 1)) === '.' + suffix) return rule;
      }
    }
    return null;
  }

  function preferredKind(current, candidate) {
    if (!current) return candidate;
    return (KIND_PRIORITY[candidate] || 0) > (KIND_PRIORITY[current] || 0) ? candidate : current;
  }

  /* --------------------------------------------------- 文字块收集与去重 */

  function isSkippedElement(el) {
    if (!el || el.nodeType !== 1) return true;
    try {
      if (el.closest(SKIP_CLOSEST)) return true;
    } catch (e) {
      /* closest 在极端 DOM 上可能抛错，保守跳过 */
      return true;
    }
    if (!el.getClientRects || el.getClientRects().length === 0) return true;
    if (!collapsedText(el)) return true;
    return false;
  }

  function hasDirectTextNode(el) {
    for (var i = 0; i < el.childNodes.length; i++) {
      var child = el.childNodes[i];
      if (child.nodeType === 3 && /\S/.test(child.data)) return true;
    }
    return false;
  }

  /** 收集候选块（未去重、未截断） */
  function collectFromScopes(doc, scopes, blockSelector, includeTextDivs) {
    var candidates = [];
    var seen = [];
    function add(el) {
      if (!el || el.nodeType !== 1) return;
      if (seen.indexOf(el) !== -1) return;
      seen.push(el);
      candidates.push(el);
    }
    scopes.forEach(function (scope) {
      queryAll(scope, blockSelector).forEach(add);
      if (includeTextDivs) {
        queryAll(scope, 'div').forEach(function (div) {
          if (hasDirectTextNode(div)) add(div);
        });
      }
    });
    return candidates.slice(0, MAX_CANDIDATES);
  }

  /** 只保留最深的文字块（祖先块让位给后代块），并过滤不可处理元素。 */
  function deepestVisibleTargets(candidates) {
    var candidateSet = [];
    candidates.forEach(function (el) {
      if (candidateSet.indexOf(el) === -1) candidateSet.push(el);
    });
    var set = new Set(candidateSet);
    var hasCandidateAncestor = new Set();
    candidateSet.forEach(function (el) {
      var parent = el.parentElement;
      while (parent) {
        if (set.has(parent)) hasCandidateAncestor.add(parent);
        parent = parent.parentElement;
      }
    });
    var kept = [];
    candidateSet.forEach(function (el) {
      if (hasCandidateAncestor.has(el)) return; // 自己有更深的后代块，让位
      if (isSkippedElement(el)) return;
      kept.push(el);
    });
    return kept.slice(0, MAX_TARGETS);
  }

  function scopesOf(doc, selector) {
    return queryAll(doc, selector).slice(0, MAX_SCOPES);
  }

  /* ------------------------------------------------------------ 各类目标 */

  function collectClassroomTargets(doc) {
    var scopes = scopesOf(doc, CLASSROOM_STAGE_SELECTOR).concat(scopesOf(doc, TRANSCRIPT_SELECTOR));
    if (!scopes.length) return [];
    return deepestVisibleTargets(collectFromScopes(doc, scopes, CLASSROOM_BLOCK_SELECTOR, true));
  }

  function collectDocumentTargets(doc) {
    var scopes = scopesOf(doc, DOCUMENT_CONTAINER_SELECTOR);
    if (!scopes.length) return [];
    return deepestVisibleTargets(collectFromScopes(doc, scopes, DOCUMENT_BLOCK_SELECTOR, false));
  }

  /* ------------------------------------------------------------ 文档信号 */

  /** 找一个最像正文容器的元素（用来数段落、量栏宽）。 */
  function findDocumentContainer(doc) {
    var containers = queryAll(doc, DOCUMENT_CONTAINER_SELECTOR).slice(0, MAX_SCOPES);
    var best = null;
    var bestParagraphs = -1;
    containers.forEach(function (node) {
      var paragraphs = queryAll(node, 'p').length;
      if (paragraphs > bestParagraphs) {
        bestParagraphs = paragraphs;
        best = node;
      }
    });
    return best;
  }

  function containerWidth(el, doc) {
    try {
      var rect = el.getBoundingClientRect();
      if (rect && rect.width > 0) return rect.width;
    } catch (e) {
      /* 忽略 */
    }
    try {
      var view = doc.defaultView || global;
      var computed = view.getComputedStyle(el);
      var width = parseFloat(computed.width);
      return isFinite(width) ? width : 0;
    } catch (e) {
      return 0;
    }
  }

  function detectPdf(doc) {
    return (
      firstMatch(doc, '#viewer.pdfViewer, .pdfViewer, [data-page-number], pdf-viewer') ||
      firstMatch(doc, 'embed[type="application/pdf"], iframe[src*=".pdf"], object[type="application/pdf"]')
    );
  }

  /* --------------------------------------------------------------- 主函数 */

  function detect(doc, loc, settings) {
    doc = doc && typeof doc.querySelector === 'function' ? doc : global.document;
    loc = loc && typeof loc === 'object' ? loc : global.location || {};
    settings = settings && typeof settings === 'object' ? settings : {};

    var reasons = [];
    var result = { active: false, kind: null, confidence: 0, reasons: reasons, targets: [] };

    if (!doc || !doc.body) {
      reasons.push('页面尚未就绪，稍后再试');
      return result;
    }

    var host = hostOf(loc);
    var pathname = pathnameOf(loc);
    var probe = [host, pathname, stringOf(loc.search), stringOf(loc.hash)]
      .filter(function (part) { return !!part; })
      .join(' ')
      .toLowerCase();

    /* ---- 一票否决 ---- */
    if (isHostDisabled(host, settings.disabledHosts)) {
      reasons.push('当前站点已临时关闭（Alt+Shift+9 可恢复）');
      return result;
    }
    if (NEGATIVE_URL_RE.test(probe)) {
      reasons.push('URL 带登录/考试/支付特征，保持安静');
      return result;
    }
    if (firstMatch(doc, 'input[type="password"]')) {
      reasons.push('页面含密码输入框，不是阅读场景');
      return result;
    }
    var visibleInputs = countVisibleInputs(doc);
    if (visibleInputs > 12) {
      reasons.push('可见输入框 ' + visibleInputs + ' 个，更像后台表单而不是阅读页');
      return result;
    }
    if (collapsedText(doc.body).length < 300) {
      reasons.push('正文不足 300 字，没有可读内容');
      return result;
    }

    /* ---- 正向打分 ---- */
    var score = 0;
    var kind = null;

    var platform = matchPlatform(host, pathname);
    if (platform) {
      score += 3;
      kind = preferredKind(kind, platform.kind);
      reasons.push('命中' + platform.label + '白名单（+3）');
    }

    if (firstMatch(doc, CLASSROOM_STAGE_SELECTOR)) {
      score += 2;
      kind = preferredKind(kind, 'classroom');
      reasons.push('发现幻灯片舞台（+2）');
    }

    var transcript = firstMatch(doc, TRANSCRIPT_SELECTOR);
    if (transcript && collapsedText(transcript).length > 200) {
      score += 2;
      kind = preferredKind(kind, 'classroom');
      reasons.push('发现实时字幕/讲义面板且文字超过 200 字（+2）');
    }

    if (detectPdf(doc)) {
      score += 2;
      kind = preferredKind(kind, 'pdf');
      reasons.push('检测到 PDF 阅读器（+2）');
    }

    var documentContainer = findDocumentContainer(doc);
    if (documentContainer) {
      var paragraphs = queryAll(documentContainer, 'p').length;
      var articleText = collapsedText(documentContainer);
      if (paragraphs >= 4 && articleText.length > 1200) {
        score += 2;
        kind = preferredKind(kind, 'document');
        reasons.push('正文容器有 ' + paragraphs + ' 段、超过 1200 字（+2）');
      }
      var width = containerWidth(documentContainer, doc);
      if (width >= 480 && width <= 1000) {
        score += 1;
        reasons.push('正文栏宽 ' + Math.round(width) + 'px 落在舒适阅读区间（+1）');
      }
    }

    if (score < 2 || !kind) {
      reasons.push(score ? '场景证据不足，先保持原样' : '没有发现课堂或文档场景');
      return result;
    }

    result.active = true;
    result.kind = kind;
    result.confidence = Math.min(1, Math.round((score / MAX_SIGNAL) * 100) / 100);
    reasons.push('判定为' + { classroom: '课堂', pdf: 'PDF 阅读', document: '长文阅读' }[kind] + '场景');

    try {
      if (kind === 'classroom') result.targets = collectClassroomTargets(doc);
      else if (kind === 'document') result.targets = collectDocumentTargets(doc);
      else result.targets = []; // PDF 不改排版，只启用无声朗读与阅读带
    } catch (e) {
      result.targets = [];
      reasons.push('文字块收集失败，已降级为只启用无声朗读');
    }

    return result;
  }

  global.SameWaveDetect = {
    VERSION: '0.1.0',
    MAX_TARGETS: MAX_TARGETS,
    MAX_SIGNAL: MAX_SIGNAL,
    detect: detect
  };
})(typeof window !== 'undefined' ? window : globalThis);
