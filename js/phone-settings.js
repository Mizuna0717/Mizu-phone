// ==========================================================
//  PHONE SETTINGS APP
//  真資料版：骰子 + AI 生成（裝置名稱／桌布／主題／鈴聲／儲存／電量）
//  保留既有 UI 排版；開關可切換並持久化；桌布／主題可看詳情
// ==========================================================

;(function () {
  'use strict';

  var _psetIcons = {
    airplane: '<path d="M13 3C9 3 6 6 6 9.7c0 5.4 7 13.3 7 13.3s7-7.9 7-13.3C20 6 17 3 13 3z"/><circle cx="13" cy="10" r="2.5"/>',
    wifi: '<path d="M3 7a4 4 0 014-4h12a4 4 0 014 4v0a4 4 0 01-4 4H7a4 4 0 01-4-4zM3 17a4 4 0 014-4h12a4 4 0 014 4v0a4 4 0 01-4 4H7a4 4 0 01-4-4z"/>',
    bluetooth: '<rect x="3" y="6" width="20" height="14" rx="2"/><path d="M3 11h20"/>',
    cellular: '<rect x="6" y="2" width="14" height="22" rx="3"/><path d="M10 18h6"/>',
    bell: '<circle cx="13" cy="13" r="9"/><path d="M13 7v6l4 3"/>',
    sound: '<rect x="6" y="3" width="14" height="20" rx="2"/><path d="M9 8h8M9 12h8M9 16h5"/>',
    focus: '<circle cx="13" cy="13" r="5"/><path d="M13 4v3M13 19v3M4 13h3M19 13h3"/>',
    screen: '<path d="M13 7v6l4 3"/><circle cx="13" cy="13" r="9"/>',
    general: '<circle cx="11" cy="7" r="2"/><circle cx="15" cy="13" r="2"/><circle cx="9" cy="19" r="2"/><path d="M4 7h5M13 7h9M4 13h9M17 13h5M4 19h3M11 19h11"/>',
    wallpaper: '<rect x="3" y="5" width="20" height="16" rx="2"/><path d="M3 17l5-5 3 3 4-4 5 5"/>',
    theme: '<circle cx="13" cy="13" r="9"/><path d="M13 4a9 9 0 010 18z"/>',
    display: '<circle cx="13" cy="13" r="9"/><path d="M4 13h18"/>',
    privacy: '<rect x="5" y="9" width="16" height="12" rx="2"/><path d="M9 9V6a1 1 0 011-1h6a1 1 0 011 1v3"/>',
    battery: '<rect x="3" y="6" width="20" height="14" rx="2"/><path d="M3 11h20M7 16h4"/>',
    storage: '<path d="M4 7h7l2 2h9v12a1 1 0 01-1 1H4a1 1 0 01-1-1V8a1 1 0 011-1z"/>',
    update: '<circle cx="13" cy="13" r="9"/><path d="M13 9v4l3 2"/>'
  };

  function _psetGetDevice(ownerCharId) {
    var arr = PAU.list('settingsPhoneData', ownerCharId);
    for (var i = 0; i < arr.length; i++) {
      if (arr[i] && arr[i].type === 'device') return arr[i];
    }
    return null;
  }
  function _psetDerived(ownerChar) {
    var seed = PAU.hash(((ownerChar && ownerChar.id) || '') + '|' + ((ownerChar && ownerChar.name) || ''));
    return {
      screenH: 2 + (seed % 5),
      screenM: seed % 60,
      storageUsed: 18 + (seed % 90)
    };
  }
  function _psetToggles(dev) {
    var t = (dev && dev.toggles) ? dev.toggles : {};
    return {
      airplane: !!t.airplane,
      wifi: (t.wifi === undefined) ? true : !!t.wifi,
      bluetooth: (t.bluetooth === undefined) ? true : !!t.bluetooth,
      focus: !!t.focus
    };
  }

  // ── 單一設定列 ──
  function _psetItem(icon, name, opts) {
    opts = opts || {};
    var h = '<div class="papp-item"' +
      (opts.onClick ? ' onclick="' + opts.onClick + '" style="cursor:pointer;-webkit-tap-highlight-color:transparent"' : '') + '>' +
      '<div class="papp-settings-icon"><svg viewBox="0 0 26 26">' + icon + '</svg></div>' +
      '<div class="papp-item-content">' +
        '<div class="papp-item-top">' +
          '<span class="papp-item-name">' + PAU.esc(name) + '</span>' +
          (opts.value ? '<span class="papp-item-time">' + PAU.esc(opts.value) + '</span>' : '') +
        '</div>' +
        (opts.sub ? '<div class="papp-item-sub">' + PAU.esc(opts.sub) + '</div>' : '') +
      '</div>';
    if (opts.toggle) {
      h += '<div class="papp-clock-toggle' + (opts.on ? ' papp-clock-toggle-on' : '') + '" ' +
        'onclick="event.stopPropagation();' + opts.toggle + '" style="cursor:pointer">' +
        '<div class="papp-clock-toggle-knob"></div></div>';
    } else {
      h += '<span class="papp-item-chevron">&gt;</span>';
    }
    return h + '</div>';
  }

  function _psetGroup(items) {
    var h = '<div class="papp-settings-group">';
    items.forEach(function (it) { h += it; });
    return h + '</div>';
  }

  // ── 空狀態 ──
  function _psetEmptyHTML() {
    return PAU.emptyHTML(
      '<circle cx="24" cy="24" r="10"/><path d="M24 4v6M24 38v6M4 24h6M38 24h6"/>',
      'No phone settings yet',
      'Tap the dice icon to generate'
    );
  }

  // ── 主渲染 ──
  function _psetBuildListHTML(ownerCharId) {
    var dev = _psetGetDevice(ownerCharId);
    if (!dev) return _psetEmptyHTML();

    var ownerChar = PAU.ownerChar();
    var ownerName = (ownerChar && ownerChar.name) || 'Me';
    var derived = _psetDerived(ownerChar);
    var screenTime = derived.screenH + 'h ' + ('0' + derived.screenM).slice(-2) + 'm';
    var tg = _psetToggles(dev);

    var deviceName = (dev.deviceName != null && String(dev.deviceName).trim())
      ? String(dev.deviceName).trim()
      : (ownerName + '\u7684 iPhone');
    var battery = (typeof dev.batteryLevel === 'number') ? dev.batteryLevel : 60;
    var storageUsed = (typeof dev.storageUsedGB === 'number' && dev.storageUsedGB > 0) ? dev.storageUsedGB : derived.storageUsed;
    var ringtone = (dev.ringtone != null) ? String(dev.ringtone).trim() : '';
    var storageText = (dev.storageText != null) ? String(dev.storageText).trim() : '';

    var h = '';

    // 個人 / 裝置卡（保留原版型）
    h += '<div class="papp-settings-profile">' +
      '<div class="papp-settings-avatar"><svg viewBox="0 0 24 24"><circle cx="12" cy="9" r="4"/><path d="M5 21c0-3.9 3.1-7 7-7s7 3.1 7 7"/></svg></div>' +
      '<div class="papp-settings-profile-info">' +
        '<div class="papp-settings-profile-name">' + PAU.esc(ownerName) + '</div>' +
        '<div class="papp-settings-profile-sub">' + PAU.esc(deviceName) + '</div>' +
      '</div><span class="papp-item-chevron">&gt;</span>' +
      '</div>';

    h += '<div class="papp-search"><svg viewBox="0 0 20 20"><circle cx="9" cy="9" r="5"/><path d="M13 13l4 4"/></svg><span>Search</span></div>';

    // 連線
    h += _psetGroup([
      _psetItem(_psetIcons.airplane, 'Airplane Mode', {
        toggle: 'psetToggle(\'airplane\')', on: tg.airplane,
        onClick: 'psetShowItem(\'airplane\')'
      }),
      _psetItem(_psetIcons.wifi, 'Wi-Fi', {
        toggle: 'psetToggle(\'wifi\')', on: tg.wifi,
        value: tg.wifi ? 'Home_5G' : 'Off',
        onClick: 'psetShowItem(\'wifi\')'
      }),
      _psetItem(_psetIcons.bluetooth, 'Bluetooth', {
        toggle: 'psetToggle(\'bluetooth\')', on: tg.bluetooth,
        value: tg.bluetooth ? 'On' : 'Off',
        onClick: 'psetShowItem(\'bluetooth\')'
      }),
      _psetItem(_psetIcons.cellular, 'Cellular', { onClick: 'psetShowItem(\'cellular\')' })
    ]);

    // 通知 / 專注
    h += _psetGroup([
      _psetItem(_psetIcons.bell, 'Notifications', { onClick: 'psetShowItem(\'notifications\')' }),
      _psetItem(_psetIcons.sound, 'Sounds & Haptics', {
        value: 'Custom',
        sub: ringtone || '',
        onClick: 'psetShowItem(\'sounds\')'
      }),
      _psetItem(_psetIcons.focus, 'Focus', {
        toggle: 'psetToggle(\'focus\')', on: tg.focus,
        value: tg.focus ? 'On' : 'Off',
        onClick: 'psetShowItem(\'focus\')'
      }),
      _psetItem(_psetIcons.screen, 'Screen Time', {
        value: screenTime,
        onClick: 'psetShowItem(\'screenTime\')'
      })
    ]);

    // 外觀
    h += _psetGroup([
      _psetItem(_psetIcons.general, 'General', { onClick: 'psetShowItem(\'general\')' }),
      _psetItem(_psetIcons.wallpaper, 'Wallpaper', {
        onClick: 'psetShowDetail(\'wallpaper\')'
      }),
      _psetItem(_psetIcons.theme, 'Theme', {
        onClick: 'psetShowDetail(\'theme\')'
      }),
      _psetItem(_psetIcons.display, 'Display & Brightness', { onClick: 'psetShowItem(\'display\')' }),
      _psetItem(_psetIcons.privacy, 'Privacy & Security', { onClick: 'psetShowItem(\'privacy\')' })
    ]);

    // 電量 / 儲存
    h += _psetGroup([
      _psetItem(_psetIcons.battery, 'Battery', {
        value: battery + '%',
        sub: (battery <= 25 ? 'Low Power Mode suggested' : ''),
        onClick: 'psetShowItem(\'battery\')'
      }),
      _psetItem(_psetIcons.storage, 'Storage', {
        value: storageUsed + ' GB used',
        sub: storageText || '',
        onClick: 'psetShowItem(\'storage\')'
      })
    ]);

    // 軟體更新
    h += '<div class="papp-settings-group"><div class="papp-item">' +
      '<div class="papp-settings-icon"><svg viewBox="0 0 26 26">' + _psetIcons.update + '</svg></div>' +
      '<div class="papp-item-content"><div class="papp-item-top">' +
        '<span class="papp-item-name">Software Update</span>' +
        '<div class="papp-badge" style="min-width:14px;height:14px;font-size:9px;padding:0 4px">1</div>' +
      '</div><div class="papp-item-sub">Update available</div></div>' +
      '<span class="papp-item-chevron">&gt;</span></div></div>';

    return h;
  }

  // ── 開關切換 ──
  window.psetToggle = function (key) {
    var ownerCharId = PAU.ownerCharId();
    var dev = _psetGetDevice(ownerCharId);
    if (!dev) return;
    if (!dev.toggles || typeof dev.toggles !== 'object') dev.toggles = {};
    dev.toggles[key] = !dev.toggles[key];
    if (typeof saveState === 'function') saveState();
    _psetRerender();
  };

  // ── 詳情小視窗（桌布 / 主題）──
  function _psetModalHTML(dev, kind) {
    var isTheme = (kind === 'theme');
    var title = isTheme ? 'Theme' : 'Wallpaper';
    var main = isTheme ? String(dev.themeStyle || '') : String(dev.wallpaperDesc || '');
    var sub = isTheme ? String(dev.wallpaperDesc || '') : '';

    var h = '<div class="pset-modal-overlay" id="psetModalOverlay" onclick="psetCloseDetail()">';
    h += '<div class="pset-modal" onclick="event.stopPropagation()">';
    h += '<div class="pset-modal-head">' +
      '<div class="pset-modal-title">' + title + '</div>' +
      '<button class="pset-modal-close" onclick="psetCloseDetail()" aria-label="Close">' +
        '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg>' +
      '</button></div>';
    h += '<div class="pset-modal-text">' + PAU.esc(main || '\u2014') + '</div>';
    if (sub) {
      h += '<div class="pset-modal-sub"><div style="font-size:10px;font-weight:600;letter-spacing:.6px;text-transform:uppercase;color:rgba(255,255,255,.28);margin-bottom:6px">Wallpaper</div>' +
        PAU.esc(sub) + '</div>';
    }
    h += '</div></div>';
    return h;
  }

  window.psetShowDetail = function (kind) {
    var ownerCharId = PAU.ownerCharId();
    var dev = _psetGetDevice(ownerCharId);
    if (!dev) return;
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var old = document.getElementById('psetModalOverlay');
    if (old) old.remove();
    pageEl.insertAdjacentHTML('beforeend', _psetModalHTML(dev, kind));
  };

  window.psetCloseDetail = function () {
    var el = document.getElementById('psetModalOverlay');
    if (el) el.remove();
  };

  // ── 單一設定項詳情（電池 / 儲存 / Wi-Fi …）──
  var _psetTitles = {
    airplane: 'Airplane Mode', wifi: 'Wi-Fi', bluetooth: 'Bluetooth', cellular: 'Cellular',
    notifications: 'Notifications', sounds: 'Sounds & Haptics', focus: 'Focus',
    screenTime: 'Screen Time', general: 'General', display: 'Display & Brightness',
    privacy: 'Privacy & Security', battery: 'Battery', storage: 'Storage'
  };

  function _psetItemValue(dev, key, tg, derived) {
    if (key === 'airplane') return tg.airplane ? 'On' : 'Off';
    if (key === 'wifi') return tg.wifi ? 'Home_5G' : 'Off';
    if (key === 'bluetooth') return tg.bluetooth ? 'On' : 'Off';
    if (key === 'focus') return tg.focus ? 'On' : 'Off';
    if (key === 'battery') return (dev.batteryLevel || 0) + '%';
    if (key === 'storage') return ((dev.storageUsedGB > 0) ? dev.storageUsedGB : derived.storageUsed) + ' GB used';
    if (key === 'screenTime') return derived.screenH + 'h ' + ('0' + derived.screenM).slice(-2) + 'm';
    if (key === 'sounds') return dev.ringtone || '';
    return '';
  }

  function _psetInfoModalHTML(dev, key) {
    var title = _psetTitles[key] || key;
    var tg = _psetToggles(dev);
    var ownerChar = PAU.ownerChar();
    var derived = _psetDerived(ownerChar);
    var value = _psetItemValue(dev, key, tg, derived);

    var detail = '';
    if (dev.details && typeof dev.details === 'object' && dev.details[key]) {
      detail = String(dev.details[key]);
    }
    if (!detail) {
      if (key === 'storage') detail = dev.storageText || '';
      else if (key === 'sounds') detail = dev.ringtone || '';
      else if (key === 'general') detail = dev.deviceName || '';
    }
    if (!detail) detail = '\u2014';

    var h = '<div class="pset-modal-overlay" id="psetModalOverlay" onclick="psetCloseDetail()">';
    h += '<div class="pset-modal" onclick="event.stopPropagation()">';
    h += '<div class="pset-modal-head">' +
      '<div class="pset-modal-title">' + PAU.esc(title) + '</div>' +
      '<button class="pset-modal-close" onclick="psetCloseDetail()" aria-label="Close">' +
      '<svg viewBox="0 0 20 20"><path d="M6 6l8 8M14 6l-8 8"/></svg></button></div>';
    if (value) {
      h += '<div class="pset-modal-text" style="font-size:12px;color:rgba(255,255,255,.35);margin-bottom:8px">' + PAU.esc(value) + '</div>';
    }
    h += '<div class="pset-modal-text">' + PAU.esc(detail) + '</div>';
    h += '</div></div>';
    return h;
  }

  window.psetShowItem = function (key) {
    var dev = _psetGetDevice(PAU.ownerCharId());
    if (!dev) return;
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var old = document.getElementById('psetModalOverlay');
    if (old) old.remove();
    pageEl.insertAdjacentHTML('beforeend', _psetInfoModalHTML(dev, key));
  };

  function _psetRerender() {
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyEl = pageEl.querySelector('.papp-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = _psetBuildListHTML(PAU.ownerCharId());
    PAU.injectDice('rollSettingsData');
  }

  // ── AI Prompt ──
  function _psetBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the PHONE SETTINGS app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate ONE device profile for this owner.\n\n' +
      'GROUNDING (CRITICAL):\n' +
      '  - Everything MUST fit the owner\'s personality, style, world, and recent chat/memory.\n' +
      '  - The wallpaper / ringtone should reference something REAL from MEMORY or RECENT iMESSAGE\n' +
      '    when possible (a place they went, a song, a moment).\n' +
      '  - batteryLevel should reflect their current mood / state (e.g. tired → low battery).\n\n' +
      'FIELDS:\n' +
      '  - "deviceName"    : device name in owner\'s style, e.g. "Mizu 的 iPhone 15 Pro"\n' + // i18n-ignore
      '  - "wallpaperDesc" : 1-2 sentences describing the wallpaper AND why it matters\n' +
      '  - "themeStyle"    : 1 sentence describing the phone theme style\n' +
      '  - "ringtone"      : ringtone / notification sound description\n' +
      '  - "storageText"   : 1 sentence about what fills the storage\n' +
      '  - "batteryLevel"  : integer 0-100\n' +
      '  - "details"       : object with 1-3 sentence first-person notes for EACH key:\n' +
      '                      battery, storage, general, screenTime, privacy, wifi, bluetooth, focus, sounds, cellular\n' +
      '                      (e.g. "battery": "昨晚聊到太晚，忘了充電。", "storage": "大部分是與他的聊天截圖。")\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "device": {\n' +
      '    "deviceName": "Mizu 的 iPhone 15 Pro",\n' +
      '    "wallpaperDesc": "一張雨天的東京街頭照片，因為昨天聊到了旅行。",\n' +
      '    "themeStyle": "低調的深色系，圖示排列整齊。",\n' +
      '    "ringtone": "那段他最喜歡的吉他 solo",\n' +
      '    "storageText": "充滿了與他的聊天截圖與照片",\n' +
      '    "batteryLevel": 20,\n' +
      '    "details": {\n' +
      '      "battery": "昨晚聊到太晚，忘了充電。",\n' +
      '      "storage": "大部分是與他的聊天截圖和照片。",\n' +
      '      "general": "系統更新一直懶得按。",\n' +
      '      "screenTime": "今天在等他的訊息上花了很久。",\n' +
      '      "privacy": "有些東西不想讓任何人看到。",\n' +
      '      "wifi": "家裡的網路，密碼是他生日。",\n' +
      '      "bluetooth": "連著他送的耳機。",\n' +
      '      "focus": "寫東西時會開勿擾。",\n' +
      '      "sounds": "鈴聲是那段吉他 solo。",\n' +
      '      "cellular": "出門才開行動網路。"\n' +
      '    }\n' +
      '  }\n' +
      '}\n';
  }

  function _psetNormalizeDetails(raw) {
    var out = {};
    var keys = ['battery', 'storage', 'general', 'screenTime', 'privacy', 'wifi', 'bluetooth', 'focus', 'sounds', 'cellular'];
    if (raw && typeof raw === 'object') {
      keys.forEach(function (k) {
        if (raw[k] != null && String(raw[k]).trim()) out[k] = String(raw[k]).trim();
      });
    }
    return out;
  }

  function _psetNormalize(obj, ownerCharId) {
    var d = (obj && obj.device) ? obj.device : obj;
    if (!d || typeof d !== 'object') return null;

    var battery = parseInt(d.batteryLevel, 10);
    if (!isFinite(battery)) battery = 60;
    battery = Math.max(0, Math.min(100, battery));

    return [{
      id: 'settings_' + ownerCharId + '_' + Date.now(),
      ownerCharId: ownerCharId,
      type: 'device',
      deviceName: (d.deviceName != null) ? String(d.deviceName).trim() : '',
      wallpaperDesc: (d.wallpaperDesc != null) ? String(d.wallpaperDesc).trim() : '',
      themeStyle: (d.themeStyle != null) ? String(d.themeStyle).trim() : '',
      ringtone: (d.ringtone != null) ? String(d.ringtone).trim() : '',
      storageText: (d.storageText != null) ? String(d.storageText).trim() : '',
      batteryLevel: battery,
      storageUsedGB: Math.max(0, parseInt(d.storageUsedGB, 10) || 0),
      details: _psetNormalizeDetails(d.details),
      toggles: { airplane: false, wifi: true, bluetooth: true, focus: false },
      generatedAt: Date.now()
    }];
  }

  window.rollSettingsData = function () {
    return PAU.generate({
      appId: 'settings', stateKey: 'settingsPhoneData',
      makePrompt: _psetBuildPrompt, normalize: _psetNormalize,
      loadingText: 'Configuring phone...', chatLimit: 30,
      toast: function () { return 'Phone settings generated'; }
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.settings = function () {
      PAU.injectDice('rollSettingsData');
      return _psetBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__psetTest = {
    buildListHTML: _psetBuildListHTML,
    buildPrompt: _psetBuildPrompt,
    normalize: _psetNormalize,
    getDevice: _psetGetDevice,
    modalHTML: _psetModalHTML
  };
  console.log('[phone-settings.js] loaded');
})();
