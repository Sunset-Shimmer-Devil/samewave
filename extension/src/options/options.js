/* 同频 SameWave · 设置页逻辑
 *
 * 原则：
 *   - 只读写本机设置，不发起任何请求；
 *   - chrome.storage 不可用（file:// 预览、截图）时自动降级到 localStorage / 内存，页面照常渲染、不报错；
 *   - 所有 DOM 文本都用 textContent 写入，避免把外部字符串当 HTML。
 */
(function () {
  'use strict';

  var Settings = window.SameWaveSettings;

  var els = {
    enabled: document.getElementById('enabled'),
    anchors: document.getElementById('anchors'),
    breathing: document.getElementById('breathing-enabled'),
    read: document.getElementById('read-enabled'),
    letterSpacing: document.getElementById('letter-spacing'),
    letterSpacingValue: document.getElementById('letter-spacing-value'),
    wordSpacing: document.getElementById('word-spacing'),
    wordSpacingValue: document.getElementById('word-spacing-value'),
    lineHeight: document.getElementById('line-height'),
    lineHeightValue: document.getElementById('line-height-value'),
    siteList: document.getElementById('site-list'),
    restore: document.getElementById('restore-defaults'),
    status: document.getElementById('status'),
    storageKind: document.getElementById('storage-kind')
  };

  function setStatus(text) {
    if (els.status) els.status.textContent = text;
  }

  function timeLabel() {
    var now = new Date();
    function pad(value) {
      return value < 10 ? '0' + value : String(value);
    }
    return pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
  }

  function formatEm(value) {
    var text = Number(value).toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
    return '+' + text + 'em';
  }

  function formatLineHeight(value) {
    return Number(value).toFixed(2);
  }

  function updateLabels(settings) {
    if (!settings) return;
    if (els.letterSpacingValue) els.letterSpacingValue.textContent = formatEm(settings.soften.letterSpacingEm);
    if (els.wordSpacingValue) els.wordSpacingValue.textContent = formatEm(settings.soften.wordSpacingEm);
    if (els.lineHeightValue) els.lineHeightValue.textContent = formatLineHeight(settings.soften.lineHeight);
  }

  function renderSites(hosts) {
    if (!els.siteList) return;
    while (els.siteList.firstChild) els.siteList.removeChild(els.siteList.firstChild);
    if (!hosts || !hosts.length) {
      var empty = document.createElement('li');
      empty.className = 'site-empty';
      empty.textContent = '还没有临时关闭的站点。';
      els.siteList.appendChild(empty);
      return;
    }
    hosts.forEach(function (host) {
      var item = document.createElement('li');
      var name = document.createElement('span');
      name.textContent = host;
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = '恢复';
      button.addEventListener('click', function () {
        restoreHost(host);
      });
      item.appendChild(name);
      item.appendChild(button);
      els.siteList.appendChild(item);
    });
  }

  function render(settings) {
    if (!settings) return;
    if (els.enabled) els.enabled.checked = settings.enabled !== false;
    if (els.anchors) els.anchors.checked = !!(settings.soften && settings.soften.anchors);
    if (els.breathing) els.breathing.checked = !!(settings.breathing && settings.breathing.enabled);
    if (els.read) els.read.checked = !!(settings.silentRead && settings.silentRead.enabled);
    if (els.letterSpacing) els.letterSpacing.value = String(settings.soften.letterSpacingEm);
    if (els.wordSpacing) els.wordSpacing.value = String(settings.soften.wordSpacingEm);
    if (els.lineHeight) els.lineHeight.value = String(settings.soften.lineHeight);
    updateLabels(settings);
    renderSites(settings.disabledHosts || []);
  }

  function applyPatch(patch) {
    if (!Settings) {
      setStatus('设置模块不可用');
      return;
    }
    Settings.save(patch, function (next) {
      render(next);
      setStatus('已保存到本机 · ' + timeLabel());
    });
  }

  function restoreHost(host) {
    if (!Settings) return;
    Settings.load(function (current) {
      var hosts = (current.disabledHosts || []).filter(function (item) {
        return item !== host;
      });
      applyPatch({ disabledHosts: hosts });
      setStatus('已恢复 ' + host + ' · ' + timeLabel());
    });
  }

  function bind() {
    if (els.enabled) {
      els.enabled.addEventListener('change', function () {
        applyPatch({ enabled: els.enabled.checked });
      });
    }
    if (els.anchors) {
      els.anchors.addEventListener('change', function () {
        applyPatch({ soften: { anchors: els.anchors.checked } });
      });
    }
    if (els.breathing) {
      els.breathing.addEventListener('change', function () {
        applyPatch({ breathing: { enabled: els.breathing.checked } });
      });
    }
    if (els.read) {
      els.read.addEventListener('change', function () {
        applyPatch({ silentRead: { enabled: els.read.checked } });
      });
    }

    var sliders = [
      { input: els.letterSpacing, output: els.letterSpacingValue, key: 'letterSpacingEm', format: formatEm, group: 'soften' },
      { input: els.wordSpacing, output: els.wordSpacingValue, key: 'wordSpacingEm', format: formatEm, group: 'soften' },
      { input: els.lineHeight, output: els.lineHeightValue, key: 'lineHeight', format: formatLineHeight, group: 'soften' }
    ];
    sliders.forEach(function (slider) {
      if (!slider.input) return;
      slider.input.addEventListener('input', function () {
        var value = parseFloat(slider.input.value);
        if (slider.output && isFinite(value)) slider.output.textContent = slider.format(value);
      });
      slider.input.addEventListener('change', function () {
        var value = parseFloat(slider.input.value);
        if (!isFinite(value)) return;
        var patch = {};
        patch[slider.group] = {};
        patch[slider.group][slider.key] = value;
        applyPatch(patch);
      });
    });

    if (els.restore) {
      els.restore.addEventListener('click', function () {
        if (!Settings) return;
        Settings.reset(function (next) {
          render(next);
          setStatus('已恢复默认设置 · ' + timeLabel());
        });
      });
    }
  }

  function init() {
    if (!Settings) {
      setStatus('设置模块未加载：请从扩展的「扩展程序 → 同频 SameWave → 选项」打开本页');
      if (els.storageKind) els.storageKind.textContent = '不可用';
      return;
    }
    if (els.storageKind) els.storageKind.textContent = Settings.storageKind();
    bind();
    Settings.load(function (settings) {
      render(settings);
      setStatus('设置已就绪');
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
