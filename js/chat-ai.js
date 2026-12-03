// ========== chat-ai.js ==========
// triggerResponse, _triggerSingleResponse, _triggerGroupResponse
// ★★★ Top Priority + Force Control 情绪检测 ★★★
// ★★★ + FTM 记忆写入 ★★★

// ═══════════════════════════════════════════
//  收集该角色参与的所有已结束 Meeting 历史
//  ★ 每个 meeting 卡片算作「一条消息」
//  ★ 单条最多保留 3000 字，超出截断
// ═══════════════════════════════════════════
function _collectMeetingHistoryForChar(charId) {
  var result = [];
  var ch = state.characters.find(function(c) { return c.id === charId; });
  var chName = ch ? ch.name : '角色';
  var MAX_CHARS = 3000;   // ★ 每个 meeting 最多保留的字数

   var sessions = (state.meetings || []).filter(function(s) {
    return s.status === 'ended'
        && s._memoryWritten === true        // ★ 新增：只取已写入记忆库的
        && s.charIds
        && s.charIds.indexOf(charId) >= 0;
  });

  sessions.forEach(function(s) {
    var sName = s.name || '未命名见面';
    var lines = [];
    var lastTs = 0;
    var firstTs = 0;

    (s.history || []).forEach(function(e) {
      if (e.role === 'system') return;
      var ts = e.timestamp || 0;
      if (ts > 0) {
        if (firstTs === 0) firstTs = ts;
        if (ts > lastTs) lastTs = ts;
      }

      if (e.role === 'user') {
        lines.push('用户：' + (e.content || ''));
      } else if (e.role === 'char') {
        if (e.charId === charId) {
          lines.push(chName + '：' + (e.content || ''));
        } else {
          lines.push('[' + (e.charName || '其他角色') + ']：' + (e.content || ''));
        }
      }
    });

    if (lines.length === 0) return;

    // ★ 合并整个 session 为一条文本
    var fullText = lines.join('\n');

    // ★ 超出截断
    if (fullText.length > MAX_CHARS) {
      fullText = fullText.slice(0, MAX_CHARS) +
        '\n\n...（此见面记录共 ' + lines.length + ' 条对话，' +
        (lines.join('\n').length) + ' 字，此处已截断，只展示前 ' +
        MAX_CHARS + ' 字）';
    }

    result.push({
      role: 'system',
      content: '[见面「' + sName + '」的记录]\n' + fullText,
      timestamp: lastTs || firstTs || Date.now()
    });
  });

  return result;
}

/* ══════════════════════════════════════════
   TOP PRIORITY — 情绪解析 & 评估 & 执行
   ══════════════════════════════════════════ */

function _parseEmotions(rawReply) {
  if (!rawReply) return null;
  var match = rawReply.match(/【情绪】\s*([\s\S]*?)(?=【|$)/);
  if (!match) return null;
  var text = match[1].trim();
  var emotions = { anger: 0, suspicion: 0, trust: 5, patience: 5 };
  var pairs = text.split(/[,，\s\n]+/);
  pairs.forEach(function (pair) {
    var kv = pair.split(/[:：]/);
    if (kv.length >= 2) {
      var key = kv[0].trim().toLowerCase();
      var val = parseInt(kv[1].trim());
      if (!isNaN(val) && emotions.hasOwnProperty(key)) {
        emotions[key] = Math.max(0, Math.min(10, val));
      }
    }
  });
  console.log('[TP/FC] 解析情绪:', JSON.stringify(emotions));
  return emotions;
}

function _evaluateTopPriority(charId, emotions) {
  if (!emotions) return;
  if (typeof getTpLock !== 'function' || typeof setTpLock !== 'function') return;
  var cfg = (typeof getCharConfig === 'function') ? getCharConfig(charId) : null;
  var tpEnabled = cfg && cfg.topPriority;
  var lock = getTpLock(charId);
  if (lock && lock.forceUnlockedAt) { var elapsed = Date.now() - lock.forceUnlockedAt; if (elapsed < 5000) return; }
  if (!tpEnabled && (!lock || !lock.active)) return;
  if (!lock) { lock = { active: false, originalAccountId: null, guestAccountId: null, emotions: { anger:0,suspicion:0,trust:5,patience:5 }, consecutiveHigh: 0, cooldownRounds: 0, lockTimestamp: null, forceUnlockedAt: null }; }
  lock.emotions = emotions;
  if (lock.active) {
    if (emotions.anger <= 3 && emotions.suspicion <= 3) { lock.cooldownRounds = (lock.cooldownRounds || 0) + 1; if (lock.cooldownRounds >= 3) { setTpLock(charId, lock); _showTpRestoreNotice(charId); return; } } else { lock.cooldownRounds = 0; }
    setTpLock(charId, lock);
  } else {
    var isHigh = emotions.anger >= 7 || emotions.suspicion >= 7;
    if (isHigh) { lock.consecutiveHigh = (lock.consecutiveHigh || 0) + 1; if (lock.consecutiveHigh >= 2) { lock.active = true; lock.originalAccountId = accountStore.currentAccountId; lock.lockTimestamp = Date.now(); lock.cooldownRounds = 0; lock.forceUnlockedAt = null; setTpLock(charId, lock); _executeTopPriorityKick(charId); return; } }
    else { lock.consecutiveHigh = Math.max(0, (lock.consecutiveHigh||0)-1); }
    setTpLock(charId, lock);
  }
  if (typeof renderChat === 'function') { try { renderChat(); } catch(e) {} }
}

function _executeTopPriorityKick(charId) {
  var ch = state.characters.find(function (c) { return c.id === charId; }); var charName = ch ? ch.name : '角色';

  // ★★★ FTM: 顶号触发时写入 FTM 记忆 ★★★
  if (typeof saveMemoryEntry === 'function') {
    var lock = getTpLock(charId);
    var em = (lock && lock.emotions) ? lock.emotions : {};
    saveMemoryEntry(charId, 'ftm', '顶号事件: ' + charName,
      charName + ' 因情绪异常触发顶号（愤怒:' + (em.anger||'?') + ' 怀疑:' + (em.suspicion||'?') + '）。用户被切换到备用账号。');
  }

  var accounts = getAllAccounts(); var guestAcct = null;
  for (var i = 0; i < accounts.length; i++) { if (accounts[i].id !== accountStore.currentAccountId && accounts[i].name === '备用账号') { guestAcct = accounts[i]; break; } }
  if (!guestAcct) { guestAcct = createAccount('备用账号', null); }
  var freshLock = getTpLock(charId); if (freshLock) { freshLock.guestAccountId = guestAcct.id; setTpLock(charId, freshLock); }
  _tpCopyCharToAccount(charId, guestAcct.id); var _guestId = guestAcct.id;
  _showTpModal('角色情绪异常', charName + ' 情绪不稳定，已将你切换到备用账号。', '切换到备用账号', function () { saveState(); var ok = switchAccount(_guestId); if (ok) { reloadUI(false); state.currentCharId = charId; nav('screen-chat'); showToast('已切换到备用账号'); } else { showToast('切换失败'); } });
}

function _tpCopyCharToAccount(charId, targetAccountId) {
  var ch = state.characters.find(function (c) { return c.id === charId; }); if (!ch) return;
  var targetData = null; try { var raw = localStorage.getItem('ai_app_account_' + targetAccountId); targetData = raw ? JSON.parse(raw) : null; } catch (e) {}
  if (!targetData) { targetData = { apis: JSON.parse(JSON.stringify(state.apis||[])), activeApiId: state.activeApiId, characters: [], chats: {}, worldbooks: [], stickers: [], unread: {}, lang: state.lang||'en', userProfile: { name: '访客', avatar: null }, masks: [], memories: [], charConfig: {}, phoneData: {}, bookmarks: [], groups: [], moments: [], replyPrompt: state.replyPrompt, drawerFilter: 'all', drawerSort: 'recent', imsgTab: 'messages' }; }
  if (!Array.isArray(targetData.characters)) targetData.characters = []; if (!targetData.chats) targetData.chats = {}; if (!targetData.charConfig) targetData.charConfig = {};
  if (!Array.isArray(targetData.apis) || !targetData.apis.length) { targetData.apis = JSON.parse(JSON.stringify(state.apis||[])); targetData.activeApiId = state.activeApiId; }
  var exists = false; for (var i = 0; i < targetData.characters.length; i++) { if (targetData.characters[i].id === charId) { exists = true; break; } }
  if (!exists) targetData.characters.push(JSON.parse(JSON.stringify(ch)));
  targetData.chats[charId] = []; var cfg = state.charConfig[charId]; if (cfg) targetData.charConfig[charId] = JSON.parse(JSON.stringify(cfg));
  try { localStorage.setItem('ai_app_account_' + targetAccountId, JSON.stringify(targetData)); } catch(e) {}
}

function _showTpRestoreNotice(charId) {
  var ch = state.characters.find(function (c) { return c.id === charId; }); var charName = ch ? ch.name : '角色';

  // ★★★ FTM: 顶号恢复时写入 FTM 记忆 ★★★
  if (typeof saveMemoryEntry === 'function') {
    saveMemoryEntry(charId, 'ftm', '顶号恢复: ' + charName,
      charName + ' 的情绪已恢复正常，顶号状态解除。');
  }

  _showTpModal('角色已冷静', charName + ' 的情绪已恢复。', '切回主号', function () { var freshLock = getTpLock(charId); var originalAccountId = freshLock ? freshLock.originalAccountId : null; if (freshLock) { freshLock.active = false; freshLock.consecutiveHigh = 0; freshLock.cooldownRounds = 0; freshLock.lockTimestamp = null; setTpLock(charId, freshLock); } if (originalAccountId && originalAccountId !== accountStore.currentAccountId) { saveState(); var ok = switchAccount(originalAccountId); if (ok) { reloadUI(false); state.currentCharId = charId; nav('screen-chat'); showToast('已切回主号'); } else { showToast('切回失败'); } } else { showToast('已恢复正常'); if (typeof renderChat === 'function') renderChat(); } }, '继续对话', function () { showToast('可随时手动切回'); });
}


/* ★★★ UI 美化 — 顶号弹窗（灰白简约，无 Emoji） ★★★ */

function _showTpModal(title, message, confirmText, onConfirm, cancelText, onCancel) {
  var existing = document.getElementById('tpModal');
  if (existing) existing.remove();
  window._tpConfirmFn = null;
  window._tpCancelFn = null;

  var overlay = document.createElement('div');
  overlay.id = 'tpModal';
  overlay.style.cssText =
    'position:fixed;inset:0;z-index:10000;' +
    'display:flex;align-items:center;justify-content:center;' +
    'background:rgba(0,0,0,.3);' +
    'backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);' +
    'animation:modalIn .22s ease;';

  var hasCancel = !!cancelText;
  var actionsHtml = '';

  if (hasCancel) {
    actionsHtml =
      '<div style="display:flex;border-top:1px solid #e0e0e0">' +
        '<button onclick="if(window._tpCancelFn)window._tpCancelFn();window._tpConfirmFn=null;window._tpCancelFn=null;document.getElementById(\'tpModal\')?.remove()"' +
          ' style="flex:1;padding:14px;border:none;background:none;font-size:15px;color:#888;cursor:pointer;font-family:inherit;border-right:1px solid #e0e0e0;transition:background .12s"' +
          ' onmousedown="this.style.background=\'#f5f5f5\'" onmouseup="this.style.background=\'none\'">' +
          (cancelText || '取消') +
        '</button>' +
        '<button onclick="if(window._tpConfirmFn)window._tpConfirmFn();window._tpConfirmFn=null;window._tpCancelFn=null;document.getElementById(\'tpModal\')?.remove()"' +
          ' style="flex:1;padding:14px;border:none;background:none;font-size:15px;color:#333;font-weight:600;cursor:pointer;font-family:inherit;transition:background .12s"' +
          ' onmousedown="this.style.background=\'#f5f5f5\'" onmouseup="this.style.background=\'none\'">' +
          (confirmText || '确认') +
        '</button>' +
      '</div>';
  } else {
    actionsHtml =
      '<div style="display:flex;border-top:1px solid #e0e0e0">' +
        '<button onclick="if(window._tpConfirmFn)window._tpConfirmFn();window._tpConfirmFn=null;window._tpCancelFn=null;document.getElementById(\'tpModal\')?.remove()"' +
          ' style="flex:1;padding:14px;border:none;background:none;font-size:15px;color:#333;font-weight:600;cursor:pointer;font-family:inherit;transition:background .12s"' +
          ' onmousedown="this.style.background=\'#f5f5f5\'" onmouseup="this.style.background=\'none\'">' +
          (confirmText || '确认') +
        '</button>' +
      '</div>';
  }

  overlay.innerHTML =
    '<div style="' +
      'background:#fff;' +
      'border-radius:10px;' +
      'box-shadow:0 4px 20px rgba(0,0,0,.10);' +
      'width:calc(100% - 48px);max-width:360px;overflow:hidden' +
    '">' +
      '<div style="padding:20px 24px 8px;font-size:16px;font-weight:700;text-align:center;color:#333">' +
        title +
      '</div>' +
      '<div style="padding:8px 24px 20px;font-size:14px;color:#555;line-height:1.6;text-align:center;white-space:pre-line">' +
        message +
      '</div>' +
      actionsHtml +
    '</div>';

  window._tpConfirmFn = onConfirm || null;
  window._tpCancelFn = onCancel || null;
  document.body.appendChild(overlay);
}


/* ══════════════════════════════════════════
   ★FC★ FORCE CONTROL — 情绪评估 & 执行
   ══════════════════════════════════════════ */

function _evaluateForceControl(charId, emotions) {
  if (!emotions) return;
  if (typeof getFcLock !== 'function' || typeof setFcLock !== 'function') return;
  var cfg = (typeof getCharConfig === 'function') ? getCharConfig(charId) : null;
  var fcEnabled = cfg && cfg.forceControl;
  var lock = getFcLock(charId);
  if (lock && lock.forceUnlockedAt) { var elapsed = Date.now() - lock.forceUnlockedAt; if (elapsed < 5000) { console.log('[FC] 跳过评估：强制解除后 ' + Math.round(elapsed) + 'ms'); return; } }
  if (!fcEnabled && (!lock || !lock.active)) return;
  if (typeof isCharTpLocked === 'function' && isCharTpLocked(charId)) { console.log('[FC] 跳过评估：Top Priority 正在顶号'); return; }
  if (!lock) { lock = { active: false, emotions: { anger:0,suspicion:0,trust:5,patience:5 }, consecutiveHigh: 0, cooldownRounds: 0, startTime: null, maxDuration: 180, allowSwitchAccount: true, allowSendMessage: false, preScreenId: null, preCharId: null, forceUnlockedAt: null }; }
  lock.emotions = emotions;
  if (lock.active) {
    if (emotions.anger <= 3 && emotions.suspicion <= 3) { lock.cooldownRounds = (lock.cooldownRounds || 0) + 1; if (lock.cooldownRounds >= 3) { setFcLock(charId, lock); if (typeof fcAutoRestore === 'function') fcAutoRestore(charId); return; } } else { lock.cooldownRounds = 0; }
    setFcLock(charId, lock);
  } else {
    var isHigh = emotions.anger >= 7 || emotions.suspicion >= 7;
    if (isHigh) { lock.consecutiveHigh = (lock.consecutiveHigh || 0) + 1; if (lock.consecutiveHigh >= 2) { lock.active = true; lock.startTime = Date.now(); lock.cooldownRounds = 0; lock.forceUnlockedAt = null; var activeScreen = document.querySelector('.screen.active'); lock.preScreenId = activeScreen ? activeScreen.id : 'screen-chat'; lock.preCharId = state.currentCharId; setFcLock(charId, lock); _executeForceControl(charId); return; } }
    else { lock.consecutiveHigh = Math.max(0, (lock.consecutiveHigh || 0) - 1); }
    setFcLock(charId, lock);
  }
}

function _executeForceControl(charId) {
  var ch = (state.characters || []).find(function(c) { return c.id === charId; });
  var charName = ch ? ch.name : '角色';
  console.log('[FC] 执行强控 | char:', charName);

  // ★★★ FTM: 强控触发时写入 FTM 记忆 ★★★
  if (typeof saveMemoryEntry === 'function') {
    var lock = getFcLock(charId);
    var em = (lock && lock.emotions) ? lock.emotions : {};
    saveMemoryEntry(charId, 'ftm', '强控事件: ' + charName,
      charName + ' 因情绪激动触发强控（愤怒:' + (em.anger||'?') + ' 怀疑:' + (em.suspicion||'?') + '），开始控制用户账号。');
  }

  if (typeof fcShowOverlay === 'function') { fcShowOverlay(charName); }
  else { console.error('[FC] fcShowOverlay not found!'); window._fcNavigationLocked = true; }
  window._fcEngineStarted = false;
  _showFcActivationModal(charName, function() {
    if (!window._fcEngineStarted) { window._fcEngineStarted = true; if (window._fcAutoStartTimer) { clearTimeout(window._fcAutoStartTimer); window._fcAutoStartTimer = null; } fcStartEngine(charId); }
  });
  window._fcAutoStartTimer = setTimeout(function() { window._fcAutoStartTimer = null; if (!window._fcEngineStarted) { window._fcEngineStarted = true; var modal = document.getElementById('fcModal'); if (modal) modal.remove(); console.log('[FC] 自动启动引擎（3秒超时）'); fcStartEngine(charId); } }, 3000);
}


/* ★★★ UI 美化 — 强控激活弹窗 ★★★ */

function _showFcActivationModal(charName, onConfirm) {
  var existing = document.getElementById('fcModal');
  if (existing) existing.remove();
  window._fcActivationConfirmFn = onConfirm || null;

  var lockSvg =
    '<svg style="width:32px;height:32px;display:block;margin:0 auto 8px" viewBox="0 0 24 24" ' +
      'fill="none" stroke="#333" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' +
      '<rect x="3" y="11" width="18" height="11" rx="2.5"/>' +
      '<path d="M7 11V7a5 5 0 0 1 10 0v4"/>' +
    '</svg>';

  var modal = document.createElement('div');
  modal.id = 'fcModal';
  modal.style.cssText =
    'position:fixed;inset:0;z-index:99997;' +
    'display:flex;align-items:center;justify-content:center;' +
    'background:rgba(0,0,0,.3);' +
    'backdrop-filter:blur(4px);-webkit-backdrop-filter:blur(4px);' +
    'animation:fcFadeIn .25s ease;';

  modal.innerHTML =
    '<div style="' +
      'background:#fff;' +
      'border-radius:10px;' +
      'box-shadow:0 4px 20px rgba(0,0,0,.10);' +
      'width:calc(100% - 48px);max-width:360px;overflow:hidden' +
    '">' +
      '<div style="padding:24px 24px 8px;text-align:center">' +
        lockSvg +
        '<div style="font-size:16px;font-weight:700;color:#333">账号被控制</div>' +
      '</div>' +
      '<div style="padding:8px 24px 24px;font-size:14px;color:#555;line-height:1.6;text-align:center;white-space:pre-line">' +
        charName + ' 正在查看你的账号...\n你暂时无法操作界面。' +
      '</div>' +
      '<div style="display:flex;border-top:1px solid #e0e0e0">' +
        '<button onclick="if(window._fcActivationConfirmFn)window._fcActivationConfirmFn();window._fcActivationConfirmFn=null;document.getElementById(\'fcModal\')?.remove()"' +
          ' style="flex:1;padding:14px;border:none;background:none;font-size:15px;color:#333;font-weight:600;cursor:pointer;font-family:inherit;transition:background .12s"' +
          ' onmousedown="this.style.background=\'#f5f5f5\'" onmouseup="this.style.background=\'none\'">我知道了</button>' +
      '</div>' +
    '</div>';

  document.body.appendChild(modal);
}


/* ══════════════════════════════════════════
   ★FC★ Force Control 操作引擎
   ★★★ + FTM 记忆写入 ★★★
   ══════════════════════════════════════════ */
var _fcActionQueue = [];
var _fcActionTimer = null;
var _fcTimeoutTimer = null;
var _fcEngineCharId = null;
var _fcActionIndex = 0;


function fcStartEngine(charId) {
  _fcEngineCharId = charId;
  _fcActionIndex = 0;
  window._fcEngineRunning = true;
  _fcActionQueue = _fcGenerateActions(charId);
  console.log('[FC Engine] 启动，共', _fcActionQueue.length, '个操作（单轮模式）');

  var lock = (typeof getFcLock === 'function') ? getFcLock(charId) : null;
  var maxDur = (lock && lock.maxDuration) ? lock.maxDuration : 180;
  if (maxDur > 0) {
    _fcTimeoutTimer = setTimeout(function() {
      console.log('[FC Engine] 超时自动解除 (' + maxDur + 's)');
      if (typeof forceUnlockForceControl === 'function') forceUnlockForceControl(charId);
    }, maxDur * 1000);
  }

  _fcActionTimer = setTimeout(_fcExecuteNext, 800);
}

function fcStopEngine() {
  if (_fcActionTimer) { clearTimeout(_fcActionTimer); _fcActionTimer = null; }
  if (_fcTimeoutTimer) { clearTimeout(_fcTimeoutTimer); _fcTimeoutTimer = null; }
  if (window._fcAutoStartTimer) { clearTimeout(window._fcAutoStartTimer); window._fcAutoStartTimer = null; }
  _fcActionQueue = [];
  _fcActionIndex = 0;
  _fcEngineCharId = null;
  window._fcEngineNavigating = false;
  window._fcEngineStarted = false;
  window._fcEngineRunning = false;
  console.log('[FC Engine] 已停止');
}


function _fcUnlockedNav(screenId) {
  var wasLocked = window._fcNavigationLocked;
  var wasEngineNav = window._fcEngineNavigating;

  window._fcNavigationLocked = false;
  window._fcEngineNavigating = true;

  try {
    nav(screenId);
    console.log('[FC Engine] _fcUnlockedNav OK:', screenId);
  } catch (e) {
    console.warn('[FC Engine] nav() threw, fallback to DOM:', e.message);
    document.querySelectorAll('.screen').forEach(function(s) { s.classList.remove('active'); });
    var target = document.getElementById(screenId);
    if (target) target.classList.add('active');
    try {
      if (screenId === 'screen-chat' && typeof renderChat === 'function') renderChat();
      if (screenId === 'screen-settings' && typeof renderSettings === 'function') renderSettings();
      if (screenId === 'screen-imessage' && typeof switchImsgTab === 'function') switchImsgTab(state.imsgTab || 'messages', true);
    } catch (re) {}
  }

  window._fcNavigationLocked = wasLocked;
  window._fcEngineNavigating = wasEngineNav;
}


function _fcExecuteNext() {
  if (!_fcEngineCharId) return;
  var lock = (typeof getFcLock === 'function') ? getFcLock(_fcEngineCharId) : null;
  if (!lock || !lock.active) { fcStopEngine(); return; }

  if (_fcActionIndex >= _fcActionQueue.length) {
    console.log('[FC Engine] 本轮操作已完成，共执行', _fcActionQueue.length, '个动作');
    fcUpdateActionLog('本轮操作已结束');
    window._fcEngineRunning = false;
    return;
  }

  var action = _fcActionQueue[_fcActionIndex];
  _fcActionIndex++;

  console.log('[FC Engine] 动作 #' + _fcActionIndex + '/' + _fcActionQueue.length + ':',
    action.type, action.text || action.label || action.charName || '');

  _fcPerformAction(action, function() {
    var delay = action.delay || 1500;
    _fcActionTimer = setTimeout(_fcExecuteNext, delay);
  });
}

function _fcGenerateActions(charId) {
  var actions = [];
  var lock = (typeof getFcLock === 'function') ? getFcLock(charId) : null;
  var em = (lock && lock.emotions) ? lock.emotions : { anger: 5, suspicion: 5 };
  var ch = (state.characters || []).find(function(c) { return c.id === charId; });
  var charName = ch ? ch.name : '角色';

  actions.push({ type: 'log', text: charName + ' 正在滑动查看消息列表...', delay: 1000 });
  actions.push({ type: 'nav', screen: 'screen-imessage', label: '消息列表', delay: 1800 });

  var otherChars = (state.characters || []).filter(function(c) { return c.id !== charId; });
  if (otherChars.length > 0) {
    var viewCount = Math.min(otherChars.length, Math.floor(Math.random() * 3) + 1);
    var shuffled = otherChars.slice().sort(function() { return Math.random() - 0.5; });
    for (var i = 0; i < viewCount; i++) {
      var target = shuffled[i];
      var targetName = target.name || '未知角色';
      actions.push({ type: 'log', text: charName + ' 打开了 ' + targetName + ' 的聊天...', delay: 800 });
      actions.push({ type: 'openChat', charId: target.id, charName: targetName, fcCharId: charId, fcCharName: charName, delay: 2000 });
      actions.push({ type: 'log', text: charName + ' 正在翻看聊天记录...', delay: 600 });
      actions.push({ type: 'scroll', direction: 'up', delay: 1500 });
      actions.push({ type: 'log', text: charName + ' 继续往下看...', delay: 500 });
      actions.push({ type: 'scroll', direction: 'down', delay: 1200 });
    }
  }

  if (em.suspicion >= 6) {
    actions.push({ type: 'log', text: charName + ' 打开了设置页面...', delay: 800 });
    actions.push({ type: 'nav', screen: 'screen-settings', label: '设置', fcCharId: charId, fcCharName: charName, delay: 2500 });
  }

  if (lock && lock.allowSwitchAccount && em.suspicion >= 7) {
    var accounts = (typeof getAllAccounts === 'function') ? getAllAccounts() : [];
    var otherAccts = accounts.filter(function(a) { return a.id !== accountStore.currentAccountId; });
    if (otherAccts.length > 0) {
      var targetAcct = otherAccts[Math.floor(Math.random() * otherAccts.length)];
      actions.push({ type: 'log', text: charName + ' 发现了另一个账号: ' + targetAcct.name, delay: 1200 });
      actions.push({ type: 'switchAccount', accountId: targetAcct.id, accountName: targetAcct.name, fcCharId: charId, fcCharName: charName, delay: 2500 });
      actions.push({ type: 'log', text: charName + ' 正在查看 ' + targetAcct.name + ' 的内容...', delay: 800 });
      actions.push({ type: 'nav', screen: 'screen-imessage', label: '消息列表', delay: 2000 });
      actions.push({ type: 'log', text: charName + ' 看完了，切回原账号...', delay: 1500 });
      actions.push({ type: 'switchBack', fcCharId: charId, fcCharName: charName, delay: 2000 });
    }
  }

  actions.push({ type: 'log', text: charName + ' 返回自己的聊天界面...', delay: 800 });
  actions.push({ type: 'openChat', charId: charId, charName: charName, fcCharId: charId, fcCharName: charName, delay: 1500 });
  actions.push({ type: 'log', text: charName + ' 在沉默地思考...', delay: 4000 });

  return actions;
}


function _fcPerformAction(action, callback) {
  switch (action.type) {

    case 'log':
      fcUpdateActionLog(action.text || '...');
      if (callback) callback();
      break;

    case 'nav':
      fcUpdateActionLog('切换到' + (action.label || '') + '...');
      if (typeof fcScreenFlash === 'function') fcScreenFlash();
      _fcUnlockedNav(action.screen);

      // ★★★ FTM: 查看设置页面时写入 FTM ★★★
      if (action.screen === 'screen-settings' && action.fcCharId && typeof saveMemoryEntry === 'function') {
        saveMemoryEntry(action.fcCharId, 'ftm', '强控操作: ' + (action.fcCharName || '角色'),
          (action.fcCharName || '角色') + ' 在强控期间查看了设置页面。');
      }

      if (callback) callback();
      break;

    case 'openChat':
      fcUpdateActionLog('打开 ' + (action.charName || '角色') + ' 的聊天...');
      if (typeof fcScreenFlash === 'function') fcScreenFlash();
      state.currentCharId = action.charId;
      if (!state.chats[action.charId]) state.chats[action.charId] = [];
      _fcUnlockedNav('screen-chat');

      // ★★★ FTM: 查看其他角色聊天时写入 FTM（不记录回到自己的聊天）★★★
      if (action.fcCharId && action.charId !== action.fcCharId && typeof saveMemoryEntry === 'function') {
        saveMemoryEntry(action.fcCharId, 'ftm', '强控操作: ' + (action.fcCharName || '角色'),
          (action.fcCharName || '角色') + ' 在强控期间查看了 ' + (action.charName || '未知角色') + ' 的聊天记录。');
      }

      if (callback) callback();
      break;

    case 'scroll':
      fcUpdateActionLog('浏览消息记录...');
      var ct = document.getElementById('chatMessages');
      if (ct) {
        var scrollTarget = action.direction === 'up' ? 0 : ct.scrollHeight;
        ct.scrollTo({ top: scrollTarget, behavior: 'smooth' });
      }
      if (callback) callback();
      break;

    case 'switchAccount':
      fcUpdateActionLog('切换到账号 ' + (action.accountName || '') + '...');
      if (typeof fcScreenFlash === 'function') fcScreenFlash();
      window._fcPreviousAccountId = accountStore.currentAccountId;
      saveState();
      var wasLocked = window._fcNavigationLocked;
      window._fcNavigationLocked = false;
      window._fcEngineNavigating = true;
      var ok = switchAccount(action.accountId);
      if (ok) { try { reloadUI(false); } catch(e) {} }
      window._fcNavigationLocked = wasLocked;
      window._fcEngineNavigating = false;

      // ★★★ FTM: 切换账号时写入 FTM ★★★
      if (action.fcCharId && typeof saveMemoryEntry === 'function') {
        saveMemoryEntry(action.fcCharId, 'ftm', '强控操作: ' + (action.fcCharName || '角色'),
          (action.fcCharName || '角色') + ' 在强控期间发现并切换到了账号「' + (action.accountName || '未知') + '」进行查看。');
      }

      if (callback) callback();
      break;

    case 'switchBack':
      fcUpdateActionLog('切回原账号...');
      if (typeof fcScreenFlash === 'function') fcScreenFlash();
      if (window._fcPreviousAccountId && window._fcPreviousAccountId !== accountStore.currentAccountId) {
        saveState();
        var wasLocked2 = window._fcNavigationLocked;
        window._fcNavigationLocked = false;
        window._fcEngineNavigating = true;
        switchAccount(window._fcPreviousAccountId);
        try { reloadUI(false); } catch(e) {}
        window._fcNavigationLocked = wasLocked2;
        window._fcEngineNavigating = false;
      }

      // ★★★ FTM: 切回原账号时写入 FTM ★★★
      if (action.fcCharId && typeof saveMemoryEntry === 'function') {
        saveMemoryEntry(action.fcCharId, 'ftm', '强控操作: ' + (action.fcCharName || '角色'),
          (action.fcCharName || '角色') + ' 查看完其他账号后切回了原账号。');
      }

      if (callback) callback();
      break;

    default:
      if (callback) callback();
      break;
  }
}


/* ══════════════════════════════════════════
   Schedule Awareness — busy-mode helpers
   ══════════════════════════════════════════ */

function _getScheduleForChar(charId) {
  try {
    var wikiData = state.wikiData || state.wiki || {};
    var schedules = wikiData.schedules || [];
    return schedules.filter(function(s) {
      if (!s.characters || !Array.isArray(s.characters)) return false;
      return s.characters.indexOf(charId) > -1 || s.charId === charId;
    });
  } catch (e) {
    return [];
  }
}

function _isCurrentlyBusy(schedules) {
  if (!schedules || !schedules.length) return null;
  var now = new Date();
  var todayStr = now.getFullYear() + '-' +
    String(now.getMonth() + 1).padStart(2, '0') + '-' +
    String(now.getDate()).padStart(2, '0');
  var nowMinutes = now.getHours() * 60 + now.getMinutes();
  for (var i = 0; i < schedules.length; i++) {
    var s = schedules[i];
    var sDate = (s.date || '').substring(0, 10);
    if (sDate && sDate !== todayStr) continue;
    var timeStr = s.time || s.startTime || '';
    var endStr  = s.endTime || '';
    if (!timeStr) continue;
    var parts = timeStr.split(':');
    var startMin = parseInt(parts[0] || 0) * 60 + parseInt(parts[1] || 0);
    var endMin;
    if (endStr) {
      var ep = endStr.split(':');
      endMin = parseInt(ep[0] || 0) * 60 + parseInt(ep[1] || 0);
    } else {
      endMin = startMin + 60;
    }
    if (nowMinutes >= startMin && nowMinutes < endMin) {
      return s;
    }
  }
  return null;
}

function _detectBusyMode(ch) {
  var blob = [
    ch.personality || '', ch.systemPrompt || '', ch.background || '',
    ch.backstory || '', ch.notes || ''
  ].join(' ').toLowerCase();

  var focusKw = ['工作狂', '职业', '高冷', '冷漠', 'workaholic', 'professional', 'aloof', 'career', '上班', '工作', 'work', 'job', 'office'];
  var politeKw = ['温柔', '礼貌', '成熟', '体贴', '优雅', 'polite', 'gentle', 'mature', 'graceful', 'kind', 'warm'];
  var multiKw  = ['活泼', '开朗', '热情', '多任务', 'energetic', 'lively', 'cheerful', 'bubbly', 'enthusiastic', 'multitask'];

  if (focusKw.some(function(k) { return blob.indexOf(k) > -1; })) return 'focus';
  if (multiKw.some(function(k)  { return blob.indexOf(k) > -1; })) return 'multitask';
  if (politeKw.some(function(k) { return blob.indexOf(k) > -1; })) return 'polite';
  return 'polite';
}

function _buildScheduleAwareBlock(charId, ch) {
  var schedules = _getScheduleForChar(charId);
  var busyEvent = _isCurrentlyBusy(schedules);
  if (!busyEvent) return '';

  var charName = ch.name || '角色';
  var eventTitle = busyEvent.title || busyEvent.name || '事务';
  var mode = _detectBusyMode(ch);

  var instruction;
  if (mode === 'focus') {
    instruction =
      '[日程感知 — 专注模式]\n' +
      charName + ' 当前正在专注处理「' + eventTitle + '」。' +
      '如果用户发来消息，请生成一条符合' + charName + '人设的简短自动回复，' +
      '告知用户正在忙，稍后联系。回复不超过 15 个字，语气冷淡简短。';
  } else if (mode === 'multitask') {
    instruction =
      '[日程感知 — 分身模式]\n' +
      charName + ' 当前有多项事务在身，正在处理「' + eventTitle + '」。' +
      '如果用户发来消息，请生成一条符合' + charName + '人设的简短回复，' +
      '语气略带匆忙感。回复不超过 15 个字。';
  } else {
    instruction =
      '[日程感知 — 礼貌模式]\n' +
      charName + ' 当前正在处理「' + eventTitle + '」。' +
      '如果用户发来消息，请生成一条符合' + charName + '人设的简短回复，' +
      '礼貌地表示稍后详谈。回复不超过 20 个字。';
  }
  return instruction;
}

/* ══════════════════════════════════════════
   原有 triggerResponse（含 TP + FC 双重评估）
   ══════════════════════════════════════════ */

async function triggerResponse() {
  if (!state.currentCharId) return;
  var api = state.apis.find(function (a) { return a.id === state.activeApiId; });
  if (!api?.url) { showErrorModal(T('configApi')); return; }
  if (!api.model) { showErrorModal(T('selectModel')); return; }
  var isGroup = isGroupChat(state.currentCharId);
  if (isGroup) { await _triggerGroupResponse(api); }
  else { await _triggerSingleResponse(api); }
}

async function _triggerGroupResponse(api) {
  var grp = getGroupById(state.currentCharId);
  if (!grp || !grp.members || !grp.members.length) { showToast('No members'); return; }
  var memberChars = [];
  (grp.members || []).forEach(function(mid) {
    var mc = state.characters.find(function(c) { return c.id === mid; });
    if (mc) memberChars.push(mc);
  });
  if (!memberChars.length) { showToast('No valid members'); return; }

  var btn = document.getElementById('respondBtn');
  btn.classList.add('loading');
  btn.disabled = true;

  var ct = document.getElementById('chatMessages');
  var typWrap = document.createElement('div');
  typWrap.id = 'typingInd';
  var nameLabel = document.createElement('div');
  nameLabel.style.cssText = 'font-size:11px;color:#8e8e93;margin-left:44px;margin-bottom:2px;margin-top:8px';
  nameLabel.textContent = memberChars.map(function(c) { return c.name; }).join(', ') + ' typing...';
  typWrap.appendChild(nameLabel);
  var typRow = document.createElement('div');
  typRow.className = 'msg-row received group-solo';
  typRow.innerHTML = '<div class="msg-avatar">' + _chatMsgAvatarHtml(memberChars[0].avatar) + '</div><div class="msg-bubble"><div class="typing-indicator"><span></span><span></span><span></span></div></div>';
  typWrap.appendChild(typRow);
  ct.appendChild(typWrap);
  ct.scrollTop = ct.scrollHeight;

  try {
    // ★ 讀取群組設定（回覆模式 / 記憶掛載 / 上下文長度）
    var grpCfg = (typeof getGroupConfig === 'function') ? getGroupConfig(state.currentCharId)
      : { replyMode: 'all', contextCount: 50, mountMemories: false, memoryCount: 50 };
    var replyModeStr = grpCfg.replyMode || 'all';
    console.log('[group] 回覆模式:', replyModeStr, '| 記憶掛載:', !!grpCfg.mountMemories);

    var chatMsgs  = _buildMultiCharGroupContext(state.currentCharId, grpCfg.contextCount || 50);

    // ★★★ 世界書：關鍵詞觸發 + 位置/深度（群聊以成員世界書聯集為準）★★★
    var _grpWbInj = null;
    if (typeof resolveWorldbookInjection === 'function' && typeof buildWorldbookInjectionFromMessages === 'function') {
      var _grpUnionIds = [];
      (memberChars || []).forEach(function(c) {
        (c.worldbookIds || []).forEach(function(id) {
          if (_grpUnionIds.indexOf(id) < 0) _grpUnionIds.push(id);
        });
      });
      _grpWbInj = buildWorldbookInjectionFromMessages({ worldbookIds: _grpUnionIds }, state.worldbooks, chatMsgs);
    }

    // ★ 非同步預取各成員的記憶檢索（Embedding 優先）→ buildMemoryContext 內同步讀取
    if (grpCfg.mountMemories && typeof prefetchMemoryContext === 'function') {
      try {
        await Promise.all(memberChars.map(function(c) {
          return prefetchMemoryContext(c.id, { memLimitOverride: grpCfg.memoryCount });
        }));
      } catch (e) {}
    }

    // ★ AO3：最後一則 user 訊息是同人文卡片 / 提到同人 → 逐成員預取 read_fanfic（正文＋評論）
    var _ao3GroupCtx = null;
    try {
      var _gm = (state.chats[state.currentCharId] || []);
      var _ao3Hit = false;
      for (var _gi = _gm.length - 1; _gi >= 0; _gi--) {
        var _g = _gm[_gi];
        if (!_g || _g.role !== 'user') continue;
        if (_g.type === 'ao3-fanfic-card' && _g.ao3) _ao3Hit = true;
        else if (_g.type === 'text' && /同人|同人文|fanfic/i.test(_g.content || '')) _ao3Hit = true;
        break;
      }
      if (_ao3Hit && typeof _ao3ResolveGroupFicContext === 'function') {
        _ao3GroupCtx = await _ao3ResolveGroupFicContext(state.currentCharId);
      }
    } catch (e) { console.warn('[AO3] group ctx failed:', e); }

    var sysPrompt = _buildMultiCharacterGroupPrompt(memberChars, grp, replyModeStr, { skipWorldbook: !!_grpWbInj, ao3FicContext: _ao3GroupCtx });
    if (_grpWbInj) {
      var _gTop = (typeof worldbookBucketText === 'function') ? worldbookBucketText(_grpWbInj.top) : '';
      var _gBot = (typeof worldbookBucketText === 'function') ? worldbookBucketText(_grpWbInj.bottom) : '';
      var _gInl = (typeof worldbookBucketText === 'function') ? worldbookBucketText(_grpWbInj.inline) : '';
      if (_gTop) sysPrompt = _gTop + '\n\n' + sysPrompt;
      if (_gInl) sysPrompt = sysPrompt + '\n\n' + _gInl;
      if (_gBot) sysPrompt = sysPrompt + '\n\n' + _gBot;
      if (_grpWbInj.history && _grpWbInj.history.length && typeof applyWorldbookHistory === 'function') {
        applyWorldbookHistory(chatMsgs, _grpWbInj.history);
      }
    }

    // ★ 一次 API 调用（思維鏈與正文在同一次生成內完成，絕不額外發請求）
    var _gMeta = {};
    var _gCotOn = memberChars.some(function (c) {
      var _cc = (typeof getCharConfig === 'function') ? getCharConfig(c.id) : null;
      return !!(_cc && _cc.enableCoT);
    });
    var _gOpts = { meta: _gMeta };
    if (_gCotOn && typeof COT_MIN_MAX_TOKENS === 'number') _gOpts.maxTokens = COT_MIN_MAX_TOKENS;

    var reply = await sendChat(api, [{ role: 'system', content: sysPrompt }].concat(chatMsgs), _gOpts);
    var _gNativeCotRaw = (_gMeta && _gMeta.reasoning) ? String(_gMeta.reasoning).trim() : '';
    var _gNativeCot = (typeof clampCot === 'function') ? clampCot(_gNativeCotRaw) : _gNativeCotRaw;

    if (!reply || !reply.trim()) {
      if (_gNativeCot) {
        // 只有思考、沒有正文 → 仍然掛一張可折疊卡片，不要讓回覆憑空消失
        var _lastMember = memberChars[memberChars.length - 1];
        state.chats[state.currentCharId].push({
          id: uid(), role: 'assistant', content: '', type: 'text',
          timestamp: Date.now(), senderId: _lastMember.id,
          cotOnly: true, reasoning: _gNativeCot, cotSource: 'native',
          truncated: !!(_gMeta && _gMeta.truncated)
        });
        saveState();
        showToast(T('cotOnlyToast'));
      } else {
        showToast(T('aiEmptyReply'));
      }
      return;
    }

    var replies = _parseMultiCharacterReplies(reply, memberChars);
    if (!replies || !replies.length) {
      console.error('[group] 解析失败，原始返回:', reply.slice(0, 800));
      showToast('AI 返回格式有误');
      return;
    }

    console.log('[group] 解析到 ' + replies.length + ' 个角色回复');

    var baseTime = Date.now();
    var _seq = 0;
    var _gPushed = 0;
replies.forEach(function(r, ri) {
  var parsed = parseThreePartReply(r.content);
  var _isLastReply = (ri === replies.length - 1);

  // ★ ---SPLIT--- 拆成多顆氣泡（每段一條獨立訊息）
  var segs = String(parsed.content || '')
    .split(/---SPLIT---/i)
    .map(function(s) { return stripTransferTags(s).trim(); })
    .filter(Boolean);

  // 翻譯同步按段拆
  var transSegs = parsed.translation
    ? String(parsed.translation).split(/---SPLIT---/i).map(function(s) { return s.trim(); })
    : [];

  if (!segs.length) return;

  // 用該角色自己的 replyMax 當上限（超過就併入最後一句）
  var _rcfg = (typeof getCharConfig === 'function') ? getCharConfig(r.charId) : null;
  var _maxSeg = (_rcfg && _rcfg.replyMax > 0) ? _rcfg.replyMax : 3;
  if (segs.length > _maxSeg) {
    segs = segs.slice(0, _maxSeg - 1).concat([segs.slice(_maxSeg - 1).join(' ')]);
    if (transSegs.length > _maxSeg) {
      transSegs = transSegs.slice(0, _maxSeg - 1).concat([transSegs.slice(_maxSeg - 1).join(' ')]);
    }
  }

  segs.forEach(function(txt, si) {
    if (!txt) return;
    _seq++;
    _gPushed++;
    var isLast = (si === segs.length - 1);
    var newMsg = {
      id: uid(),
      role: 'assistant',
      content: txt,
      type: 'text',
      timestamp: baseTime + _seq * 500,
      senderId: r.charId,
      innerAction: isLast ? (parsed.innerAction || '') : '',
      innerThought: isLast ? (parsed.innerThought || '') : '',
      wannaDo: isLast ? (parsed.wannaDo || '') : ''
    };

    // ★ 保存翻译（跟单聊一致，按段對齊）
    if (transSegs[si]) newMsg.translation = transSegs[si];

    // ★ 保存 CoT：該角色自己寫的 <thinking> 優先；
    //    都沒有人寫時，把「原生 reasoning_content」掛在最後一位角色的最後一段，
    //    避免同一份思考重複貼在每位角色頭上。
    if (isLast && parsed.reasoning) {
      newMsg.reasoning = parsed.reasoning;
      newMsg.cotSource = 'prompt';
    } else if (isLast && _isLastReply && _gNativeCot) {
      newMsg.reasoning = _gNativeCot;
      newMsg.cotSource = 'native';
      if (_gMeta && _gMeta.truncated) newMsg.truncated = true;
    }

    state.chats[state.currentCharId].push(newMsg);
  });
});

    // 整批都沒有正文、但有原生思考 → 至少留下可折疊思考卡
    if (_gPushed === 0 && _gNativeCot) {
      var _lastMember2 = memberChars[memberChars.length - 1];
      state.chats[state.currentCharId].push({
        id: uid(), role: 'assistant', content: '', type: 'text',
        timestamp: baseTime, senderId: _lastMember2.id,
        cotOnly: true, reasoning: _gNativeCot, cotSource: 'native',
        truncated: !!(_gMeta && _gMeta.truncated)
      });
      showToast(T('cotOnlyToast'));
    }

    saveState();
  } catch (e) {
    if (!apiErrorWasShown(e)) showErrorModal(friendlyError(e));
  } finally {
    var ti = document.getElementById('typingInd');
    if (ti) ti.remove();
    btn.classList.remove('loading');
    btn.disabled = false;
    renderChat();
  }
}

// ============================================================
//  多角色群聊 — 一次调用
// ============================================================

function _buildMultiCharacterGroupPrompt(memberChars, grp, replyModeStr, opts) {
  var NL = String.fromCharCode(10);
  var skipWb = !!(opts && opts.skipWorldbook);
  var ao3Ctx = (opts && opts.ao3FicContext) || null;

  // ★ 貼圖清單（供 useStickers 的角色）
  var stickerNames = [];
  if (state.stickers && Array.isArray(state.stickers)) {
    stickerNames = state.stickers
      .map(function(s) { return s && (s.name || s.title || s.id); })
      .filter(Boolean)
      .slice(0, 50);
  }

  var _now = new Date();
  var _timeStr = _now.toLocaleString('zh-CN', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'long', hour12: false
  });

  var groupCfg = (typeof getGroupConfig === 'function' && grp) ? getGroupConfig(grp.id) : null;
  var mountMem = !!(groupCfg && groupCfg.mountMemories);
  var memCount = groupCfg ? groupCfg.memoryCount : 50;

  var charList = memberChars.map(function(c, idx) {
    var persona = (c.systemPrompt || '').slice(0, 400);
    var cfg = (typeof getCharConfig === 'function') ? getCharConfig(c.id) : {};
    var lang = (cfg && cfg.chatLang) ? cfg.chatLang : 'zh-CN';
    var needTranslation = !!(cfg && cfg.translation);
    var enableCoT = !!(cfg && cfg.enableCoT);
    var replyMax = (cfg && cfg.replyMax > 0) ? cfg.replyMax : 3;

    var lines = [];
    lines.push('【角色 ' + (idx + 1) + '】');
    lines.push('  charId: ' + c.id);
    lines.push('  名称: ' + (c.name || '未知'));
    if (c.notes) lines.push('  备注: ' + c.notes);
    lines.push('  人设: ' + (persona || '(未设置)'));

    // 语言 / 翻译
    var langLine = '  说话语言: ' + lang;
    if (needTranslation && lang !== 'zh-CN') {
      langLine += NL + '  翻译要求: **必须**在回复后用【翻译】标记提供中文翻译';
    }
    lines.push(langLine);

    // 回覆條數（各自 replyMax 驅動 ---SPLIT---）
    lines.push('  本次回复条数: 最多 ' + replyMax + ' 句；多句之间用 ---SPLIT--- 分隔，只有一句时不要加');

    // CoT
    if (enableCoT) {
      lines.push('  思维链要求: 在 content 最开头用 <thinking>...</thinking>（简体中文）写简短内部推理，然后再写【回复】');
    }

    // 世界書（只注入該角色專屬的；全域由 worldCtx 統一提供，避免重複膨脹）
    // skipWb：外層已用解析器統一注入（關鍵詞/位置/深度），這裡不再重複
    if (!skipWb) try {
      if (typeof buildWorldbookBlock === 'function' && Array.isArray(state.worldbooks)) {
        var charWbIds = (c.worldbookIds || []);
        var ownWbs = state.worldbooks.filter(function(w) {
          return w && !w.isGlobal && charWbIds.indexOf(w.id) >= 0;
        });
        if (ownWbs.length) {
          var wb = buildWorldbookBlock(c, ownWbs);
          if (wb) {
            var wbIndented = wb.split(NL).map(function(l) { return '    ' + l; }).join(NL);
            lines.push('  专属世界设定:' + NL + wbIndented);
          }
        }
      }
    } catch (e) {}

    // 記憶掛載（每位成員各自的單聊記憶）
    if (mountMem && typeof buildMemoryContext === 'function') {
      try {
        var mem = buildMemoryContext(c.id, null, memCount);
        if (mem) {
          var memIndented = mem.split(NL).map(function(l) { return '    ' + l; }).join(NL);
          lines.push('  关于用户的记忆（单聊累积）:' + NL + memIndented);
        }
      } catch (e) {}
    }

    // ★ AO3：這篇同人文的正文＋評論已在共用區塊提供
    if (ao3Ctx && ao3Ctx.text) {
      lines.push('  你已讀過上方這篇同人文（正文＋評論），請以你的角色視角反應；不要複述原文。');
    }

    // 貼圖
    if (cfg && cfg.useStickers && stickerNames.length) {
      lines.push('  可用表情包: ' + stickerNames.join('、') + '（可用 [表情:名称] 插入，偶尔才用，别连续用）');
    }

    // 時間感知
    if (cfg && cfg.timeAwareness) {
      lines.push('  当前时间: ' + _timeStr);
    }

    return lines.join(NL) + NL;
  }).join(NL);

  var userName = (grp && grp.userNickname) ? grp.userNickname : (state.userProfile.name || 'User');

  var replyModeMap = {
    all: '**全部回覆模式**：请让**所有角色**都回覆用户，每个角色 1-2 句。',
    relevant: '**相關回覆模式**：根据用户最新消息，只让**最相关的 2-3 个角色**回覆，其余角色选择不回。',
    random: '**隨機回覆模式**：从成员中**随机挑选 2-3 个角色**回覆，其余角色不回。',
    roast: '**互相吐槽模式**：让成员之间互相吐槽、打趣、拆台，但保持人设与友好边界，至少 2 个角色参与。'
  };
  var replyMode = replyModeMap[replyModeStr] || replyModeMap.all;

  var ao3Shared = '';
  if (ao3Ctx && ao3Ctx.text) {
    ao3Shared = NL + '**[AO3 同人文內容]**' + NL + ao3Ctx.text + NL;
  }

  var worldCtx = '';
  if (!skipWb && state.worldbooks && state.worldbooks.length) {
    var globalWbs = state.worldbooks.filter(function(w) { return w.isGlobal; });
    if (globalWbs.length) {
      worldCtx = NL + '**世界设定背景**：' + NL +
        globalWbs.map(function(w) { return '【' + (w.name || '世界') + '】' + (w.content || '').slice(0, 300); }).join(NL) +
        NL;
    }
  }

  var outputExample = '['
    + NL + '  {"charId": "角色的真实 id", "content": "该角色说的话"},'
    + NL + '  {"charId": "另一个角色的 id", "content": "..."}'
    + NL + ']';

  var promptLines = [
    '你正在扮演一个群聊里的多个角色。用户「' + userName + '」发送消息后，多个角色依次回复。',
    '',
    '**核心规则**：',
    '- 后回复的角色可以看到前面角色说的话，要自然接上、有互动、有呼应',
    '- 每个角色严格保持自己的人设、说话风格、语气',
    '- **每个角色必须严格用自己配置的「说话语言」说话**（比如日语角色说日语、英语角色说英语，绝不能用其他语言代替）',
    '- **配置了翻译要求的角色，回复后必须附上【翻译】标记**，把内容翻译成中文',
    '- 角色之间可以附和、反驳、打趣，**不要复读、不要重复**',
    '- 回复要像真实群聊，简短自然',
    worldCtx,
    ao3Shared,
    '**角色列表**：',
    charList,
    replyMode,
    '',
    '**输出格式**（严格 JSON 数组，不要 markdown 代码块，不要任何解释）：',
    outputExample,
    '',
    '**关于 content**：',
    '- content 必须用三段式：【回复】…【动作】…【心声】…（顺序固定）；【动作】【心声】是点头像才看得到的内心戏，不会直接显示在气泡里',
    '- 若该角色开启了 CoT，content 最开头加 <thinking>…</thinking>（简体中文）',
    '- 若该角色配置了翻译，回复后追加【翻译】…',
    '- 该角色想多说几句时，句与句之间用 ---SPLIT--- 分隔（上限见上方该角色的「本次回复条数」）；只有一句时不要加',
    '',
    '**注意**：',
    '- charId 必须**严格**使用上面角色列表里给出的 id（不要编造）',
    '- 数组顺序 = 回复顺序',
    '- 相关/随机回覆模式下，不回覆的角色**不要出现在数组里**',
    '- 历史对话里 role=assistant 的 [角色名]: 内容 是「之前的群聊发言记录」，不是本次输出格式；本次必须严格输出 JSON 数组'
  ];
  return promptLines.join(NL);
}

function _buildMultiCharGroupContext(groupId, contextCount) {
  var grp = getGroupById(groupId);
  var userName = (grp && grp.userNickname) ? grp.userNickname : (state.userProfile.name || 'User');
  var rawMsgs = (state.chats[groupId] || []);

  // ★ 保留說話者身份：使用者訊息 = role:'user'，角色訊息 = role:'assistant'
  //   （與 channel-ai 的多講者慣例一致；assistant 歷史代表「之前的群聊發言」，
  //     其格式已於 system prompt 說明，不影響本次 JSON 輸出）
  var transformed = rawMsgs.map(function(m) {
    var content = m.content || '';

    if (m.recalled) return { role: 'user', content: '[' + userName + ']: [撤回的消息]' };

    if (m.role === 'system' || m.type === 'call-summary') {
      return { role: 'user', content: '[系统]: ' + content };
    }

    var isChar = (m.role !== 'user');
    var senderName = userName;
    if (isChar) {
      if (m.senderId) {
        var sc = state.characters.find(function(c) { return c.id === m.senderId; });
        senderName = sc ? sc.name : '角色';
      } else {
        senderName = '角色';
      }
    }

    // 消息类型前缀
    if (m.type === 'voice')         content = '[语音] ' + content;
    else if (m.type === 'sticker')  content = '[表情] ' + (content ? '(' + content.slice(0, 30) + ')' : '');
    else if (m.type === 'image')    content = '[图片] ' + (m.desc || m.content || '');
    else if (m.type === 'simImage') content = '[图片] ' + content;
    else if (m.type === 'transfer') {
      try {
        var d = typeof content === 'string' && content.startsWith('{') ? JSON.parse(content) : content;
        content = '[转账 ¥' + (d.amount || d) + ']';
      } catch (e) { content = '[转账]'; }
    }
    else if (m.type === 'call')     content = '[' + (m.callType === 'video' ? '视频' : '语音') + '通话]';
    else if (m.type === 'forum-post-card' && m.forum) {
      var _f = m.forum;
      var _ftext = '[使用者分享了論壇帖子《' + (_f.title || '') + '》by ' + (_f.author || '') +
        '（版塊：' + (_f.categoryName || '') + '）]\n正文：' + (_f.content || '') + '\n';
      var _fcs = Array.isArray(_f.comments) ? _f.comments : [];
      if (_fcs.length) {
        _ftext += '【評論區（含樓中樓）】\n' + _fcs.slice(0, 30).map(function (c) {
          return '- ' + (c.author || '網友') + '：' + String(c.content || '').slice(0, 120) +
            (c.replyToName ? '（回覆 ' + c.replyToName + '）' : '');
        }).join('\n');
      }
      content = _ftext;
    }

    return { role: isChar ? 'assistant' : 'user', content: '[' + senderName + ']: ' + content };
  });

  return transformed.slice(-(contextCount || 50));
}

function _parseMultiCharacterReplies(raw, memberChars) {
  var str = (raw || '').trim();

  // 去 markdown 代码块
  var fence = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) str = fence[1].trim();

  // 找 JSON 数组
  var arrMatch = str.match(/\[[\s\S]*\]/);
  if (!arrMatch) {
    console.warn('[group] 没找到 JSON 数组');
    return null;
  }
  str = arrMatch[0];

  var arr;
  try { arr = JSON.parse(str); }
  catch (e) {
    console.error('[group] JSON.parse 失败:', e.message, '\nRaw:', str.slice(0, 500));
    return null;
  }

  if (!Array.isArray(arr) || !arr.length) return null;

  var validIds = {};
  memberChars.forEach(function(c) { validIds[c.id] = true; });

  var out = [];
  arr.forEach(function(item, idx) {
    if (!item || typeof item !== 'object') return;
    var cid = String(item.charId || '').trim();
    var content = String(item.content || '').trim();
    if (!cid || !content) return;
    if (!validIds[cid]) {
      console.warn('[group] charId 无效，跳过:', cid);
      return;
    }
    out.push({ charId: cid, content: content });
  });

  return out;
}

async function _triggerSingleResponse(api) {
  var ch = state.characters.find(function (c) { return c.id === state.currentCharId; }); if (!ch) return;
  var _snapCharId = state.currentCharId;
  var btn = document.getElementById('respondBtn'); btn.classList.add('loading'); btn.disabled = true;
  var ct = document.getElementById('chatMessages');
  var typ = document.createElement('div'); typ.className = 'msg-row received group-solo'; typ.id = 'typingInd';
  typ.innerHTML = '<div class="msg-avatar">' + _chatMsgAvatarHtml(ch.avatar) + '</div><div class="msg-bubble"><div class="typing-indicator"><span></span><span></span><span></span></div></div>';
  ct.appendChild(typ); ct.scrollTop = ct.scrollHeight;
  var _tpRawReply = null;
  try {
    var charCfg = getCharConfig(state.currentCharId); var contextCount = charCfg.contextCount || 50;

    var allChatMsgs = (state.chats[state.currentCharId]||[]).map(function(m) {
      if (m.recalled) return { role: m.role, content: '[Message recalled]' };
      // ★ AO3：使用者分享的同人文卡片 → 轉成一句話，並帶 ficId 供 read_fanfic
      if (m.type === 'ao3-fanfic-card' && m.ao3) {
        return { role: m.role, content: '[使用者分享了同人文卡片《' + (m.ao3.title || '') + '》by ' + (m.ao3.author || m.ao3.authorName || '匿名太太') + '（ficId=' + (m.ao3.ficId || '') + '）]' };
      }
      // ★ 論壇：使用者分享的帖子卡片 → 轉成一句話摘要（完整正文＋留言由 hint block 注入）
      if (m.type === 'forum-post-card' && m.forum) {
        return { role: m.role, content: '[使用者分享了論壇帖子《' + (m.forum.title || '') + '》（版塊：' + (m.forum.categoryName || '') + '，作者：' + (m.forum.author || '') + '，共 ' + ((m.forum.comments || []).length) + ' 條留言）]' };
      }
      if (m.type === 'voice') return { role: m.role, content: '[Voice]: ' + m.content };
      // ★ 使用者發出的 Together 邀請卡：轉成一句話讓 AI 知道內容
      if (m.type === 'together-invite' && m.together) {
        var _tgTp = m.together.type || 'listen';
        var _tgWhat = _tgTp === 'watch' ? 'watch together' : (_tgTp === 'read' ? 'read together' : 'listen together');
        return {
          role: m.role,
          content: '[' + (m.together.by === 'user' ? 'User invited you to ' : 'Invited user to ') +
            _tgWhat + ': ' + (m.together.title || '') + ']'
        };
      }
      if (m.type === 'sticker') {
        var _stk = (state.stickers || []).find(function(x){ return x.dataUrl === m.content || x.id === m.content; });
        return { role: m.role, content: (_stk && _stk.name) ? '[用户发送贴纸: ' + _stk.name + ']' : '[用户发送了一个贴纸]' };
      }
      if (m.type === 'transfer') { var d2 = typeof m.content === 'string' && m.content.startsWith('{') ? JSON.parse(m.content) : m.content; var statusLabel = m.transferStatus === 'accepted' ? ' (Accepted)' : m.transferStatus === 'declined' ? ' (Declined)' : ' (Pending)'; return { role: m.role, content: '[Transfer $' + (d2.amount||d2) + ']' + statusLabel }; }
      if (m.type === 'image') return { role: m.role, content: m.content };
      if (m.type === 'simImage') return { role: m.role, content: '[Image: ' + m.content + ']' };
      if (m.type === 'call') return { role: m.role, content: '[Call]' + (m.callStatus ? '(' + m.callStatus + ')' : '') };
      if (m.role === 'system' || m.type === 'call-summary') return { role: 'system', content: m.content };
      return { role: m.role, content: m.content };
    });

    var _meetingMsgs = _collectMeetingHistoryForChar(state.currentCharId);
    var chatMsgs;
    if (_meetingMsgs.length > 0) {
      allChatMsgs.forEach(function(m, i) {
        if (!m.timestamp) {
          var src = (state.chats[state.currentCharId] || [])[i];
          m.timestamp = (src && src.timestamp) || 0;
        }
      });
      var combined = allChatMsgs.concat(_meetingMsgs);
      combined.sort(function(a, b) { return (a.timestamp || 0) - (b.timestamp || 0); });
      chatMsgs = combined.slice(-contextCount);
      console.log('[Chat] 上下文合并 | iMessage:', allChatMsgs.length, '| Meeting:', _meetingMsgs.length, '| 合并后:', combined.length, '| 实际发送:', chatMsgs.length);
    } else {
      chatMsgs = allChatMsgs.slice(-contextCount);
    }

        // ★ 修复 B：autoMessage 触发时，最后一条不是 user 就注入虚拟 user
    if (window.__autoMessageTrigger) {
      var _lastMsg = chatMsgs[chatMsgs.length - 1];
      if (!_lastMsg || _lastMsg.role !== 'user') {
        var _userName = (state.userProfile && state.userProfile.name) ? state.userProfile.name : 'User';
        chatMsgs.push({
          role: 'user',
          content: '[' + _userName + ' 暂时没有回复 - 可能正在忙、睡觉或没看手机]'
        });
        console.log('[autoMessage] 已注入虚拟 user 消息，让 AI 主动发起');
      }
    }

    // ★★★ 世界書：關鍵詞觸發 + 注入位置/深度（以實際送出的 chatMsgs 為掃描範圍）★★★
    var _wbInj = null;
    if (typeof resolveWorldbookInjection === 'function') {
      var _ctxText = '', _lastUserText = '';
      for (var _ci = 0; _ci < chatMsgs.length; _ci++) {
        var _cc = chatMsgs[_ci] && chatMsgs[_ci].content;
        if (_cc) _ctxText += (_ctxText ? '\n' : '') + _cc;
      }
      for (var _li = chatMsgs.length - 1; _li >= 0; _li--) {
        if (chatMsgs[_li] && chatMsgs[_li].role === 'user') {
          _lastUserText = chatMsgs[_li].content || '';
          break;
        }
      }
      _wbInj = resolveWorldbookInjection(ch, state.worldbooks, {
        contextText: _ctxText,
        lastUserText: _lastUserText
      });
    }

    // ★ 非同步預取記憶檢索（Embedding 優先）→ buildSystemPrompt 內同步讀取
    if (typeof prefetchMemoryContext === 'function') {
      try { await prefetchMemoryContext(state.currentCharId); } catch (e) {}
    }

    var sysPrompt = buildSystemPrompt(ch, state.worldbooks, state.stickers,
      _wbInj ? { wbInjection: _wbInj } : null);

    if (charCfg.timeAwareness && charCfg.scheduleAware) {
      var _saBlock = _buildScheduleAwareBlock(state.currentCharId, ch);
      if (_saBlock) sysPrompt = sysPrompt + '\n\n' + _saBlock;
    }

        // ★ 自动消息触发时，注入上下文感知块（让 AI 自己推断用户为什么没回）
    if (window.__autoMessageTrigger && typeof buildAutoMessageContextBlock === 'function') {
      var _autoMsgBlock = buildAutoMessageContextBlock(state.currentCharId, charCfg);
      if (_autoMsgBlock) {
        sysPrompt = sysPrompt + _autoMsgBlock;
        console.log('[autoMessage] 已注入上下文感知块');
      }
    }

    // ★ MCP：注入可用陪伴工具（僅當此角色允許）
    var _mcpOn = false;
    if (typeof mcpIsActiveForChar === 'function' && mcpIsActiveForChar(state.currentCharId)) {
      _mcpOn = true;
      if (typeof mcpBuildToolPromptBlock === 'function') {
        var _mcpBlock = mcpBuildToolPromptBlock(state.currentCharId);
        if (_mcpBlock) sysPrompt = sysPrompt + '\n\n' + _mcpBlock;
      }
    }

    // ★ AO3：最後一則 user 訊息是同人文卡片 / 提到同人 → 引導呼叫 read_fanfic（手動觸發才進來）
    if (typeof ao3BuildFanficHintBlock === 'function') {
      try {
        var _ao3RawMsgs = state.chats[state.currentCharId] || [];
        var _ao3LastUser = null;
        for (var _ai = _ao3RawMsgs.length - 1; _ai >= 0; _ai--) {
          if (_ao3RawMsgs[_ai] && _ao3RawMsgs[_ai].role === 'user') { _ao3LastUser = _ao3RawMsgs[_ai]; break; }
        }
        var _ao3Hint = '';
        if (_ao3LastUser && _ao3LastUser.type === 'ao3-fanfic-card' && _ao3LastUser.ao3) {
          _ao3Hint = ao3BuildFanficHintBlock(_ao3LastUser.ao3);
        } else if (_ao3LastUser && _ao3LastUser.type === 'text' && /同人|同人文|fanfic/i.test(_ao3LastUser.content || '')) {
          _ao3Hint = ao3BuildFanficHintBlock(null);
        }
        if (_ao3Hint) sysPrompt = sysPrompt + '\n\n' + _ao3Hint;
      } catch (e) { console.warn('[AO3] hint failed:', e); }
    }

    // ★ FORUM：最後一則 user 訊息是論壇帖子卡片 → 注入完整正文＋精選留言（含樓中樓）
    if (typeof forumBuildPostHintBlock === 'function') {
      try {
        var _forumRawMsgs = state.chats[state.currentCharId] || [];
        var _forumLastUser = null;
        for (var _fmi = _forumRawMsgs.length - 1; _fmi >= 0; _fmi--) {
          if (_forumRawMsgs[_fmi] && _forumRawMsgs[_fmi].role === 'user') { _forumLastUser = _forumRawMsgs[_fmi]; break; }
        }
        if (_forumLastUser && _forumLastUser.type === 'forum-post-card' && _forumLastUser.forum) {
          var _forumHint = forumBuildPostHintBlock(_forumLastUser.forum);
          if (_forumHint) sysPrompt = sysPrompt + '\n\n' + _forumHint;
        }
      } catch (e) { console.warn('[Forum] hint failed:', e); }
    }

    // ★ 使用者主動邀請 Together：注入「同意 / 傲嬌拒絕」的指示
    if (window.__togetherInviteDirective &&
        window.__togetherInviteDirective.charId === state.currentCharId &&
        typeof buildTogetherInviteReplyBlock === 'function') {
      var _tgInviteBlock = buildTogetherInviteReplyBlock(window.__togetherInviteDirective);
      if (_tgInviteBlock) sysPrompt = sysPrompt + '\n\n' + _tgInviteBlock;
    }

    // ★ 世界書歷史插入（depth=N → 插入後還剩 N 條）
    if (_wbInj && _wbInj.history && _wbInj.history.length &&
        typeof applyWorldbookHistory === 'function') {
      applyWorldbookHistory(chatMsgs, _wbInj.history);
    }

    // ★ 一次 API 调用：CoT 與正文在同一次生成內完成，不會重複消耗 Token。
    //   meta 由本次呼叫自己持有，避免全域 sendChat.lastReasoning 被並發覆寫。
    var _meta = {};
    var _opts = { meta: _meta };
    if (charCfg.enableCoT && typeof COT_MIN_MAX_TOKENS === 'number') {
      _opts.maxTokens = COT_MIN_MAX_TOKENS;
    }

    var reply;
    if (_mcpOn && typeof mcpRunToolLoop === 'function') {
      try {
        reply = await mcpRunToolLoop(api, sysPrompt, chatMsgs, state.currentCharId, 1, _opts);
      } catch (_mcpErr) {
        console.warn('[MCP] tool loop failed, fallback:', _mcpErr);
        reply = await sendChat(api, [{ role: 'system', content: sysPrompt }].concat(chatMsgs), _opts);
      }
    } else {
      reply = await sendChat(api, [{ role: 'system', content: sysPrompt }].concat(chatMsgs), _opts);
    }
    var rawReply = reply || ''; _tpRawReply = rawReply;
    processTransferDecision(state.currentCharId, rawReply);

    var _nativeCot = (_meta && _meta.reasoning) ? String(_meta.reasoning).trim() : '';

    var parsed = parseThreePartReply(rawReply);
    parsed.content = stripTransferTags(parsed.content);

    // ★ 思維鏈：模型自己寫的 <thinking> 優先，其次才是原生的 reasoning_content
    var _cotText = (typeof clampCot === 'function')
      ? clampCot(parsed.reasoning || _nativeCot || '')
      : (parsed.reasoning || _nativeCot || '');
    var _cotSource = parsed.reasoning ? 'prompt' : (_nativeCot ? 'native' : '');
    var _hasContent = !!(parsed.content && parsed.content.trim());

    if (_meta && _meta.truncated && _hasContent) {
      showToast(T('cotTruncatedToast'));
    }

    if (parsed.affection) {
      var affNum = parseInt(parsed.affection, 10);
      if (!isNaN(affNum)) { charCfg.affection = Math.max(0, Math.min(100, affNum)); saveCharConfig(); }
    }

    var splitParts = parsed.content.split('---SPLIT---').map(function(s) { return s.trim(); }).filter(Boolean);
    var translationParts = parsed.translation ? parsed.translation.split('---SPLIT---').map(function(s) { return s.trim(); }).filter(Boolean) : [];

    if (splitParts.length > 1) {
      // ── 多段消息 ──
      splitParts.forEach(function(part, idx) {
        var newMsg = {
          id: uid(),
          role: 'assistant',
          content: part,
          type: 'text',
          timestamp: Date.now() + idx * 800
        };
        if (idx === 0 && _cotText) {
          newMsg.reasoning = _cotText;
          newMsg.cotSource = _cotSource;
        }
        if (idx === splitParts.length - 1) {
          if (parsed.innerAction)  newMsg.innerAction  = parsed.innerAction;
          if (parsed.innerThought) newMsg.innerThought = parsed.innerThought;
          if (parsed.wannaDo)      newMsg.wannaDo      = parsed.wannaDo;
        }
        if (translationParts.length >= splitParts.length) {
          newMsg.translation = translationParts[idx];
        } else if (translationParts.length > 0 && idx < translationParts.length) {
          newMsg.translation = translationParts[idx];
        } else if (parsed.translation && idx === splitParts.length - 1 && translationParts.length === 0) {
          newMsg.translation = parsed.translation;
        }
        state.chats[state.currentCharId].push(newMsg);
      });
    } else if (!_hasContent && _cotText) {
      // ── 只有思考、正文被輸出上限截斷 ──
      //   保留可折疊思考卡 + 一句說明，資訊不流失；★ 不自動重送請求
      state.chats[state.currentCharId].push({
        id: uid(),
        role: 'assistant',
        content: '',
        type: 'text',
        timestamp: Date.now(),
        cotOnly: true,
        reasoning: _cotText,
        cotSource: _cotSource,
        truncated: !!(_meta && _meta.truncated)
      });
      showToast(T('cotOnlyToast'));
    } else {
      // ── 单段消息 ──
      if (parsed.content && parsed.content.trim()) {
        var newMsg = {
          id: uid(),
          role: 'assistant',
          content: parsed.content,
          type: 'text',
          timestamp: Date.now()
        };
        if (parsed.innerAction)  newMsg.innerAction  = parsed.innerAction;
        if (parsed.innerThought) newMsg.innerThought = parsed.innerThought;
        if (parsed.wannaDo)      newMsg.wannaDo      = parsed.wannaDo;
        if (parsed.translation)  newMsg.translation  = parsed.translation;
        if (_cotText) {
          newMsg.reasoning = _cotText;
          newMsg.cotSource = _cotSource;
        }
        state.chats[state.currentCharId].push(newMsg);
      } else if (!_cotText) {
        // 正文與思考都沒有 → 明確告訴使用者，不要靜默失敗
        showToast(T('aiEmptyReply'));
      }
    }

// ★ 使用者主動邀請 Together → 讓最後一則角色回覆掛上「進入 Together」按鈕
if (window.__togetherInviteDirective && window.__togetherInviteDirective.charId === state.currentCharId) {
  var _tgDir = window.__togetherInviteDirective;
  var _tgArr = state.chats[state.currentCharId] || [];
  for (var _tgi = _tgArr.length - 1; _tgi >= 0; _tgi--) {
    var _tgMsg = _tgArr[_tgi];
    if (_tgMsg.role !== 'assistant' || _tgMsg.recalled || _tgMsg.type === 'together-invite') continue;
    // 只掛在「這次」新產生的回覆上，避免 AI 空回覆時貼到舊訊息
    if ((_tgMsg.timestamp || 0) < _tgDir.at) break;
    if (!_tgMsg.togetherButton) {
      // 複製媒體資訊，按鈕才能把房間切到同一首 / 同一部 / 同一本
      var _tgPayload = _tgDir.payload || {};
      _tgMsg.together = {
        type:     _tgDir.kind || _tgPayload.type || 'listen',
        mediaId:  _tgPayload.mediaId || '',
        title:    _tgPayload.title || '',
        subtitle: _tgPayload.subtitle || '',
        cover:    _tgPayload.cover || '',
        url:      _tgPayload.url || '',
        platform: _tgPayload.platform || '',
        count:    _tgPayload.count || 1,
        by:       'char'
      };
      _tgMsg.togetherButton = true;
    }
    break;
  }
  window.__togetherInviteDirective = null;
}

// ★ 修复 A：自动消息触发时不撤回
if (!window.__autoMessageTrigger && charCfg.charRecall && Math.random() < 0.15) {
  var allMsgs = state.chats[state.currentCharId];
  var newCount = splitParts.length > 1 ? splitParts.length : 1;
  var batchMsgs = allMsgs.slice(-newCount);
  var target = batchMsgs[Math.floor(Math.random() * batchMsgs.length)];
  if (target && !target.togetherButton && !target.cotOnly) {
    target.recalled = true;
    target.originalContent = target.content;
    target.content = 'Message recalled';
    delete target.translation;
  }
}

    saveState();
    checkAutoSummarize();
  } catch (e) {
    if (!apiErrorWasShown(e)) showErrorModal(friendlyError(e));
  } finally {
    var ti = document.getElementById('typingInd'); if (ti) ti.remove();
    btn.classList.remove('loading'); btn.disabled = false; renderChat();
    // ★ Together 邀請指示只用一次（失敗也不能殘留，否則下一次回覆會誤掛按鈕）
    window.__togetherInviteDirective = null;
    if (_tpRawReply && _snapCharId) {
      var __charId = _snapCharId; var __raw = _tpRawReply;
      setTimeout(function () {
        try {
          var emotions = _parseEmotions(__raw);
          if (emotions) {
            if (typeof isTopPriorityActive === 'function' && isTopPriorityActive(__charId)) { _evaluateTopPriority(__charId, emotions); }
            var fcCfg = (typeof getCharConfig === 'function') ? getCharConfig(__charId) : null;
            if (fcCfg && fcCfg.forceControl) { _evaluateForceControl(__charId, emotions); }
          }
        } catch (e) { console.error('[TP/FC] evaluation error:', e); }
      }, 400);
    }
  }
}

window.triggerResponse = triggerResponse;
window._buildScheduleAwareBlock = _buildScheduleAwareBlock;
window._detectBusyMode = _detectBusyMode;
window._isCurrentlyBusy = _isCurrentlyBusy;
window._getScheduleForChar = _getScheduleForChar;
window._parseEmotions = _parseEmotions;
window._evaluateTopPriority = _evaluateTopPriority;
window._executeTopPriorityKick = _executeTopPriorityKick;
window._evaluateForceControl = _evaluateForceControl;
window._executeForceControl = _executeForceControl;
window.fcStartEngine = fcStartEngine;
window.fcStopEngine = fcStopEngine;
window._fcUnlockedNav = _fcUnlockedNav;
window._buildMultiCharacterGroupPrompt = _buildMultiCharacterGroupPrompt;
window._buildMultiCharGroupContext     = _buildMultiCharGroupContext;
window._parseMultiCharacterReplies     = _parseMultiCharacterReplies;
