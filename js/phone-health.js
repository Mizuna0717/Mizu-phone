// ==========================================================
//  PHONE HEALTH APP
//  真資料版：骰子 + AI 生成（健康摘要 / 生命徵象，貼合角色生活方式）
// ==========================================================

;(function () {
  'use strict';

  var _pheIcons = {
    heart: '<path d="M10 17S3 13 3 8a3.5 3.5 0 017 0 3.5 3.5 0 017 0c0 5-7 9-7 9z"/>',
    steps: '<path d="M6 15l2-3 2 2 3-4 2 2 2-3"/>',
    sleep: '<path d="M17 12A7 7 0 017.2 7a5.5 5.5 0 109.8 5z"/>',
    calories: '<path d="M10 18c-3 0-5-2.5-5-6 0-4 5-9 5-9s5 5 5 9c0 3.5-2 6-5 6z"/>',
    other: '<circle cx="10" cy="10" r="7"/>'
  };
  var _pheColors = {
    heart: 'rgba(255,69,58,.6)',
    steps: 'rgba(10,132,255,.6)',
    sleep: 'rgba(175,130,255,.6)',
    calories: 'rgba(255,159,10,.6)',
    other: 'rgba(255,255,255,.5)'
  };

  function _pheSummary(ownerCharId) {
    return PAU.list('healthData', ownerCharId).filter(function (x) { return x.type === 'summary'; });
  }
  function _pheVitals(ownerCharId) {
    return PAU.list('healthData', ownerCharId).filter(function (x) { return x.type === 'vital'; });
  }
  function _pheKey(x) {
    var k = String(x.key || '').toLowerCase();
    if (_pheIcons[k]) return k;
    var l = String(x.label || '').toLowerCase();
    if (l.indexOf('heart') >= 0) return 'heart';
    if (l.indexOf('step') >= 0) return 'steps';
    if (l.indexOf('sleep') >= 0) return 'sleep';
    if (l.indexOf('calor') >= 0) return 'calories';
    return 'other';
  }

  function _pheCards(summary) {
    var h = '<div class="papp-health-cards">';
    summary.forEach(function (c) {
      var k = _pheKey(c);
      var color = _pheColors[k];
      h += '<div class="papp-health-card" onclick="openHealthDetail(\'' + PAU.escAttr(c.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
        '<div class="papp-health-card-icon" style="color:' + color + '"><svg viewBox="0 0 20 20">' + _pheIcons[k] + '</svg></div>' +
        '<div class="papp-health-card-label">' + PAU.esc(c.label) + '</div>' +
        '<div class="papp-health-card-val" style="color:' + color + '">' + PAU.esc(c.value) + '</div>' +
        (c.unit ? '<div class="papp-health-card-unit">' + PAU.esc(c.unit) + '</div>' : '') +
      '</div>';
    });
    h += '</div>';
    return h;
  }

  function _pheRings() {
    return '<div class="papp-health-rings">' +
      '<svg viewBox="0 0 120 120" style="width:120px;height:120px">' +
        '<circle cx="60" cy="60" r="50" stroke="rgba(255,69,58,.15)" fill="none" stroke-width="8"/>' +
        '<circle cx="60" cy="60" r="50" stroke="rgba(255,69,58,.6)" fill="none" stroke-width="8" stroke-linecap="round" stroke-dasharray="314" stroke-dashoffset="80" transform="rotate(-90 60 60)"/>' +
        '<circle cx="60" cy="60" r="38" stroke="rgba(48,209,88,.15)" fill="none" stroke-width="8"/>' +
        '<circle cx="60" cy="60" r="38" stroke="rgba(48,209,88,.6)" fill="none" stroke-width="8" stroke-linecap="round" stroke-dasharray="239" stroke-dashoffset="50" transform="rotate(-90 60 60)"/>' +
        '<circle cx="60" cy="60" r="26" stroke="rgba(10,132,255,.15)" fill="none" stroke-width="8"/>' +
        '<circle cx="60" cy="60" r="26" stroke="rgba(10,132,255,.6)" fill="none" stroke-width="8" stroke-linecap="round" stroke-dasharray="163" stroke-dashoffset="25" transform="rotate(-90 60 60)"/>' +
      '</svg>' +
      '<div class="papp-health-rings-legend">' +
        '<div class="papp-health-ring-label"><span style="background:rgba(255,69,58,.6)"></span>Move</div>' +
        '<div class="papp-health-ring-label"><span style="background:rgba(48,209,88,.6)"></span>Exercise</div>' +
        '<div class="papp-health-ring-label"><span style="background:rgba(10,132,255,.6)"></span>Stand</div>' +
      '</div>' +
    '</div>';
  }

  function _pheBuildListHTML(ownerCharId) {
    var summary = _pheSummary(ownerCharId);
    var vitals = _pheVitals(ownerCharId);
    if (!summary.length && !vitals.length) {
      return PAU.emptyHTML(
        '<path d="M24 40C14 33 9 27 9 20a8 8 0 0115-4 8 8 0 0115 4c0 7-5 13-15 20z"/>',
        'No health data yet',
        'Tap the dice icon to generate'
      );
    }

    var h = '';
    if (summary.length) h += _pheCards(summary);
    h += _pheRings();

    h += '<div class="papp-section">Vitals</div>';
    if (!vitals.length) {
      h += '<div style="padding:12px 16px;color:rgba(255,255,255,.25);font-size:13px">No vitals yet</div>';
    } else {
      vitals.forEach(function (v) {
        h += '<div class="papp-item" onclick="openHealthDetail(\'' + PAU.escAttr(v.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent"><div class="papp-item-content">' +
          '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(v.label) + '</span>' +
          '<span class="papp-item-time">' + PAU.esc(v.timeLabel || '') + '</span></div>' +
          '<div class="papp-item-sub">' + PAU.esc(v.value) + (v.unit ? ' ' + PAU.esc(v.unit) : '') + '</div>' +
          '</div><span class="papp-item-chevron">&gt;</span></div>';
      });
    }
    return h;
  }

  function _pheBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the HEALTH app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 4 health summary cards and 4-6 vitals that fit the owner.\n\n' +
      'GROUNDING:\n' +
      '  - Values MUST fit the owner\'s age, occupation, lifestyle, and world.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions sleep problems, workouts, stress,\n' +
      '    reflect it naturally.\n' +
      '  - Keep vitals medically plausible.\n\n' +
      'SUMMARY CARDS (exactly 4):\n' +
      '  - "key"   : heart | steps | sleep | calories\n' +
      '  - "label" : Heart Rate / Steps / Sleep / Calories\n' +
      '  - "value" : display value, e.g. "72", "8,432", "7h 24m", "1,847"\n' +
      '  - "unit"  : e.g. "BPM", "steps", "", "kcal"\n' +
      '  - "trend" : "up" | "down" | "stable"\n' +
      '  - "note"  : 1-2 first-person sentences about the lifestyle behind this number\n\n' +
      'VITALS (each):\n' +
      '  - "label"     : Blood Pressure / Blood Oxygen / Body Temperature / Resting Heart Rate / Respiratory Rate\n' +
      '  - "value"     : e.g. "120/78"\n' +
      '  - "unit"      : e.g. "mmHg" / "%" / "C" / "BPM" / "/min"\n' +
      '  - "timeLabel" : e.g. "Today 08:15" / "Average"\n' +
      '  - "trend"     : "up" | "down" | "stable"\n' +
      '  - "note"      : 1-2 first-person sentences about this reading\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "summary": [ { "key": "heart", "label": "Heart Rate", "value": "72", "unit": "BPM", "trend": "stable", "note": "最近睡得還行。" } ],\n' +
      '  "vitals": [ { "label": "Blood Pressure", "value": "120/78", "unit": "mmHg", "timeLabel": "Today 08:15", "trend": "stable", "note": "…" } ]\n' +
      '}\n';
  }

  function _pheNormalize(obj, ownerCharId) {
    var now = Date.now();
    var out = [];
    (Array.isArray(obj.summary) ? obj.summary : []).forEach(function (c, i) {
      if (!c || !c.label) return;
      out.push({
        id: 'health_s_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'summary',
        key: (c.key != null) ? String(c.key).trim().toLowerCase() : '',
        label: String(c.label).trim(),
        value: (c.value != null) ? String(c.value).trim() : '0',
        unit: (c.unit != null) ? String(c.unit).trim() : '',
        trend: (c.trend != null) ? String(c.trend).trim().toLowerCase() : '',
        note: (c.note != null) ? String(c.note).trim() : ''
      });
    });
    (Array.isArray(obj.vitals) ? obj.vitals : []).forEach(function (v, i) {
      if (!v || !v.label) return;
      out.push({
        id: 'health_v_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'vital',
        label: String(v.label).trim(),
        value: (v.value != null) ? String(v.value).trim() : '',
        unit: (v.unit != null) ? String(v.unit).trim() : '',
        timeLabel: (v.timeLabel != null) ? String(v.timeLabel).trim() : '',
        trend: (v.trend != null) ? String(v.trend).trim().toLowerCase() : '',
        note: (v.note != null) ? String(v.note).trim() : ''
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pheDetailHTML(x) {
    var val = String(x.value || '') + (x.unit ? ' ' + x.unit : '');
    var h = '';
    h += PDetail.hero(x.id || x.label, val);
    h += PDetail.meta([
      { label: x.type === 'summary' ? 'Metric' : 'Vital', value: x.label || '' },
      { label: 'Value', value: val },
      { label: 'Measured', value: x.timeLabel || '' },
      { label: 'Trend', value: x.trend || '' }
    ]);
    if (x.note) h += PDetail.quote('\u751F\u6D3B\u7D30\u7BC0', x.note);
    if (!x.note) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u8AAA\u660E');
    return h;
  }

  window.openHealthDetail = function (id) {
    var list = PAU.list('healthData', PAU.ownerCharId());
    var x = PDetail.byId(list, id);
    if (!x) { showToast('Record not found'); return; }
    PDetail.open({ appId: 'health', title: x.label, bodyHTML: _pheDetailHTML(x) });
  };

  window.rollHealthData = function () {
    return PAU.generate({
      appId: 'health', stateKey: 'healthData',
      makePrompt: _pheBuildPrompt, normalize: _pheNormalize,
      loadingText: 'Reading vitals...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.health = function () {
      PAU.injectDice('rollHealthData');
      return _pheBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pheTest = { buildListHTML: _pheBuildListHTML, buildPrompt: _pheBuildPrompt, normalize: _pheNormalize };
  console.log('[phone-health.js] loaded');
})();
