/* 同频 SameWave · 设置存取
 *
 * 设计目标：
 *  1. 零网络：只读写本机存储，不保存任何页面文字/URL/阅读记录；
 *  2. 三档降级：chrome.storage.local → localStorage → 内存。
 *     —— 扩展环境用 chrome.storage；
 *     —— 用 file:// 直接预览 options.html 或普通网页里试跑模块时用 localStorage；
 *     —— 两者都不可用（隐私模式/沙箱）时用内存，页面不报错；
 *  3. 所有读取结果都会经过 normalize()，旧版本/被手改坏的设置不会让扩展崩溃。
 *
 * 本文件同时被 content script、options 页、background service worker
 * （importScripts）使用，因此不能依赖 document / window。
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'samewave.settings.v1';

  /* 与 SPEC §3.7 完全一致的默认值 */
  var DEFAULTS = {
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
    silentRead: {
      enabled: true,
      mode: 'silent',
      rate: 0.9,
      maxChars: 600,
      haloOpacity: 0.65
    },
    disabledHosts: []
  };

  var memorySettings = null;
  var localStorageChecked = false;
  var localStorageRef = null;

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function isPlainObject(value) {
    return !!value && typeof value === 'object' && !Array.isArray(value);
  }

  function deepMerge(base, patch) {
    var out = clone(base);
    if (!isPlainObject(patch)) return out;
    Object.keys(patch).forEach(function (key) {
      var value = patch[key];
      if (value === undefined) return;
      if (isPlainObject(value) && isPlainObject(out[key])) {
        out[key] = deepMerge(out[key], value);
      } else {
        out[key] = clone(value);
      }
    });
    return out;
  }

  function numberInRange(value, min, max, fallback) {
    var n = typeof value === 'number' ? value : parseFloat(value);
    if (!isFinite(n)) return fallback;
    return Math.min(max, Math.max(min, n));
  }

  function integerInRange(value, min, max, fallback) {
    return Math.round(numberInRange(value, min, max, fallback));
  }

  function booleanOf(value, fallback) {
    return typeof value === 'boolean' ? value : fallback;
  }

  function hostListOf(value) {
    if (!Array.isArray(value)) return [];
    var hosts = [];
    value.forEach(function (item) {
      if (typeof item !== 'string') return;
      var host = item.trim().toLowerCase();
      if (!host || host.length > 255) return;
      if (hosts.indexOf(host) === -1) hosts.push(host);
    });
    return hosts.slice(0, 200);
  }

  /** 把任意来源的设置对象收敛成一份合法设置（缺省项补默认值）。 */
  function normalize(raw) {
    var merged = deepMerge(DEFAULTS, isPlainObject(raw) ? raw : {});
    return {
      enabled: booleanOf(merged.enabled, DEFAULTS.enabled),
      soften: {
        letterSpacingEm: numberInRange(merged.soften.letterSpacingEm, 0, 0.2, DEFAULTS.soften.letterSpacingEm),
        wordSpacingEm: numberInRange(merged.soften.wordSpacingEm, 0, 0.3, DEFAULTS.soften.wordSpacingEm),
        lineHeight: numberInRange(merged.soften.lineHeight, 1, 2.6, DEFAULTS.soften.lineHeight),
        anchors: booleanOf(merged.soften.anchors, DEFAULTS.soften.anchors),
        anchorChars: integerInRange(merged.soften.anchorChars, 1, 6, DEFAULTS.soften.anchorChars),
        cueAnchorChars: integerInRange(merged.soften.cueAnchorChars, 1, 8, DEFAULTS.soften.cueAnchorChars)
      },
      breathing: {
        enabled: booleanOf(merged.breathing.enabled, DEFAULTS.breathing.enabled),
        minChars: integerInRange(merged.breathing.minChars, 80, 600, DEFAULTS.breathing.minChars),
        maxGroupChars: integerInRange(merged.breathing.maxGroupChars, 40, 160, DEFAULTS.breathing.maxGroupChars),
        blockGapEm: numberInRange(merged.breathing.blockGapEm, 0, 1, DEFAULTS.breathing.blockGapEm)
      },
      silentRead: {
        enabled: booleanOf(merged.silentRead.enabled, DEFAULTS.silentRead.enabled),
        mode: merged.silentRead.mode === 'timeline' ? 'timeline' : 'silent',
        rate: numberInRange(merged.silentRead.rate, 0.5, 2, DEFAULTS.silentRead.rate),
        maxChars: integerInRange(merged.silentRead.maxChars, 2, 2000, DEFAULTS.silentRead.maxChars),
        haloOpacity: numberInRange(merged.silentRead.haloOpacity, 0, 1, DEFAULTS.silentRead.haloOpacity)
      },
      disabledHosts: hostListOf(merged.disabledHosts)
    };
  }

  function getChromeStorage() {
    try {
      var api = global.chrome;
      if (api && api.storage && api.storage.local && typeof api.storage.local.get === 'function') {
        return api.storage.local;
      }
    } catch (e) {
      /* 扩展上下文失效时访问 chrome.* 可能抛错，按“不可用”处理 */
    }
    return null;
  }

  /** localStorage 在 file:// / 隐私模式下可能直接抛错，探测一次并缓存结果。 */
  function getLocalStorage() {
    if (localStorageChecked) return localStorageRef;
    localStorageChecked = true;
    try {
      var ls = global.localStorage;
      if (!ls) return null;
      var probeKey = '__samewave_probe__';
      ls.setItem(probeKey, '1');
      ls.removeItem(probeKey);
      localStorageRef = ls;
    } catch (e) {
      localStorageRef = null;
    }
    return localStorageRef;
  }

  function readFallback() {
    var ls = getLocalStorage();
    if (ls) {
      try {
        var raw = ls.getItem(STORAGE_KEY);
        if (raw) return normalize(JSON.parse(raw));
      } catch (e) {
        /* 坏数据当作没有，继续降级 */
      }
    }
    if (memorySettings) return normalize(memorySettings);
    return clone(DEFAULTS);
  }

  function writeFallback(next) {
    memorySettings = clone(next);
    var ls = getLocalStorage();
    if (ls) {
      try {
        ls.setItem(STORAGE_KEY, JSON.stringify(next));
      } catch (e) {
        /* 写不进去就用内存档，功能仍然可用 */
      }
    }
  }

  /**
   * 读取设置。
   * 注意：chrome.storage 可用时回调是异步的，localStorage/内存档是同步的，
   * 调用方不要依赖“回调一定异步”或“一定同步”。
   */
  function load(callback) {
    var cb = typeof callback === 'function' ? callback : function () {};
    var local = getChromeStorage();
    if (local) {
      try {
        local.get(STORAGE_KEY, function (result) {
          var stored = result && result[STORAGE_KEY];
          cb(stored ? normalize(stored) : readFallback());
        });
        return;
      } catch (e) {
        /* 落到下面同步降级 */
      }
    }
    cb(readFallback());
  }

  function writeSettings(next, callback) {
    var cb = typeof callback === 'function' ? callback : function () {};
    var local = getChromeStorage();
    if (local) {
      try {
        var payload = {};
        payload[STORAGE_KEY] = next;
        local.set(payload, function () {
          var failed = false;
          try {
            failed = !!(global.chrome && global.chrome.runtime && global.chrome.runtime.lastError);
          } catch (e) {
            failed = true;
          }
          if (failed) writeFallback(next);
          cb(clone(next));
        });
        return;
      } catch (e) {
        /* 落到下面同步降级 */
      }
    }
    writeFallback(next);
    cb(clone(next));
  }

  /** 局部更新设置：先读当前值，深合并补丁，再写回。 */
  function save(patch, callback) {
    load(function (current) {
      var next = normalize(deepMerge(current, isPlainObject(patch) ? patch : {}));
      writeSettings(next, callback);
    });
  }

  /** 恢复默认（整体覆盖，不是合并）。 */
  function reset(callback) {
    writeSettings(clone(DEFAULTS), callback);
  }

  /** 当前实际生效的存储档位，options 页会如实显示给用户。 */
  function storageKind() {
    if (getChromeStorage()) return 'chrome.storage.local';
    if (getLocalStorage()) return 'localStorage';
    return 'memory';
  }

  function deepFreeze(node) {
    if (!node || typeof node !== 'object') return node;
    Object.keys(node).forEach(function (key) {
      deepFreeze(node[key]);
    });
    return Object.freeze(node);
  }

  global.SameWaveSettings = {
    VERSION: '0.1.0',
    STORAGE_KEY: STORAGE_KEY,
    DEFAULTS: deepFreeze(DEFAULTS),
    load: load,
    save: save,
    reset: reset,
    normalize: normalize,
    storageKind: storageKind
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
