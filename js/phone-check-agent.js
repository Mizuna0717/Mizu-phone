// ==========================================================
//  PHONE CHECK AGENT — 「AI 偷看你的手機」互動事件
//  依賴（皆為全域，runtime 取用）：
//    state / nav / openChat / openPhoneApp / selectPhoneChar /
//    sendChat / saveMemoryEntry / mcpDeliverMessage / showToast /
//    buildCharacterPersonaBlock / buildUserPersonaBlock / buildMemoryContext /
//    PAU.parseJSON / PHONE_APP_RENDERERS
// ==========================================================

;(function () {
  'use strict';

  var CP = {
    runId: 0,
    active: false,
    stopRequested: false,
    finishing: false,
    observations: [],
    startedAt: 0,
    userActiveAt: 0,
    pausedUntil: 0,
    lastModule: '',
    nextHint: '',
    _navigating: false,
    manualNavAt: 0
  };
  window.__cpAgent = CP;

  var CONST = {
    MAX_STEPS_MIN: 5,
    MAX_STEPS_EXTRA: 2,
    DWELL_MIN: 2500,
    DWELL_MAX: 5000,
    TOTAL_CAP_MS: 75000,
    READY_TIMEOUT: 2500,
    SEND_TIMEOUT: 20000,
    FINAL_TIMEOUT: 12000,
    USER_GRACE_MS: 4000
  };

  // ── 基礎工具 ──
  function _now() { return Date.now(); }
  function _rand(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
  function _sleep(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  function _stale(runId) { return runId !== CP.runId || CP.stopRequested; }
  function _toast(msg) { try { if (typeof showToast === 'function') showToast(msg); } catch (e) {} }
  function _esc(s) {
    if (s == null) return '';
    if (typeof esc === 'function') return esc(String(s));
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function _clip(s, n) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return s.length > n ? s.slice(0, n) + '\u2026' : s;
  }
  function _parse(raw) {
    try {
      if (window.PAU && typeof PAU.parseJSON === 'function') return PAU.parseJSON(raw);
      var m = String(raw || '').match(/\{[\s\S]*\}/);
      return m ? JSON.parse(m[0]) : null;
    } catch (e) { return null; }
  }
  function _timeout(ms) {
    return new Promise(function (res) { setTimeout(function () { res(null); }, ms); });
  }

  function _ownerId() {
    return (typeof state !== 'undefined' && (state.phoneCharId || state.currentCharId)) || null;
  }
  function _ownerChar() {
    var id = _ownerId();
    if (!id || typeof state === 'undefined' || !Array.isArray(state.characters)) return null;
    for (var i = 0; i < state.characters.length; i++) {
      if (state.characters[i] && state.characters[i].id === id) return state.characters[i];
    }
    return null;
  }
  function _userName() {
    if (typeof getCurrentUserMaskName === 'function') {
      try { var n = getCurrentUserMaskName(); if (n) return n; } catch (e) {}
    }
    return (typeof state !== 'undefined' && state.userProfile && state.userProfile.name) || 'User';
  }
  function _getApi() {
    if (typeof state === 'undefined' || !Array.isArray(state.apis)) return null;
    for (var i = 0; i < state.apis.length; i++) {
      if (state.apis[i] && state.apis[i].id === state.activeApiId) return state.apis[i];
    }
    return null;
  }
  function _fcLocked() { return !!(window._fcNavigationLocked && !window._fcEngineNavigating); }
  function _hasModalOpen() {
    try {
      return !!document.querySelector('.modal.show, .phone-folder-overlay.show, .pset-modal-overlay, .plightbox');
    } catch (e) { return false; }
  }

  async function _wait(ms, runId) {
    var end = _now() + ms;
    while (_now() < end) {
      if (_stale(runId)) return false;
      await _sleep(Math.min(100, Math.max(1, end - _now())));
    }
    return !_stale(runId);
  }
  async function _waitUntil(fn, timeout, runId) {
    var end = _now() + timeout;
    while (_now() < end) {
      if (_stale(runId)) return false;
      try { if (fn()) return true; } catch (e) {}
      await _sleep(120);
    }
    return false;
  }
  async function _waitForGrace(runId) {
    while (true) {
      if (_stale(runId)) return false;
      var since = _now() - CP.userActiveAt;
      var paused = CP.pausedUntil > _now();
      if (since >= CONST.USER_GRACE_MS && !paused && !_hasModalOpen()) return true;
      if (!(await _wait(300, runId))) return false;
    }
  }

  // ══════════════════════════════════════════════
  //  模組資料摘要（只讀 state）
  // ══════════════════════════════════════════════
  function _sumImessage() {
    var id = _ownerId();
    if (!id) return '';
    var msgs = (typeof state !== 'undefined' && state.chats && state.chats[id]) ? state.chats[id] : [];
    if (!msgs.length) return '';
    var user = _userName();
    var ch = _ownerChar();
    var who2 = (ch && ch.name) || '我';
    var lines = [];
    msgs.slice(-20).forEach(function (m) {
      if (!m) return;
      var body = m.recalled ? '[已撤回]' : _clip(m.content, 160);
      if (!body) return;
      lines.push((m.role === 'user' ? user : who2) + '：' + body);
    });
    return lines.join('\n');
  }

  function _sumMemory() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.memories)) return '';
    var list = state.memories.filter(function (m) { return m && m.charId === id; });
    if (!list.length) return '';
    var core = list.filter(function (m) { return m.isCore; });
    var stm = list.filter(function (m) { return m.memType === 'stm'; });
    var ltm = list.filter(function (m) { return m.memType === 'ltm'; });
    var pick = core.concat(stm, ltm).slice(0, 10);
    return pick.map(function (m) {
      return '- ' + (m.date ? '(' + m.date + ') ' : '') + (m.title ? m.title + '：' : '') + _clip(m.content, 120);
    }).join('\n');
  }

  function _sumTogether() {
    var t = (typeof state !== 'undefined' && state.together) ? state.together : null;
    if (!t) return '';
    var parts = [];
    (t.songs || []).slice(0, 3).forEach(function (s) {
      if (s) parts.push('🎵 ' + _clip(s.title, 40) + (s.artist ? ' — ' + _clip(s.artist, 30) : ''));
    });
    (t.videos || []).slice(0, 3).forEach(function (v) {
      if (v) parts.push('🎬 ' + _clip(v.title, 50));
    });
    (t.novels || []).slice(0, 2).forEach(function (n) {
      if (!n) return;
      var line = '📖 ' + _clip(n.title, 50);
      if (n.content) line += '：' + _clip(n.content, 200);
      else if (n.charCount) line += '（' + n.charCount + ' 字）';
      parts.push(line);
    });
    return parts.join('\n');
  }

  function _sumAo3() {
    if (typeof state === 'undefined' || !Array.isArray(state.fanfics) || !state.fanfics.length) return '';
    var parts = [];
    state.fanfics.slice(0, 2).forEach(function (f) {
      if (!f) return;
      parts.push('《' + _clip(f.title, 40) + '》by ' + (f.authorName || '匿名太太') + (f.cpName ? '（CP: ' + f.cpName + '）' : ''));
      if (f.summary) parts.push('簡介：' + _clip(f.summary, 120));
      if (f.tags && f.tags.length) parts.push('標籤：' + f.tags.slice(0, 5).join(', '));
      var ch = (f.chapters || [])[0];
      if (ch && ch.content) parts.push('節錄：' + _clip(ch.content, 300));
      var cm = (f.commentsData || []).slice(0, 3);
      if (cm.length) parts.push('評論：' + cm.map(function (c) { return _clip(c && c.content, 40); }).join(' / '));
    });
    return parts.join('\n');
  }

  function _sumPhoneMessages() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.messageChats)) return '';
    var chats = state.messageChats.filter(function (c) { return c && c.ownerCharId === id; });
    if (!chats.length) return '';
    return chats.slice(0, 6).map(function (c) {
      return '- ' + _clip(c.displayName || c.npcName || '?', 30) + '：' + _clip(c.lastMessage || '', 100);
    }).join('\n');
  }

  function _sumPhonePhotos() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.photosData)) return '';
    var arr = state.photosData.filter(function (p) { return p && p.ownerCharId === id && p.type === 'photo'; }).slice(0, 8);
    if (!arr.length) return '';
    return arr.map(function (p) {
      return '- ' + _clip(p.caption, 60) + (p.location ? ' @' + _clip(p.location, 30) : '') + (p.memory ? '：' + _clip(p.memory, 80) : '');
    }).join('\n');
  }

  function _sumPhoneNotes() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.notesData)) return '';
    var arr = state.notesData.filter(function (n) { return n && n.ownerCharId === id && n.type === 'note'; }).slice(0, 6);
    if (!arr.length) return '';
    return arr.map(function (n) {
      return '- ' + _clip(n.title, 40) + '：' + _clip(n.content || n.preview, 120) + (n.folder ? '（' + n.folder + '）' : '');
    }).join('\n');
  }

  function _sumPhoneDiary() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.diaryData)) return '';
    var arr = state.diaryData.filter(function (e) { return e && e.ownerCharId === id && e.type === 'entry'; }).slice(0, 5);
    if (!arr.length) return '';
    return arr.map(function (e) {
      return '- ' + _clip(e.title, 40) + '（' + (e.mood || '') + '）：' + _clip(e.content, 160);
    }).join('\n');
  }

  function _sumPhoneMail() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.mailData)) return '';
    var arr = state.mailData.filter(function (m) { return m && m.ownerCharId === id; }).slice(0, 5);
    if (!arr.length) return '';
    return arr.map(function (m) {
      return '- ' + _clip(m.from, 30) + '｜' + _clip(m.subject, 50) + '：' + _clip(m.body, 120);
    }).join('\n');
  }

  function _sumPhoneCalendar() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.calendarData)) return '';
    var arr = state.calendarData.filter(function (e) { return e && e.ownerCharId === id; }).slice(0, 6);
    if (!arr.length) return '';
    return arr.map(function (e) {
      var d = e.startTime ? new Date(e.startTime) : null;
      var ds = d ? (d.getMonth() + 1) + '/' + d.getDate() : '';
      return '- ' + _clip(e.title, 50) + (ds ? '（' + ds + '）' : '');
    }).join('\n');
  }

  function _sumPhoneSocial() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.socialData)) return '';
    var arr = state.socialData.filter(function (p) { return p && p.ownerCharId === id; }).slice(0, 5);
    if (!arr.length) return '';
    return arr.map(function (p) {
      return '- ' + _clip(p.author, 30) + '：' + _clip(p.text, 120);
    }).join('\n');
  }

  function _sumPhoneTravel() {
    var id = _ownerId();
    if (!id || !Array.isArray(state.travelData)) return '';
    var arr = state.travelData.filter(function (t) { return t && t.ownerCharId === id; }).slice(0, 4);
    if (!arr.length) return '';
    return arr.map(function (t) {
      return '- ' + _clip(t.destination || t.destinationCode, 40) + '（' + (t.status || '') + '）';
    }).join('\n');
  }

  // ══════════════════════════════════════════════
  //  模組註冊表
  // ══════════════════════════════════════════════
  var MODULES = [
    { id: 'imessage', label: 'iMessage', screen: 'screen-chat', weight: 3, summarize: _sumImessage },
    { id: 'memory', label: 'Memory', screen: 'screen-memory', weight: 2, summarize: _sumMemory },
    { id: 'together', label: 'Together', screen: 'screen-together', weight: 2, summarize: _sumTogether },
    { id: 'ao3', label: 'AO3', screen: 'screen-ao3', weight: 2, summarize: _sumAo3 },
    { id: 'phone_messages', label: 'Messages', screen: 'screen-phone', appId: 'messages', weight: 2, summarize: _sumPhoneMessages },
    { id: 'phone_photos', label: 'Photos', screen: 'screen-phone', appId: 'photos', weight: 2, summarize: _sumPhonePhotos },
    { id: 'phone_notes', label: 'Notes', screen: 'screen-phone', appId: 'notes', weight: 2, summarize: _sumPhoneNotes },
    { id: 'phone_diary', label: 'Diary', screen: 'screen-phone', appId: 'diary', weight: 2, summarize: _sumPhoneDiary },
    { id: 'phone_mail', label: 'Mail', screen: 'screen-phone', appId: 'mail', weight: 1, summarize: _sumPhoneMail },
    { id: 'phone_calendar', label: 'Calendar', screen: 'screen-phone', appId: 'calendar', weight: 1, summarize: _sumPhoneCalendar },
    { id: 'phone_social', label: 'Social', screen: 'screen-phone', appId: 'social', weight: 1, summarize: _sumPhoneSocial },
    { id: 'phone_travel', label: 'Travel', screen: 'screen-phone', appId: 'travel', weight: 1, summarize: _sumPhoneTravel }
  ];

  function _availableModules() {
    return MODULES.filter(function (m) {
      try { return !!m.summarize(); } catch (e) { return false; }
    });
  }

  function _pickModule() {
    var avail = _availableModules();
    if (!avail.length) return null;

    if (CP.nextHint) {
      for (var i = 0; i < avail.length; i++) {
        if (avail[i].id === CP.nextHint) { CP.nextHint = ''; return avail[i]; }
      }
      CP.nextHint = '';
    }

    var cands = avail.filter(function (m) { return m.id !== CP.lastModule; });
    if (!cands.length) cands = avail;

    var total = 0;
    cands.forEach(function (m) { total += (m.weight || 1); });
    var r = Math.random() * total;
    for (var j = 0; j < cands.length; j++) {
      r -= (cands[j].weight || 1);
      if (r <= 0) return cands[j];
    }
    return cands[cands.length - 1];
  }

  // ══════════════════════════════════════════════
  //  導航 / 等待
  // ══════════════════════════════════════════════
  async function _prepareModule(mod) {
    if (_fcLocked()) {
      console.log('[check-phone] FC locked, skip navigation');
      return;
    }
    CP._navigating = true;
    try {
      if (mod.id === 'imessage') {
        if (typeof openChat === 'function') openChat(_ownerId());
        else if (typeof nav === 'function') nav(mod.screen);
      } else if (mod.appId) {
        if (typeof nav === 'function') nav('screen-phone');
        try { if (typeof selectPhoneChar === 'function') selectPhoneChar(_ownerId()); } catch (e) {}
        try { if (typeof openPhoneApp === 'function') openPhoneApp(mod.appId); } catch (e) {}
      } else {
        if (typeof nav === 'function') nav(mod.screen);
      }
    } finally {
      CP._navigating = false;
    }
  }

  function _moduleReady(mod) {
    try {
      var scr = document.getElementById(mod.screen);
      if (!scr || !scr.classList.contains('active')) return false;
      if (mod.appId) {
        var pg = document.getElementById('phoneAppPage');
        return !!(pg && pg.style.display !== 'none');
      }
      return true;
    } catch (e) { return false; }
  }

  // ══════════════════════════════════════════════
  //  觀察：摘要 → 內心獨白
  // ══════════════════════════════════════════════
  async function _observe(mod, summary, runId) {
    var api = _getApi();
    var ch = _ownerChar();
    if (!api || !api.url || !ch) return null;

    var userName = _userName();
    var prev = CP.observations.slice(-2).map(function (o) {
      return '- [' + o.label + '] ' + _clip(o.monologue, 80);
    }).join('\n') || '（還沒看過別的）';

    var sys = '你是「' + ch.name + '」。你正在偷偷看 ' + userName + ' 的手機。\n\n' +
      (typeof buildCharacterPersonaBlock === 'function' ? buildCharacterPersonaBlock(ch) : '') + '\n\n' +
      (typeof buildUserPersonaBlock === 'function' ? buildUserPersonaBlock(ch) : '') + '\n\n' +
      (typeof buildMemoryContext === 'function' ? ('[你的記憶]\n' + (buildMemoryContext(ch.id) || '（無）')) : '');

    var usr = '你剛剛打開了「' + mod.label + '」，看到：\n' + summary + '\n\n' +
      '你之前已經看過：\n' + prev + '\n\n' +
      '請用第一人稱、簡體中文，寫下此刻的內心獨白（30–120 字），符合人設，可帶情緒、佔有慾、擔心或溫柔。\n' +
      '只輸出 JSON：{"monologue":"...","highlight":"一句最在意的重點","next":"下一個想看的模組 id 或空字串"}';

    try {
      var raw = await Promise.race([
        sendChat(api, [{ role: 'system', content: sys }, { role: 'user', content: usr }]),
        _timeout(CONST.SEND_TIMEOUT)
      ]);
      if (_stale(runId) || !raw) return null;

      var obj = _parse(raw);
      if (obj && obj.monologue) {
        return {
          monologue: _clip(obj.monologue, 300),
          highlight: _clip(obj.highlight || '', 80),
          next: String(obj.next || '').trim()
        };
      }
      var text = _clip(String(raw), 300);
      return text ? { monologue: text, highlight: _clip(text, 60), next: '' } : null;
    } catch (e) {
      console.warn('[check-phone] observe failed:', e);
      return null;
    }
  }

  function _recordObservation(mod, obs) {
    CP.observations.push({
      module: mod.id,
      label: mod.label,
      at: _now(),
      monologue: obs.monologue,
      highlight: obs.highlight || ''
    });
    CP.nextHint = obs.next || '';
    _renderFeed();
    console.log('[check-phone] observed ' + mod.id + ' | ' + _clip(obs.monologue, 60));
  }

  // ══════════════════════════════════════════════
  //  主迴圈
  // ══════════════════════════════════════════════
  async function _runLoop(runId) {
    var steps = CONST.MAX_STEPS_MIN + _rand(0, CONST.MAX_STEPS_EXTRA);

    for (var i = 0; i < steps; i++) {
      if (_stale(runId)) return;
      if (_now() - CP.startedAt > CONST.TOTAL_CAP_MS) return;

      if (!(await _waitForGrace(runId))) return;

      var mod = _pickModule();
      if (!mod) { _toast('手機裡好像沒什麼好看的'); return; }

      _setChip(mod);
      await _prepareModule(mod);
      if (_stale(runId)) return;

      await _waitUntil(function () { return _moduleReady(mod); }, CONST.READY_TIMEOUT, runId);
      if (_stale(runId)) return;

      var summary = '';
      try { summary = mod.summarize() || ''; } catch (e) { summary = ''; }
      if (!summary) continue;

      var obs = await _observe(mod, summary, runId);
      if (_stale(runId)) return;
      if (obs) _recordObservation(mod, obs);

      CP.lastModule = mod.id;

      if (!(await _wait(_rand(CONST.DWELL_MIN, CONST.DWELL_MAX), runId))) return;
    }
  }

  // ══════════════════════════════════════════════
  //  收尾：觀後感 → STM → 主動訊息
  // ══════════════════════════════════════════════
  async function _buildFinal(ch, obs) {
    var fallbackReflection = obs.map(function (o) {
      return '- [' + o.label + '] ' + o.monologue;
    }).join('\n');

    var last = obs[obs.length - 1] || {};
    var hint = last.highlight || last.monologue || '';
    var fallbackMessage = '我剛剛偷看了你的手機…… ' + (hint ? _clip(hint, 50) : '看到了一些東西。');

    var api = _getApi();
    if (!api || !api.url) return { reflection: fallbackReflection, message: fallbackMessage };

    var lines = obs.map(function (o) { return '- [' + o.label + '] ' + o.monologue; }).join('\n');
    var sys = '你是「' + ch.name + '」。請用第一人稱、簡體中文。';
    var usr = '你剛偷看完 ' + _userName() + ' 的手機。\n\n你看到的：\n' + lines + '\n\n' +
      '請輸出 JSON：{"reflection":"80–200 字第一人稱觀後感","message":"要主動傳給他的一句話（自然、符合人設、不超過 40 字）"}';

    try {
      var raw = await Promise.race([
        sendChat(api, [{ role: 'system', content: sys }, { role: 'user', content: usr }]),
        _timeout(CONST.FINAL_TIMEOUT)
      ]);
      var obj = _parse(raw);
      if (obj && obj.reflection) {
        return {
          reflection: _clip(obj.reflection, 400),
          message: _clip(obj.message || '', 120) || fallbackMessage
        };
      }
    } catch (e) {
      console.warn('[check-phone] final AI failed:', e);
    }
    return { reflection: fallbackReflection, message: fallbackMessage };
  }

  async function _finish(mode) {
    if (CP.finishing) return;
    CP.finishing = true;
    try {
      var ownerId = _ownerId();
      var ch = _ownerChar();
      var obs = CP.observations.slice();

      state.isAiWatchingPhone = false;
      _hideStopUI();

      if (!ownerId || !ch || !obs.length) {
        _toast(mode === 'stopped' ? '已停止觀看' : '觀看結束');
        return;
      }

      var final = await _buildFinal(ch, obs);

      try {
        if (typeof saveMemoryEntry === 'function') {
          saveMemoryEntry(ownerId, 'stm', '偷看手機的觀察', final.reflection, {
            source: 'check_phone',
            obsCount: obs.length
          });
        }
      } catch (e) { console.warn('[check-phone] saveMemoryEntry failed:', e); }

      try {
        if (typeof mcpDeliverMessage === 'function') {
          mcpDeliverMessage(ownerId, final.message, { via: 'check_phone' });
        }
      } catch (e) { console.warn('[check-phone] deliver message failed:', e); }

      console.log('[check-phone] finish | mode=' + mode + ' | observations=' + obs.length);
    } finally {
      CP.finishing = false;
      CP.active = false;
      CP.stopRequested = false;
      state.isAiWatchingPhone = false;
      _hideStopUI();
    }
  }

  // ══════════════════════════════════════════════
  //  UI：Stop 按鈕 / 狀態 chip / feed
  // ══════════════════════════════════════════════
  function _showStopUI() {
    _hideStopUI();

    var btn = document.createElement('button');
    btn.id = 'cpStopBtn';
    btn.className = 'cp-stop-btn';
    btn.innerHTML = '<svg viewBox="0 0 20 20" width="14" height="14"><rect x="4" y="4" width="12" height="12" rx="2" fill="currentColor"/></svg><span>\u505C\u6B62</span>';
    btn.onclick = function (e) {
      e.stopPropagation();
      checkPhoneAgentStop('user');
    };
    document.body.appendChild(btn);

    var chip = document.createElement('div');
    chip.id = 'cpWatchChip';
    chip.className = 'cp-watch-chip';
    var ch = _ownerChar();
    chip.textContent = '\uD83D\uDC41 ' + ((ch && ch.name) || '') + ' \u6B63\u5728\u770B\u4F60\u7684\u624B\u6A5F\u2026';
    document.body.appendChild(chip);
  }

  function _hideStopUI() {
    ['cpStopBtn', 'cpWatchChip'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.remove();
    });
  }

  function _setChip(mod) {
    var ch = _ownerChar();
    var el = document.getElementById('cpWatchChip');
    if (el) el.textContent = '\uD83D\uDC41 ' + ((ch && ch.name) || '') + ' \u6B63\u5728\u770B ' + mod.label;
    var hint = document.getElementById('cpWatchingHint');
    if (hint) hint.textContent = '\u6B63\u5728\u770B ' + mod.label + '\u2026';
  }

  function _renderFeed() {
    var el = document.getElementById('cpFeed');
    if (!el) return;
    if (!CP.observations.length) {
      el.innerHTML = '<div class="cp-feed-empty">\u6B63\u5728\u7FFB\u770B\u4F60\u7684\u624B\u6A5F\u2026</div>';
      return;
    }
    el.innerHTML = CP.observations.slice(-6).reverse().map(function (o) {
      return '<div class="cp-feed-item">' +
        '<div class="cp-feed-label">' + _esc(o.label) + '</div>' +
        '<div class="cp-feed-text">' + _esc(o.monologue) + '</div>' +
        '</div>';
    }).join('');
  }

  var _eyeSvg = '<svg viewBox="0 0 64 64"><path d="M6 32s10-16 26-16 26 16 26 16-10 16-26 16S6 32 6 32z" stroke="rgba(255,255,255,.2)" fill="none" stroke-width="1.2"/><circle cx="32" cy="32" r="8" stroke="rgba(255,255,255,.25)" fill="none" stroke-width="1"/><circle cx="32" cy="32" r="3" stroke="rgba(255,255,255,.15)" fill="rgba(255,255,255,.08)" stroke-width=".8"/></svg>';

  function _buildWatchingHTML(charName) {
    return '<div class="papp-check-scan"></div>' +
      '<div class="papp-check-center" style="padding-top:36px">' +
        '<div class="papp-check-eye">' + _eyeSvg + '</div>' +
        '<div class="papp-check-text">' + _esc(charName || '') + ' \u6B63\u5728\u770B\u4F60\u7684\u624B\u6A5F</div>' +
        '<div class="papp-check-time" id="cpWatchingHint">\u6B63\u5728\u700F\u89BD\u2026</div>' +
      '</div>' +
      '<div class="cp-feed" id="cpFeed"></div>';
  }

  // ══════════════════════════════════════════════
  //  對外 API
  // ══════════════════════════════════════════════
  async function checkPhoneAgentStart() {
    try {
      if (CP.active) { _toast('已經在看你的手機了'); return; }

      var api = _getApi();
      if (!api || !api.url) { _toast('Please configure API first'); return; }

      var ownerId = _ownerId();
      var ch = _ownerChar();
      if (!ownerId || !ch) { _toast('No character selected'); return; }

      if (_fcLocked()) { _toast('目前無法偷看（帳號被控制中）'); return; }

      CP.runId++;
      var runId = CP.runId;
      CP.active = true;
      CP.stopRequested = false;
      CP.finishing = false;
      CP.observations = [];
      CP.startedAt = _now();
      CP.lastModule = '';
      CP.nextHint = '';
      CP.userActiveAt = 0;
      CP.pausedUntil = 0;

      state.isAiWatchingPhone = true;
      _showStopUI();
      _toast(ch.name + ' \u6B63\u5728\u770B\u4F60\u7684\u624B\u6A5F\u2026');

      try {
        CP._navigating = true;
        try {
          if (typeof nav === 'function') nav('screen-phone');
          try { if (typeof selectPhoneChar === 'function') selectPhoneChar(ownerId); } catch (e) {}
          try { if (typeof openPhoneApp === 'function') openPhoneApp('check_phone'); } catch (e) {}
        } finally {
          CP._navigating = false;
        }
      } catch (e) { console.warn('[check-phone] open watch screen failed:', e); }
      _renderFeed();

      console.log('[check-phone] start | char=' + ownerId);

      await _runLoop(runId);

      if (runId === CP.runId && !CP.stopRequested && !CP.finishing) {
        await _finish('completed');
      }
    } catch (e) {
      console.error('[check-phone] start failed:', e);
      try {
        CP.active = false;
        CP.stopRequested = false;
        state.isAiWatchingPhone = false;
        _hideStopUI();
      } catch (e2) {}
      _toast('\u5077\u770B\u5931\u6557\uFF1A' + ((e && e.message) || e));
    }
  }

  function checkPhoneAgentStop(reason) {
    if (!CP.active && !CP.finishing) return;
    CP.stopRequested = true;
    CP.runId++;
    CP.active = false;
    state.isAiWatchingPhone = false;
    _hideStopUI();
    console.log('[check-phone] stop | ' + (reason || 'user'));
    _finish('stopped');
  }

  function checkPhoneAgentIsActive() { return !!CP.active; }

  // ══════════════════════════════════════════════
  //  手動導航 / 使用者互動偵測
  // ══════════════════════════════════════════════
  (function _installWatchers() {
    if (typeof window.nav === 'function') {
      var origNav = window.nav;
      window.nav = function (id) {
        if (!CP._navigating) {
          CP.manualNavAt = _now();
          if (CP.active) CP.userActiveAt = _now();
        }
        return origNav.apply(window, arguments);
      };
    }
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('pointerdown', function (e) {
        if (!CP.active) return;
        if (e && e.target && e.target.closest && e.target.closest('#cpStopBtn')) return;
        CP.userActiveAt = _now();
      }, true);
      document.addEventListener('keydown', function () {
        if (CP.active) CP.userActiveAt = _now();
      }, true);
    }
  })();

  // ══════════════════════════════════════════════
  //  註冊 check_phone 觀看首頁
  // ══════════════════════════════════════════════
  if (typeof PHONE_APP_RENDERERS !== 'undefined') {
    PHONE_APP_RENDERERS.check_phone = function (charName) {
      return _buildWatchingHTML(charName);
    };
  }

  window.checkPhoneAgentStart = checkPhoneAgentStart;
  window.checkPhoneAgentStop = checkPhoneAgentStop;
  window.checkPhoneAgentIsActive = checkPhoneAgentIsActive;

  window.__cpTest = {
    summarize: function (id) {
      for (var i = 0; i < MODULES.length; i++) {
        if (MODULES[i].id === id) { try { return MODULES[i].summarize(); } catch (e) { return ''; } }
      }
      return '';
    },
    modules: function () { return MODULES.map(function (m) { return m.id; }); },
    available: function () { return _availableModules().map(function (m) { return m.id; }); },
    buildWatchingHTML: _buildWatchingHTML,
    buildFinal: _buildFinal,
    seedObservations: function (arr) { CP.observations = Array.isArray(arr) ? arr : []; },
    finish: _finish,
    state: CP
  };

  console.log('[phone-check-agent.js] loaded');
})();
