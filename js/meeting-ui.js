// ========== meeting-ui.js ==========
// Meeting UI — UI 渲染與頁面導航
// requires: meeting-core.js (mtgEsc, mtgFormatDateTime, mtgFormatTime, mtgGetCharAvatar, mtgGetUserAvatar, mtgGetCharById, mtgEnsureState, mtgFindSession, mtgEnsureMemoryFields, mtgCountUnsummarizedTurns, mtgUid, state globals)
// requires: meeting-memory.js (mtgGenerateInitialScene — indirectly via openMeetingWrite triggering setTimeout)

/* ══════════════════════════════════
   Segmented Control Toggle
   ══════════════════════════════════ */
function mtgSegToggle(el) {
  var p = el.parentElement;
  if (!p) return;
  p.querySelectorAll('.mtg-seg-opt').forEach(function(o) {
    o.classList.toggle('active', o === el);
  });
}

/* ══════════════════════════════════
   Character Select Renderer
   ══════════════════════════════════ */
function mtgRenderCharSelectList(containerId, selectedIds) {
  var c = document.getElementById(containerId);
  if (!c) return;
  var chars = (typeof state !== 'undefined' && Array.isArray(state.characters)) ? state.characters : [];

  if (chars.length === 0) {
    c.innerHTML = '<div class="mtg-char-empty-msg">' + T('meetingNoCharsAvail') + '</div>';
    return;
  }

  var sel = selectedIds || [];
  c.innerHTML = chars.map(function(ch) {
    var checked = sel.indexOf(ch.id) >= 0 ? 'checked' : '';
    var avatarHtml;
    if (ch.avatar) {
      avatarHtml = '<div class="mtg-char-select-avatar"><img src="' + ch.avatar + '" alt=""></div>';
    } else {
      avatarHtml = '<div class="mtg-char-select-avatar"><div class="mtg-msg-avatar-placeholder"><svg viewBox="0 0 16 16"><circle cx="8" cy="6" r="3"/><path d="M2.5 15c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/></svg></div></div>';
    }
    return '<label class="mtg-char-select-item">' +
      '<input type="checkbox" class="mtg-char-check" value="' + ch.id + '" ' + checked + '>' +
      '<span class="mtg-char-select-check"></span>' +
      avatarHtml +
      '<span class="mtg-char-select-name">' + mtgEsc(ch.name) + '</span></label>';
  }).join('');
}


/* ══════════════════════════════════
   Archive Card HTML Builder (shared)
   ══════════════════════════════════ */
function _mtgArchiveCardHTML(s) {
  var charNames = (s.characters && s.characters.length) ? s.characters.join(', ') : T('meetingNoCharsSelected');
  var dateStr = mtgFormatDateTime(s.date || s.createdAt);
  var isEnded = s.status === 'ended';

  var h = '<div class="mtg-archive-card">';
  h += '<div class="mtg-archive-card-body" onclick="openMeetingWrite(\'' + s.id + '\')">';
  h += '<div class="mtg-archive-card-name">' + mtgEsc(s.name) + '</div>';
  h += '<div class="mtg-archive-card-info">';
  h += '<div class="mtg-archive-info-row">';
  h += '<svg viewBox="0 0 16 16"><circle cx="8" cy="5.5" r="3"/><path d="M2.5 15c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/></svg>';
  h += '<span>' + mtgEsc(charNames) + '</span>';
  h += '</div>';
  h += '<div class="mtg-archive-info-row">';
  h += '<svg viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M5 1.5v3M11 1.5v3M2 6.5h12"/></svg>';
  h += '<span>' + dateStr + '</span>';

  if (isEnded) {
    h += '<span style="margin-left:auto;color:#c7c7cc;font-size:11px">';
    h += '<span class="mtg-status-dot mtg-status-dot-ended"></span>' + T('meetingStatusEnded');
    h += '</span>';
  } else {
    h += '<span style="margin-left:auto;color:#86868b;font-size:11px">';
    h += '<span class="mtg-status-dot mtg-status-dot-active"></span>' + T('meetingStatusActive');
    h += '</span>';
  }

  h += '</div></div></div>';
  h += '<div class="mtg-archive-actions">';
  h += '<button class="mtg-archive-action-btn" onclick="event.stopPropagation();mtgOpenSettingsForArchive(\'' + s.id + '\')">';
  h += '<svg viewBox="0 0 16 16"><path d="M10 2l4 4M3 9l7-7 4 4-7 7H3V9z"/></svg>';
  h += '<span>' + T('meetingEdit') + '</span></button>';
  h += '<button class="mtg-archive-action-btn" onclick="event.stopPropagation();mtgDeleteArchive(\'' + s.id + '\')">';
  h += '<svg viewBox="0 0 16 16"><path d="M3 4h10"/><path d="M6 4V3a1 1 0 011-1h2a1 1 0 011 1v1"/><path d="M5 4v9a1 1 0 001 1h4a1 1 0 001-1V4"/></svg>';
  h += '<span>' + T('meetingDelete') + '</span></button>';
  h += '</div></div>';
  return h;
}


/* ══════════════════════════════════
   Group Header HTML Builder
   ══════════════════════════════════ */
function _mtgGroupHeaderHTML(mode) {
  var label, iconSvg;
  if (mode === 'continue') {
    label = T('meetingContinue');
    iconSvg = '<svg viewBox="0 0 16 16"><path d="M3 13V3h7l3 3v7a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path d="M10 3v3h3"/><path d="M6 9h4M6 11h2"/></svg>';
  } else {
    label = T('meetingIF');
    iconSvg = '<svg viewBox="0 0 16 16"><circle cx="8" cy="2.5" r="1.5"/><path d="M8 4v3"/><path d="M4.5 9.5L8 7l3.5 2.5"/><path d="M4.5 9.5v3"/><path d="M11.5 9.5v3"/></svg>';
  }
  return '<div class="mtg-group-header">' + iconSvg + '<span>' + label + '</span></div>';
}


/* ══════════════════════════════════
   1. MAIN PAGE — Archive List
   ══════════════════════════════════ */
function mtgRenderArchiveList() {
  var container = document.getElementById('meetingArchiveList');
  if (!container) return;
  mtgEnsureState();
  var list = state.meetings;

  if (!list || list.length === 0) {
    container.innerHTML =
      '<div class="mtg-empty-state">' +
        '<svg viewBox="0 0 48 48" style="width:48px;height:48px;stroke:#d1d1d6;fill:none;stroke-width:1">' +
          '<rect x="8" y="6" width="32" height="36" rx="4"/>' +
          '<path d="M16 16h16M16 22h12M16 28h8"/>' +
        '</svg>' +
        '<div class="mtg-empty-state-title">' + T('meetingNoArchives') + '</div>' +
        '<div class="mtg-empty-state-sub">' + T('meetingNoArchivesSub') + '</div>' +
      '</div>';
    return;
  }

  var continueList = list.filter(function(s) { return s.mode === 'continue'; });
  var ifList = list.filter(function(s) { return s.mode === 'if'; });
  var h = '';
  if (continueList.length > 0) {
    h += _mtgGroupHeaderHTML('continue');
    continueList.forEach(function(s) { h += _mtgArchiveCardHTML(s); });
  }
  if (ifList.length > 0) {
    h += _mtgGroupHeaderHTML('if');
    ifList.forEach(function(s) { h += _mtgArchiveCardHTML(s); });
  }
  container.innerHTML = h;
}


/* ══════════════════════════════════
   2. NEW ARCHIVE PAGE
   ══════════════════════════════════ */
function openMeetingNewArchive() {
  var el = document.getElementById('mtgNewName');
  if (el) el.value = '';

  var modeSeg = document.getElementById('mtgNewModeSeg');
  if (modeSeg) modeSeg.querySelectorAll('.mtg-seg-opt').forEach(function(o) {
    o.classList.toggle('active', o.dataset.value === 'continue');
  });

  ['mtgNewCharPersonSeg','mtgNewUserPersonSeg'].forEach(function(id) {
    var seg = document.getElementById(id);
    if (seg) seg.querySelectorAll('.mtg-seg-opt').forEach(function(o) {
      o.classList.toggle('active', o.dataset.value === 'first');
    });
  });

  var wcMin = document.getElementById('mtgNewWcMin');
  var wcMax = document.getElementById('mtgNewWcMax');
  if (wcMin) wcMin.value = '100';
  if (wcMax) wcMax.value = '300';

  var ts = document.getElementById('mtgNewToggleSummary');
  if (ts) ts.classList.remove('active');
  var iw = document.getElementById('mtgNewSummaryIntervalWrap');
  if (iw) iw.style.display = 'none';
  var iv = document.getElementById('mtgNewSummaryInterval');
  if (iv) iv.value = '5';

  var cc = document.getElementById('mtgNewContextCount');
  if (cc) cc.value = '50';

  var wv = document.getElementById('mtgNewWorldview');
  if (wv) wv.value = '';
  var ident = document.getElementById('mtgNewIdentity');
  if (ident) ident.value = '';

  // ★ 修正：新建存檔時把所有開關歸零，不再繼承上一份存檔的設定
  _mtgTempCotPrompt = '';
  ['mtgNewToggleCoT', 'mtgNewToggleOptions', 'mtgNewToggleBanNsfw', 'mtgNewToggleAntiSnatch']
    .forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.classList.remove('active');
    });
  var cotPanel = document.getElementById('mtgNewCoTConfig');
  if (cotPanel) cotPanel.classList.remove('show');
  var cotTa = document.getElementById('mtgNewCotPrompt');
  if (cotTa) cotTa.value = '';
  var cotHint = document.getElementById('mtgNewCotPromptHint');
  if (cotHint) cotHint.textContent = T('meetingCotPromptDefault');

  mtgRenderCharSelectList('mtgNewCharList', []);
  mtgNewModeChanged();
  nav('screen-meeting-new');
}

function exitMeetingNew() { nav('screen-meeting'); }

function mtgNewModeChanged() {
  var modeEl = document.querySelector('#mtgNewModeSeg .mtg-seg-opt.active');
  var isIF = modeEl && modeEl.dataset.value === 'if';
  ['mtgNewWorldviewWrap', 'mtgNewIdentityWrap'].forEach(function(id) {
    var el = document.getElementById(id);
    if (el) el.style.display = isIF ? '' : 'none';
  });
}

function mtgNewSummaryToggled() {
  var toggle = document.getElementById('mtgNewToggleSummary');
  var wrap = document.getElementById('mtgNewSummaryIntervalWrap');
  if (toggle && wrap) wrap.style.display = toggle.classList.contains('active') ? '' : 'none';
}

/* ══════════════════════════════════
   Shared UI sync helpers
   ══════════════════════════════════ */

/* 劇情選項開關：舊存檔沒有這個欄位 → 沿用「開 CoT 才有選項」的舊行為 */
function mtgIsOptionsEnabled(session) {
  if (!session) return false;
  if (session.enableOptions !== undefined && session.enableOptions !== null) {
    return !!session.enableOptions;
  }
  return !!session.enableCoT;
}

/* 存檔設定頁：CoT 區塊（toggle 與面板都靠 .show class，不再用 style.display 打架） */
function _mtgSyncSettingsCotUI(session) {
  var s = session || mtgCurrentSession;
  var on = !!(s && s.enableCoT);

  var toggle = document.getElementById('mtgSettingsToggleCoT');
  if (toggle) toggle.classList.toggle('active', on);

  var panel = document.getElementById('mtgSettingsCoTConfig');
  if (panel) panel.classList.toggle('show', on);

  var ta = document.getElementById('mtgSettingsCotPrompt');
  if (ta) ta.value = (s && s.cotPrompt) || '';

  var hint = document.getElementById('mtgSettingsCotPromptHint');
  if (hint) {
    hint.textContent = (s && s.cotPrompt) ? T('meetingCotPromptCustom') : T('meetingCotPromptDefault');
  }

  var optToggle = document.getElementById('mtgSettingsToggleOptions');
  if (optToggle) optToggle.classList.toggle('active', mtgIsOptionsEnabled(s));
}

/* 存檔設定頁：Summary 區塊（關閉時把 interval 變灰而不是藏起來，避免「以為消失了」） */
function _mtgSyncSettingsSummaryUI(session) {
  var s = session || mtgCurrentSession;
  var on = !!(s && s.turnSummary);

  var toggle = document.getElementById('mtgSettingsToggleSummary');
  if (toggle) toggle.classList.toggle('active', on);

  var wrap = document.getElementById('mtgSettingsSummaryIntervalWrap');
  if (wrap) {
    wrap.style.display = '';
    wrap.classList.toggle('mtg-row-disabled', !on);
  }

  var inp = document.getElementById('mtgSettingsSummaryInterval');
  if (inp) {
    inp.value = (s && s.summaryInterval) || MTG_DEFAULT_SUMMARY_INTERVAL;
    inp.disabled = !on;
  }

  var hint = document.getElementById('mtgSettingsSummaryHint');
  if (hint && s) {
    var pending = 0;
    try { pending = mtgCountUnsummarizedTurns(s); } catch (e) {}
    hint.textContent = (typeof Tf === 'function')
      ? Tf('meetingSummaryPending', { n: pending })
      : (pending + ' turn(s) pending');
  }
}

function mtgSettingsSummaryToggled() {
  var toggle = document.getElementById('mtgSettingsToggleSummary');
  if (!toggle) return;
  toggle.classList.toggle('active');
  var on = toggle.classList.contains('active');

  var wrap = document.getElementById('mtgSettingsSummaryIntervalWrap');
  if (wrap) wrap.classList.toggle('mtg-row-disabled', !on);

  var inp = document.getElementById('mtgSettingsSummaryInterval');
  if (inp) inp.disabled = !on;

  console.log('[Meeting] turnSummary toggled to:', on);
}

/* 「立即總結」：不等 interval，直接把待總結的輪次寫成摘要 */
function mtgSummarizeNow() {
  var s = mtgCurrentSession;
  if (!s) { showToast(T('error')); return; }
  if (typeof mtgCheckAutoSummarize !== 'function') { showToast(T('error')); return; }

  var pending = 0;
  try { pending = mtgCountUnsummarizedTurns(s); } catch (e) {}
  if (pending <= 0) { showToast(T('meetingSummaryNothingPending')); return; }

  Promise.resolve(mtgCheckAutoSummarize(s, { force: true })).then(function () {
    try { mtgRenderSettingsMemory(); } catch (e) {}
    if (typeof _mtgQuickRefresh === 'function') _mtgQuickRefresh();
  });
}


function mtgCreateArchive() {
  var nameEl = document.getElementById('mtgNewName');
  var name = nameEl ? nameEl.value.trim() : '';
  if (!name) { showToast(T('meetingNameRequired')); if (nameEl) nameEl.focus(); return; }

  var modeEl = document.querySelector('#mtgNewModeSeg .mtg-seg-opt.active');
  var mode = modeEl ? modeEl.dataset.value : 'continue';

  var cpEl = document.querySelector('#mtgNewCharPersonSeg .mtg-seg-opt.active');
  var charPerson = cpEl ? cpEl.dataset.value : 'first';

  var upEl = document.querySelector('#mtgNewUserPersonSeg .mtg-seg-opt.active');
  var userPerson = upEl ? upEl.dataset.value : 'first';

  var wcMin = parseInt((document.getElementById('mtgNewWcMin') || {}).value) || 100;
  var wcMax = parseInt((document.getElementById('mtgNewWcMax') || {}).value) || 300;

  var selCharIds = [];
  var selCharNames = [];
  document.querySelectorAll('#mtgNewCharList .mtg-char-check:checked').forEach(function(cb) {
    var ch = (state.characters || []).find(function(c) { return c.id === cb.value; });
    if (ch) { selCharIds.push(ch.id); selCharNames.push(ch.name); }
  });

  var tsEl = document.getElementById('mtgNewToggleSummary');
  var turnSummary = tsEl ? tsEl.classList.contains('active') : false;
  var summaryInterval = parseInt((document.getElementById('mtgNewSummaryInterval') || {}).value) || MTG_DEFAULT_SUMMARY_INTERVAL;
  var contextCount = parseInt((document.getElementById('mtgNewContextCount') || {}).value) || 50;

  var wv = '', ident = '';
  if (mode === 'if') {
    wv = (document.getElementById('mtgNewWorldview') || {}).value || '';
    ident = (document.getElementById('mtgNewIdentity') || {}).value || '';
  }

  // ★ 新增：读取 CoT 和 Options
  var banNsfwEl = document.getElementById('mtgNewToggleBanNsfw');
  var banNsfw = banNsfwEl ? banNsfwEl.classList.contains('active') : false;
  var antiSnatchEl = document.getElementById('mtgNewToggleAntiSnatch');
  var antiSnatch = antiSnatchEl ? antiSnatchEl.classList.contains('active') : false;
  var cotEl = document.getElementById('mtgNewToggleCoT');
  var enableCoT = cotEl ? cotEl.classList.contains('active') : false;
  var optEl = document.getElementById('mtgNewToggleOptions');
  var enableOptions = optEl ? optEl.classList.contains('active') : enableCoT;
  var cotTa = document.getElementById('mtgNewCotPrompt');
  var cotPrompt = cotTa ? cotTa.value.trim() : (_mtgTempCotPrompt || '');

  summaryInterval = Math.max(1, Math.min(50, summaryInterval));

  var now = new Date();
  var session = {
    id: mtgUid(),
    name: name,
    date: now.toISOString(),
    createdAt: now.toISOString(),
    characters: selCharNames,
    charIds: selCharIds,
    mode: mode,
    charPerson: charPerson,
    userPerson: userPerson,
    wc: { min: wcMin, max: wcMax },
    turnSummary: turnSummary,
    summaryInterval: summaryInterval,
    contextCount: contextCount,
    worldview: wv.trim(),
    identity: ident.trim(),
    banNsfw: banNsfw,
    antiSnatch: antiSnatch,
    enableCoT: enableCoT,
    cotPrompt: cotPrompt,
    enableOptions: enableOptions,
    history: [],
    turnCount: 0,
    status: 'active',
    shortTermMemory: [],
    shortTermMemories: [],
    lastSummarizedEntryIdx: 0,
    consolidateThreshold: MTG_MEM_CONSOLIDATE_THRESHOLD
  };

  mtgEnsureState();
  state.meetings.unshift(session);
  saveState();

  _mtgTempCotPrompt = ''; // 清空临时变量
  showToast(T('meetingArchiveCreated'));
  mtgRenderArchiveList();
  nav('screen-meeting');
}


/* ══════════════════════════════════
   3. MANAGE ARCHIVES PAGE
   ══════════════════════════════════ */
function openMeetingManage() {
  mtgRenderManageList();
  nav('screen-meeting-manage');
}

function exitMeetingManage() {
  var writing = mtgCurrentSession ? 'screen-meeting-write' : 'screen-meeting';
  if (writing === 'screen-meeting') mtgRenderArchiveList();
  nav(writing);
}

function mtgRenderManageList() {
  var container = document.getElementById('mtgManageArchiveList');
  if (!container) return;
  mtgEnsureState();
  var list = state.meetings;

  if (!list || list.length === 0) {
    container.innerHTML =
      '<div class="mtg-empty-state">' +
        '<svg viewBox="0 0 48 48" style="width:48px;height:48px;stroke:#d1d1d6;fill:none;stroke-width:1">' +
          '<rect x="8" y="6" width="32" height="36" rx="4"/>' +
          '<path d="M16 16h16M16 22h12M16 28h8"/>' +
        '</svg>' +
        '<div class="mtg-empty-state-title">' + T('meetingNoArchives') + '</div>' +
      '</div>';
    return;
  }

  var h = '';
  list.forEach(function(s) {
    var charNames = (s.characters && s.characters.length) ? s.characters.join(', ') : T('meetingNoCharsSelected');
    var dateStr = mtgFormatDateTime(s.date || s.createdAt);
    h += '<div class="mtg-manage-card">';
    h += '<div class="mtg-manage-card-name">' + mtgEsc(s.name) + '</div>';
    h += '<div class="mtg-manage-card-info">';
    h += '<div class="mtg-manage-info-row">';
    h += '<svg viewBox="0 0 16 16"><circle cx="8" cy="5.5" r="3"/><path d="M2.5 15c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/></svg>';
    h += '<span>' + mtgEsc(charNames) + '</span></div>';
    h += '<div class="mtg-manage-info-row">';
    h += '<svg viewBox="0 0 16 16"><rect x="2" y="3" width="12" height="10" rx="1.5"/><path d="M5 1.5v3M11 1.5v3M2 6.5h12"/></svg>';
    h += '<span>' + dateStr + '</span></div>';
    h += '</div></div>';
  });
  container.innerHTML = h;
}


/* ══════════════════════════════════
   4. ARCHIVE SETTINGS PAGE
   ══════════════════════════════════ */
function mtgOpenSettingsForArchive(id) {
  var session = mtgFindSession(id);
  if (!session) { showToast(T('error')); return; }
  mtgCurrentSession = session;
  mtgSettingsReturnTo = 'screen-meeting';
  mtgFillSettingsPage(session);
  nav('screen-meeting-settings');
}

function openMeetingSettingsFromWrite() {
  if (!mtgCurrentSession) { showToast(T('error')); return; }
  mtgSettingsReturnTo = 'screen-meeting-write';
  mtgFillSettingsPage(mtgCurrentSession);
  nav('screen-meeting-settings');
}

function mtgFillSettingsPage(s) {
  var nameEl = document.getElementById('mtgSettingsName');
  if (nameEl) nameEl.value = s.name || '';

  mtgRenderCharSelectList('mtgSettingsCharList', s.charIds || []);

  var cpSeg = document.getElementById('mtgSettingsCharPersonSeg');
  if (cpSeg) cpSeg.querySelectorAll('.mtg-seg-opt').forEach(function(o) {
    o.classList.toggle('active', o.dataset.value === s.charPerson);
  });

  var upSeg = document.getElementById('mtgSettingsUserPersonSeg');
  if (upSeg) upSeg.querySelectorAll('.mtg-seg-opt').forEach(function(o) {
    o.classList.toggle('active', o.dataset.value === s.userPerson);
  });

  var wcMin = document.getElementById('mtgSettingsWcMin');
  if (wcMin) wcMin.value = s.wc ? s.wc.min : 100;
  var wcMax = document.getElementById('mtgSettingsWcMax');
  if (wcMax) wcMax.value = s.wc ? s.wc.max : 300;

  var intEl = document.getElementById('mtgSettingsSummaryInterval');
  if (intEl) intEl.value = s.summaryInterval || MTG_DEFAULT_SUMMARY_INTERVAL;

  var ccEl = document.getElementById('mtgSettingsContextCount');
  if (ccEl) ccEl.value = s.contextCount || 50;

  // ★ 記憶總結（自動總結開關 + 幾輪總結一次）
  _mtgSyncSettingsSummaryUI(s);

  mtgRenderSettingsMemory();

  var banNsfwToggle = document.getElementById('mtgManageToggleBanNsfw');
  if (banNsfwToggle) banNsfwToggle.classList.toggle('active', !!s.banNsfw);
  var antiSnatchToggle = document.getElementById('mtgManageToggleAntiSnatch');
  if (antiSnatchToggle) antiSnatchToggle.classList.toggle('active', !!s.antiSnatch);

  // ★ CoT（開關 + 自訂 Prompt + 劇情選項）
  _mtgSyncSettingsCotUI(s);
}


function mtgRenderSettingsMemory() {
  var c = document.getElementById('mtgSettingsMemoryList');
  if (!c || !mtgCurrentSession) return;

  mtgEnsureMemoryFields(mtgCurrentSession);
  var mems = mtgCurrentSession.shortTermMemories;

  if (!mems || mems.length === 0) {
    var unsumm = mtgCountUnsummarizedTurns(mtgCurrentSession);
    var hint = T('meetingNoMemories');
    if (unsumm > 0) {
      hint += '<br><span style="font-size:11px;color:#c7c7cc">' + unsumm +
        (state.lang === 'zh' ? ' \u8f6e\u5f85\u603b\u7ed3' : ' turns pending') + '</span>';
    }
    c.innerHTML = '<div class="mtg-form-card" style="padding:24px;text-align:center;color:#86868b;font-size:14px">' + hint + '</div>';
    return;
  }

  var h = '';
  mems.forEach(function(m, idx) {
    var written = m._writtenToLibrary;
    h += '<div class="mtg-mem-card" style="border-left:3px solid ' + (written ? '#34c759' : '#007aff') + '">';
    h += '<div class="mtg-mem-round">';
    h += T('meetingSummaryRound') + ' ' + (idx + 1);
    if (written) h += ' <span style="font-size:10px;color:#34c759">\u2713</span>';
    h += '</div>';
    h += '<div class="mtg-mem-text">' + mtgEsc(m.content) + '</div>';
    if (m.date) h += '<div style="font-size:10px;color:#c7c7cc;margin-top:4px">' + m.date + '</div>';
    h += '</div>';
  });

  var unsummarizedTurns = mtgCountUnsummarizedTurns(mtgCurrentSession);
  h += '<div style="text-align:center;padding:8px;font-size:11px;color:#8e8e93">';
  h += mems.length + (state.lang === 'zh' ? ' \u6761\u77ed\u671f\u8bb0\u5fc6' : ' short-term memories');
  if (unsummarizedTurns > 0) {
    h += ' \u00b7 ' + unsummarizedTurns + (state.lang === 'zh' ? ' \u8f6e\u5f85\u603b\u7ed3' : ' turns pending');
  }
  h += '</div>';

  c.innerHTML = h;
}

function exitMeetingSettings() {
  var returnTo = mtgSettingsReturnTo || 'screen-meeting';
  if (returnTo === 'screen-meeting') mtgRenderArchiveList();
  nav(returnTo);
}

function mtgSaveSettings() {
  var s = mtgCurrentSession;
  if (!s) return;

  var nameEl = document.getElementById('mtgSettingsName');
  if (nameEl && nameEl.value.trim()) s.name = nameEl.value.trim();

  var selCharIds = [];
  var selCharNames = [];
  document.querySelectorAll('#mtgSettingsCharList .mtg-char-check:checked').forEach(function(cb) {
    var ch = (state.characters || []).find(function(c) { return c.id === cb.value; });
    if (ch) { selCharIds.push(ch.id); selCharNames.push(ch.name); }
  });
  s.charIds = selCharIds;
  s.characters = selCharNames;

  var cpEl = document.querySelector('#mtgSettingsCharPersonSeg .mtg-seg-opt.active');
  if (cpEl) s.charPerson = cpEl.dataset.value;
  var upEl = document.querySelector('#mtgSettingsUserPersonSeg .mtg-seg-opt.active');
  if (upEl) s.userPerson = upEl.dataset.value;

  s.wc = s.wc || {};
  s.wc.min = parseInt((document.getElementById('mtgSettingsWcMin') || {}).value) || 100;
  s.wc.max = parseInt((document.getElementById('mtgSettingsWcMax') || {}).value) || 300;
  s.contextCount = parseInt((document.getElementById('mtgSettingsContextCount') || {}).value) || 50;

  // ★ 記憶總結：開關 + 間隔（1–50 輪，避免 0 或負數造成永不總結）
  var tsToggle = document.getElementById('mtgSettingsToggleSummary');
  if (tsToggle) s.turnSummary = tsToggle.classList.contains('active');

  var _siVal = parseInt((document.getElementById('mtgSettingsSummaryInterval') || {}).value);
  if (!isNaN(_siVal)) s.summaryInterval = Math.max(1, Math.min(50, _siVal));
  if (!(s.summaryInterval > 0)) s.summaryInterval = MTG_DEFAULT_SUMMARY_INTERVAL;

  var banNsfwToggle = document.getElementById('mtgManageToggleBanNsfw');
  if (banNsfwToggle) s.banNsfw = banNsfwToggle.classList.contains('active');
  var antiSnatchToggle = document.getElementById('mtgManageToggleAntiSnatch');
  if (antiSnatchToggle) s.antiSnatch = antiSnatchToggle.classList.contains('active');

  // ★ CoT：開關 + 自訂 Prompt（改成 inline textarea，存檔時一起寫入）
  var cotToggle = document.getElementById('mtgSettingsToggleCoT');
  if (cotToggle) s.enableCoT = cotToggle.classList.contains('active');

  var cotTa = document.getElementById('mtgSettingsCotPrompt');
  if (cotTa) s.cotPrompt = cotTa.value.trim();

  var optToggle = document.getElementById('mtgSettingsToggleOptions');
  if (optToggle) s.enableOptions = optToggle.classList.contains('active');

  console.log('[Meeting] saved | banNsfw:', s.banNsfw,
    '| antiSnatch:', s.antiSnatch,
    '| enableCoT:', !!s.enableCoT,
    '| cotPrompt:', (s.cotPrompt || '').length + ' chars',
    '| enableOptions:', mtgIsOptionsEnabled(s),
    '| turnSummary:', !!s.turnSummary,
    '| summaryInterval:', s.summaryInterval);

  saveState();
  showToast(T('meetingSaveChanges'));

  if (mtgSettingsReturnTo === 'screen-meeting-write') {
    var titleEl = document.getElementById('meetingWriteTitle');
    if (titleEl) titleEl.textContent = s.name;
    var charEl = document.getElementById('meetingWriteCharName');
    if (charEl) charEl.textContent = s.characters.join(', ');
  }
  exitMeetingSettings();
}


/* ══════════════════════════════════
   Delete Archive
   ══════════════════════════════════ */
function mtgDeleteArchive(id) {
  if (!confirm(T('meetingDeleteConfirm'))) return;
  mtgEnsureState();
  state.meetings = state.meetings.filter(function(s) { return s.id !== id; });
  if (mtgCurrentSession && mtgCurrentSession.id === id) mtgCurrentSession = null;
  saveState();
  mtgRenderArchiveList();
  mtgRenderManageList();
  showToast(T('meetingDeleted'));
}


/* ══════════════════════════════════
   5. CHAT SCREEN (Writing)
   ══════════════════════════════════ */
function openMeetingWrite(sid) {
  var session = mtgFindSession(sid);
  if (!session) { showToast(T('error')); return; }

  if (session.status === 'ended') {
    session.status = 'active';
    saveState();
  }

  mtgCurrentSession = session;
  mtgEditingEntryId = null;
  mtgEnsureMemoryFields(session);

  var titleEl = document.getElementById('meetingWriteTitle');
  if (titleEl) titleEl.textContent = session.name;

  var charEl = document.getElementById('meetingWriteCharName');
  if (charEl) {
    var chars = (session.characters && session.characters.length) ? session.characters.join(', ') : '';
    charEl.textContent = chars;
  }

  mtgHideEditBanner();
  mtgRenderChat(session);
  nav('screen-meeting-write');

  if (session.mode === 'if' && session.history.length === 0 && session.charIds && session.charIds.length > 0) {
    setTimeout(function() { mtgGenerateInitialScene(session); }, 300);
  }
}

function exitMeetingWrite() {
  mtgCurrentSession = null;
  mtgEditingEntryId = null;
  mtgHideEditBanner();
  mtgRenderArchiveList();
  nav('screen-meeting');
}

function _mtgAvatarHTML(role, entry) {
  if (role === 'user') {
    var ua = mtgGetUserAvatar();
    if (ua) return '<div class="mtg-msg-avatar"><img src="' + ua + '" alt=""></div>';
    return '<div class="mtg-msg-avatar"><div class="mtg-msg-avatar-placeholder"><svg viewBox="0 0 16 16"><circle cx="8" cy="6" r="3"/><path d="M2.5 15c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/></svg></div></div>';
  }
  if (role === 'char' && entry) {
    var avId = entry.charId || (entry.charIds && entry.charIds.length ? entry.charIds[0] : null);
    if (avId) {
      var ca = mtgGetCharAvatar(avId);
      if (ca) return '<div class="mtg-msg-avatar"><img src="' + ca + '" alt=""></div>';
    }
  }
  return '<div class="mtg-msg-avatar"><div class="mtg-msg-avatar-placeholder"><svg viewBox="0 0 16 16"><circle cx="8" cy="6" r="3"/><path d="M2.5 15c0-3 2.5-5.5 5.5-5.5s5.5 2.5 5.5 5.5"/></svg></div></div>';
}

/* ── 版本徽章（卡片 header，有歷史版本時顯示） ── */
function _mtgVerBadgeHTML(entry) {
  if (!entry || !Array.isArray(entry.versions) || entry.versions.length < 2) return '';
  var latest = entry.version || 1;
  var cur = _mtgViewVersion[entry.id];
  if (cur === undefined || cur === null || !_mtgGetVersion(entry, cur)) cur = latest;
  return '<span class="mtg-ver-badge">V' + cur + '/' + latest + '</span>';
}

/* ── More（⋯）圖示 ── */
function _mtgMoreIconSVG() {
  return '<svg viewBox="0 0 16 16" class="mtg-dots"><circle cx="3.5" cy="8" r="1.35"/><circle cx="8" cy="8" r="1.35"/><circle cx="12.5" cy="8" r="1.35"/></svg>';
}

/* ── Action Sheet 項目圖示 ── */
function _mtgSheetIconSVG(key) {
  if (key === 'retry') return '<svg viewBox="0 0 16 16"><path d="M2 8a6 6 0 0111-3"/><path d="M14 8a6 6 0 01-11 3"/><path d="M13 2v3h-3"/><path d="M3 14v-3h3"/></svg>';
  if (key === 'edit') return '<svg viewBox="0 0 16 16"><path d="M11 2l3 3M3 10l8-8 3 3-8 8H3v-3z"/></svg>';
  if (key === 'delete') return '<svg viewBox="0 0 16 16"><path d="M3 4h10"/><path d="M6 4V3a1 1 0 011-1h2a1 1 0 011 1v1"/><path d="M5 4v9a1 1 0 001 1h4a1 1 0 001-1V4"/></svg>';
  if (key === 'prev') return '<svg viewBox="0 0 16 16"><path d="M10 3L5 8l5 5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  if (key === 'next') return '<svg viewBox="0 0 16 16"><path d="M6 3l5 5-5 5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  return '';
}

function _mtgMsgCardHTML(entry) {
  var isUser = entry.role === 'user';
  var isChar = entry.role === 'char';
  var isSystem = entry.role === 'system';
  var eid = entry.id || '';

  // 版本檢視：若正在查看某個歷史版本，顯示該版本內容
  var viewV = _mtgViewVersion[eid];
  var shown = null;
  if (viewV !== undefined && viewV !== null && Array.isArray(entry.versions)) {
    shown = _mtgGetVersion(entry, viewV);
  }
  var shownContent = shown ? shown.content : entry.content;
  var shownReasoning = shown ? shown.reasoning : entry.reasoning;
  var shownOptions = shown ? shown.options : entry.options;

  var cardCls = isSystem ? 'mtg-msg-card mtg-msg-card-system' : 'mtg-msg-card';
  var sender = isUser ? (typeof mtgGetUserName === 'function' ? mtgGetUserName() : T('meetingYou')) :
               isChar ? (entry.group ? (entry.charName || T('meetingGroupBadge')) : (entry.charName || 'Character')) :
               T('meetingSystem');
  var time = mtgFormatTime(entry.timestamp);
  var isGroupCard = isChar && (entry.group || (entry.charIds && entry.charIds.length > 1));

  var verBadge = _mtgVerBadgeHTML(entry);

  var h = '<div class="' + cardCls + '" data-entry-id="' + eid + '">';
  h += '<div class="mtg-msg-header">';
  h += _mtgAvatarHTML(entry.role, entry);
  h += '<div class="mtg-msg-meta">';
  h += '<span class="mtg-msg-sender">' + mtgEsc(sender) + '</span>';
  if (isGroupCard) h += '<span class="mtg-group-badge">' + mtgEsc(T('meetingGroupBadge')) + '</span>';
  if (verBadge) h += verBadge;
  if (time) h += '<span class="mtg-msg-time">' + time + '</span>';
  h += '</div></div>';

  // ★ CoT 卡片（可摺疊）
  //   顯示規則：只要有思考就顯示（原生 reasoning_content 收不回去，也不該白算）。
  //   CoT 開關只控制「Prompt 要不要要求思考」，不用來隱藏已經產生的思考。
  if (shownReasoning) {
    var _cotMax = (typeof COT_DISPLAY_MAX === 'number') ? COT_DISPLAY_MAX : 12000;
    var _cotText = String(shownReasoning);
    var _cotClip = '';
    if (_cotText.length > _cotMax) {
      _cotText = _cotText.slice(0, _cotMax);
      _cotClip = '<div class="mtg-cot-clip">' + mtgEsc(T('cotClipped')) + '</div>';
    }
    h += '<div class="mtg-cot-card collapsed" onclick="this.classList.toggle(\'collapsed\')">' +
      '<div class="mtg-cot-head">' +
        '<svg viewBox="0 0 14 14"><path d="M4 5l3 4 3-4" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
        '<span>' + mtgEsc(T('meetingCotTitle') || 'CoT') + '</span>' +
      '</div>' +
      '<div class="mtg-cot-body">' + mtgEsc(_cotText) + '</div>' +
      _cotClip +
    '</div>';
  }

  // ★ 只有思考、沒有正文（輸出被截斷）
  if (entry.cotOnly && !String(shownContent || '').trim()) {
    h += '<div class="mtg-msg-body mtg-cot-only">' +
      mtgEsc(entry.truncated ? T('cotOnlyTruncated') : T('cotOnlyNoBody')) +
    '</div>';
  } else {
    h += '<div class="mtg-msg-body">' + mtgEsc(shownContent) + '</div>';
  }

  // ★ 渲染选项（inline onclick 已移除，改由 document 委派監聽）
  if (shownOptions && shownOptions.length > 0) {
    h += '<div class="mtg-options-wrap">';
    shownOptions.forEach(function(opt, idx) {
      h += '<div class="mtg-option-btn">';
      h += '<span class="mtg-opt-num">' + (idx + 1) + '</span>';
      h += '<span class="mtg-opt-text">' + mtgEsc(opt) + '</span>';
      h += '</div>';
    });
    h += '</div>';
  }

  // ★ 版本切換改由 More 選單（不再顯示獨立版本列）
  if (isUser) {
    h += '<div class="mtg-msg-actions">';
    h += '<button class="mtg-msg-action-btn" onclick="mtgEditEntry(\'' + eid + '\')">';
    h += '<svg viewBox="0 0 16 16"><path d="M11 2l3 3M3 10l8-8 3 3-8 8H3v-3z"/></svg>';
    h += '<span>' + T('meetingEdit') + '</span></button>';
    h += '<button class="mtg-msg-action-btn mtg-action-more" onclick="mtgOpenActionSheet(\'' + eid + '\')">';
    h += _mtgMoreIconSVG();
    h += '<span>' + T('meetingMore') + '</span></button></div>';
  } else if (isChar) {
    h += '<div class="mtg-msg-actions">';
    h += '<button class="mtg-msg-action-btn" onclick="mtgRegenerateEntry(\'' + eid + '\')">';
    h += '<svg viewBox="0 0 16 16"><path d="M2 8a6 6 0 0111-3"/><path d="M14 8a6 6 0 01-11 3"/><path d="M13 2v3h-3"/><path d="M3 14v-3h3"/></svg>';
    h += '<span>' + T('meetingRetry') + '</span></button>';
    h += '<button class="mtg-msg-action-btn mtg-action-more" onclick="mtgOpenActionSheet(\'' + eid + '\')">';
    h += _mtgMoreIconSVG();
    h += '<span>' + T('meetingMore') + '</span></button></div>';
  }

  h += '</div>';
  return h;
}

/* ── 切換版本：更新純 UI 檢視狀態並局部重繪該卡片 ── */
function mtgVersionStep(entryId, delta) {
  if (!mtgCurrentSession) return;
  var entry = null;
  for (var i = 0; i < mtgCurrentSession.history.length; i++) {
    if (mtgCurrentSession.history[i].id === entryId) { entry = mtgCurrentSession.history[i]; break; }
  }
  if (!entry || !Array.isArray(entry.versions) || entry.versions.length < 2) return;

  var latest = entry.version || 1;
  var cur = _mtgViewVersion[entryId];
  if (cur === undefined || cur === null || !_mtgGetVersion(entry, cur)) cur = latest;

  var next = cur + delta;
  if (next < 1) next = 1;
  if (next > latest) next = latest;
  if (next === cur) return;

  _mtgViewVersion[entryId] = next;
  mtgRerenderCard(entryId);
}

function mtgRerenderCard(entryId) {
  if (!mtgCurrentSession) return;
  var entry = null;
  for (var i = 0; i < mtgCurrentSession.history.length; i++) {
    if (mtgCurrentSession.history[i].id === entryId) { entry = mtgCurrentSession.history[i]; break; }
  }
  if (!entry) return;
  var old = document.querySelector('.mtg-msg-card[data-entry-id="' + entryId + '"]');
  if (!old || !old.parentNode) return;
  var tmp = document.createElement('div');
  tmp.innerHTML = _mtgMsgCardHTML(entry);
  var newCard = tmp.firstChild;
  if (newCard) old.parentNode.replaceChild(newCard, old);
}

/* ── 卡片內 loading（Retry 期間，不插入底部氣泡） ── */
function mtgSetCardLoading(entryId, on) {
  var card = document.querySelector('.mtg-msg-card[data-entry-id="' + entryId + '"]');
  if (!card) return;
  if (on) card.classList.add('mtg-regenerating');
  else card.classList.remove('mtg-regenerating');
}

/* ── Action Sheet（iOS 風格） ── */
var _mtgSheetEntryId = null;
var _mtgSheetEl = null;

function _mtgActionItemsFor(entry) {
  var items = [];
  if (!entry) return items;
  var latest = entry.version || 1;
  var cur = _mtgViewVersion[entry.id];
  if (cur === undefined || cur === null || !_mtgGetVersion(entry, cur)) cur = latest;

  if (entry.role === 'char') {
    items.push({ key: 'edit', label: T('meetingEdit'), icon: 'edit' });
    if (entry.versions && entry.versions.length > 1) {
      items.push({ key: 'prevVersion', label: T('meetingPrevVersion'), icon: 'prev', disabled: cur <= 1 });
      items.push({ key: 'nextVersion', label: T('meetingNextVersion'), icon: 'next', disabled: cur >= latest });
    }
    items.push({ key: 'delete', label: T('meetingDelete'), icon: 'delete', danger: true });
  } else if (entry.role === 'user') {
    items.push({ key: 'retry', label: T('meetingRetry'), icon: 'retry', disabled: !!mtgGenerating });
    items.push({ key: 'delete', label: T('meetingDelete'), icon: 'delete', danger: true });
  }
  return items;
}

function mtgCloseActionSheet() {
  var el = _mtgSheetEl;
  _mtgSheetEl = null;
  _mtgSheetEntryId = null;
  if (!el) return;
  el.classList.remove('active');
  setTimeout(function() {
    if (el.parentNode) el.parentNode.removeChild(el);
  }, 220);
}

function mtgActionSheetRun(action) {
  var id = _mtgSheetEntryId;
  mtgCloseActionSheet();
  if (!id) return;
  if (action === 'edit') return mtgEditEntry(id);
  if (action === 'delete') return mtgDeleteEntry(id);
  if (action === 'retry') return mtgRetryUserReply(id);
  if (action === 'prevVersion') return mtgVersionStep(id, -1);
  if (action === 'nextVersion') return mtgVersionStep(id, 1);
}

function mtgOpenActionSheet(entryId) {
  mtgCloseActionSheet();
  if (!mtgCurrentSession) return;

  var entry = null;
  for (var i = 0; i < mtgCurrentSession.history.length; i++) {
    if (mtgCurrentSession.history[i].id === entryId) { entry = mtgCurrentSession.history[i]; break; }
  }
  if (!entry) return;

  var items = _mtgActionItemsFor(entry);
  if (!items.length) return;

  _mtgSheetEntryId = entryId;

  var latest = entry.version || 1;
  var cur = _mtgViewVersion[entryId];
  if (cur === undefined || cur === null || !_mtgGetVersion(entry, cur)) cur = latest;

  var overlay = document.createElement('div');
  overlay.className = 'mtg-sheet-overlay';

  var sheet = document.createElement('div');
  sheet.className = 'mtg-sheet';

  var h = '<div class="mtg-sheet-title">';
  if (entry.role === 'char' && latest > 1) {
    h += 'Version ' + cur + ' / ' + latest;
  } else {
    h += mtgEsc(T('meetingMore'));
  }
  h += '</div>';

  items.forEach(function(it) {
    var cls = 'mtg-sheet-item' + (it.danger ? ' danger' : '') + (it.disabled ? ' disabled' : '');
    h += '<button class="' + cls + '" data-action="' + it.key + '"' + (it.disabled ? ' disabled' : '') + '>' +
      '<span class="mtg-sheet-item-icon">' + _mtgSheetIconSVG(it.icon) + '</span>' +
      '<span class="mtg-sheet-item-label">' + mtgEsc(it.label) + '</span>' +
      '</button>';
  });
  h += '<button class="mtg-sheet-cancel" data-action="cancel">' + mtgEsc(T('meetingCancel')) + '</button>';
  sheet.innerHTML = h;

  overlay.appendChild(sheet);
  document.body.appendChild(overlay);
  _mtgSheetEl = overlay;

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(function() { overlay.classList.add('active'); });
  } else {
    setTimeout(function() { overlay.classList.add('active'); }, 0);
  }

  overlay.addEventListener('click', function(e) {
    if (e.target === overlay) mtgCloseActionSheet();
  });

  sheet.addEventListener('click', function(e) {
    var btn = e.target.closest('[data-action]');
    if (!btn) return;
    var action = btn.getAttribute('data-action');
    if (action === 'cancel') { mtgCloseActionSheet(); return; }
    if (btn.disabled) return;
    mtgActionSheetRun(action);
  });
}

window.mtgSetCardLoading = mtgSetCardLoading;
window.mtgOpenActionSheet = mtgOpenActionSheet;
window.mtgCloseActionSheet = mtgCloseActionSheet;

window.mtgVersionStep = mtgVersionStep;

function mtgRenderChat(s) {
  var content = document.getElementById('mtgChatContent');
  if (!content) return;
  var h = '';

  if (!s.history || s.history.length === 0) {
    h += '<div class="mtg-chat-empty">' +
      '<svg viewBox="0 0 48 48" style="width:40px;height:40px;stroke:#d1d1d6;fill:none;stroke-width:1">' +
        '<path d="M32 8l8 8-20 20H12v-8z"/><path d="M28 12l8 8"/>' +
      '</svg>' +
      '<div class="mtg-chat-empty-text">' + T('meetingBeginStory') + '</div>' +
    '</div>';
  } else {
    s.history.forEach(function(entry) {
      if (entry.role === 'summary') {
        h += '<div class="mtg-summary-card">';
        h += '<div class="mtg-summary-header">';
        h += '<svg viewBox="0 0 14 14" style="width:12px;height:12px;stroke:#aeaeb2;fill:none;stroke-width:1.4"><circle cx="7" cy="7" r="5"/><path d="M7 4v3l2 2"/></svg>';
        h += '<span>' + T('meetingSummaryRound') + ' ' + (entry.round || '?') + '</span>';
        h += '</div>';
        h += '<div class="mtg-summary-text">' + mtgEsc(entry.content) + '</div>';
        h += '</div>';
      } else {
        h += _mtgMsgCardHTML(entry);
      }
    });
  }

  content.innerHTML = h;
  var body = document.getElementById('meetingWriteBody');
  if (body) setTimeout(function() { body.scrollTop = body.scrollHeight; }, 50);
}

function mtgAppendCard(entry) {
  var content = document.getElementById('mtgChatContent');
  if (!content) return;
  var empty = content.querySelector('.mtg-chat-empty');
  if (empty) empty.remove();
  content.insertAdjacentHTML('beforeend', _mtgMsgCardHTML(entry));
  var body = document.getElementById('meetingWriteBody');
  if (body) body.scrollTop = body.scrollHeight;
}

function mtgAppendSummary(round, text) {
  var content = document.getElementById('mtgChatContent');
  if (!content) return;
  var div = document.createElement('div');
  div.className = 'mtg-summary-card';
  div.innerHTML =
    '<div class="mtg-summary-header">' +
      '<svg viewBox="0 0 14 14" style="width:12px;height:12px;stroke:#aeaeb2;fill:none;stroke-width:1.4"><circle cx="7" cy="7" r="5"/><path d="M7 4v3l2 2"/></svg>' +
      '<span>' + T('meetingSummaryRound') + ' ' + round + '</span>' +
    '</div>' +
    '<div class="mtg-summary-text">' + mtgEsc(text) + '</div>';
  content.appendChild(div);
  var body = document.getElementById('meetingWriteBody');
  if (body) body.scrollTop = body.scrollHeight;
}

function mtgShowTyping() {
  var content = document.getElementById('mtgChatContent');
  if (!content || document.getElementById('mtgTypingInd')) return;
  var empty = content.querySelector('.mtg-chat-empty');
  if (empty) empty.remove();
  var ind = document.createElement('div');
  ind.id = 'mtgTypingInd';
  ind.className = 'mtg-typing-indicator';
  ind.innerHTML = '<span></span><span></span><span></span>';
  content.appendChild(ind);
  var body = document.getElementById('meetingWriteBody');
  if (body) body.scrollTop = body.scrollHeight;
}

function mtgHideTyping() {
  var ind = document.getElementById('mtgTypingInd');
  if (ind) ind.remove();
}

function mtgSetSendEnabled(v) {
  var btn = document.getElementById('meetingWriteSendBtn');
  if (btn) btn.disabled = !v;
}

// ★ 点击选项，填入输入框
function mtgSelectOption(text) {
  var inp = document.getElementById('meetingWriteInput');
  if (inp) {
    inp.value = text;
    inp.focus();
    inp.style.height = 'auto';
    inp.style.height = Math.min(inp.scrollHeight, 100) + 'px';
  }
}
window.mtgSelectOption = mtgSelectOption;


/* ══════════════════════════════════
   6. QUICK SESSION SETTINGS
   ── 聊天畫面齒輪：不用離開聊天即可切換 CoT / 記憶總結
   ══════════════════════════════════ */
var _mtgQuickOverlay = null;

function _mtgQuickPending(session) {
  var n = 0;
  try { n = mtgCountUnsummarizedTurns(session); } catch (e) {}
  return n;
}

function _mtgQuickBodyHTML(s) {
  var cotOn = !!s.enableCoT;
  var sumOn = !!s.turnSummary;
  var iv = s.summaryInterval || MTG_DEFAULT_SUMMARY_INTERVAL;
  var pending = _mtgQuickPending(s);
  var optsOn = mtgIsOptionsEnabled(s);
  var hasCustom = !!(s.cotPrompt || '').trim();
  var dis = sumOn ? '' : ' mtg-row-disabled';

  var h = '';
  h += '<div class="mtg-sheet-title">' + mtgEsc(T('meetingQuickTitle')) + '</div>';

  h += '<div class="mtg-quick-row" data-q="toggle-cot">' +
    '<span class="mtg-quick-label">' + mtgEsc(T('meetingCoTEnable')) + '</span>' +
    '<span class="mtg-toggle' + (cotOn ? ' active' : '') + '"></span></div>';

  h += '<div class="mtg-quick-row" data-q="edit-cot">' +
    '<span class="mtg-quick-label">' + mtgEsc(T('meetingCoTCustom')) + '</span>' +
    '<span class="mtg-quick-sub">' + mtgEsc(hasCustom ? T('meetingCotPromptCustom') : T('meetingCotPromptDefault')) + '</span>' +
    '<svg viewBox="0 0 16 16" class="mtg-quick-chevron"><path d="M6 4l4 4-4 4" stroke-linecap="round" stroke-linejoin="round"/></svg></div>';

  h += '<div class="mtg-quick-row" data-q="toggle-opt">' +
    '<span class="mtg-quick-label">' + mtgEsc(T('meetingOptionsEnable')) + '</span>' +
    '<span class="mtg-toggle' + (optsOn ? ' active' : '') + '"></span></div>';

  h += '<div class="mtg-quick-divider"></div>';

  h += '<div class="mtg-quick-row" data-q="toggle-sum">' +
    '<span class="mtg-quick-label">' + mtgEsc(T('meetingTurnSummaryEnable')) + '</span>' +
    '<span class="mtg-toggle' + (sumOn ? ' active' : '') + '"></span></div>';

  h += '<div class="mtg-quick-row mtg-quick-stepper' + dis + '" data-q="noop">' +
    '<span class="mtg-quick-label">' + mtgEsc(T('meetingSummaryInterval')) + '</span>' +
    '<button class="mtg-quick-step" data-q="iv-minus"' + (sumOn ? '' : ' disabled') + '>\u2212</button>' +
    '<span class="mtg-quick-val">' + iv + '</span>' +
    '<button class="mtg-quick-step" data-q="iv-plus"' + (sumOn ? '' : ' disabled') + '>+</button></div>';

  h += '<div class="mtg-quick-row mtg-quick-action" data-q="sum-now">' +
    '<span class="mtg-quick-label">' + mtgEsc(T('meetingSummarizeNow')) + '</span>' +
    '<span class="mtg-quick-sub">' +
      mtgEsc((typeof Tf === 'function')
        ? Tf('meetingSummaryPending', { n: pending })
        : (pending + ' turn(s) pending')) +
    '</span></div>';

  h += '<div class="mtg-quick-row mtg-quick-action" data-q="full">' +
    '<span class="mtg-quick-label">' + mtgEsc(T('meetingQuickFull')) + '</span></div>';

  h += '<button class="mtg-sheet-cancel" data-q="cancel">' + mtgEsc(T('meetingCancel')) + '</button>';
  return h;
}

function _mtgQuickRefresh() {
  if (!_mtgQuickOverlay) return;
  var s = mtgCurrentSession;
  if (!s) { mtgCloseQuickSettings(); return; }
  var sheet = _mtgQuickOverlay.querySelector('.mtg-sheet');
  if (sheet) sheet.innerHTML = _mtgQuickBodyHTML(s);
}

function mtgQuickAction(q) {
  var s = mtgCurrentSession;
  if (!s) return;

  if (q === 'cancel') { mtgCloseQuickSettings(); return; }

  if (q === 'toggle-cot') {
    s.enableCoT = !s.enableCoT;
    // 舊存檔沒有 enableOptions：沿用「開 CoT 才有選項」的舊行為
    if (s.enableOptions === undefined || s.enableOptions === null) s.enableOptions = s.enableCoT;
    saveState();
    _mtgQuickRefresh();
    showToast(s.enableCoT ? T('cotEnabledToast') : T('cotDisabledToast'));
    return;
  }

  if (q === 'toggle-opt') {
    s.enableOptions = !mtgIsOptionsEnabled(s);
    saveState();
    _mtgQuickRefresh();
    return;
  }

  if (q === 'toggle-sum') {
    s.turnSummary = !s.turnSummary;
    if (!s.summaryInterval) s.summaryInterval = MTG_DEFAULT_SUMMARY_INTERVAL;
    saveState();
    _mtgQuickRefresh();
    return;
  }

  if (q === 'iv-minus' || q === 'iv-plus') {
    if (!s.turnSummary) return;
    var cur = s.summaryInterval || MTG_DEFAULT_SUMMARY_INTERVAL;
    var next = cur + (q === 'iv-plus' ? 1 : -1);
    s.summaryInterval = Math.max(1, Math.min(50, next));
    saveState();
    _mtgQuickRefresh();
    return;
  }

  if (q === 'edit-cot') {
    // 疊在快速面板上開編輯器；存檔後刷新面板
    if (typeof mtgEditCotPrompt === 'function') {
      mtgEditCotPrompt('settings', function () {
        _mtgQuickRefresh();
      });
    }
    return;
  }

  if (q === 'sum-now') {
    var pending = _mtgQuickPending(s);
    if (pending <= 0) { showToast(T('meetingSummaryNothingPending')); return; }
    if (typeof mtgCheckAutoSummarize !== 'function') return;
    showToast(T('meetingSummarizing'));
    Promise.resolve(mtgCheckAutoSummarize(s, { force: true })).then(function () {
      _mtgQuickRefresh();
    });
    return;
  }

  if (q === 'full') {
    mtgCloseQuickSettings();
    openMeetingSettingsFromWrite();
    return;
  }
}

function mtgCloseQuickSettings() {
  var el = _mtgQuickOverlay;
  _mtgQuickOverlay = null;
  if (!el) return;
  el.classList.remove('active');
  setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
}

function mtgOpenQuickSettings() {
  if (!mtgCurrentSession) { showToast(T('error')); return; }
  mtgCloseQuickSettings();

  var overlay = document.createElement('div');
  overlay.className = 'mtg-sheet-overlay';
  overlay.id = 'mtgQuickSettings';

  var sheet = document.createElement('div');
  sheet.className = 'mtg-sheet';
  sheet.innerHTML = _mtgQuickBodyHTML(mtgCurrentSession);
  overlay.appendChild(sheet);
  document.body.appendChild(overlay);
  _mtgQuickOverlay = overlay;

  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(function () { overlay.classList.add('active'); });
  } else {
    setTimeout(function () { overlay.classList.add('active'); }, 0);
  }

  overlay.addEventListener('click', function (e) {
    if (e.target === overlay) mtgCloseQuickSettings();
  });

  sheet.addEventListener('click', function (e) {
    var el = e.target.closest('[data-q]');
    if (!el) return;
    mtgQuickAction(el.getAttribute('data-q'));
  });
}

window.mtgOpenQuickSettings = mtgOpenQuickSettings;
window.mtgCloseQuickSettings = mtgCloseQuickSettings;
window.mtgQuickAction = mtgQuickAction;
window._mtgQuickRefresh = _mtgQuickRefresh;
window.mtgSummarizeNow = mtgSummarizeNow;