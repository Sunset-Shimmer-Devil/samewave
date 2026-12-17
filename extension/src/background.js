/* 同频 SameWave · Service Worker（MV3，非 module）
 *
 * 只做三件事：
 *  1. 安装/升级时确保默认设置存在（chrome.storage.local）；
 *  2. 把快捷键 Alt+Shift+9 转发给当前标签页的 content script，由内容脚本切换「本站临时关闭/恢复」；
 *  3. 什么数据都不收集、不发任何网络请求、不统计任何事件。
 *
 * 注意：没有 toolbar 图标，所以这里不存在 action.onClicked。
 */
importScripts('settings.js');

var STORAGE_KEY = SameWaveSettings.STORAGE_KEY;

chrome.runtime.onInstalled.addListener(function () {
  // 首次安装或升级：读取一次（缺失时返回默认值），再写回，完成默认值落库与旧数据规整。
  SameWaveSettings.load(function (settings) {
    try {
      var payload = {};
      payload[STORAGE_KEY] = settings;
      chrome.storage.local.set(payload);
    } catch (e) {
      // 存储不可用时静默跳过：content script 会自行降级，不影响功能。
    }
  });
});

chrome.commands.onCommand.addListener(function (command) {
  if (command !== 'toggle-site') return;
  try {
    chrome.tabs.query({ active: true, lastFocusedWindow: true }, function (tabs) {
      var tab = tabs && tabs[0];
      if (!tab || typeof tab.id !== 'number') return;
      chrome.tabs.sendMessage(tab.id, { type: 'samewave:toggle-site' }, function () {
        // 当前页可能不是 http(s)（chrome://、扩展页等），内容脚本未注入属于正常情况。
        void chrome.runtime.lastError;
      });
    });
  } catch (e) {
    // 无 tabs 权限时 query 也可能失败，快捷键在这种情况下不可用，静默忽略。
  }
});
