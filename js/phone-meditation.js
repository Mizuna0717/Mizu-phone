// ==========================================================
//  PHONE MEDITATION APP
//  真資料版：骰子 + AI 生成（連續天數 / 練習清單，貼合角色狀態）
// ==========================================================

;(function () {
  'use strict';

  function _pmedMeta(ownerCharId) {
    return PAU.list('meditationData', ownerCharId).filter(function (x) { return x.type === 'meta'; })[0] || null;
  }
  function _pmedSessions(ownerCharId) {
    return PAU.list('meditationData', ownerCharId).filter(function (x) { return x.type === 'session'; });
  }

  function _pmedBuildListHTML(ownerCharId) {
    var meta = _pmedMeta(ownerCharId);
    var sessions = _pmedSessions(ownerCharId);
    if (!meta && !sessions.length) {
      return PAU.emptyHTML(
        '<circle cx="24" cy="24" r="16"/><circle cx="24" cy="24" r="9"/><circle cx="24" cy="24" r="3"/>',
        'No meditation yet',
        'Tap the dice icon to generate'
      );
    }

    var streak = (meta && meta.streakDays) ? meta.streakDays : 0;

    var h = '<div class="papp-med-hero">' +
      '<div class="papp-med-circle">' +
        '<svg viewBox="0 0 200 200" style="width:180px;height:180px">' +
          '<circle cx="100" cy="100" r="88" stroke="rgba(255,255,255,.04)" fill="none" stroke-width="1"/>' +
          '<circle cx="100" cy="100" r="78" stroke="rgba(255,255,255,.06)" fill="none" stroke-width="2" stroke-dasharray="4 8" stroke-linecap="round"/>' +
          '<circle cx="100" cy="100" r="65" stroke="rgba(175,130,255,.2)" fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray="408" stroke-dashoffset="102" transform="rotate(-90 100 100)"/>' +
        '</svg>' +
        '<div class="papp-med-timer"><div class="papp-med-time">10:00</div><div class="papp-med-label">Minutes</div></div>' +
      '</div>' +
      '<div class="papp-med-start">Begin Session</div>' +
      '</div>';

    h += '<div class="papp-med-streak">' +
      '<div class="papp-med-streak-info"><div class="papp-med-streak-val">' + streak + '</div>' +
      '<div class="papp-med-streak-label">Day Streak</div></div>' +
      '<div class="papp-med-streak-dots">';
    var filledCount = Math.min(7, streak);
    for (var i = 0; i < 7; i++) {
      h += '<div class="papp-med-streak-dot' + (i < filledCount ? ' papp-med-dot-filled' : '') + '"></div>';
    }
    h += '</div></div>';

    h += '<div class="papp-section">Sessions</div>';
    if (!sessions.length) {
      h += '<div style="padding:12px 16px;color:rgba(255,255,255,.25);font-size:13px">No sessions yet</div>';
    } else {
      sessions.forEach(function (s) {
        h += '<div class="papp-item" onclick="openMeditationDetail(\'' + PAU.escAttr(s.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent">' +
          '<div class="papp-med-session-icon"><svg viewBox="0 0 20 20"><circle cx="10" cy="10" r="7"/><circle cx="10" cy="10" r="3"/></svg></div>' +
          '<div class="papp-item-content">' +
            '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(s.name) + '</span>' +
            '<span class="papp-item-time">' + s.durationMin + ' min</span></div>' +
            '<div class="papp-item-sub">' + PAU.esc(s.category || '') +
              (s.plays ? ' \u00B7 ' + s.plays + ' plays' : '') + '</div>' +
          '</div><span class="papp-item-chevron">&gt;</span></div>';
      });
    }

    if (meta) {
      h += '<div class="papp-section">This Month</div>';
      h += '<div class="papp-med-month-stats">' +
        '<div class="papp-med-month-stat"><div class="papp-med-month-stat-val">' + (meta.monthSessions || 0) + '</div><div class="papp-med-month-stat-label">Sessions</div></div>' +
        '<div class="papp-med-month-stat"><div class="papp-med-month-stat-val">' + (meta.monthMinutes || 0) + 'm</div><div class="papp-med-month-stat-label">Total Time</div></div>' +
        '<div class="papp-med-month-stat"><div class="papp-med-month-stat-val">' + (meta.avgMinutes || 0) + '</div><div class="papp-med-month-stat-label">Avg Min</div></div>' +
        '</div>';
    }
    return h;
  }

  function _pmedBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the MEDITATION app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate streak/month stats and 5-8 meditation sessions.\n\n' +
      'GROUNDING:\n' +
      '  - Practice level MUST fit the owner\'s personality and current life.\n' +
      '  - If MEMORY or RECENT iMESSAGE shows stress, insomnia, or calm periods,\n' +
      '    reflect it (more or fewer sessions).\n\n' +
      'META (one object):\n' +
      '  - "streakDays"    : 0-60\n' +
      '  - "monthSessions" : integer\n' +
      '  - "monthMinutes"  : integer\n' +
      '  - "avgMinutes"    : integer\n\n' +
      'SESSIONS (each):\n' +
      '  - "name"        : session name (owner\'s native language)\n' +
      '  - "durationMin" : integer (3-30)\n' +
      '  - "category"    : Focus | Breathwork | Relaxation | Sleep | Anxiety | Mindfulness | Movement\n' +
      '  - "plays"       : integer\n' +
      '  - "description" : 1-2 sentences about what this practice does\n' +
      '  - "whyNow"      : 1 private sentence — why they need it right now\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "meta": { "streakDays": 14, "monthSessions": 22, "monthMinutes": 210, "avgMinutes": 9 },\n' +
      '  "sessions": [ { "name": "Morning Calm", "durationMin": 10, "category": "Focus", "plays": 142, "description": "...", "whyNow": "..." } ]\n' +
      '}\n';
  }

  function _pmedNormalize(obj, ownerCharId) {
    var now = Date.now();
    var out = [];
    if (obj.meta && typeof obj.meta === 'object') {
      out.push({
        id: 'med_meta_' + ownerCharId + '_' + now,
        ownerCharId: ownerCharId,
        type: 'meta',
        streakDays: Math.max(0, parseInt(obj.meta.streakDays, 10) || 0),
        monthSessions: Math.max(0, parseInt(obj.meta.monthSessions, 10) || 0),
        monthMinutes: Math.max(0, parseInt(obj.meta.monthMinutes, 10) || 0),
        avgMinutes: Math.max(0, parseInt(obj.meta.avgMinutes, 10) || 0)
      });
    }
    (Array.isArray(obj.sessions) ? obj.sessions : []).forEach(function (s, i) {
      if (!s || !s.name) return;
      out.push({
        id: 'med_s_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'session',
        name: String(s.name).trim(),
        durationMin: Math.max(1, parseInt(s.durationMin, 10) || 10),
        category: (s.category != null) ? String(s.category).trim() : '',
        plays: Math.max(0, parseInt(s.plays, 10) || 0),
        description: (s.description != null) ? String(s.description).trim() : '',
        whyNow: (s.whyNow != null) ? String(s.whyNow).trim() : ''
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pmedDetailHTML(s) {
    var h = '';
    h += PDetail.hero(s.id || s.name, s.durationMin + ' min');
    h += PDetail.meta([
      { label: 'Duration', value: s.durationMin + ' min' },
      { label: 'Category', value: s.category || '' },
      { label: 'Plays', value: s.plays ? s.plays + '' : '' }
    ]);
    if (s.description) h += PDetail.text('\u9019\u500B\u7DF4\u7FD2', s.description);
    if (s.whyNow) h += PDetail.quote('\u70BA\u4EC0\u9EBC\u73FE\u5728\u9700\u8981', s.whyNow);
    if (!s.description && !s.whyNow) h += PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u66F4\u591A\u7D30\u7BC0');
    return h;
  }

  window.openMeditationDetail = function (id) {
    var s = PDetail.byId(_pmedSessions(PAU.ownerCharId()), id);
    if (!s) { showToast('Session not found'); return; }
    PDetail.open({ appId: 'meditation', title: s.name, bodyHTML: _pmedDetailHTML(s) });
  };

  window.rollMeditationData = function () {
    return PAU.generate({
      appId: 'meditation', stateKey: 'meditationData',
      makePrompt: _pmedBuildPrompt, normalize: _pmedNormalize,
      loadingText: 'Breathing...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.meditation = function () {
      PAU.injectDice('rollMeditationData');
      return _pmedBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pmedTest = { buildListHTML: _pmedBuildListHTML, buildPrompt: _pmedBuildPrompt, normalize: _pmedNormalize };
  console.log('[phone-meditation.js] loaded');
})();
