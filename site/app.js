/* =========================================================================
   同频 SameWave · 首页脚本
   - 入场动效（IntersectionObserver，prefers-reduced-motion 时关闭）
   - Hero 浏览框 / 20 秒对比：通过 postMessage 驱动内嵌的 demo.html
   - 20 秒自动对比：安装前 5s → 安装后 9s → 原理标注 6s
   零网络：不发起任何请求。
   ========================================================================= */
(function () {
  "use strict";

  var q = new URLSearchParams(location.search);
  var CAPTURE = q.get("capture") === "1";
  var reduceMotion =
    window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var html = document.documentElement;

  if (CAPTURE) {
    document.body.classList.add("no-anim");
    html.classList.add("is-capture");
  }

  /* ---------------------------------------------------------------------
     入场动效
     --------------------------------------------------------------------- */
  function initReveal() {
    var items = Array.prototype.slice.call(document.querySelectorAll(".reveal"));
    if (!items.length) return;
    if (CAPTURE || reduceMotion || !("IntersectionObserver" in window)) {
      items.forEach(function (el) {
        el.classList.add("is-in");
      });
      return;
    }
    var io = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in");
            io.unobserve(entry.target);
          }
        });
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 }
    );
    items.forEach(function (el) {
      io.observe(el);
    });
  }

  /* ---------------------------------------------------------------------
     demo.html 桥：postMessage + ready 握手
     --------------------------------------------------------------------- */
  function createBridge(id, onReady) {
    var iframe = document.getElementById(id);
    if (!iframe) return null;
    var ready = false;
    var pending = [];
    var bridge = {
      iframe: iframe,
      isReady: function () {
        return ready;
      },
      send: function (msg) {
        var payload = Object.assign({ type: "samewave:demo" }, msg);
        if (!ready) {
          pending.push(payload);
          return;
        }
        try {
          iframe.contentWindow.postMessage(payload, "*");
        } catch (err) {
          /* 忽略：iframe 尚未就绪 */
        }
      }
    };

    window.addEventListener("message", function (ev) {
      if (ev.source !== iframe.contentWindow) return;
      var data = ev.data;
      if (!data || data.type !== "samewave:demo:ready") return;
      if (ready) return;
      ready = true;
      pending.splice(0).forEach(function (p) {
        try {
          iframe.contentWindow.postMessage(p, "*");
        } catch (err) {
          /* ignore */
        }
      });
      if (typeof onReady === "function") onReady(data, bridge);
    });

    // 兜底：ready 消息极早发出、监听晚到时，等 iframe load 后补发
    iframe.addEventListener("load", function () {
      setTimeout(function () {
        if (ready) return;
        if (typeof onReady === "function") onReady(null, bridge);
      }, 240);
    });

    return bridge;
  }

  /* ---------------------------------------------------------------------
     Hero：安装前 / 安装后
     --------------------------------------------------------------------- */
  function initHero() {
    var seg = document.querySelector("[data-hero-seg]");
    if (!seg) return;
    var buttons = Array.prototype.slice.call(seg.querySelectorAll("[data-hero-state]"));
    var bridge = null;
    var pendingState = null;

    function setUI(state) {
      buttons.forEach(function (b) {
        b.classList.toggle("is-on", b.getAttribute("data-hero-state") === state);
      });
    }

    function push(state) {
      if (bridge) bridge.send({ state: state });
      else pendingState = state;
    }

    bridge = createBridge("heroDemo", function (data) {
      if (data && data.state) setUI(data.state);
      if (pendingState) {
        bridge.send({ state: pendingState });
        pendingState = null;
      }
    });

    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var state = btn.getAttribute("data-hero-state");
        setUI(state);
        push(state);
      });
    });
  }

  /* ---------------------------------------------------------------------
     20 秒对比：手动控制 + 自动播放
     --------------------------------------------------------------------- */
  function initCompare() {
    var section = document.getElementById("compare");
    var seg = document.querySelector("[data-compare-seg]");
    var statusEl = document.querySelector("[data-compare-status]");
    var stepsEl = document.querySelector("[data-compare-steps]");
    var readBtn = document.querySelector("[data-compare-read]");
    if (!section || !seg) return;

    var buttons = Array.prototype.slice.call(seg.querySelectorAll("[data-compare-state]"));
    var dots = stepsEl ? Array.prototype.slice.call(stepsEl.querySelectorAll("i")) : [];
    var bridge = null;
    var pending = [];
    var userTouched = false;
    var autoTimer = null;
    var autoStarted = false;
    var cur = { state: "after", annotate: false };

    function setStatus(text) {
      if (statusEl) statusEl.textContent = text;
    }

    function syncUI() {
      buttons.forEach(function (b) {
        b.classList.toggle("is-on", b.getAttribute("data-compare-state") === cur.state);
      });
      var activeIdx = cur.annotate ? 2 : cur.state === "after" ? 1 : 0;
      dots.forEach(function (dot, i) {
        dot.classList.toggle("on", i === activeIdx);
      });
    }

    function send(msg) {
      if (bridge) bridge.send(msg);
      else pending.push(msg);
    }

    function apply(next, statusText) {
      if (next.state) cur.state = next.state;
      if (typeof next.annotate === "boolean") cur.annotate = next.annotate;
      syncUI();
      if (statusText) setStatus(statusText);
      send(next);
    }

    bridge = createBridge("compareDemo", function (data) {
      if (data && data.state) {
        cur.state = data.state;
        syncUI();
      }
      pending.splice(0).forEach(function (msg) {
        bridge.send(msg);
      });
    });

    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        userTouched = true;
        stopAuto();
        apply(
          { state: btn.getAttribute("data-compare-state"), annotate: false },
          "手动模式 · 已停止自动播放"
        );
      });
    });

    if (readBtn) {
      readBtn.addEventListener("click", function () {
        userTouched = true;
        stopAuto();
        apply({ state: "after" }, "无声朗读演示中 · 光晕在演示页右缘");
        send({ read: true });
      });
    }

    function stopAuto() {
      if (autoTimer) {
        clearTimeout(autoTimer);
        autoTimer = null;
      }
    }

    function runAutoAbsolute() {
      if (autoStarted || userTouched) return;
      autoStarted = true;
      apply({ state: "before", annotate: false }, "自动对比 · 01 安装前");
      setTimeout(function () {
        if (!userTouched) apply({ state: "after", annotate: false }, "自动对比 · 02 安装后");
      }, 5200);
      setTimeout(function () {
        if (!userTouched) apply({ state: "after", annotate: true }, "自动对比 · 03 原理标注");
      }, 14200);
      setTimeout(function () {
        if (!userTouched) apply({ state: "after", annotate: false }, "自动对比结束 · 可手动切换");
      }, 20200);
    }

    function initAuto() {
      if (CAPTURE || reduceMotion) {
        apply({ state: "after", annotate: false }, "静态模式 · 可手动切换");
        return;
      }
      // 预先设为「安装后」，进入视口后从「安装前」开始演
      if (!("IntersectionObserver" in window)) {
        runAutoAbsolute();
        return;
      }
      var io = new IntersectionObserver(
        function (entries) {
          entries.forEach(function (entry) {
            if (!entry.isIntersecting) return;
            io.disconnect();
            runAutoAbsolute();
          });
        },
        { threshold: 0.3 }
      );
      io.observe(section);
    }

    syncUI();
    initAuto();
    // 暴露给调试/截图脚本
    window.__SW_COMPARE__ = {
      bridge: function () {
        return bridge;
      },
      apply: apply
    };
  }

  /* ---------------------------------------------------------------------
     启动
     --------------------------------------------------------------------- */
  function boot() {
    initReveal();
    initHero();
    initCompare();
    document.documentElement.setAttribute("data-app-ready", "1");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
