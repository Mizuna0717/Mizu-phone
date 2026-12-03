// ========== chat-settings.js ==========
// Chat Settings page logic + Top Priority + Force Control state management

var _autoMsgTimers = {};
var _autoMomentsTimers = {};
var _forceMomentBusy = false;

/* ══════════════════════════════════════════
   Top Priority — 全局状态管理（保持不变）
   ══════════════════════════════════════════ */
var TP_STATE_KEY = 'ai_app_tp_state';

function _loadTpState() {
  try { var raw = localStorage.getItem(TP_STATE_KEY); return raw ? JSON.parse(raw) : { locks: {} }; }
  catch (e) { return { locks: {} }; }
}
function _saveTpState(tpState) {
  try { localStorage.setItem(TP_STATE_KEY, JSON.stringify(tpState)); }
  catch (e) { console.error('[TP] save failed', e); }
}
function getTpLock(charId) {
  var tpState = _loadTpState(); return tpState.locks[charId] || null;
}
function setTpLock(charId, lockData) {
  var tpState = _loadTpState();
  if (lockData) { tpState.locks[charId] = lockData; } else { delete tpState.locks[charId]; }
  _saveTpState(tpState);
}
function _findActiveLockedCharId() {
  var tpState = _loadTpState(); var locks = tpState.locks || {};
  var keys = Object.keys(locks);
  for (var i = 0; i < keys.length; i++) {
    if (locks[keys[i]] && locks[keys[i]].active === true) return keys[i];
  }
  return null;
}
function isTopPriorityActive(charId) {
  var cfg = getCharConfig(charId); if (cfg && cfg.topPriority) return true;
  var lock = getTpLock(charId); if (lock && lock.active) return true; return false;
}
function isCharTpLocked(charId) {
  var lock = getTpLock(charId); return !!(lock && lock.active);
}
function initTopPriorityForChar(charId) {
  var existing = getTpLock(charId); if (existing && existing.active) return;
  setTpLock(charId, {
    active: false, originalAccountId: null, guestAccountId: null,
    emotions: { anger: 0, suspicion: 0, trust: 5, patience: 5 },
    consecutiveHigh: 0, cooldownRounds: 0, lockTimestamp: null, forceUnlockedAt: null
  });
}
function clearTopPriorityForChar(charId) { setTpLock(charId, null); }

function forceUnlockTopPriority(explicitCharId) {
  var charId = explicitCharId || null;
  if (!charId && state.currentCharId) charId = state.currentCharId;
  if (!charId) { charId = _findActiveLockedCharId(); }
  if (!charId) {
    var cfgObj = state.charConfig || {};
    var cfgKeys = Object.keys(cfgObj);
    for (var ci = 0; ci < cfgKeys.length; ci++) {
      var ck = cfgKeys[ci];
      if (cfgObj[ck] && cfgObj[ck].topPriority) {
        var testLock = getTpLock(ck);
        if (testLock && testLock.active) { charId = ck; break; }
      }
    }
  }
  if (!charId) { showToast(T('chatSettingsToast442432')); return; }

  var lock = getTpLock(charId);
  var originalAccountId = (lock && lock.originalAccountId) ? lock.originalAccountId : null;
  var preservedEmotions = (lock && lock.emotions) ? lock.emotions : { anger:0,suspicion:0,trust:5,patience:5 };
  var newLock = {
    active: false, originalAccountId: null, guestAccountId: null,
    emotions: preservedEmotions, consecutiveHigh: 0, cooldownRounds: 0,
    lockTimestamp: null, forceUnlockedAt: Date.now()
  };
  setTpLock(charId, newLock);

  try {
    var cfg = getCharConfig(charId);
    if (cfg && cfg.topPriority) { cfg.topPriority = false; saveCharConfig(); }
    var toggleEl = document.getElementById('csTopPriorityToggle');
    if (toggleEl) toggleEl.classList.remove('on');
  } catch (e) {}

  if (originalAccountId && originalAccountId !== accountStore.currentAccountId) {
    try {
      var origRaw = localStorage.getItem('ai_app_account_' + originalAccountId);
      if (origRaw) {
        var origData = JSON.parse(origRaw);
        if (origData && origData.charConfig && origData.charConfig[charId]) {
          origData.charConfig[charId].topPriority = false;
          localStorage.setItem('ai_app_account_' + originalAccountId, JSON.stringify(origData));
        }
      }
    } catch (e) {}
  }

  window._tpConfirmFn = null; window._tpCancelFn = null;
  var tpModal = document.getElementById('tpModal'); if (tpModal) tpModal.remove();

  if (originalAccountId && originalAccountId !== accountStore.currentAccountId) {
    saveState();
    var ok = switchAccount(originalAccountId);
    if (ok) { state.currentCharId = charId; reloadUI(false); nav('screen-chat'); showToast(T('chatSettingsToast94cdd5')); }
    else { showToast(T('chatSettingsToast9d5282')); }
  } else {
    if (!state.currentCharId) state.currentCharId = charId;
    showToast(T('chatSettingsToastde1e8a'));
    try { renderChat(); } catch (e) {}
  }
  try { updateTopPrioritySettingsUI(); } catch (e) {}
}

function updateTopPrioritySettingsUI() {
  var extra = document.getElementById('csTopPriorityExtra');
  if (!extra) {
    var toggleEl = document.getElementById('csTopPriorityToggle');
    if (!toggleEl) return;
    var parentRow = toggleEl.closest('.cs-row') || toggleEl.parentElement;
    if (!parentRow) return;
    extra = document.createElement('div'); extra.id = 'csTopPriorityExtra';
    parentRow.parentElement.insertBefore(extra, parentRow.nextSibling);
  }
  var targetCharId = state.currentCharId || _findActiveLockedCharId();
  if (!targetCharId) { extra.innerHTML = ''; return; }
  var lock = getTpLock(targetCharId);
  if (lock && lock.active) {
    var em = lock.emotions || {};
    var emotionDesc = Tf('csEmotionDesc', { anger: em.anger||0, suspicion: em.suspicion||0, trust: em.trust||0, patience: em.patience||0 });
    extra.innerHTML =
      '<div style="margin:8px 16px 0;background:#fef5f5;border:1px solid #f5c6cb;border-radius:10px;padding:12px 14px">' +
        '<div style="font-size:13px;color:#c62828;font-weight:600;margin-bottom:4px">' + T('chatSettingsHtml003b30') + '</div>' +
        '<div style="font-size:11px;color:#888;margin-bottom:8px">' + emotionDesc + '</div>' +
        '<div style="font-size:11px;color:#999;margin-bottom:10px">' + Tf('csCooldownProgress', { n: lock.cooldownRounds||0 }) + '</div>' +
        '<button onclick="forceUnlockTopPriority(\'' + targetCharId + '\')" style="width:100%;padding:10px;border:none;background:#ef5350;color:#fff;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit">' + T('csForceReleaseTop') + '</button>' +
      '</div>';
  } else if (lock && lock.emotions && (lock.emotions.anger > 0 || lock.emotions.suspicion > 0)) {
    var em2 = lock.emotions;
    extra.innerHTML =
      '<div style="margin:8px 16px 0;background:#f5f5f5;border-radius:10px;padding:10px 14px">' +
        '<div style="font-size:11px;color:#888">' + Tf('csCurrentEmotionHigh', { anger: em2.anger||0, suspicion: em2.suspicion||0, n: lock.consecutiveHigh||0 }) + '</div>' +
      '</div>';
  } else {
    extra.innerHTML = '';
  }
}


/* ══════════════════════════════════════════
   ★FC★ Force Control — 全局状态管理
   ══════════════════════════════════════════ */
var FC_STATE_KEY = 'ai_app_fc_state';

function _loadFcState() {
  try { var raw = localStorage.getItem(FC_STATE_KEY); return raw ? JSON.parse(raw) : { locks: {} }; }
  catch (e) { return { locks: {} }; }
}
function _saveFcState(fcState) {
  try { localStorage.setItem(FC_STATE_KEY, JSON.stringify(fcState)); }
  catch (e) { console.error('[FC] save failed', e); }
}
function getFcLock(charId) {
  var fcState = _loadFcState(); return fcState.locks[charId] || null;
}
function setFcLock(charId, lockData) {
  var fcState = _loadFcState();
  if (lockData) { fcState.locks[charId] = lockData; } else { delete fcState.locks[charId]; }
  _saveFcState(fcState);
}

function _findActiveFcLockedCharId() {
  var fcState = _loadFcState(); var locks = fcState.locks || {};
  var keys = Object.keys(locks);
  for (var i = 0; i < keys.length; i++) {
    if (locks[keys[i]] && locks[keys[i]].active === true) return keys[i];
  }
  return null;
}

function isForceControlActive(charId) {
  var cfg = (typeof getCharConfig === 'function') ? getCharConfig(charId) : null;
  if (cfg && cfg.forceControl) {
    var lock = getFcLock(charId);
    if (lock && lock.active) return true;
  }
  return false;
}

function initForceControlForChar(charId) {
  var existing = getFcLock(charId);
  if (existing && existing.active) return;
  setFcLock(charId, {
    active: false,
    emotions: { anger: 0, suspicion: 0, trust: 5, patience: 5 },
    consecutiveHigh: 0,
    cooldownRounds: 0,
    startTime: null,
    maxDuration: 180,
    allowSwitchAccount: true,
    allowSendMessage: false,
    preScreenId: null,
    preCharId: null,
    forceUnlockedAt: null
  });
  console.log('[FC] init:', charId);
}

function clearForceControlForChar(charId) {
  setFcLock(charId, null);
  console.log('[FC] cleared:', charId);
}

function forceUnlockForceControl(explicitCharId) {
  var charId = explicitCharId || null;
  if (!charId && state.currentCharId) charId = state.currentCharId;
  if (!charId) charId = _findActiveFcLockedCharId();
  if (!charId) { showToast(T('chatSettingsToast064e2d')); return; }

  console.log('[FC forceUnlock] charId:', charId);

  var lock = getFcLock(charId);
  var preScreenId = (lock && lock.preScreenId) ? lock.preScreenId : 'screen-chat';
  var preCharId = (lock && lock.preCharId) ? lock.preCharId : charId;

  fcStopEngine();

  var newLock = {
    active: false,
    emotions: (lock && lock.emotions) ? lock.emotions : { anger:0,suspicion:0,trust:5,patience:5 },
    consecutiveHigh: 0, cooldownRounds: 0,
    startTime: null, maxDuration: (lock && lock.maxDuration) || 180,
    allowSwitchAccount: (lock ? lock.allowSwitchAccount : true),
    allowSendMessage: (lock ? lock.allowSendMessage : false),
    preScreenId: null, preCharId: null,
    forceUnlockedAt: Date.now()
  };
  setFcLock(charId, newLock);

  var tpLock = getTpLock(charId);
  if (tpLock && tpLock.active) {
    forceUnlockTopPriority(charId);
  }

  fcHideOverlay();

  state.currentCharId = preCharId;
  window._fcEngineNavigating = true;
  nav(preScreenId);
  window._fcEngineNavigating = false;

  var em = newLock.emotions;
  var emStr = Tf('csEmotionSingle', { anger: em.anger });
  _showFcModal(T('chatSettingsForceReleased'), emStr, T('commonOk'), function() {});

  try { renderChat(); } catch (e) {}
  try { updateForceControlSettingsUI(); } catch (e) {}
  console.log('[FC forceUnlock] DONE');
}

function fcAutoRestore(charId) {
  var lock = getFcLock(charId);
  if (!lock || !lock.active) return;

  console.log('[FC autoRestore] charId:', charId);

  var preScreenId = lock.preScreenId || 'screen-chat';
  var preCharId = lock.preCharId || charId;

  fcStopEngine();

  lock.active = false;
  lock.startTime = null;
  lock.consecutiveHigh = 0;
  lock.cooldownRounds = 0;
  lock.preScreenId = null;
  lock.preCharId = null;
  setFcLock(charId, lock);

  fcHideOverlay();

  state.currentCharId = preCharId;
  window._fcEngineNavigating = true;
  nav(preScreenId);
  window._fcEngineNavigating = false;

  var ch = (state.characters || []).find(function(c) { return c.id === charId; });
  var charName = ch ? ch.name : T('character');
  _showFcModal(T('csCharCalmed'), Tf('csCharCalmedMsg', { name: charName }), T('commonOk'), function(){});

  try { renderChat(); } catch(e) {}
  try { updateForceControlSettingsUI(); } catch(e) {}
}

function updateForceControlSettingsUI() {
  var cfgPanel = document.getElementById('csFcConfigPanel');
  var extra = document.getElementById('csForceControlExtra');
  if (!cfgPanel || !extra) return;

  var targetCharId = state.currentCharId || _findActiveFcLockedCharId();
  if (!targetCharId) { cfgPanel.style.display = 'none'; extra.innerHTML = ''; return; }

  var cfg = (typeof getCharConfig === 'function') ? getCharConfig(targetCharId) : null;
  var fcEnabled = cfg && cfg.forceControl;

  cfgPanel.style.display = fcEnabled ? 'block' : 'none';
  if (fcEnabled) {
    var lock = getFcLock(targetCharId);
    var switchAcct = (lock && lock.allowSwitchAccount !== undefined) ? lock.allowSwitchAccount : true;
    var sendMsg = (lock && lock.allowSendMessage !== undefined) ? lock.allowSendMessage : false;
    var maxDur = (lock && lock.maxDuration !== undefined) ? lock.maxDuration : 180;

    var t1 = document.getElementById('csFcSwitchAcctToggle');
    if (t1) t1.classList.toggle('on', switchAcct);
    var t2 = document.getElementById('csFcSendMsgToggle');
    if (t2) t2.classList.toggle('on', sendMsg);
    var sel = document.getElementById('csFcMaxDuration');
    if (sel) sel.value = String(maxDur);
  }

  var lock = getFcLock(targetCharId);
  if (lock && lock.active) {
    var em = lock.emotions || {};
    var elapsed = lock.startTime ? Math.round((Date.now() - lock.startTime) / 1000) : 0;
    extra.innerHTML =
      '<div style="margin:8px 0 0;background:#fff3e0;border:1px solid #ffe0b2;border-radius:10px;padding:12px 14px">' +
        '<div style="font-size:13px;color:#e65100;font-weight:600;margin-bottom:4px">' + T('chatSettingsHtml0d0337') + '</div>' +
        '<div style="font-size:11px;color:#888;margin-bottom:4px">' + Tf('csEmotionShort', { anger: em.anger||0, suspicion: em.suspicion||0 }) + '</div>' +
        '<div style="font-size:11px;color:#999;margin-bottom:10px">' + Tf('csElapsedCooldown', { secs: elapsed, n: lock.cooldownRounds||0 }) + '</div>' +
        '<button onclick="forceUnlockForceControl(\'' + targetCharId + '\')" style="width:100%;padding:10px;border:none;background:#ef5350;color:#fff;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;font-family:inherit">' + T('csForceRelease') + '</button>' +
      '</div>';
  } else if (lock && lock.emotions && (lock.emotions.anger > 0 || lock.emotions.suspicion > 0)) {
    var em2 = lock.emotions;
    extra.innerHTML =
      '<div style="margin:8px 0 0;background:#f5f5f5;border-radius:10px;padding:10px 14px">' +
        '<div style="font-size:11px;color:#888">' + Tf('csCurrentEmotionHigh', { anger: em2.anger||0, suspicion: em2.suspicion||0, n: lock.consecutiveHigh||0 }) + '</div>' +
      '</div>';
  } else {
    extra.innerHTML = '';
  }
}

function toggleFcOption(field, toggleId) {
  if (!state.currentCharId) return;
  var lock = getFcLock(state.currentCharId);
  if (!lock) { initForceControlForChar(state.currentCharId); lock = getFcLock(state.currentCharId); }
  if (!lock) return;
  lock[field] = !lock[field];
  setFcLock(state.currentCharId, lock);
  document.getElementById(toggleId).classList.toggle('on', lock[field]);
}

function updateFcOption(field, value) {
  if (!state.currentCharId) return;
  var lock = getFcLock(state.currentCharId);
  if (!lock) { initForceControlForChar(state.currentCharId); lock = getFcLock(state.currentCharId); }
  if (!lock) return;
  lock[field] = parseInt(value) || 0;
  setFcLock(state.currentCharId, lock);
}

function _showFcModal(title, message, confirmText, onConfirm) {
  var existing = document.getElementById('fcModal');
  if (existing) existing.remove();

  window._fcModalConfirmFn = onConfirm || null;

  var overlay = document.createElement('div');
  overlay.id = 'fcModal';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:10005;display:flex;align-items:center;justify-content:center;' +
    'background:rgba(0,0,0,.35);backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);animation:fcFadeIn .22s ease';
  overlay.innerHTML =
    '<div style="background:rgba(255,255,255,.92);backdrop-filter:blur(20px);-webkit-backdrop-filter:blur(20px);border-radius:16px;border:1px solid rgba(255,255,255,.5);box-shadow:0 8px 32px rgba(0,0,0,.12);width:calc(100% - 48px);max-width:320px;overflow:hidden">' +
      '<div style="padding:20px 20px 8px;font-size:17px;font-weight:700;text-align:center;color:#111">' + title + '</div>' +
      '<div style="padding:8px 20px 20px;font-size:14px;color:#3a3a3c;line-height:1.6;text-align:center;white-space:pre-line">' + message + '</div>' +
      '<div style="display:flex;border-top:1px solid rgba(0,0,0,.05)">' +
        '<button onclick="if(window._fcModalConfirmFn)window._fcModalConfirmFn();window._fcModalConfirmFn=null;document.getElementById(\'fcModal\')?.remove()" style="flex:1;padding:14px;border:none;background:none;font-size:16px;color:#111;font-weight:600;cursor:pointer;font-family:inherit">' +
          (confirmText || T('commonOk')) +
        '</button>' +
      '</div>' +
    '</div>';

  document.body.appendChild(overlay);
}


/* ══════════════════════════════════════════
   原有功能（保持不变）
   ══════════════════════════════════════════ */

function csNumStep(inputId, delta) {
  var el = document.getElementById(inputId); if (!el) return;
  var val = parseInt(el.value) || 1;
  var min = parseInt(el.min) || 1;
  var max = parseInt(el.max) || 10;
  val = Math.min(max, Math.max(min, val + delta));
  el.value = val;
  var fieldMap = { csReplyMin: 'replyMin', csReplyMax: 'replyMax' };
  var field = fieldMap[inputId];
  if (field) updateCsSetting(field, val);
}

function openChatSettings() {
  if (!state.currentCharId) return;

  // ★ 單聊 / 群聊 分流
  var _isGroup = (typeof isGroupChat === 'function') && isGroupChat(state.currentCharId);
  var singleSec = document.getElementById('csSingleSection');
  var groupSec  = document.getElementById('csGroupSection');
  if (singleSec) singleSec.style.display = _isGroup ? 'none' : 'block';
  if (groupSec)  groupSec.style.display  = _isGroup ? 'block' : 'none';

  if (_isGroup) {
    renderGroupChatSettings(state.currentCharId);
    nav('screen-chat-settings');
    return;
  }

  var cfg = getCharConfig(state.currentCharId);

  document.getElementById('csReplyMin').value = cfg.replyMin;
  document.getElementById('csReplyMax').value = cfg.replyMax;
  document.getElementById('csTimeToggle').classList.toggle('on', !!cfg.timeAwareness);
  document.getElementById('csRecallToggle').classList.toggle('on', !!cfg.charRecall);
  document.getElementById('csMomentsToggle').classList.toggle('on', !!cfg.autoMoments);
  document.getElementById('csMomentsInterval').value = cfg.momentsInterval;
  document.getElementById('csMomentsIntervalVal').textContent = cfg.momentsInterval;
  document.getElementById('csTranslateToggle').classList.toggle('on', !!cfg.translation);
  document.getElementById('csAutoMsgToggle').classList.toggle('on', !!cfg.autoMessage);
  document.getElementById('csAutoMsgInterval').value = cfg.autoMessageInterval;
  document.getElementById('csAutoMsgIntervalVal').textContent = cfg.autoMessageInterval;
  // ★ 場景 C：AI 主動邀請開關
  var invToggle = document.getElementById('csAiTogetherInviteToggle');
  if (invToggle) invToggle.classList.toggle('on', !!cfg.aiTogetherInvite);
  document.getElementById('csChatLang').value = cfg.chatLang || 'zh-CN';

  // ★ CoT
  var cotToggle = document.getElementById('csCoTToggle');
  if (cotToggle) cotToggle.classList.toggle('on', !!cfg.enableCoT);

  document.getElementById('csStickersToggle').classList.toggle('on', !!cfg.useStickers);
  document.getElementById('csForceControlToggle').classList.toggle('on', !!cfg.forceControl);
  document.getElementById('csTopPriorityToggle').classList.toggle('on', !!cfg.topPriority);

  // ★ NEW: 引用信息开关（读取 state 级别，默认 true）
  document.getElementById('csAllowQuoteToggle').classList.toggle('on', state.allowQuote !== false);

  // Schedule Awareness — depends on Time Awareness being on
  var timeOn = !!cfg.timeAwareness;
  var schedOn = !!cfg.scheduleAware;
  var saToggle = document.getElementById('csScheduleAwareToggle');
  var saRow    = document.getElementById('csScheduleAwareRow');
  var saHint   = document.getElementById('csScheduleAwareHint');
  if (saToggle) {
    saToggle.classList.toggle('on', schedOn && timeOn);
    saToggle.classList.toggle('cs-toggle-disabled', !timeOn);
  }
  if (saRow)  saRow.classList.toggle('cs-row-disabled', !timeOn);
  if (saHint) saHint.textContent = timeOn ? '' : T('scheduleAwareRequireTime');

  nav('screen-chat-settings');
  setTimeout(function () {
    updateTopPrioritySettingsUI();
    updateForceControlSettingsUI();
  }, 50);
}

/* ══════════════════════════════════════════
   群聊專屬設定 — 讀寫 state.groupConfig
   ══════════════════════════════════════════ */
function renderGroupChatSettings(groupId) {
  var gcfg = (typeof getGroupConfig === 'function') ? getGroupConfig(groupId) : null;
  if (!gcfg) return;
  var memT = document.getElementById('csGroupMemToggle');
  if (memT) memT.classList.toggle('on', !!gcfg.mountMemories);
  var memRow = document.getElementById('csGroupMemCountRow');
  if (memRow) memRow.style.display = gcfg.mountMemories ? '' : 'none';
  var memSel = document.getElementById('csGroupMemCount');
  if (memSel) memSel.value = String(gcfg.memoryCount || 50);
  var modeSel = document.getElementById('csGroupReplyMode');
  if (modeSel) modeSel.value = gcfg.replyMode || 'all';
}

function toggleGroupMemory() {
  if (!state.currentCharId || typeof getGroupConfig !== 'function') return;
  var gcfg = getGroupConfig(state.currentCharId);
  gcfg.mountMemories = !gcfg.mountMemories;
  var memT = document.getElementById('csGroupMemToggle');
  if (memT) memT.classList.toggle('on', gcfg.mountMemories);
  var memRow = document.getElementById('csGroupMemCountRow');
  if (memRow) memRow.style.display = gcfg.mountMemories ? '' : 'none';
  saveState();
  showToast(gcfg.mountMemories ? T('chatSettingsMemMountOn') : T('chatSettingsMemMountOff'));
}

function setGroupMemoryCount(v) {
  if (!state.currentCharId || typeof getGroupConfig !== 'function') return;
  var gcfg = getGroupConfig(state.currentCharId);
  gcfg.memoryCount = parseInt(v, 10) || 50;
  saveState();
}

function setGroupReplyMode(v) {
  if (!state.currentCharId || typeof getGroupConfig !== 'function') return;
  var gcfg = getGroupConfig(state.currentCharId);
  gcfg.replyMode = v || 'all';
  saveState();
}

/* Schedule Awareness toggle */
function toggleScheduleAware() {
  if (!state.currentCharId) return;
  var cfg = getCharConfig(state.currentCharId);
  if (!cfg.timeAwareness) {
    showToastT('scheduleAwareRequireTime');
    return;
  }
  cfg.scheduleAware = !cfg.scheduleAware;
  var saToggle = document.getElementById('csScheduleAwareToggle');
  if (saToggle) saToggle.classList.toggle('on', cfg.scheduleAware);
  saveCharConfig();
  showToast(cfg.scheduleAware ? (typeof T === 'function' ? T('scheduleAware') : 'Schedule Awareness') + ' ON' : (typeof T === 'function' ? T('scheduleAware') : 'Schedule Awareness') + ' OFF');
}

/* ★ NEW: 引用信息开关 — 存储在 state（账号级别） */
function toggleAllowQuote() {
  state.allowQuote = !(state.allowQuote !== false);
  document.getElementById('csAllowQuoteToggle').classList.toggle('on', state.allowQuote);
  saveState();
  showToast(state.allowQuote ? T('chatSettingsQuoteOn') : T('chatSettingsQuoteOff'));
}

function toggleCsToggle(field, toggleId) {
  if (!state.currentCharId) return;
  var cfg = getCharConfig(state.currentCharId);
  cfg[field] = !cfg[field];
  document.getElementById(toggleId).classList.toggle('on', cfg[field]);
  saveCharConfig();

  if (field === 'autoMessage') {
    cfg.autoMessage ? startAutoMessage(state.currentCharId) : stopAutoMessage(state.currentCharId);
  }
  // ★ 場景 C：AI 主動邀請開關
  if (field === 'aiTogetherInvite') {
    showToast(cfg.aiTogetherInvite ? T('csAiTogetherInviteOn') : T('csAiTogetherInviteOff'));
    if (!cfg.aiTogetherInvite && _autoInviteTimers[state.currentCharId]) {
      clearTimeout(_autoInviteTimers[state.currentCharId]);
      delete _autoInviteTimers[state.currentCharId];
    }
    refreshTogetherInviteTicker();
  }
  if (field === 'autoMoments') {
    cfg.autoMoments ? startAutoMoments(state.currentCharId) : stopAutoMoments(state.currentCharId);
  }
  if (field === 'translation' || field === 'charRecall') {
    if (typeof renderChat === 'function') renderChat();
  }

  // When Time Awareness is toggled, update Schedule Awareness control state
  if (field === 'timeAwareness') {
    var timeOn = !!cfg.timeAwareness;
    var saToggle = document.getElementById('csScheduleAwareToggle');
    var saRow    = document.getElementById('csScheduleAwareRow');
    var saHint   = document.getElementById('csScheduleAwareHint');
    if (!timeOn && cfg.scheduleAware) {
      cfg.scheduleAware = false;
      saveCharConfig();
    }
    if (saToggle) {
      saToggle.classList.toggle('on', !!(cfg.scheduleAware && timeOn));
      saToggle.classList.toggle('cs-toggle-disabled', !timeOn);
    }
    if (saRow)  saRow.classList.toggle('cs-row-disabled', !timeOn);
    if (saHint) saHint.textContent = timeOn ? '' : T('scheduleAwareRequireTime');
  }

  if (field === 'forceControl') {
    if (cfg.forceControl) {
      initForceControlForChar(state.currentCharId);
      showToast(T('chatSettingsToastbf19f6'));
    } else {
      var fcLock = getFcLock(state.currentCharId);
      if (fcLock && fcLock.active) {
        forceUnlockForceControl(state.currentCharId);
      }
      clearForceControlForChar(state.currentCharId);
      showToast(T('chatSettingsToastbb03e3'));
    }
    setTimeout(function () { updateForceControlSettingsUI(); }, 50);
  }

  if (field === 'topPriority') {
    if (cfg.topPriority) {
      initTopPriorityForChar(state.currentCharId);
      showToast(T('chatSettingsToast82821e'));
    } else {
      clearTopPriorityForChar(state.currentCharId);
      showToast(T('chatSettingsToast999b14'));
    }
    setTimeout(function () { updateTopPrioritySettingsUI(); }, 50);
  }

  if (field === 'enableCoT') {
    showToast(cfg.enableCoT ? T('cotEnabledToast') : T('cotDisabledToast'));
  }
}

function updateCsSetting(field, value) {
  if (!state.currentCharId) return;
  var cfg = getCharConfig(state.currentCharId);
  var stringFields = ['chatLang', 'cotLang'];
  if (stringFields.indexOf(field) >= 0) { cfg[field] = value; }
  else { cfg[field] = parseInt(value) || 1; }
  if (field === 'replyMin' && cfg.replyMin > cfg.replyMax) {
    cfg.replyMax = cfg.replyMin; document.getElementById('csReplyMax').value = cfg.replyMax;
  }
  if (field === 'replyMax' && cfg.replyMax < cfg.replyMin) {
    cfg.replyMin = cfg.replyMax; document.getElementById('csReplyMin').value = cfg.replyMin;
  }
  saveCharConfig();
  if (field === 'autoMessageInterval' && cfg.autoMessage) startAutoMessage(state.currentCharId);
  if (field === 'momentsInterval' && cfg.autoMoments) startAutoMoments(state.currentCharId);
}

function clearChatAndMemories() {
  if (!state.currentCharId) return;
  var charId = state.currentCharId;
  var ch = state.characters ? state.characters.find(function (c) { return c.id === charId; }) : null;
  var charName = ch ? (ch.name || 'this character') : 'this character';
  var confirmed = confirm('Clear all data for "' + charName + '"?\n\nThis will delete:\n- All chat messages\n- All memory entries\n- All bookmarked messages\n\nThis action cannot be undone!');
  if (!confirmed) return;
  if (state.chats) state.chats[charId] = [];
  if (state.memories && Array.isArray(state.memories)) {
    state.memories = state.memories.filter(function (m) { return m.charId !== charId; });
  }
  if (state.bookmarks && Array.isArray(state.bookmarks)) {
    state.bookmarks = state.bookmarks.filter(function (b) { return b.charId !== charId; });
  }
  var cfg = getCharConfig(charId);
  cfg.lastSummaryMsgCount = 0; cfg.lastConsolidateCount = 0;
  saveState();
  try { if (typeof renderChat === 'function') renderChat(); } catch (e) {}
  try { if (typeof renderMemoryList === 'function') renderMemoryList(); } catch (e) {}
  try { if (typeof renderCfgCharMemories === 'function') renderCfgCharMemories(); } catch (e) {}
  showToast(T('deleted'));
}

/* ── 場景 C：AI 主動發起 Together ── */
var _autoInviteTimers = {};   // charId -> timeout（心情低落後延後嘗試）

function _csSendAutoMessage(charId) {
  if (state.currentCharId !== charId) return;
  if (typeof triggerResponse !== 'function') return;
  window.__autoMessageTrigger = true;
  try {
    var p = triggerResponse();
    if (p && typeof p.finally === 'function') {
      p.finally(function () {
        setTimeout(function () { window.__autoMessageTrigger = false; }, 2000);
      });
    } else {
      setTimeout(function () { window.__autoMessageTrigger = false; }, 60000);
    }
  } catch (e) {
    window.__autoMessageTrigger = false;
  }
}

/**
 * 嘗試讓角色主動發一張 Together 邀請卡片。
 * 所有判斷（開關 / 冷卻 / 心情低落 / 久沒回覆 / 機率）都在 together-bridge 裡，
 * 這裡只負責呼叫並把結果交給呼叫端決定要不要退回一般自動訊息。
 * @param {string} charId
 * @param {string} [trigger] 'mood'（心情低落）｜省略 = 讓 bridge 自動判斷
 * @returns {Promise|null} bridge 不存在時回 null
 */
function _csTryTogetherInvite(charId, trigger) {
  try {
    var bridge = window.TogetherBridge || window.togetherBridge;
    if (!bridge || typeof bridge.maybeInviteTogether !== 'function') return null;
    return bridge.maybeInviteTogether({ charId: charId, trigger: trigger || '' });
  } catch (e) {
    return null;
  }
}

/* ── AI 主動邀請的獨立節奏（不受「自動發消息」開關影響）── */
var TOGETHER_INVITE_TICK_MS = 30 * 60 * 1000;   // 每 30 分鐘看一次要不要邀請
var _togetherInviteTicker = null;

function startTogetherInviteTicker() {
  if (_togetherInviteTicker) return;
  _togetherInviteTicker = setInterval(function () {
    try {
      var cid = state && state.currentCharId;
      if (!cid) return;
      var p = _csTryTogetherInvite(cid, '');
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }, TOGETHER_INVITE_TICK_MS);
}

function stopTogetherInviteTicker() {
  if (_togetherInviteTicker) { clearInterval(_togetherInviteTicker); _togetherInviteTicker = null; }
}

/** 有任何角色開啟「AI 主動邀請」就讓 ticker 跑著，全部關掉就停 */
function refreshTogetherInviteTicker() {
  var any = false;
  try {
    any = (state.characters || []).some(function (ch) {
      return !!(ch && ch.id && getCharConfig(ch.id).aiTogetherInvite);
    });
  } catch (e) { any = false; }
  if (any) startTogetherInviteTicker(); else stopTogetherInviteTicker();
  return any;
}


/** 心情低落後延後幾分鐘再邀請（讓角色像「想了一下才開口」） */
function _csScheduleMoodInvite(charId, delayMs) {
  if (!charId) return;
  if (_autoInviteTimers[charId]) clearTimeout(_autoInviteTimers[charId]);
  var wait = (typeof delayMs === 'number' && delayMs >= 0) ? delayMs : (3 * 60 * 1000);
  _autoInviteTimers[charId] = setTimeout(function () {
    delete _autoInviteTimers[charId];
    try {
      var cfg = getCharConfig(charId);
      if (!cfg || !cfg.aiTogetherInvite) return;
      var p = _csTryTogetherInvite(charId, 'mood');
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) {}
  }, Math.max(5000, wait));
}

// mood.js 記下一筆低落心情 → 排一次主動邀請（3–7 分鐘後）
window.addEventListener('mood:log', function (ev) {
  try {
    var entry = ev && ev.detail;
    if (!entry || typeof state === 'undefined' || !state || !state.currentCharId) return;
    if (entry.charId && entry.charId !== state.currentCharId) return;
    var low = (typeof moodIsLow === 'function') ? moodIsLow(entry) : false;
    if (!low) return;
    var cfg = getCharConfig(state.currentCharId);
    if (!cfg || !cfg.aiTogetherInvite) return;
    _csScheduleMoodInvite(state.currentCharId, 3 * 60 * 1000 + Math.floor(Math.random() * 4 * 60 * 1000));
  } catch (e) {}
});

function startAutoMessage(charId) {
  stopAutoMessage(charId);
  var cfg = getCharConfig(charId); if (!cfg.autoMessage) return;
  var intervalMs = (cfg.autoMessageInterval || 10) * 60 * 1000;
  _autoMsgTimers[charId] = setInterval(function () {
    if (state.currentCharId !== charId) return;

    // ★ 場景 C：先看角色要不要主動邀請一起用 Together；成功發卡片就取代這一輪的文字訊息
    var inviteP = _csTryTogetherInvite(charId, '');
    if (inviteP && typeof inviteP.then === 'function') {
      inviteP.then(function (res) {
        if (res && res.ok) return;
        _csSendAutoMessage(charId);
      }, function () { _csSendAutoMessage(charId); });
      return;
    }
    _csSendAutoMessage(charId);
  }, intervalMs);
}

function stopAutoMessage(charId) {
  if (_autoMsgTimers[charId]) { clearInterval(_autoMsgTimers[charId]); delete _autoMsgTimers[charId]; }
}
function restartAutoMessageTimer(charId) {
  var cfg = getCharConfig(charId);
  cfg.autoMessage ? startAutoMessage(charId) : stopAutoMessage(charId);
  // ★ 場景 C：主動邀請有自己的節奏（開著才跑），與自動發消息互不影響
  refreshTogetherInviteTicker();
}
function startAutoMoments(charId) {
  stopAutoMoments(charId);
  var cfg = getCharConfig(charId); if (!cfg.autoMoments) return;
  var intervalMs = (cfg.momentsInterval || 6) * 60 * 60 * 1000;
  _autoMomentsTimers[charId] = setInterval(function () {
    if (typeof generateAndPostCharMoment === 'function') generateAndPostCharMoment(charId);
  }, intervalMs);
}
function stopAutoMoments(charId) {
  if (_autoMomentsTimers[charId]) { clearInterval(_autoMomentsTimers[charId]); delete _autoMomentsTimers[charId]; }
}
function forceSendMoment() {
  if (!state.currentCharId) return;
  if (_forceMomentBusy) { showToast(T('csGenerating') || 'Generating...'); return; }
  _forceMomentBusy = true;
  if (typeof generateAndPostCharMoment === 'function') {
    var p = generateAndPostCharMoment(state.currentCharId);
    if (p && typeof p.finally === 'function') { p.finally(function () { _forceMomentBusy = false; }); }
    else { _forceMomentBusy = false; }
  } else { showToast(T('error')); _forceMomentBusy = false; }
  var cfg = getCharConfig(state.currentCharId);
  if (cfg.autoMoments) startAutoMoments(state.currentCharId);
}
function restartAllAutoMoments() {
  (state.characters || []).forEach(function (ch) {
    var cfg = getCharConfig(ch.id);
    if (cfg.autoMoments) startAutoMoments(ch.id);
  });
}

/* ══════════════════════════════════════════
   CoT 自定义思维提示词编辑
   ══════════════════════════════════════════ */
function editCotPrompt() {
  if (!state.currentCharId) return;
  var cfg = getCharConfig(state.currentCharId);
  var current = cfg.cotPrompt || '';

  var overlay = document.createElement('div');
  overlay.className = 'modern-modal-overlay';
  overlay.innerHTML =
    '<div class="modern-modal">' +
      '<div class="modern-modal-header">' +
        '<div class="modern-modal-title">' + T('cotPromptModalTitle') + '</div>' +
        '<div class="modern-modal-subtitle">' + T('cotPromptModalSub') + '</div>' +
      '</div>' +
      '<div class="modern-modal-body">' +
        '<textarea class="modern-modal-input modern-modal-textarea" id="_cotPromptInput" placeholder="' + T('cotPromptPlaceholder') + '" style="min-height:160px"></textarea>' +
      '</div>' +
      '<div class="modern-modal-buttons">' +
        '<button class="modern-modal-btn modern-modal-btn-primary" id="_cotPromptSave">' + T('save') + '</button>' +
        '<button class="modern-modal-btn modern-modal-btn-secondary" id="_cotPromptCancel">' + T('cancel') + '</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(overlay);
  setTimeout(function () { overlay.classList.add('show'); }, 10);

  var input = overlay.querySelector('#_cotPromptInput');
  input.value = current;
  setTimeout(function () { input.focus(); }, 300);

  function close() {
    overlay.classList.remove('show');
    setTimeout(function () { overlay.remove(); }, 250);
  }

  overlay.querySelector('#_cotPromptSave').onclick = function () {
    cfg.cotPrompt = input.value.trim();
    saveCharConfig();
    close();
    showToast(cfg.cotPrompt ? T('cotPromptSaved') : T('cotPromptReset'));
  };
  overlay.querySelector('#_cotPromptCancel').onclick = close;
  overlay.onclick = function (e) { if (e.target === overlay) close(); };
}

window.editCotPrompt = editCotPrompt;

// ═══════ 全局导出 ═══════
window.openChatSettings = openChatSettings;
// ★ 群聊專屬設定
window.getGroupConfig = getGroupConfig;
window.renderGroupChatSettings = renderGroupChatSettings;
window.toggleGroupMemory = toggleGroupMemory;
window.setGroupMemoryCount = setGroupMemoryCount;
window.setGroupReplyMode = setGroupReplyMode;
window.toggleCsToggle = toggleCsToggle;
window.updateCsSetting = updateCsSetting;
window.clearChatAndMemories = clearChatAndMemories;
window.startAutoMessage = startAutoMessage;
window.stopAutoMessage = stopAutoMessage;
window.restartAutoMessageTimer = restartAutoMessageTimer;
// ★ 場景 C：AI 主動發起 Together
window._csSendAutoMessage = _csSendAutoMessage;
window._csTryTogetherInvite = _csTryTogetherInvite;
window._csScheduleMoodInvite = _csScheduleMoodInvite;
window.startTogetherInviteTicker = startTogetherInviteTicker;
window.stopTogetherInviteTicker = stopTogetherInviteTicker;
window.refreshTogetherInviteTicker = refreshTogetherInviteTicker;
window.startAutoMoments = startAutoMoments;
window.stopAutoMoments = stopAutoMoments;
window.forceSendMoment = forceSendMoment;
window.restartAllAutoMoments = restartAllAutoMoments;
window.csNumStep = csNumStep;

// TP exports
window.getTpLock = getTpLock;
window.setTpLock = setTpLock;
window.isTopPriorityActive = isTopPriorityActive;
window.isCharTpLocked = isCharTpLocked;
window.initTopPriorityForChar = initTopPriorityForChar;
window.clearTopPriorityForChar = clearTopPriorityForChar;
window.forceUnlockTopPriority = forceUnlockTopPriority;
window.updateTopPrioritySettingsUI = updateTopPrioritySettingsUI;
window._findActiveLockedCharId = _findActiveLockedCharId;

// ★FC★ exports
window.getFcLock = getFcLock;
window.setFcLock = setFcLock;
window.isForceControlActive = isForceControlActive;
window.initForceControlForChar = initForceControlForChar;
window.clearForceControlForChar = clearForceControlForChar;
window.forceUnlockForceControl = forceUnlockForceControl;
window.fcAutoRestore = fcAutoRestore;
window.updateForceControlSettingsUI = updateForceControlSettingsUI;
window.toggleFcOption = toggleFcOption;
window.updateFcOption = updateFcOption;
window._findActiveFcLockedCharId = _findActiveFcLockedCharId;

// ★ NEW: Allow Quote export
window.toggleAllowQuote = toggleAllowQuote;

// Schedule Awareness export
window.toggleScheduleAware = toggleScheduleAware;