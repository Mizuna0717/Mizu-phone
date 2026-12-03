// ==========================================================
//  PHONE FITNESS APP
//  真資料版：骰子 + AI 生成（本週活動 / 近期訓練，貼合角色生活）
// ==========================================================

;(function () {
  'use strict';

  var _pfitDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  var _pfitIcons = {
    running: '<path d="M5 18l3-3 2 1 3-3 2 1 3-3"/>',
    weights: '<path d="M4 10h12M6 7v6M14 7v6M3 9v2M17 9v2"/>',
    cycling: '<circle cx="6" cy="12" r="3.5"/><circle cx="14" cy="12" r="3.5"/><path d="M6 12l4-5h3l1 5"/>',
    hiit: '<path d="M2 12h3l2-5 2 10 2-5h3l2-3 2 6 2-3h2"/>',
    yoga: '<circle cx="10" cy="4" r="2"/><path d="M10 6v5M7 8h6M10 11l-3 5M10 11l3 5"/>',
    other: '<path d="M4 16l3-4 3 2 4-5 3 3"/>'
  };

  function _pfitWeek(ownerCharId) {
    return PAU.list('fitnessData', ownerCharId).filter(function (x) { return x.type === 'weekday'; });
  }
  function _pfitWorkouts(ownerCharId) {
    return PAU.list('fitnessData', ownerCharId).filter(function (x) { return x.type === 'workout'; })
      .sort(function (a, b) { return (b.timestamp || 0) - (a.timestamp || 0); });
  }
  function _pfitIcon(name) {
    var n = String(name || '').toLowerCase();
    if (n.indexOf('run') >= 0) return _pfitIcons.running;
    if (n.indexOf('weight') >= 0 || n.indexOf('strength') >= 0 || n.indexOf('lift') >= 0) return _pfitIcons.weights;
    if (n.indexOf('cycl') >= 0 || n.indexOf('bike') >= 0) return _pfitIcons.cycling;
    if (n.indexOf('hiit') >= 0 || n.indexOf('interval') >= 0) return _pfitIcons.hiit;
    if (n.indexOf('yoga') >= 0 || n.indexOf('stretch') >= 0) return _pfitIcons.yoga;
    return _pfitIcons.other;
  }

  function _pfitBuildListHTML(ownerCharId) {
    var week = _pfitWeek(ownerCharId);
    var workouts = _pfitWorkouts(ownerCharId);
    if (!week.length && !workouts.length) {
      return PAU.emptyHTML(
        '<rect x="6" y="18" width="6" height="16" rx="2"/><rect x="16" y="12" width="6" height="22" rx="2"/><rect x="26" y="22" width="6" height="12" rx="2"/>',
        'No activity yet',
        'Tap the dice icon to generate'
      );
    }

    var todayStart = new Date(); todayStart.setHours(0, 0, 0, 0);
    var todayMin = 0, todayCal = 0, todayCount = 0;
    workouts.forEach(function (w) {
      if ((w.timestamp || 0) >= todayStart.getTime()) {
        todayMin += Number(w.durationMin) || 0;
        todayCal += Number(w.calories) || 0;
        todayCount++;
      }
    });

    var h = '<div class="papp-fit-today">' +
      '<div class="papp-fit-today-header">Today\'s Activity</div>' +
      '<div class="papp-fit-stats">' +
        '<div class="papp-fit-stat"><div class="papp-fit-stat-val">' + todayMin + '</div><div class="papp-fit-stat-label">Minutes</div></div>' +
        '<div class="papp-fit-stat-divider"></div>' +
        '<div class="papp-fit-stat"><div class="papp-fit-stat-val">' + todayCal + '</div><div class="papp-fit-stat-label">Calories</div></div>' +
        '<div class="papp-fit-stat-divider"></div>' +
        '<div class="papp-fit-stat"><div class="papp-fit-stat-val">' + todayCount + '</div><div class="papp-fit-stat-label">Workouts</div></div>' +
      '</div></div>';

    // 週長條圖
    var byDay = {};
    week.forEach(function (d) { byDay[d.day] = Number(d.minutes) || 0; });
    var maxVal = 90;
    h += '<div class="papp-fit-chart"><div class="papp-fit-chart-title">This Week</div><div class="papp-fit-bars">';
    _pfitDays.forEach(function (day) {
      var val = byDay[day] || 0;
      var pct = Math.min(100, (val / maxVal) * 100);
      h += '<div class="papp-fit-bar-col">' +
        '<div class="papp-fit-bar-track"><div class="papp-fit-bar-fill" style="height:' + pct + '%"></div></div>' +
        '<div class="papp-fit-bar-day">' + day + '</div>' +
        '</div>';
    });
    h += '</div></div>';

    h += '<div class="papp-section" style="padding-top:8px">Recent Workouts</div>';
    if (!workouts.length) {
      h += '<div style="padding:12px 16px;color:rgba(255,255,255,.25);font-size:13px">No workouts yet</div>';
    } else {
      workouts.slice(0, 10).forEach(function (w) {
        h += '<div class="papp-item" data-workout-id="' + PAU.escAttr(w.id) + '" onclick="openFitnessDetail(\'' + PAU.escAttr(w.id) + '\')" style="cursor:pointer;-webkit-tap-highlight-color:transparent"><div class="papp-fit-icon"><svg viewBox="0 0 20 20">' + _pfitIcon(w.name) + '</svg></div>' +
          '<div class="papp-item-content">' +
            '<div class="papp-item-top"><span class="papp-item-name">' + PAU.esc(w.name) + '</span>' +
            '<span class="papp-item-time">' + PAU.esc(PAU.shortDate(w.timestamp)) + '</span></div>' +
            '<div class="papp-item-sub">' + (Number(w.durationMin) || 0) + ' min' +
              (w.distanceKm ? ' \u00B7 ' + w.distanceKm + ' km' : '') +
              ' \u00B7 ' + (Number(w.calories) || 0) + ' kcal</div>' +
          '</div><span class="papp-item-chevron">&gt;</span></div>';
      });
    }
    return h;
  }

  function _pfitBuildPrompt(ctx) {
    return PAU.ctxPrompt('You are generating the FITNESS app of a fictional phone owner.', ctx) +
      '=== TASK ===\n' +
      'Generate 7 weekday activity entries (Mon-Sun) and 5-8 recent workouts.\n\n' +
      'GROUNDING:\n' +
      '  - Activity level MUST fit the owner\'s age, occupation, and personality.\n' +
      '  - If MEMORY or RECENT iMESSAGE mentions exercise, sports, or a goal,\n' +
      '    reflect it.\n\n' +
      'WEEK (exactly 7, one per day):\n' +
      '  - "day"     : Mon | Tue | Wed | Thu | Fri | Sat | Sun\n' +
      '  - "minutes" : integer (0 ~ 120), 0 for rest days\n\n' +
      'WORKOUTS (each):\n' +
      '  - "name"        : e.g. Running / Weight Training / Cycling / HIIT / Yoga\n' +
      '  - "durationMin" : integer\n' +
      '  - "distanceKm"  : number or 0\n' +
      '  - "calories"    : integer\n' +
      '  - "intensity"   : easy | moderate | hard\n' +
      '  - "exercises"   : array of 3-6 objects: { "name", "sets", "reps", "weight", "note" }\n' +
      '                    (for running/cycling: sets 1, reps "5.2 km", weight "")\n' +
      '  - "thoughts"    : first-person inner OS during the workout (why they pushed through)\n' +
      '  - "daysAgo"     : 0 ~ 30\n\n' +
      PAU.langRule() + '\n' +
      'OUTPUT — return ONLY valid JSON:\n' +
      '{\n' +
      '  "week": [ { "day": "Mon", "minutes": 45 } ],\n' +
      '  "workouts": [ { "name": "Weight Training", "durationMin": 45, "distanceKm": 0, "calories": 280, "intensity": "hard", "exercises": [ { "name": "深蹲", "sets": 4, "reps": "8", "weight": "60kg", "note": "" } ], "thoughts": "很累，但想到他會擔心我，就再撐一組。", "daysAgo": 1 } ]\n' +
      '}\n';
  }

  function _pfitNormalize(obj, ownerCharId) {
    var now = Date.now();
    var DAY = 86400000;
    var out = [];
    (Array.isArray(obj.week) ? obj.week : []).forEach(function (d, i) {
      if (!d || _pfitDays.indexOf(d.day) < 0) return;
      out.push({
        id: 'fit_w_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'weekday',
        day: d.day,
        minutes: Math.max(0, Math.min(600, parseInt(d.minutes, 10) || 0))
      });
    });
    (Array.isArray(obj.workouts) ? obj.workouts : []).forEach(function (w, i) {
      if (!w || !w.name) return;
      var daysAgo = parseFloat(w.daysAgo);
      if (!isFinite(daysAgo) || daysAgo < 0) daysAgo = Math.random() * 14;
      var exercises = Array.isArray(w.exercises) ? w.exercises.map(function (e) {
        if (!e) return null;
        return {
          name: (e.name != null) ? String(e.name).trim() : '',
          sets: parseInt(e.sets, 10) || 0,
          reps: (e.reps != null) ? String(e.reps).trim() : '',
          weight: (e.weight != null) ? String(e.weight).trim() : '',
          note: (e.note != null) ? String(e.note).trim() : ''
        };
      }).filter(function (e) { return e && e.name; }) : [];
      out.push({
        id: 'fit_x_' + ownerCharId + '_' + now + '_' + i,
        ownerCharId: ownerCharId,
        type: 'workout',
        name: String(w.name).trim(),
        durationMin: Math.max(0, parseInt(w.durationMin, 10) || 0),
        distanceKm: Math.max(0, parseFloat(w.distanceKm) || 0),
        calories: Math.max(0, parseInt(w.calories, 10) || 0),
        intensity: (w.intensity != null) ? String(w.intensity).trim().toLowerCase() : '',
        exercises: exercises,
        thoughts: (w.thoughts != null) ? String(w.thoughts).trim() : '',
        timestamp: now - daysAgo * DAY
      });
    });
    return out;
  }

  // ══════════════════════════════════════════════
  //  詳情頁
  // ══════════════════════════════════════════════
  function _pfitDetailHTML(w) {
    var h = '';
    h += PDetail.hero(w.id || w.name, w.name);
    h += PDetail.meta([
      { label: 'Date', value: PDetail.fmtDate(w.timestamp, true) },
      { label: 'Duration', value: (w.durationMin || 0) + ' min' },
      { label: 'Distance', value: w.distanceKm ? (w.distanceKm + ' km') : '' },
      { label: 'Calories', value: (w.calories || 0) + ' kcal' },
      { label: 'Intensity', value: w.intensity || '' }
    ]);
    if (w.intensity) h += PDetail.chips([w.intensity]);

    h += PDetail.section('Exercises');
    var ex = (w.exercises || []).map(function (e) {
      var sub = [];
      if (e.sets) sub.push(e.sets + (e.reps ? ' \u00D7 ' + e.reps : ' \u7D44'));
      if (e.weight) sub.push(e.weight);
      if (e.note) sub.push(e.note);
      return { title: e.name || 'Exercise', sub: sub.join(' \u00B7 ') };
    });
    h += ex.length ? PDetail.list(ex) : PDetail.hint('\u91CD\u65B0\u751F\u6210\u53EF\u7372\u5F97\u52D5\u4F5C\u6E05\u55AE');

    if (w.thoughts) h += PDetail.quote('\u7576\u4E0B\u5167\u5FC3 OS', w.thoughts);
    return h;
  }

  window.openFitnessDetail = function (id) {
    var w = PDetail.byId(_pfitWorkouts(PAU.ownerCharId()), id);
    if (!w) { showToast('Workout not found'); return; }
    PDetail.open({ appId: 'fitness', title: w.name, bodyHTML: _pfitDetailHTML(w) });
  };

  window.rollFitnessData = function () {
    return PAU.generate({
      appId: 'fitness', stateKey: 'fitnessData',
      makePrompt: _pfitBuildPrompt, normalize: _pfitNormalize,
      loadingText: 'Counting steps...', chatLimit: 30
    });
  };

  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.fitness = function () {
      PAU.injectDice('rollFitnessData');
      return _pfitBuildListHTML(PAU.ownerCharId());
    };
  }

  window.__pfitTest = { buildListHTML: _pfitBuildListHTML, buildPrompt: _pfitBuildPrompt, normalize: _pfitNormalize };
  console.log('[phone-fitness.js] loaded');
})();
