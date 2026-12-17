/* 同频 SameWave · 内容脚本入口
 *
 * 这是唯一允许调用 chrome.* 的内容侧文件。它只做调度：
 *   1. 读设置 → 场景检测 → 命中则静默软化 + 装好「选中即无声朗读」的监听；
 *   2. 设置变化（options 页/快捷键）时重新决策；
 *   3. Alt+Shift+9 通过 background 转来的消息，把当前站点加入/移出 disabledHosts。
 *
 * 页面上不出现任何按钮、浮层、提示：用户唯一能看到的痕迹是文字变软，以及右缘那条极淡的光。
 */
(function () {
  'use strict';

  var W = window;
  if (!W.SameWaveDetect || !W.SameWaveSoften || !W.SameWaveRead || !W.SameWaveSettings) return;
  // 只处理顶层页面：iframe 里的内容脚本双重保险地不启动。
  if (W.top !== W.self) return;

  var Settings = W.SameWaveSettings;

  var HOST = '';
  try {
    HOST = String(W.location.hostname || '').toLowerCase();
  } catch (e) {
    HOST = '';
  }

  var settings = null;
  var detected = null;
  var applyToken = null;
  var activatedOnce = false;
  var storageIgnore = false;
  var recheckTimer = null;

  /* -------------------------------------------------------------- 工具 */

  function idle(fn) {
    if (typeof W.requestIdleCallback === 'function') {
      try {
        return W.requestIdleCallback(fn, { timeout: 1200 });
      } catch (e) {
        /* 退回 setTimeout */
      }
    }
    return W.setTimeout(fn, 48);
  }

  function currentSettings() {
    return settings || Settings.DEFAULTS;
  }

  /** 给无声朗读模块的「最新设置」读取器：附带本次检测出的场景类型。 */
  function readSettingsProvider() {
    var base = currentSettings();
    var copy = {};
    Object.keys(base).forEach(function (key) {
      copy[key] = base[key];
    });
    copy.kind = detected ? detected.kind : null;
    return copy;
  }

  function cancelApply() {
    if (applyToken) {
      try {
        applyToken.cancel();
      } catch (e) {
        /* 忽略 */
      }
      applyToken = null;
    }
  }

  /* ---------------------------------------------------------- 激活/撤销 */

  function deactivate() {
    cancelApply();
    try {
      W.SameWaveRead.stop();
    } catch (e) {
      /* 忽略 */
    }
    if (activatedOnce) {
      try {
        W.SameWaveSoften.revert(document);
      } catch (e) {
        /* 忽略 */
      }
      activatedOnce = false;
    }
    var root = document.documentElement;
    if (root) root.classList.remove('sw-active');
    detected = null;
  }

  function attachReadTrigger() {
    var s = currentSettings();
    if (!s.silentRead || s.silentRead.enabled === false) return;
    try {
      W.SameWaveRead.attach(readSettingsProvider);
    } catch (e) {
      /* 忽略 */
    }
  }

  function activate() {
    if (!settings) return;
    if (settings.enabled === false) {
      deactivate();
      return;
    }
    var result = null;
    try {
      result = W.SameWaveDetect.detect(document, W.location, settings);
    } catch (e) {
      deactivate();
      return;
    }
    detected = result;
    if (!result || !result.active) {
      deactivate();
      return;
    }

    var root = document.documentElement;
    if (root) root.classList.add('sw-active');
    cancelApply();

    var targets = Array.isArray(result.targets) ? result.targets : [];
    if (targets.length && settings.soften) {
      applyToken = W.SameWaveSoften.applyAsync(
        document,
        {
          targets: targets,
          soften: settings.soften,
          breathing: settings.breathing
        },
        function () {
          applyToken = null;
          activatedOnce = true;
        }
      );
    } else {
      // PDF 只启用无声朗读与阅读带；没有可软化块也算激活完成
      activatedOnce = true;
    }
    attachReadTrigger();
  }

  /** 设置变化时：先完整撤销，再按最新设置重新决策。 */
  function scheduleActivate() {
    deactivate();
    idle(activate);
  }

  /* ------------------------------------------------------------ 快捷键 */

  function toggleSite() {
    if (!HOST) return;
    var current = currentSettings();
    var disabledHosts = Array.isArray(current.disabledHosts) ? current.disabledHosts.slice() : [];
    var index = disabledHosts.indexOf(HOST);
    if (index >= 0) disabledHosts.splice(index, 1);
    else disabledHosts.push(HOST);

    // 这次写回触发的 storage.onChanged 由我们自己处理，避免重复一次撤销/重建
    storageIgnore = true;
    W.setTimeout(function () {
      storageIgnore = false;
    }, 800);

    Settings.save({ disabledHosts: disabledHosts }, function (next) {
      settings = next || settings;
      scheduleActivate();
    });
  }

  if (W.chrome && W.chrome.runtime && W.chrome.runtime.onMessage) {
    try {
      W.chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
        if (!message || message.type !== 'samewave:toggle-site') return undefined;
        toggleSite();
        if (typeof sendResponse === 'function') sendResponse({ ok: true });
        return undefined;
      });
    } catch (e) {
      /* 扩展上下文失效时忽略 */
    }
  }

  if (W.chrome && W.chrome.storage && W.chrome.storage.onChanged) {
    try {
      W.chrome.storage.onChanged.addListener(function (changes, areaName) {
        if (areaName !== 'local' || !changes || !changes[Settings.STORAGE_KEY]) return;
        if (storageIgnore) {
          storageIgnore = false;
          return;
        }
        var next = changes[Settings.STORAGE_KEY].newValue;
        settings = next ? Settings.normalize(next) : Settings.DEFAULTS;
        scheduleActivate();
      });
    } catch (e) {
      /* 忽略 */
    }
  }

  /* ------------------------------------------------------------ 启动 */

  Settings.load(function (loaded) {
    settings = loaded || Settings.DEFAULTS;
    idle(activate);
    // 部分课堂页的字幕/幻灯片是首屏之后才挂载的：安静复查一次即可，不做持续轮询。
    recheckTimer = W.setTimeout(function () {
      recheckTimer = null;
      if (!settings) return;
      if (detected && detected.active) return;
      activate();
    }, 2400);
  });
})();
