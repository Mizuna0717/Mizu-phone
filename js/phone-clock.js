// ==========================================================
//  PHONE CLOCK APP
//  真資料版：骰子 + AI 生成（世界時鐘 / 鬧鐘，貼合作息與世界觀）
// ==========================================================

;(function () {
  'use strict';

  function _pclkGetAlarms(ownerCharId) {
    return PAU.list('clockData', ownerCharId).filter(function (a) { return a.type === 'alarm'; });
  }
  function _pclkGetCities(ownerCharId) {
    return PAU.list('clockData', ownerCharId).filter(function (c) { return c.type === 'city'; });
  }

  function _pclkFaceHTML() {
    var now = new Date();
    var hrs = now.getHours(), mins = now.getMinutes();
    var minAngle = mins * 6;
    var hrAngle = (hrs % 12) * 30 + mins * 0.5;
    var svg = '<svg viewBox="0 0 200 200">';
    svg += '<circle cx="100" cy="100" r="90" stroke="rgba(255,255,255,.08)" fill="none" stroke-width="1"/>';
    for (var i = 0; i < 12; i++) {
      var angle = i * 30;
      var rad = angle * Math.PI / 180;
      var x1 = 100 + 78 * Math.sin(rad), y1 = 100 - 78 * Math.cos(rad);
      var x2 = 100 + 86 * Math.sin(rad), y2 = 100 - 86 * Math.cos(rad);
      var op = (i % 3 === 0) ? '.4' : '.2';
      var sw = (i % 3 === 0) ? '2' : '1';
      svg += '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 + '" stroke="rgba(255,255,255,' + op + ')" stroke-width="' + sw + '" stroke-linecap="round"/>';
    }
    var hrRad = hrAngle * Math.PI / 180;
    svg += '<line x1="100" y1="100" x2="' + (100 + 48 * Math.sin(hrRad)).toFixed(1) + '" y2="' + (100 - 48 * Math.cos(hrRad)).toFixed(1) + '" stroke="rgba(255,255,255,.7)" stroke-width="3" stroke-linecap="round"/>';
    var minRad = minAngle * Math.PI / 180;
    svg += '<line x1="100" y1="100" x2="' + (100 + 68 * Math.sin(minRad)).toFixed(1) + '" y2="' + (100 - 68 * Math.cos(minRad)).toFixed(1) + '" stroke="rgba(255,255,255,.5)" stroke-width="2" stroke-linecap="round"/>';
    svg += '<circle cx="100" cy="100" r="4" fill="rgba(255,255,255,.5)"/>';
    svg += '</svg>';
    var hh = ('0' + hrs).slice(-2), mm = ('0' + mins).slice(-2);
    return '<div class="papp-clock-face-wrap"><div class="papp-clock-face">' + svg + '</div>' +
      '<div class="papp-clock-digital">' + hh + ':' + mm + '</div></div>';
  }

  function _pclkCityTime(offsetHours) {
    var d = new Date();
    var utc = d.getTime() + d.getTimezoneOffset() * 60000;
    var t = new Date(utc + Number(offsetHours || 0) * 3600000);
    return ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
  }

  function _pclkCityRow(c) {
    var off = Number(c.offsetHours) || 0;
    var diff = (off > 0 ? '+' : '') + off + 'h';
    return '<div class="papp-item" onclick="openClockDetail(\'city\',\'' + PAU.escAttr(c.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-clock-tz">' + PAU.esc(c.tz || '') + '</div>' +
      '<div class="papp-item-content">' +
        '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(c.city) + '</span>' +
        '<span class="papp-clock-city-time">' + _pclkCityTime(off) + '</span></div>' +
        '<div class="papp-item-sub">' + PAU.esc(diff) + ' from UTC</div>' +
      '</div></div>';
  }

  function _pclkAlarmRow(a) {
    return '<div class="papp-item" onclick="openClockDetail(\'alarm\',\'' + PAU.escAttr(a.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
      '<div class="papp-item-content">' +
        '<div class="papp-clock-alarm-time">' + PAU.esc(a.time) + '</div>' +
        '<div class="papp-item-sub">' + PAU.esc(a.label || '') + '</div>' +
      '</div>' +
      '<div class="papp-clock-toggle' + (a.enabled ? ' papp-clock-toggle-on' : '') + '" ' +
        'onclick="event.stopPropagation();pclockToggleAlarm(\'' + PAU.escAttr(a.id) + '\')" style="cursor:pointer">' +
        '<div class="papp-clock-toggle-knob"></div>' +
      '</div></div>';
  }

  function _pclkBuildListHTML(ownerCharId) {
    var cities = _pclkGetCities(ownerCharId);
    var alarms = _pclkGetAlarms(ownerCharId);
    if (!cities.length && !alarms.length) {
      return PAU.emptyHTML(
        '<circle cx="24" cy="24" r="16"/><path d="M24 14v10l7 5"/>',
        'No clock data yet',
        'Tap the dice icon to generate'
      );
    }

    var h = _pclkFaceHTML();

    h += '<div class="papp-section" style="padding-top:8px">World Clock</div>';
    if (!cities.length) {
      h += '<div style="padding:12px 16px;color:rgba(255,255,255,.25);font-size:13px">No cities yet</div>';
    } else {
      cities.forEach(function (c) { h += _pclkCityRow(c); });
    }

    h += '<div class="papp-section">Alarms</div>';
    if (!alarms.length) {
      h += '<div style="padding:12px 16px;color:rgba(255,255,255,.25);font-size:13px">No alarms yet</div>';
    } else {
      alarms.forEach(function (a) { h += _pclkAlarmRow(a); });
    }
    return h;
  }

  window.pclockToggleAlarm = function (id) {
    var arr = PAU.list('clockData', PAU.ownerCharId());
    for (var i = 0; i < arr.length; i++) {
      if (arr[i].id === id) {
        arr[i].enabled = !arr[i].enabled;
        if (typeof saveState === 'function') saveState();
        break;
      }
    }
    var pageEl = document.getElementById('phoneAppPage');
    if (!pageEl) return;
    var bodyEl = pageEl.querySelector('.papp-body');
    if (!bodyEl) return;
    bodyEl.innerHTML = _pclkBuildListHTML(PAU.ownerCharId());
    PAU.injectDice('rollClockData');
  };

  function _pclkBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the CLOCK app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 4-6 world-clock cities and 2-4 alarms for the owner.\n\n' +
      'GROUNDING:\n' +
      '  - Alarms MUST reflect the owner\'s routine (wake up, work, bedtime).\n' +
      '  - Cities must include the owner\'s own city and cities from WORLD SETTING / MEMORY / chat\n' +
      '    (the user\'s city, family abroad, frequent travel).\n\n' +
      'EACH CITY:\n' +
      '  - "city"        : city name (owner\'s native language)\n' +
      '  - "tz"          : timezone abbreviation, e.g. "JST"\n' +
      '  - "offsetHours" : integer offset from UTC (e.g. 9 / -5)\n' +
      '  - "cityNote"    : 1 private sentence about this city, or ""\n\n' +
      'EACH ALARM:\n' +
      '  - "time"    : "HH:MM" 24-hour\n' +
      '  - "label"   : e.g. "Weekdays" / "Wake up" / "Bedtime"\n' +
      '  - "reason"  : 1 private sentence — why this alarm\n' +
      '  - "enabled" : true | false\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "cities": [\n' +
      '    { "city": "東京 (东京)", "tz": "JST", "offsetHours": 9, "cityNote": "…" }\n' +
      '  ],\n' +
      '  "alarms": [\n' +
      '    { "time": "06:30", "label": "Weekdays", "reason": "…", "enabled": true }\n' +
      '  ]\n' +
      '}\n';
  }

  function _pclkNormalize(obj, ownerCharId) {
    var now = Date.now();
    var out = [];
    (Array.isArray(obj.cities) ? obj.cities : []).forEach(function (c, i) {
      if (!c || !c.city) return;
      var off = parseInt(c.offsetHours, 10);
      if (!isFinite(off)) off = 0;
      off = Math.max(-12, Math.min(14, off));
      out.push({
        id: 'city_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'city',
        city: String(c.city).trim(),
        tz: (c.tz != null) ? String(c.tz).trim() : '',
        offsetHours: off,
        cityNote: (c.cityNote != null) ? String(c.cityNote).trim() : ''
      });
    });
    (Array.isArray(obj.alarms) ? obj.alarms : []).forEach(function (a, i) {
      if (!a || !a.time) return;
      var t = String(a.time).trim();
      if (!/^\d{1,2}:\d{2}$/.test(t)) return;
      out.push({
        id: 'alarm_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'alarm',
        time: t,
        label: (a.label != null) ? String(a.label).trim() : '',
        reason: (a.reason != null) ? String(a.reason).trim() : '',
        enabled: !!a.enabled
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁（鬧鐘 / 城市）
  // ══════════════════════════════════════════════
  function _pclkDetailHTML(kind, item) {
    var h = '';
    if (kind === 'city') {
      var off = Number(item.offsetHours) || 0;
      h += PDetail.hero(item.id || item.city, item.tz || '');
      h += PDetail.meta([
        { label: 'City', value: item.city || '' },
        { label: 'Timezone', value: item.tz || '' },
        { label: 'Offset', value: (off > 0 ? '+' : '') + off + 'h' },
        { label: 'Local Time', value: _pclkCityTime(off) }
      ]);
      if (item.cityNote) h += PDetail.quote('\u5099\u8A3B', item.cityNote);
      else h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    } else {
      h += PDetail.hero(item.id || item.time, item.time);
      h += PDetail.meta([
        { label: 'Time', value: item.time || '' },
        { label: 'Label', value: item.label || '' },
        { label: 'Status', value: item.enabled ? 'On' : 'Off' }
      ]);
      if (item.reason) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u8A2D\u9019\u500B\u9B27\u9418', item.reason);
      else h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    }
    return h;
  }

  window.openClockDetail = function (kind, id) {
    var list = (kind === 'city') ? _pclkGetCities(PAU.ownerCharId()) : _pclkGetAlarms(PAU.ownerCharId());
    var item = PDetail.byId(list, id);
    if (!item) { showToast('Item not found'); return; }
    PDetail.open({
      appId: 'clock',
      title: (kind === 'city') ? item.city : item.time,
      bodyHTML: _pclkDetailHTML(kind, item)
    });
  };

  window.rollClockData = function () {
    return PAU.generate({
      appId: 'clock', stateKey: 'clockData',
      makePrompt: _pclkBuildPrompt, normalize: _pclkNormalize,
      loadingText: 'Setting clocks...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.clock = function () {
      PAU.injectDice('rollClockData');
      return _pclkBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pclkTest = { buildListHTML: _pclkBuildListHTML, buildPrompt: _pclkBuildPrompt, normalize: _pclkNormalize };
  console.log('[phone-clock.js] loaded');
})();
