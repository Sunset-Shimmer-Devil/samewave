/* synced from extension/src/content/silent-read.js — do not edit */
/* 同频 SameWave · 无声朗读（纯 DOM 模块，可在普通网页直接引入）
 *
 * 选中一段话 → 右缘亮起一条极淡的暖色光晕，一条 2px 细光标跟着阅读速度往下走。
 * 没有声音、没有工具栏、没有气泡：路人看不出这里发生了什么，只有阅读的人知道。
 *
 * 隐私底线：
 *   - 只用 localService === true 的本地语音，volume = 0（默认静音，只借时间轴）；
 *   - 没有任何本地语音 / boundary 不触发时，按 260 字/分钟 × rate 的阅读速度计时降级；
 *   - 绝不使用云端 voice，不记录、不上传、不 console 输出选中文字。
 *
 * 用法：
 *   SameWaveRead.attach(settingsProvider)        // 由 main.js 在激活页面后调用，装一次全局监听
 *   SameWaveRead.startFromSelection(settings)    // 从当前选区开始
 *   SameWaveRead.startForText(text, container, settings)
 *   SameWaveRead.stop() / SameWaveRead.isActive()
 */
(function (global) {
  'use strict';

  var VERSION = '0.1.0';
  var CHARS_PER_MINUTE = 260;   // 中文阅读速度基准（SPEC §3.5）
  var MOUSEUP_DELAY = 120;      // 选中后 120ms 再判定，避开双击选词的中间态
  var SPEECH_WATCHDOG_MS = 800; // 本地语音 800ms 内不出 boundary 就降级为字速计时
  var RULER_FADE_MS = 2000;     // PDF 阅读带 2s 无操作淡出

  var state = null;
  var attached = false;
  var settingsProvider = null;
  var mouseupTimer = null;

  var DEFAULTS = {
    enabled: true,
    rate: 0.9,
    maxChars: 600,
    haloOpacity: 0.65,
    mode: 'silent',
    kind: null
  };

  /* ------------------------------------------------------------ 小工具 */

  function doc() {
    return global.document;
  }

  function nowMs() {
    return Date.now();
  }

  function clampNumber(value, min, max, fallback) {
    var n = typeof value === 'number' ? value : parseFloat(value);
    if (!isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function normalizeSettings(settings) {
    settings = settings && typeof settings === 'object' ? settings : {};
    var sr = settings.silentRead && typeof settings.silentRead === 'object' ? settings.silentRead : settings;
    return {
      enabled: sr.enabled !== false,
      rate: clampNumber(sr.rate, 0.5, 2, DEFAULTS.rate),
      maxChars: Math.round(clampNumber(sr.maxChars, 2, 2000, DEFAULTS.maxChars)),
      haloOpacity: clampNumber(sr.haloOpacity, 0, 1, DEFAULTS.haloOpacity),
      mode: sr.mode === 'timeline' ? 'timeline' : 'silent',
      kind: settings.kind || sr.kind || null,
      capture: settings.capture === true || sr.capture === true
    };
  }

  function isCaptureMode() {
    if (state && state.capture) return true;
    try {
      return /[?&]capture=1(?:&|$)/.test(String((global.location && global.location.search) || ''));
    } catch (e) {
      return false;
    }
  }

  function prefersReducedMotion() {
    try {
      return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  /* ------------------------------------------------------------ 覆盖层 */

  function removeOverlay() {
    var d = doc();
    if (!d) return;
    ['sw-halo', 'sw-caret', 'sw-ruler'].forEach(function (id) {
      var el = d.getElementById(id);
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
    var root = d.documentElement;
    if (root && root.classList) {
      root.classList.remove('sw-reading');
      root.classList.remove('sw-capture');
    }
  }

  function createOverlay(opts) {
    var d = doc();
    if (!d || !d.documentElement) return null;
    removeOverlay();
    var root = d.documentElement;
    var capture = opts.capture || isCaptureMode() || prefersReducedMotion();
    root.classList.add('sw-reading');
    if (capture || prefersReducedMotion()) root.classList.add('sw-capture');

    var host = d.body || root;
    var halo = d.createElement('div');
    halo.id = 'sw-halo';
    halo.setAttribute('aria-hidden', 'true');
    halo.style.opacity = capture ? String(opts.haloOpacity) : '0';
    host.appendChild(halo);

    var caret = d.createElement('div');
    caret.id = 'sw-caret';
    caret.setAttribute('aria-hidden', 'true');
    caret.style.opacity = '0';
    host.appendChild(caret);

    var ruler = null;
    if (opts.kind === 'pdf') {
      ruler = d.createElement('div');
      ruler.id = 'sw-ruler';
      ruler.setAttribute('aria-hidden', 'true');
      host.appendChild(ruler);
    }
    return { halo: halo, caret: caret, ruler: ruler, capture: capture };
  }

  /** 把光标放到 (left, top) 并展开高度；全部是 fixed 定位，不参与页面布局。 */
  function positionCaret(caret, left, top, height) {
    if (!caret) return;
    if (typeof left === 'number' && isFinite(left)) caret.style.left = Math.round(left) + 'px';
    if (typeof top === 'number' && isFinite(top)) caret.style.top = Math.round(top) + 'px';
    caret.style.height = Math.max(10, Math.round(height || 22)) + 'px';
    caret.style.opacity = '1';
  }

  /* ------------------------------------------------------ 文本位置映射 */

  /** 容器内全部文本节点 → 字符偏移映射；text 在容器里第一次出现的位置作为起点。 */
  function buildContainerMap(container, text) {
    var d = container.ownerDocument || doc();
    if (!d) return null;
    var walker;
    try {
      walker = d.createTreeWalker(container, 4 /* SHOW_TEXT */, null);
    } catch (e) {
      return null;
    }
    var items = [];
    var total = 0;
    var full = '';
    var node = null;
    while ((node = walker.nextNode())) {
      var data = node.data || '';
      if (!data.length) continue;
      items.push({ node: node, offsetStart: 0, start: total, length: data.length });
      full += data;
      total += data.length;
    }
    if (!items.length) return null;
    var start = full.indexOf(text);
    if (start < 0) return null;
    return { items: items, total: total, start: start, doc: d };
  }

  /** 选区 → 文本节点映射（只读选区，绝不修改选区）。 */
  function buildSelectionMap(range) {
    if (!range || !range.startContainer) return null;
    var d = range.startContainer.ownerDocument;
    if (!d) return null;
    var common = range.commonAncestorContainer;
    var scope = common && common.nodeType === 1 ? common : common && common.parentNode;
    if (!scope) return null;
    var walker;
    try {
      walker = d.createTreeWalker(scope, 4 /* SHOW_TEXT */, null);
    } catch (e) {
      return null;
    }
    var items = [];
    var total = 0;
    var node = null;
    while ((node = walker.nextNode())) {
      var data = node.data || '';
      if (!data.length) continue;
      var intersects = false;
      try {
        intersects = range.intersectsNode(node);
      } catch (e) {
        intersects = false;
      }
      if (!intersects) continue;
      var startOffset = node === range.startContainer ? range.startOffset : 0;
      var endOffset = node === range.endContainer ? range.endOffset : data.length;
      startOffset = Math.max(0, Math.min(startOffset, data.length));
      endOffset = Math.max(0, Math.min(endOffset, data.length));
      if (endOffset <= startOffset) continue;
      items.push({ node: node, offsetStart: startOffset, start: total, length: endOffset - startOffset });
      total += endOffset - startOffset;
    }
    if (!items.length) return null;
    return { items: items, total: total, start: 0, doc: d };
  }

  /** 把第 index 个字符的位置画成 2px 细光标。 */
  function caretForIndex(index) {
    var st = state;
    if (!st) return;
    var d = doc();
    if (!d) return;
    var caret = d.getElementById('sw-caret');
    if (!caret) return;

    if (!st.map) {
      var fallback = st.fallbackRect;
      var top = fallback ? fallback.top : Math.round((global.innerHeight || 900) * 0.4);
      var left = fallback ? fallback.right - 12 : (global.innerWidth || 1440) - 120;
      positionCaret(caret, left, top, 22);
      return;
    }

    var target = st.map.start + index;
    if (target < 0) target = 0;
    if (target >= st.map.total) target = st.map.total - 1;

    var item = null;
    for (var i = 0; i < st.map.items.length; i++) {
      var candidate = st.map.items[i];
      if (target >= candidate.start && target < candidate.start + candidate.length) {
        item = candidate;
        break;
      }
    }
    if (!item) item = st.map.items[st.map.items.length - 1];

    var node = item.node;
    var nodeLength = (node.data || '').length;
    var offset = item.offsetStart + (target - item.start);
    if (offset >= nodeLength) offset = Math.max(0, nodeLength - 1);
    if (offset < 0) offset = 0;

    var rect = null;
    try {
      var range = d.createRange();
      range.setStart(node, offset);
      range.setEnd(node, Math.min(offset + 1, nodeLength));
      rect = range.getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) {
        range.setStart(node, Math.max(0, offset - 1));
        range.setEnd(node, offset);
        rect = range.getBoundingClientRect();
      }
    } catch (e) {
      rect = null;
    }
    if ((!rect || (!rect.width && !rect.height)) && node.parentElement) {
      try {
        rect = node.parentElement.getBoundingClientRect();
      } catch (e2) {
        rect = null;
      }
    }
    if (!rect) return;
    positionCaret(caret, rect.left - 2, rect.top, rect.height || 22);
  }

  /* ---------------------------------------------------------- 阅读时间轴 */

  /** 只挑系统本地语音；没有就返回 null —— 任何情况下都不使用云端 voice。 */
  function pickLocalVoice(synth) {
    var voices = [];
    try {
      voices = synth.getVoices() || [];
    } catch (e) {
      voices = [];
    }
    var local = [];
    for (var i = 0; i < voices.length; i++) {
      var voice = voices[i];
      if (voice && voice.localService === true) local.push(voice);
    }
    if (!local.length) return null;
    var zh = [];
    for (var j = 0; j < local.length; j++) {
      var label = String(local[j].lang || '') + ' ' + String(local[j].name || '');
      if (/^zh|cmn|chinese|中文|普通话/i.test(label)) zh.push(local[j]);
    }
    return zh.length ? zh[0] : local[0];
  }

  function clearWatchdog(st) {
    if (st && st.watchdog) {
      try {
        global.clearTimeout(st.watchdog);
      } catch (e) {
        /* 忽略 */
      }
      st.watchdog = null;
    }
  }

  function startTimerTimeline(text, opts, st) {
    if (state !== st || st.timer) return;
    if (st.synth) {
      try {
        st.synth.cancel();
      } catch (e) {
        /* 忽略 */
      }
    }
    st.mode = 'timeline';
    // 260 字/分钟 × rate → 每个字多少毫秒
    st.charDuration = 60000 / (CHARS_PER_MINUTE * opts.rate);
    st.startedAt = nowMs();
    st.charIndex = 0;
    caretForIndex(0);
    st.timer = global.setInterval(function () {
      if (state !== st) return;
      var elapsed = nowMs() - st.startedAt;
      var index = Math.floor(elapsed / st.charDuration);
      if (index >= text.length) {
        stop();
        return;
      }
      if (index !== st.charIndex) {
        st.charIndex = index;
        caretForIndex(index);
      }
    }, 60);
  }

  function trySpeech(text, opts, st) {
    var synth = global.speechSynthesis;
    if (!synth || typeof global.SpeechSynthesisUtterance !== 'function') return false;
    var voice = pickLocalVoice(synth);
    if (!voice) return false; // 没有本地语音：直接降级，绝不碰云端
    try {
      var utterance = new global.SpeechSynthesisUtterance(text);
      utterance.voice = voice;
      utterance.lang = voice.lang || 'zh-CN';
      utterance.rate = opts.rate;
      utterance.pitch = 1;
      utterance.volume = 0; // 默认静音：只借 boundary 时间轴，不出声
      utterance.onboundary = function (event) {
        if (state !== st) return;
        st.boundarySeen = true;
        if (event && typeof event.charIndex === 'number') {
          st.charIndex = event.charIndex;
          caretForIndex(event.charIndex);
        }
      };
      utterance.onend = function () {
        if (state === st) stop();
      };
      utterance.onerror = function () {
        if (state !== st) return;
        if (!st.boundarySeen) startTimerTimeline(text, opts, st);
      };
      st.synth = synth;
      st.utterance = utterance;
      synth.speak(utterance);
      return true;
    } catch (e) {
      return false;
    }
  }

  function beginTimeline(text, opts, st) {
    st.charIndex = 0;
    caretForIndex(0);
    if (opts.mode === 'timeline') {
      startTimerTimeline(text, opts, st);
      return;
    }
    if (!trySpeech(text, opts, st)) {
      startTimerTimeline(text, opts, st);
      return;
    }
    // 本地语音可能只「开始」不触发 boundary，用看门狗兜底
    st.watchdog = global.setTimeout(function () {
      if (state !== st) return;
      if (st.boundarySeen) return;
      startTimerTimeline(text, opts, st);
    }, SPEECH_WATCHDOG_MS);
  }

  /* -------------------------------------------------------------- 启停 */

  function stop() {
    mouseupTimer = null;
    var st = state;
    state = null;
    if (st) {
      if (st.timer) {
        try {
          global.clearInterval(st.timer);
        } catch (e) {
          /* 忽略 */
        }
      }
      if (st.fadeTimer) {
        try {
          global.clearTimeout(st.fadeTimer);
        } catch (e) {
          /* 忽略 */
        }
      }
      if (st.rulerFadeTimer) {
        try {
          global.clearTimeout(st.rulerFadeTimer);
        } catch (e) {
          /* 忽略 */
        }
      }
      clearWatchdog(st);
      if (st.synth) {
        try {
          st.synth.cancel();
        } catch (e) {
          /* 忽略 */
        }
      }
      if (st.utterance) {
        try {
          st.utterance.onboundary = null;
          st.utterance.onend = null;
          st.utterance.onerror = null;
        } catch (e) {
          /* 忽略 */
        }
      }
      if (st.rulerHandler) {
        try {
          doc().removeEventListener('mousemove', st.rulerHandler);
        } catch (e) {
          /* 忽略 */
        }
      }
    }
    removeOverlay();
  }

  /** 建立一次朗读会话（不含时间轴），返回 state 或 null。 */
  function beginSession(text, opts, map, fallbackRect, fromSelection) {
    var overlay = createOverlay(opts);
    if (!overlay) return null;
    var st = {
      text: text,
      map: map,
      fallbackRect: fallbackRect || null,
      opts: opts,
      capture: overlay.capture,
      haloOpacity: opts.haloOpacity,
      mode: opts.mode,
      kind: opts.kind,
      charIndex: 0,
      timer: null,
      watchdog: null,
      fadeTimer: null,
      rulerFadeTimer: null,
      rulerHandler: null,
      synth: null,
      utterance: null,
      boundarySeen: false,
      startedAt: 0,
      charDuration: 0,
      fromSelection: !!fromSelection
    };
    state = st;

    if (st.kind === 'pdf' && overlay.ruler) {
      st.rulerHandler = function (event) {
        updateRuler(event && event.clientY);
      };
      try {
        doc().addEventListener('mousemove', st.rulerHandler, { passive: true });
      } catch (e) {
        try {
          doc().addEventListener('mousemove', st.rulerHandler);
        } catch (e2) {
          /* 忽略 */
        }
      }
    }

    if (!st.capture) {
      // 先以 0 出现，再淡到设置的不透明度；capture 模式直接给最终值
      st.fadeTimer = global.setTimeout(function () {
        if (state !== st) return;
        var halo = doc().getElementById('sw-halo');
        if (halo) halo.style.opacity = String(st.haloOpacity);
      }, 30);
    }
    return st;
  }

  function updateRuler(clientY) {
    var st = state;
    if (!st || st.kind !== 'pdf') return;
    var d = doc();
    var ruler = d.getElementById('sw-ruler');
    if (!ruler) return;
    if (typeof clientY === 'number' && isFinite(clientY)) {
      var height = ruler.getBoundingClientRect().height || 34;
      ruler.style.top = Math.round(clientY - height / 2) + 'px';
    }
    ruler.style.opacity = '1';
    if (st.rulerFadeTimer) global.clearTimeout(st.rulerFadeTimer);
    st.rulerFadeTimer = global.setTimeout(function () {
      if (state !== st) return;
      var node = d.getElementById('sw-ruler');
      if (node) node.style.opacity = '0';
    }, RULER_FADE_MS);
  }

  function readSelection() {
    var selection = null;
    try {
      selection = global.getSelection();
    } catch (e) {
      return null;
    }
    if (!selection || selection.isCollapsed || !selection.rangeCount) return null;
    var text = '';
    try {
      text = selection.toString();
    } catch (e) {
      return null;
    }
    if (!text || !text.replace(/\s+/g, '')) return null;
    var range = null;
    try {
      range = selection.getRangeAt(0);
    } catch (e) {
      return null;
    }
    return { text: text, range: range };
  }

  /** 从当前选区开始；不弹 toolbar，不改选区。 */
  function startFromSelection(settings) {
    var opts = normalizeSettings(settings);
    if (!opts.enabled) return false;
    var picked = readSelection();
    if (!picked) return false;
    var text = picked.text.replace(/^\s+|\s+$/g, '');
    if (text.length < 2 || text.length > opts.maxChars) return false;
    stop();
    var map = null;
    try {
      map = buildSelectionMap(picked.range);
    } catch (e) {
      map = null;
    }
    var st = beginSession(text, opts, map, null, true);
    if (!st) return false;
    beginTimeline(text, opts, st);
    return true;
  }

  /** 演示站 / 截图用：直接读一段文字，不依赖真实选区。 */
  function startForText(text, container, settings) {
    if (container && container.nodeType !== 1) {
      settings = container;
      container = null;
    }
    var opts = normalizeSettings(settings);
    if (!opts.enabled) return false;
    var raw = typeof text === 'string' ? text : '';
    var trimmed = raw.replace(/^\s+|\s+$/g, '');
    if (trimmed.length < 2 || trimmed.length > opts.maxChars) return false;
    stop();
    var map = null;
    var fallbackRect = null;
    if (container && container.nodeType === 1) {
      try {
        map = buildContainerMap(container, trimmed);
      } catch (e) {
        map = null;
      }
      try {
        fallbackRect = container.getBoundingClientRect();
      } catch (e) {
        fallbackRect = null;
      }
    }
    var st = beginSession(trimmed, opts, map, fallbackRect, false);
    if (!st) return false;
    beginTimeline(trimmed, opts, st);
    return true;
  }

  /* ---------------------------------------------------------- 全局触发 */

  function onMouseUp() {
    if (mouseupTimer) {
      try {
        global.clearTimeout(mouseupTimer);
      } catch (e) {
        /* 忽略 */
      }
    }
    mouseupTimer = global.setTimeout(function () {
      mouseupTimer = null;
      var settings = typeof settingsProvider === 'function' ? settingsProvider() : null;
      startFromSelection(settings); // 选区过短/为空时内部直接返回 false
    }, MOUSEUP_DELAY);
  }

  function onMouseDown() {
    if (state) stop(); // 新的点击 = 结束本次无声朗读
  }

  function onKeyDown(event) {
    if (!state) return;
    if (event && (event.key === 'Escape' || event.key === 'Esc' || event.keyCode === 27)) stop();
  }

  function onVisibilityChange() {
    try {
      if (global.document.hidden) stop();
    } catch (e) {
      /* 忽略 */
    }
  }

  /** 装一次全局监听；settingsProvider 返回完整设置对象（用于每次触发时取最新值）。 */
  function attach(provider) {
    if (typeof provider === 'function') settingsProvider = provider;
    if (attached) return;
    var d = doc();
    if (!d) return;
    attached = true;
    d.addEventListener('mouseup', onMouseUp, true);
    d.addEventListener('mousedown', onMouseDown, true);
    d.addEventListener('keydown', onKeyDown, true);
    d.addEventListener('visibilitychange', onVisibilityChange);
  }

  function isActive() {
    return !!state;
  }

  global.SameWaveRead = {
    VERSION: VERSION,
    CHARS_PER_MINUTE: CHARS_PER_MINUTE,
    DEFAULTS: DEFAULTS,
    attach: attach,
    startFromSelection: startFromSelection,
    startForText: startForText,
    stop: stop,
    isActive: isActive
  };
})(typeof window !== 'undefined' ? window : globalThis);
