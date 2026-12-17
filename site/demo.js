/* =========================================================================
   同频 SameWave · 演示页脚本（site/demo.html）
   - 只做「演示站」该做的事：解析参数、驱动演示控件、把真实引擎接进来
   - 安装前 / 安装后的差异全部来自 site/engine/（与扩展同一套引擎）
   - 零网络：本文件不发起任何请求
   ========================================================================= */
(function () {
  "use strict";

  var q = new URLSearchParams(location.search);
  var html = document.documentElement;

  var CFG = {
    mode: q.get("mode") === "document" ? "document" : "classroom",
    state: q.get("state") === "before" ? "before" : "after",
    annotate: q.get("annotate") === "1",
    read: q.get("read") === "1",
    capture: q.get("capture") === "1",
    embed: q.get("embed") === "1"
  };

  /* 引擎设置：与扩展默认值一致（site/engine 不包含设置模块，这里显式传参） */
  var SETTINGS = {
    enabled: true,
    soften: {
      letterSpacingEm: 0.045,
      wordSpacingEm: 0.08,
      lineHeight: 1.62,
      anchors: true,
      anchorChars: 2,
      cueAnchorChars: 4
    },
    breathing: {
      enabled: true,
      minChars: 140,
      maxGroupChars: 84,
      blockGapEm: 0.16
    },
    silentRead: { enabled: true, mode: "silent", rate: 0.9, maxChars: 600, haloOpacity: 0.65 },
    disabledHosts: []
  };

  var state = CFG.state;
  var annotateOn = CFG.annotate;
  var engine = {
    detect: window.SameWaveDetect || null,
    soften: window.SameWaveSoften || null,
    read: window.SameWaveRead || null,
    applied: false,
    detection: null
  };

  var els = {};
  var legacyTimers = [];

  function $(sel) {
    return document.querySelector(sel);
  }

  function parseDom() {
    els.views = document.querySelectorAll("[data-view]");
    els.viewClassroom = $('[data-view="classroom"]');
    els.viewDocument = $('[data-view="document"]');
    els.controls = $(".d-controls");
    els.engineNote = $("#engineNote");
    els.annotToggle = $("#annotToggle");
    els.readBtn = $("#readBtn");
    els.stateBtns = document.querySelectorAll("[data-demo-state]");
    els.layers = {};
    els.layers.stage = $('[data-annot-layer="stage"]');
    els.layers.side = $('[data-annot-layer="side"]');
  }

  /* ---------------------------------------------------------------------
     视图 / 状态
     --------------------------------------------------------------------- */
  function syncHtmlClasses() {
    var cls = "mode-" + CFG.mode;
    if (CFG.capture) cls += " is-capture";
    if (CFG.embed) cls += " is-embed";
    html.setAttribute("data-state", state);
    html.classList.add("mode-" + CFG.mode);
    if (CFG.capture) html.classList.add("is-capture");
    if (CFG.embed) html.classList.add("is-embed");
    if (state === "before") html.classList.remove("sw-active");
    document.body.setAttribute("data-state", state);
    document.body.classList.toggle("is-before", state === "before");
    document.body.classList.toggle("is-after", state === "after");
  }

  function showView() {
    var target = CFG.mode === "document" ? els.viewDocument : els.viewClassroom;
    els.views.forEach(function (v) {
      v.classList.toggle("is-on", v === target);
    });
    // 单模式取值：把不需要的视图移出 DOM，保证 detect() 只看当前场景
    var other = CFG.mode === "document" ? els.viewClassroom : els.viewDocument;
    if (other && other.parentNode) other.parentNode.removeChild(other);
  }

  /* ---------------------------------------------------------------------
     引擎：检测 + 软化
     --------------------------------------------------------------------- */
  function visibleTargets() {
    if (CFG.mode === "document") {
      var article = document.querySelector(".d-article");
      if (!article) return [];
      return Array.prototype.slice.call(article.querySelectorAll("p"));
    }
    var boxes = document.querySelectorAll(".slide-points li, .transcript p");
    return Array.prototype.slice.call(boxes);
  }

  function detectScene() {
    if (!engine.detect) return null;
    try {
      var det = engine.detect.detect(document, location, SETTINGS);
      return det && typeof det === "object" ? det : null;
    } catch (err) {
      return null;
    }
  }

  function applyEngine() {
    if (!engine.soften) {
      showEngineNote("引擎文件未就绪 · 安装后的差异需由 site/engine/ 真实呈现");
      return { ok: false, reason: "no-engine" };
    }
    engine.detection = detectScene();
    var det = engine.detection;
    if (det && det.active === false) {
      // 检测器判定这里不是阅读场景：演示页保持原样，不假装生效
      engine.applied = false;
      showEngineNote("检测器未激活本页（" + (det.kind || "无场景") + "）· 演示页保持原样");
      return { ok: false, reason: "inactive" };
    }
    var targets = det && det.targets && det.targets.length ? det.targets : visibleTargets();
    var options = {
      settings: SETTINGS,
      targets: targets,
      instant: CFG.capture
    };
    // 兼容两种调用形态：apply(doc, {settings,targets}) 或 apply(doc, settings)
    Object.assign(options, SETTINGS);
    var res = null;
    try {
      res = engine.soften.apply(document, options);
    } catch (err) {
      res = null;
    }
    var applied = document.querySelectorAll(".sw-soften").length;
    if (!applied && targets.length) {
      // 检测器给了 targets 但全部被过滤：退回自动收集，保证演示页可用
      try {
        res = engine.soften.apply(document, SETTINGS);
        applied = document.querySelectorAll(".sw-soften").length;
      } catch (err2) {
        applied = 0;
      }
    }
    engine.applied = applied > 0;
    renderDetectLine();
    if (!engine.applied) showEngineNote("引擎已加载，但本页未命中可软化的段落");
    else hideEngineNote();
    return { ok: engine.applied, result: res, blocks: applied };
  }

  function revertEngine() {
    if (engine.soften && typeof engine.soften.revert === "function") {
      try {
        engine.soften.revert(document);
      } catch (err) {
        /* 忽略：演示页降级 */
      }
    }
    engine.applied = false;
  }

  function showEngineNote(text) {
    if (!els.engineNote) return;
    els.engineNote.textContent = text;
    els.engineNote.classList.add("is-on");
  }

  function hideEngineNote() {
    if (els.engineNote) els.engineNote.classList.remove("is-on");
  }

  /* ---------------------------------------------------------------------
     状态切换
     --------------------------------------------------------------------- */
  function setState(next) {
    var changed = next !== state;
    state = next === "before" ? "before" : "after";
    syncHtmlClasses();
    els.stateBtns.forEach(function (b) {
      b.classList.toggle("is-on", b.getAttribute("data-demo-state") === state);
    });
    if (state === "before") {
      stopRead();
      revertEngine();
      clearAnnotations();
      showEngineNote(
        engine.soften
          ? "安装前 · 引擎已加载但未激活"
          : "引擎同步中 · 安装后差异将由真实引擎呈现"
      );
      if (engine.soften) hideEngineNote();
    } else {
      applyEngine();
      if (annotateOn) scheduleAnnotations();
      if (CFG.read && changed) playReadDemo();
    }
    return changed;
  }

  /* ---------------------------------------------------------------------
     原理标注层
     --------------------------------------------------------------------- */
  function clearAnnotations() {
    Object.keys(els.layers).forEach(function (k) {
      var layer = els.layers[k];
      if (layer) {
        layer.innerHTML = "";
        layer.classList.add("is-off");
      }
    });
  }

  function addBox(layer, el, num, pad, pinPos) {
    if (!layer || !el) return;
    var lr = layer.getBoundingClientRect();
    var r = el.getBoundingClientRect();
    pad = pad == null ? 3 : pad;
    var box = document.createElement("div");
    box.className = "annot-box";
    box.style.left = r.left - lr.left - pad + "px";
    box.style.top = r.top - lr.top - pad + "px";
    box.style.width = r.width + pad * 2 + "px";
    box.style.height = r.height + pad * 2 + "px";
    var pin = document.createElement("span");
    pin.className = "annot-pin" + (pinPos === "above" ? " is-above" : "");
    pin.textContent = num;
    box.appendChild(pin);
    layer.appendChild(box);
  }

  function addLegend(layer, items, detLine) {
    if (!layer) return;
    var lg = document.createElement("div");
    lg.className = "annot-legend";
    var t = document.createElement("span");
    t.className = "lg-t";
    t.textContent = "原理标注 · 仅演示页可见";
    lg.appendChild(t);
    items.forEach(function (it) {
      var row = document.createElement("span");
      row.className = "lg-item";
      row.innerHTML = "<i>" + it[0] + "</i> " + it[1];
      lg.appendChild(row);
    });
    if (detLine) {
      var d = document.createElement("span");
      d.className = "lg-detect";
      d.textContent = detLine;
      lg.appendChild(d);
    }
    layer.appendChild(lg);
  }

  var annotTimers = [];

  function scheduleAnnotations() {
    annotTimers.forEach(function (t) {
      clearTimeout(t);
    });
    annotTimers = [];
    if (!annotateOn) return;
    [0, 160, 700, 1400].forEach(function (ms) {
      annotTimers.push(setTimeout(drawAnnotations, ms));
    });
  }

  function drawAnnotations() {
    clearAnnotations();
    if (CFG.mode !== "classroom" || !engine.applied) {
      // 还没有真实引擎时，至少把标注图例的状态说清楚
      if (CFG.mode === "classroom" && els.layers.side) {
        els.layers.side.classList.remove("is-off");
        addLegend(els.layers.side, [["①", "字距 +0.045em"], ["②", "行高 1.62"], ["③", "句首锚点加粗"], ["④", "呼吸分组 · 0.16em 停顿"]], "等待 site/engine 同步 · T2b");
      }
      return;
    }

    var stageLayer = els.layers.stage;
    var sideLayer = els.layers.side;
    if (stageLayer) stageLayer.classList.remove("is-off");
    if (sideLayer) sideLayer.classList.remove("is-off");

    var blocks = document.querySelectorAll(".transcript .sw-soften");
    var breath = document.querySelectorAll(".transcript .sw-breath");
    var stageLi = document.querySelector(".slide-points li.sw-soften");

    addBox(stageLayer, stageLi, "②", 4);
    if (blocks[0]) addBox(sideLayer, blocks[0], "①", 4);

    // ③ 句首锚点：放在第二段中间的一个锚点上，避免和 ① 的角标叠在一起
    var anchorEl = null;
    if (blocks[1]) {
      var p2Anchors = blocks[1].querySelectorAll(".sw-anchor");
      anchorEl = p2Anchors[0] || null;
    }
    if (!anchorEl) anchorEl = document.querySelector(".transcript .sw-anchor");
    addBox(sideLayer, anchorEl, "③", 1, "above");

    // ④ 呼吸分组：取长段落里的第二组
    if (breath[1]) addBox(sideLayer, breath[1], "④", 2);
    else if (breath[0]) addBox(sideLayer, breath[0], "④", 2);
    else if (blocks[blocks.length - 1]) addBox(sideLayer, blocks[blocks.length - 1], "④", 4);

    var det = engine.detection;
    var detLine = det
      ? "detect() → " +
        (det.kind || "?") +
        " · " +
        (typeof det.confidence === "number" ? det.confidence.toFixed(2) : "?")
      : "";
    addLegend(
      sideLayer,
      [
        ["①", "字距 +0.045em · 词距 +0.08em"],
        ["②", "行高 1.62"],
        ["③", "句首锚点加粗"],
        ["④", "呼吸分组 · 0.16em 停顿"]
      ],
      detLine
    );
  }

  function renderDetectLine() {
    /* 标注层里会显示 detect 结果；这里只做空实现占位，保持函数边界清晰 */
  }

  /* ---------------------------------------------------------------------
     无声朗读演示
     --------------------------------------------------------------------- */
  var READ_SENTENCE =
    "重点在这里：所谓「叙述距离」，指的是讲故事的人和故事里发生的事之间，隔了多远。";

  function findRangeByText(container, text) {
    if (!container) return null;
    var full = container.textContent || "";
    var idx = full.indexOf(text);
    if (idx < 0) return null;
    var walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, null);
    var node,
      offset = 0,
      startNode = null,
      startOffset = 0,
      endNode = null,
      endOffset = 0,
      end = idx + text.length;
    while ((node = walker.nextNode())) {
      var len = node.nodeValue.length;
      if (!startNode && offset + len > idx) {
        startNode = node;
        startOffset = idx - offset;
      }
      if (offset + len >= end) {
        endNode = node;
        endOffset = end - offset;
        break;
      }
      offset += len;
    }
    if (!startNode || !endNode) return null;
    var r = document.createRange();
    try {
      r.setStart(startNode, startOffset);
      r.setEnd(endNode, endOffset);
    } catch (err) {
      return null;
    }
    return r;
  }

  function selectSentence(container, text) {
    var range = findRangeByText(container, text);
    if (!range) return false;
    var sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    return true;
  }

  function playReadDemo() {
    if (!engine.read) {
      showEngineNote("引擎同步中 · 无声朗读将由 site/engine 真实驱动");
      return;
    }
    var container =
      CFG.mode === "document"
        ? document.querySelector(".d-article p:nth-child(2)")
        : document.querySelector(".transcript p:nth-child(2)");
    if (!container) return;
    selectSentence(container, READ_SENTENCE);
    try {
      if (typeof engine.read.startForText === "function") {
        engine.read.startForText(READ_SENTENCE, container, SETTINGS);
      } else if (typeof engine.read.startFromSelection === "function") {
        engine.read.startFromSelection(SETTINGS);
      }
    } catch (err) {
      showEngineNote("无声朗读启动失败 · 请在完整演示中重试");
    }
    if (els.readBtn) els.readBtn.textContent = "停止朗读演示";
  }

  function stopRead() {
    if (engine.read && typeof engine.read.stop === "function") {
      try {
        engine.read.stop();
      } catch (err) {
        /* ignore */
      }
    }
    if (els.readBtn) els.readBtn.textContent = "无声朗读演示";
  }

  function toggleRead() {
    var active = false;
    try {
      active = !!(engine.read && engine.read.isActive && engine.read.isActive());
    } catch (err) {
      active = false;
    }
    if (active) stopRead();
    else playReadDemo();
  }

  /* ---------------------------------------------------------------------
     控件与消息
     --------------------------------------------------------------------- */
  function setAnnotate(on) {
    annotateOn = !!on;
    if (els.annotToggle) els.annotToggle.checked = annotateOn;
    html.classList.toggle("is-annotated", annotateOn);
    if (annotateOn) scheduleAnnotations();
    else clearAnnotations();
  }

  function bindControls() {
    els.stateBtns.forEach(function (btn) {
      btn.addEventListener("click", function () {
        setState(btn.getAttribute("data-demo-state"));
      });
    });
    if (els.annotToggle) {
      els.annotToggle.checked = annotateOn;
      els.annotToggle.addEventListener("change", function () {
        setAnnotate(els.annotToggle.checked);
      });
    }
    if (els.readBtn) els.readBtn.addEventListener("click", toggleRead);

    // 真实选中 → 交给同一套引擎触发无声朗读（与扩展内容脚本一致的 attach 方式）
    if (engine.read && typeof engine.read.attach === "function") {
      try {
        engine.read.attach(function () {
          return SETTINGS;
        });
      } catch (err) {
        /* 降级：引擎没有 attach 时，手动监听一次 mouseup */
        bindManualRead();
      }
    } else {
      bindManualRead();
    }
  }

  function bindManualRead() {
    if (!engine.read || typeof engine.read.startFromSelection !== "function") return;
    document.addEventListener("mouseup", function () {
      setTimeout(function () {
        var sel = window.getSelection();
        if (!sel || sel.isCollapsed) return;
        try {
          engine.read.startFromSelection(SETTINGS);
          if (els.readBtn) els.readBtn.textContent = "停止朗读演示";
        } catch (err) {
          /* ignore */
        }
      }, 140);
    });
  }

  function bindMessages() {
    window.addEventListener("message", function (ev) {
      var data = ev.data;
      if (!data || data.type !== "samewave:demo") return;
      if (data.state) {
        var next = data.state === "toggle" ? (state === "after" ? "before" : "after") : data.state;
        setState(next);
      }
      if (typeof data.annotate === "boolean") setAnnotate(data.annotate);
      if (typeof data.read === "boolean") {
        if (data.read) playReadDemo();
        else stopRead();
      }
      announce();
    });
    announce();
  }

  function announce() {
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(
          { type: "samewave:demo:ready", mode: CFG.mode, state: state },
          "*"
        );
      }
    } catch (err) {
      /* 单独打开演示页时没有父窗口，正常 */
    }
  }

  /* ---------------------------------------------------------------------
     启动
     --------------------------------------------------------------------- */
  function boot() {
    parseDom();
    showView();
    syncHtmlClasses();
    bindControls();
    bindMessages();

    setState(state);
    if (annotateOn) scheduleAnnotations();
    window.addEventListener("resize", function () {
      if (annotateOn) scheduleAnnotations();
    });

    if (CFG.read) {
      // 等引擎把排版写完再演示朗读，截图/录屏才稳定
      setTimeout(
        function () {
          if (state !== "after") setState("after");
          playReadDemo();
        },
        CFG.capture ? 120 : 320
      );
    }

    // 供自动化/截图脚本判断页面就绪
    window.__SW_DEMO__ = {
      mode: CFG.mode,
      state: state,
      engineReady: !!(engine.soften && engine.detect && engine.read),
      applied: function () {
        return document.querySelectorAll(".sw-soften").length;
      },
      setState: setState,
      setAnnotate: setAnnotate
    };
    document.documentElement.setAttribute("data-ready", "1");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
