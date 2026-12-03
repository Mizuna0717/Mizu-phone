// ========== meeting-chat.js ==========
// Meeting Chat — 發送訊息、AI 回應、訊息編輯/刪除/重試
// requires: meeting-core.js (mtgUid, mtgGetCharById, mtgGetSessionChars, mtgIsGroupSession, mtgEnsureVersions, mtgSnapshotVersion, mtgEnsureMemoryFields, _mtgViewVersion, state globals)
// requires: meeting-prompt.js (mtgBuildSystemPrompt, mtgBuildGroupSystemPrompt, mtgBuildContextMessages)
// requires: meeting-memory.js (mtgCheckAutoSummarize)
// requires: meeting-ui.js (mtgAppendCard, mtgShowTyping, mtgHideTyping, mtgSetSendEnabled, mtgRenderChat, mtgShowEditBanner, mtgHideEditBanner)

/* ══════════════════════════════════
   Send Message
   ══════════════════════════════════ */
var _mtgSendingLock = false;
var _mtgRegeneratingId = null;   /* 目前正在重新生成的 entry id（防重入） */

function meetingWriteSend() {
  var inp = document.getElementById('meetingWriteInput');
  if (inp && inp.dataset.isComposing === 'true') return;
  if (mtgGenerating || !mtgCurrentSession || _mtgSendingLock) return;

  var text = inp ? inp.value.trim() : '';
  if (!text) return;

  _mtgSendingLock = true;
  inp.value = '';
  inp.style.height = '24px';
  inp.blur(); // ★ 强制收起键盘，防止二次触发

  var s = mtgCurrentSession;

  if (mtgEditingEntryId) {
    var found = false;
    for (var i = 0; i < s.history.length; i++) {
      if (s.history[i].id === mtgEditingEntryId) {
        s.history[i].content = text;
        s.history[i].timestamp = Date.now();
        // 同步更新最新版本快照
        var vs = s.history[i].versions;
        if (Array.isArray(vs) && vs.length > 0) {
          vs[vs.length - 1].content = text;
          vs[vs.length - 1].timestamp = Date.now();
        }
        found = true;
        break;
      }
    }
    mtgEditingEntryId = null;
    mtgHideEditBanner();
    if (found) {
      saveState();
      mtgRenderChat(s);
      showToast(T('meetingEdited'));
    }
    _mtgSendingLock = false; // 解锁
    return;
  }

  var newEntry = {
    id: mtgUid(), role: 'user', content: text, timestamp: Date.now()
  };
  s.history.push(newEntry);
  s.turnCount = (s.turnCount || 0) + 1;
  saveState();

  mtgAppendCard(newEntry);

  // 调用 AI，并在结束后解锁
  mtgAiRespond(s).finally(function() {
    _mtgSendingLock = false;
  });
}


/* ══════════════════════════════════
   Reply Parsing (respond / initialScene / regenerate 共用)
   ══════════════════════════════════ */
function mtgParseReply(raw, reasoningHint) {
  // ★ 共用全站的 splitReasoning：<thinking> / 【思考】 多格式容錯，
  //   且「切完正文變空」時會安全回退，不會像舊版把整段回覆吃掉。
  var split = (typeof splitReasoning === 'function')
    ? splitReasoning(raw)
    : { content: (raw == null ? '' : String(raw)), reasoning: '', source: '' };

  var content = String(split.content || '').trim();
  var reasoning = String(split.reasoning || '').trim();
  var reasoningSource = split.source || '';

  // ★ 原生思考（DeepSeek-R1 等 reasoning_content）：模型沒自己寫 <thinking> 時採用
  if (!reasoning && reasoningHint) {
    reasoning = String(reasoningHint).trim();
    reasoningSource = reasoning ? 'native' : '';
  }

  // ★ 抽取【選項】（簡繁都吃）
  var options = [];
  var optionMatch = content.match(/【(?:选项|選項)】([\s\S]*)/);
  if (optionMatch) {
    var optionText = optionMatch[1].trim();
    content = content.replace(/【(?:选项|選項)】[\s\S]*/, '').trim();
    optionText.split('\n').forEach(function(line) {
      line = line.trim();
      if (!line) return;
      line = line.replace(/^\d+[\.\、\-]\s*/, '').trim();
      if (line) options.push(line);
    });
  }

  if (typeof clampCot === 'function') reasoning = clampCot(reasoning);

  return {
    content: content,
    reasoning: reasoning,
    reasoningSource: reasoningSource,
    options: options
  };
}

/* ── 本次請求的 API 參數 ──
   meta 由呼叫端持有（取代全域 sendChat.lastReasoning，避免並發污染）
   CoT 開啟時提高輸出上限：推理 token 與正文共用額度 */
function _mtgChatOpts(session) {
  var opts = { meta: {} };
  if (session && session.enableCoT) {
    var floor = (typeof COT_MIN_MAX_TOKENS === 'number') ? COT_MIN_MAX_TOKENS : 4096;
    var byWc = ((session.wc && session.wc.max) ? session.wc.max : 300) * 3;
    opts.maxTokens = Math.max(byWc, floor);
  }
  return opts;
}

/* ── 建立帶版本快照的新 entry ── */
function _mtgNewEntry(opts) {
  var ts = Date.now();
  var entry = {
    id: mtgUid(),
    role: opts.role,
    content: opts.content,
    timestamp: ts,
    version: 1,
    versions: [{
      v: 1,
      content: opts.content,
      reasoning: opts.reasoning || '',
      options: opts.options ? opts.options.slice() : [],
      timestamp: ts
    }]
  };
  if (opts.reasoning) entry.reasoning = opts.reasoning;
  if (opts.reasoningSource) entry.cotSource = opts.reasoningSource;
  if (opts.cotOnly) {
    entry.cotOnly = true;
    if (opts.truncated) entry.truncated = true;
  }
  if (opts.options && opts.options.length > 0) entry.options = opts.options;
  if (opts.group) {
    entry.group = true;
    entry.charIds = opts.charIds || [];
    entry.charName = opts.charName || '';
  } else {
    entry.charName = opts.charName;
    entry.charId = opts.charId;
  }
  return entry;
}

/* ── 多角色：一次提示詞 → 只生成一篇協作文章 ── */
async function mtgRespondGroup(session, api) {
  var chars = mtgGetSessionChars(session);
  if (!chars.length) return;

  var ctxMsgs = mtgBuildContextMessages(session, null);
  var _wbInj = (typeof mtgResolveWbInjection === 'function')
    ? mtgResolveWbInjection(session, null, chars, ctxMsgs) : null;
  // ★ 非同步預取各角色記憶（Embedding 優先）→ mtgBuildGroupSystemPrompt 內同步讀取
  if (typeof prefetchMemoryContext === 'function') {
    try { await Promise.all(chars.map(function(c) { return prefetchMemoryContext(c.id); })); } catch (e) {}
  }
  var sysPrompt = mtgBuildGroupSystemPrompt(session, chars, _wbInj);
  if (_wbInj && _wbInj.history && _wbInj.history.length && typeof applyWorldbookHistory === 'function') {
    applyWorldbookHistory(ctxMsgs, _wbInj.history);
  }
  var messages = [{ role: 'system', content: sysPrompt }].concat(ctxMsgs);

  var _opts = _mtgChatOpts(session);
  var reply = await sendChat(api, messages, _opts);
  var _nativeCot = (_opts.meta && _opts.meta.reasoning) ? _opts.meta.reasoning : '';
  if ((!reply || !reply.trim()) && !_nativeCot) return;

  var parsed = mtgParseReply(reply, _nativeCot);
  var entry = _mtgNewEntry({
    role: 'char',
    group: true,
    charIds: session.charIds.slice(),
    charName: chars.map(function(c) { return c.name; }).join('、'),
    content: parsed.content,
    reasoning: parsed.reasoning,
    reasoningSource: parsed.reasoningSource,
    options: parsed.options,
    cotOnly: !parsed.content,
    truncated: !!(_opts.meta && _opts.meta.truncated)
  });
  session.history.push(entry);
  mtgHideTyping();
  mtgAppendCard(entry);
}


/* ══════════════════════════════════
   AI Logic
   ══════════════════════════════════ */
async function mtgAiRespond(session) {
  var api = (state.apis || []).find(function(a) { return a.id === state.activeApiId; });
  if (!api || !api.url) { showToast(T('configApi')); return; }
  if (!api.model) { showToast(T('selectModel')); return; }
  if (typeof sendChat !== 'function') { showToast(T('configApi')); return; }

  if (!session.charIds || session.charIds.length === 0) {
    showToast(T('meetingNoCharsSelected'));
    return;
  }

  mtgGenerating = true;
  mtgSetSendEnabled(false);
  mtgShowTyping();

  try {
    if (mtgIsGroupSession(session)) {
      // ★ 多角色：只生成一篇「多角色協作」文章
      await mtgRespondGroup(session, api);
    } else {
      // 單角色：沿用原有流程（實際只會跑一次）
      for (var i = 0; i < session.charIds.length; i++) {
        var charId = session.charIds[i];
        var ch = mtgGetCharById(charId);
        if (!ch) continue;

        try {
          var ctxMsgs = mtgBuildContextMessages(session, ch);
          var _wbInj = (typeof mtgResolveWbInjection === 'function')
            ? mtgResolveWbInjection(session, ch, null, ctxMsgs) : null;
          // ★ 非同步預取記憶（Embedding 優先）
          if (typeof prefetchMemoryContext === 'function') {
            try { await prefetchMemoryContext(ch.id); } catch (e) {}
          }
          var sysPrompt = mtgBuildSystemPrompt(session, ch, _wbInj);
          if (_wbInj && _wbInj.history && _wbInj.history.length && typeof applyWorldbookHistory === 'function') {
            applyWorldbookHistory(ctxMsgs, _wbInj.history);
          }
          var messages = [{ role: 'system', content: sysPrompt }].concat(ctxMsgs);

          var _charOpts = _mtgChatOpts(session);
          var reply = await sendChat(api, messages, _charOpts);
          var _charNativeCot = (_charOpts.meta && _charOpts.meta.reasoning) ? _charOpts.meta.reasoning : '';

          if ((reply && reply.trim()) || _charNativeCot) {
            var parsed = mtgParseReply(reply, _charNativeCot);
            var newEntry = _mtgNewEntry({
              role: 'char',
              charName: ch.name,
              charId: ch.id,
              content: parsed.content,
              reasoning: parsed.reasoning,
              reasoningSource: parsed.reasoningSource,
              options: parsed.options,
              cotOnly: !parsed.content,
              truncated: !!(_charOpts.meta && _charOpts.meta.truncated)
            });
            session.history.push(newEntry);
            mtgHideTyping();
            mtgAppendCard(newEntry);
            if (i < session.charIds.length - 1) mtgShowTyping();
          }
        } catch (charErr) {
          console.error('[Meeting-Memory] Character "' + ch.name + '" failed:', charErr);
        }
      }
    }

    saveState();

    if (session.turnSummary) {
      await mtgCheckAutoSummarize(session);
    }

  } catch (e) {
    console.error('[Meeting-Memory] AI respond error:', e);
    if (!apiErrorWasShown(e)) showToast(T('error') + ': ' + (e.message || String(e)));
  } finally {
    mtgGenerating = false;
    mtgSetSendEnabled(true);
    mtgHideTyping();
  }
}

async function mtgGenerateInitialScene(session) {
  var api = (state.apis || []).find(function(a) { return a.id === state.activeApiId; });
  if (!api || !api.url || !api.model || typeof sendChat !== 'function') return;
  if (!session.charIds || session.charIds.length === 0) return;

  mtgGenerating = true;
  mtgSetSendEnabled(false);
  mtgShowTyping();

  try {
    var isGroup = mtgIsGroupSession(session);
    var _openChars = isGroup ? mtgGetSessionChars(session) : null;
    var ch = isGroup ? null : mtgGetCharById(session.charIds[0]);
    if (!isGroup && !ch) return;
    var _wbInj = (typeof mtgResolveWbInjection === 'function')
      ? mtgResolveWbInjection(session, ch, _openChars, []) : null;
    // ★ 非同步預取記憶（Embedding 優先）
    if (typeof prefetchMemoryContext === 'function') {
      try {
        var _pfChars = isGroup ? (_openChars || []) : (ch ? [ch] : []);
        await Promise.all(_pfChars.map(function(c) { return prefetchMemoryContext(c.id); }));
      } catch (e) {}
    }
    var sysPrompt = isGroup
      ? mtgBuildGroupSystemPrompt(session, _openChars, _wbInj)
      : mtgBuildSystemPrompt(session, ch, _wbInj);
    sysPrompt += '\n\nGenerate the opening scene. Set the stage, describe the world, and establish the initial situation. Write as the narrator.\n';

    var _initOpts = _mtgChatOpts(session);
    var reply = await sendChat(api, [
      { role: 'system', content: sysPrompt },
      { role: 'user', content: 'Begin the story.' }
    ], _initOpts);

    var _initNativeCot = (_initOpts.meta && _initOpts.meta.reasoning) ? _initOpts.meta.reasoning : '';
    if ((reply && reply.trim()) || _initNativeCot) {
      var parsed = mtgParseReply(reply, _initNativeCot);
      var newEntry = _mtgNewEntry({
        role: 'system',
        content: parsed.content,
        reasoning: parsed.reasoning,
        reasoningSource: parsed.reasoningSource,
        cotOnly: !parsed.content,
        truncated: !!(_initOpts.meta && _initOpts.meta.truncated)
      });
      session.history.push(newEntry);
      saveState();
      mtgHideTyping();
      mtgAppendCard(newEntry);
    }
  } catch (e) {
    console.error('[Meeting-Memory] Initial scene failed:', e);
  } finally {
    mtgGenerating = false;
    mtgSetSendEnabled(true);
    mtgHideTyping();
  }
}


/* ══════════════════════════════════
   Message Actions: Delete / Edit / Regenerate
   ══════════════════════════════════ */
function mtgDeleteEntry(entryId) {
  if (!mtgCurrentSession) return;
  if (!confirm(T('meetingDeleteMsgConfirm'))) return;
  var s = mtgCurrentSession;

  var idx = -1;
  for (var i = 0; i < s.history.length; i++) {
    if (s.history[i].id === entryId) { idx = i; break; }
  }
  s.history = s.history.filter(function(e) { return e.id !== entryId; });

  // 收斂摘要游標，避免刪除後越界
  var lastIdx = s.lastSummarizedEntryIdx || 0;
  if (idx >= 0 && idx < lastIdx) lastIdx -= 1;
  if (lastIdx < 0) lastIdx = 0;
  if (lastIdx > s.history.length) lastIdx = s.history.length;
  s.lastSummarizedEntryIdx = lastIdx;

  delete _mtgViewVersion[entryId];
  saveState();

  var card = document.querySelector('.mtg-msg-card[data-entry-id="' + entryId + '"]');
  if (card) {
    card.style.opacity = '0';
    card.style.transform = 'scale(.96)';
    setTimeout(function() { card.remove(); }, 220);
  }
  showToast(T('meetingDeleted'));
}

function mtgEditEntry(entryId) {
  if (!mtgCurrentSession) return;
  var s = mtgCurrentSession;
  var entry = null;
  for (var i = 0; i < s.history.length; i++) {
    if (s.history[i].id === entryId) { entry = s.history[i]; break; }
  }
  if (!entry) return;
  mtgEditingEntryId = entryId;
  var inp = document.getElementById('meetingWriteInput');
  if (inp) {
    inp.value = entry.content;
    inp.focus();
    inp.style.height = 'auto';
    inp.style.height = Math.min(inp.scrollHeight, 100) + 'px';
  }
  mtgShowEditBanner();
}

async function mtgRegenerateEntry(entryId) {
  if (mtgGenerating || !mtgCurrentSession || _mtgRegeneratingId) return;
  var s = mtgCurrentSession;
  var entry = null;
  for (var i = 0; i < s.history.length; i++) {
    if (s.history[i].id === entryId) { entry = s.history[i]; break; }
  }
  if (!entry || entry.role !== 'char') return;

  var isGroup = entry.group || mtgIsGroupSession(s);

  var ch = null;
  if (!isGroup) {
    if (entry.charId) ch = mtgGetCharById(entry.charId);
    if (!ch && entry.charName) {
      ch = (state.characters || []).find(function(c) { return c.name === entry.charName; });
    }
    if (!ch) { showToast(T('error')); return; }
  }

  var api = (state.apis || []).find(function(a) { return a.id === state.activeApiId; });
  if (!api || !api.url || !api.model) { showToast(T('configApi')); return; }
  if (typeof sendChat !== 'function') { showToast(T('configApi')); return; }

  // ★ 確保舊內容已存成版本快照（不刪除、不 append）
  mtgEnsureVersions(entry);

  _mtgRegeneratingId = entry.id;
  mtgGenerating = true;
  mtgSetSendEnabled(false);

  try {
    if (typeof mtgSetCardLoading === 'function') mtgSetCardLoading(entry.id, true);
    var ctxMsgs = isGroup
      ? mtgBuildContextMessages(s, null)
      : mtgBuildContextMessages(s, ch);
    var _wbInj = (typeof mtgResolveWbInjection === 'function')
      ? mtgResolveWbInjection(s, isGroup ? null : ch, isGroup ? mtgGetSessionChars(s) : null, ctxMsgs)
      : null;
    // ★ 非同步預取記憶（Embedding 優先）
    if (typeof prefetchMemoryContext === 'function') {
      try {
        var _pfChars2 = isGroup ? mtgGetSessionChars(s) : [ch];
        await Promise.all((_pfChars2 || []).filter(Boolean).map(function(c) { return prefetchMemoryContext(c.id); }));
      } catch (e) {}
    }
    var sysPrompt = isGroup
      ? mtgBuildGroupSystemPrompt(s, mtgGetSessionChars(s), _wbInj)
      : mtgBuildSystemPrompt(s, ch, _wbInj);
    if (_wbInj && _wbInj.history && _wbInj.history.length && typeof applyWorldbookHistory === 'function') {
      applyWorldbookHistory(ctxMsgs, _wbInj.history);
    }
    var messages = [{ role: 'system', content: sysPrompt }].concat(ctxMsgs);

    var _regOpts = _mtgChatOpts(s);
    var reply = await sendChat(api, messages, _regOpts);
    var _regNativeCot = (_regOpts.meta && _regOpts.meta.reasoning) ? _regOpts.meta.reasoning : '';
    if ((!reply || !reply.trim()) && !_regNativeCot) {
      showToast(T('error'));
      return;
    }

    // ★ await 後重新確認會話與 entry 仍存在，避免誤改
    if (mtgCurrentSession !== s) return;
    var still = null;
    for (var k = 0; k < s.history.length; k++) {
      if (s.history[k].id === entry.id) { still = s.history[k]; break; }
    }
    if (!still) return;
    entry = still;

    var parsed = mtgParseReply(reply, _regNativeCot);
    var ts = Date.now();
    var newV = (entry.version || 1) + 1;
    var _cotOnly = !parsed.content && !!parsed.reasoning;

    entry.versions.push({
      v: newV,
      content: parsed.content,
      reasoning: parsed.reasoning,
      options: parsed.options.slice(),
      timestamp: ts
    });
    entry.version = newV;
    entry.content = parsed.content;
    entry.reasoning = parsed.reasoning || '';
    entry.cotSource = parsed.reasoningSource || '';
    entry.options = parsed.options;
    entry.timestamp = ts;
    if (_cotOnly) {
      entry.cotOnly = true;
      if (_regOpts.meta && _regOpts.meta.truncated) entry.truncated = true;
    } else {
      delete entry.cotOnly;
      delete entry.truncated;
    }

    delete _mtgViewVersion[entry.id];
    saveState();
    // ★ 只重繪這一張卡：不 append、不整頁重繪、不捲動
    mtgRerenderCard(entry.id);
  } catch (e) {
    console.error('[Meeting-Memory] Regenerate failed:', e);
    if (!apiErrorWasShown(e)) showToast(T('error') + ': ' + (e.message || String(e)));
  } finally {
    _mtgRegeneratingId = null;
    mtgGenerating = false;
    mtgSetSendEnabled(true);
    if (typeof mtgSetCardLoading === 'function') mtgSetCardLoading(entryId, false);
  }
}

/* ── 找出使用者訊息對應的 AI 回覆（下一個 user 之前的最後一個 char） ── */
function mtgFindReplyEntryForUser(session, userEntryId) {
  if (!session || !session.history) return null;
  var idx = -1;
  for (var i = 0; i < session.history.length; i++) {
    if (session.history[i].id === userEntryId) { idx = i; break; }
  }
  if (idx < 0) return null;
  var target = null;
  for (var j = idx + 1; j < session.history.length; j++) {
    if (session.history[j].role === 'user') break;
    if (session.history[j].role === 'char') target = session.history[j];
  }
  return target;
}

/* ── User 卡片的 Retry：重新生成其對應的 AI 回覆 ── */
async function mtgRetryUserReply(userEntryId) {
  if (mtgGenerating || !mtgCurrentSession || _mtgRegeneratingId) return;
  var s = mtgCurrentSession;
  var target = mtgFindReplyEntryForUser(s, userEntryId);
  if (target) return mtgRegenerateEntry(target.id);
  // 尚無 AI 回覆 → 產生一則（此情況會新增一張卡）
  return mtgAiRespond(s);
}

function mtgShowEditBanner() {
  var banner = document.getElementById('mtgEditBanner');
  if (!banner) return;
  banner.style.display = 'flex';
  banner.innerHTML =
    '<div class="mtg-edit-banner-info">' +
      '<svg viewBox="0 0 14 14" style="width:12px;height:12px;stroke:#86868b;fill:none;stroke-width:1.5;stroke-linecap:round;stroke-linejoin:round">' +
        '<path d="M10 2l2 2M3 9l7-7 2 2-7 7H3V9z"/>' +
      '</svg>' +
      '<span>' + T('meetingEditing') + '</span>' +
    '</div>' +
    '<button class="mtg-edit-banner-cancel" onclick="mtgCancelEdit()">' + T('meetingCancel') + '</button>';
}

function mtgHideEditBanner() {
  var banner = document.getElementById('mtgEditBanner');
  if (banner) banner.style.display = 'none';
}

function mtgCancelEdit() {
  mtgEditingEntryId = null;
  mtgHideEditBanner();
  var inp = document.getElementById('meetingWriteInput');
  if (inp) { inp.value = ''; inp.style.height = 'auto'; }
}

// ★★★ 选项点击（document 委派，避免 inline 拼接引號） ★★★
document.addEventListener('click', function(e) {
  var btn = e.target.closest('.mtg-option-btn');
  if (!btn) return;

  var textEl = btn.querySelector('.mtg-opt-text');
  if (!textEl) {
    textEl = btn;
  }
  var text = (textEl.innerText || '').trim();
  text = text.replace(/^\d+[\.\、\-]\s*/, '').trim();

  var inp = document.getElementById('meetingWriteInput');
  if (inp) {
    inp.value = text;
    inp.focus();
    setTimeout(function() {
      inp.style.height = '1px';
      inp.style.height = Math.min(inp.scrollHeight, 100) + 'px';
    }, 50);
  }
});
