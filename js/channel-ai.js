// ========== js/channel-ai.js ==========
// Channel Phase 4 — 手動「生成回覆」＋複用單人聊天的 Prompt 邏輯（Phase 7：回覆分段成多個氣泡）
//
// 設計
//   • 每位成員的 AI 由「自己的瀏覽器 + 自己的 API key」產生（owner client）
//   • Phase 4 起改為「手動觸發」：使用者 @ 了角色 → 按輸入框左側的生成鈕才呼叫 AI
//     （AUTO_TRIGGER_ON_INCOMING = false；想恢復收到訊息就自動回可改 true）
//   • Prompt 主體直接複用 js/prompt.js 的 buildSystemPrompt()：
//       角色人設 / 世界書 / 使用者（面具）人設 / 記憶 / 心情 / 語言全部沿用單聊設定，
//     再於尾端覆寫成「群聊純對話」規則（禁止【動作】等三段式標籤、禁止 <thinking>）。
//   • AI 回覆一律 sender_type='ai'、sender_user_id=自己（符合現有 RLS）
//   • AI 回覆不寫 mention_char_ids → 結構上不可能互相觸發無限鏈
//
// Phase 7：AI 回覆「一句話一條訊息」
//   • Prompt 要求 1～3 句，句子之間用 ---SPLIT--- 分隔（沿用 js/prompt.js 單聊的既有慣例）
//   • 收到回覆後 channelAiSplitReply() 切成陣列，逐條寫入 room_messages
//     （每條間隔 BUBBLE_DELAY_MS，Realtime 推播時會有「連續彈出」的節奏）
//   • client_msg_id = 'ai:<觸發訊息 id>:<序號>'（0,1,2…）→ 對上 (room_id, client_msg_id)
//     唯一索引；同一段重複觸發只會撞 23505（視為已寫過，跳過該段繼續下一段）
//   • 第一條帶 reply_to = 觸發訊息 id，其餘為 null（接續氣泡）
//   • 前端氣泡分組（_channelAuthorKey = 'ai:<character_id>'）→ 第二條起不重複顯示名字 / 頭像
//
// 依賴（皆為全域）：window.ChannelData、window.sendChat、state.apis、
//   buildSystemPrompt / buildCharacterPersonaBlock / getCharConfig（選用）、
//   parseThreePartReply / stripTransferTags（選用）、
//   channel.js 的 _channel* 變數與 UI 函式
(function () {
  'use strict';

  var COOLDOWN_MS   = 10000;   // ★ 防爆：同角色 10 秒冷卻（手動連點保護）
  var CONTEXT_MAX   = 50;      // ★ Phase 5：送進 AI 的最近訊息數（原 20，改 50 讓回覆更連貫）
  var REPLY_MAX     = 1200;    // AI 回覆長度上限（字）
  var PERSONA_MAX   = 2000;    // 角色人設截斷長度（沒有本機角色資料時的備援）
  var REMOTE_HIDE_MS = 6000;   // 「正在輸入」提示自動消失

  /* ★ Phase 7：一句話一條訊息 */
  var BUBBLE_DELAY_MS = 400;   // 每條訊息之間的停頓（300～500ms 有「連續彈出」的節奏）
  var MAX_BUBBLES     = 4;     // 最多幾個氣泡（Prompt 要求 1～3；多出來的併進最後一條，避免洗版）
  // 分隔符：主用 ---SPLIT---（與 js/prompt.js 單聊一致），另外容忍模型自己發明的寫法
  var SPLIT_RE = /-{2,}\s*SPLIT\s*-{2,}|\|\|\||<SPLIT>/gi;
  var SENTENCE_FALLBACK_MIN = 24;  // 沒吐分隔符時的備援拆句門檻（太短就不拆）

  // ★ Phase 4：手動觸發。設成 true 就恢復「收到 @ 訊息就自動回」的行為。
  var AUTO_TRIGGER_ON_INCOMING = false;

  var _aiHandled       = {};   // msgId → true（自動模式：同一則只處理一次）
  var _aiReplied       = {};   // triggerId → true（本機剛回過，等 realtime 回來前先擋重複）
  var _aiCooldown      = {};   // roomId:charId → timestamp
  var _aiBusy          = {};   // roomId:charId → true（請求中）
  var _aiNoApiNotified = {};   // roomId:charId → true（沒設定 API 只提示一次）
  var _aiRemoteTimer   = null;
  var _aiBtnLoading    = false;

  var LANG_MAP = {
    'zh-CN': '簡體中文', 'zh-TW': '繁體中文', 'ko': '한국어', 'ja': '日本語',
    'en': 'English', 'yue': '粵語', 'es': 'español', 'fr': 'français'
  };

  /* ---------------- 小工具 ---------------- */

  function _uid() {
    if (window.ChannelData && ChannelData.currentUserId) {
      var id = ChannelData.currentUserId();
      if (id) return id;
    }
    return (window.__user && window.__user.id) ? window.__user.id : null;
  }

  function _key(charId) {
    var roomId = (typeof _channelCurrentRoom !== 'undefined' && _channelCurrentRoom)
      ? _channelCurrentRoom.id : '';
    return String(roomId) + ':' + String(charId || '');
  }

  function _room() {
    return (typeof _channelCurrentRoom !== 'undefined') ? _channelCurrentRoom : null;
  }

  function _memberList() {
    return (typeof _channelMembers !== 'undefined' && _channelMembers) ? _channelMembers : [];
  }

  // 我在這個房間的成員列（帶入的角色）
  // Phase 6：已離開（status='left'）→ 視同沒有成員列（不能再代角色發言）
  function _myMember() {
    var uid = _uid();
    if (!uid) return null;
    var list = _memberList();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].user_id === uid) {
        return (list[i].status && list[i].status !== 'active') ? null : list[i];
      }
    }
    var fallback = (typeof _channelMe !== 'undefined') ? _channelMe : null;
    if (fallback && fallback.status && fallback.status !== 'active') return null;
    return fallback;
  }

  // Phase 6：目前房間是否唯讀（已結束 / 已離開）→ 直接擋掉，避免燒 API key
  function _readOnlyReason() {
    var room = _room();
    if (room && room.status === 'ended') return 'ended';
    if (!(typeof _channelReadOnly !== 'undefined' && _channelReadOnly)) return '';
    var members = (typeof _channelMembers !== 'undefined') ? _channelMembers : null;
    if (!members) {
      return (typeof _channelReadOnlyReason !== 'undefined' && _channelReadOnlyReason) || 'readonly';
    }
    // 用最新的房間 + 成員列再確認（避免旗標過期，例如重新加入後忘了解除）
    return (typeof _channelRoomMode === 'function')
      ? _channelRoomMode(room, members, _myMember())
      : ((typeof _channelReadOnlyReason !== 'undefined' && _channelReadOnlyReason) || 'readonly');
  }

  /* Phase 6：最近訊息裡 @ 的是「別人的角色」→ 只能由那位玩家的瀏覽器回覆
     回傳 { name, owner } 或 null（用來給出比「沒有 @ 你」更精準的提示）*/
  function _mentionOwnedByOthers() {
    var me = _myMember();
    var myChar = me && me.character_id;
    var uid = _uid();
    var list = (typeof _channelMessages !== 'undefined' && _channelMessages) ? _channelMessages : [];
    var members = _memberList();
    var from = Math.max(0, list.length - 20);       // 只看最近 20 則
    for (var i = list.length - 1; i >= from; i--) {
      var m = list[i];
      if (!m || (m.sender_type || 'human') !== 'human') continue;
      var ids = Array.isArray(m.mention_char_ids) ? m.mention_char_ids : [];
      for (var j = 0; j < ids.length; j++) {
        if (myChar && ids[j] === myChar) continue;  // 我的角色，交給 _pendingTrigger 判斷
        var owner = null;
        for (var k = 0; k < members.length; k++) {
          if (members[k] && members[k].character_id === ids[j]) { owner = members[k]; break; }
        }
        if (!owner) continue;
        if (uid && owner.user_id === uid) continue; // 保險：自己帳號的角色不算「別人」
        return {
          name: owner.character_name || owner.display_name || 'Character',
          owner: owner.display_name || ''
        };
      }
    }
    return null;
  }

  // 目前可用的 API（Custom: Channel 車道；未綁定時使用 Main）
  function _api() {
    if (typeof getApiForLane === 'function') {
      var laneApi = getApiForLane('custom:channel');
      if (laneApi && laneApi.url && laneApi.model) return laneApi;
    }
    var apis = (window.state && Array.isArray(state.apis)) ? state.apis : [];
    if (!apis.length) return null;
    var act = null;
    if (state.activeApiId) {
      for (var i = 0; i < apis.length; i++) {
        if (apis[i] && apis[i].id === state.activeApiId) { act = apis[i]; break; }
      }
    }
    if (!act && apis.length === 1) act = apis[0];
    if (!act || !act.url || !act.model) return null;
    return act;
  }

  function _localNotice(text) {
    if (typeof _channelSystemNotice === 'function') _channelSystemNotice(text);
  }

  function _toast(text) {
    if (typeof showToast === 'function') {
      try { showToast(text); return; } catch (e) {}
    }
    _localNotice(text);
  }

  function _sleep(ms) {
    return new Promise(function (resolve) { setTimeout(resolve, Math.max(0, ms || 0)); });
  }

  /* Supabase 錯誤 → 統一訊息（DUPLICATE = 23505 唯一索引衝突） */
  function _friendly(err) {
    return (window.ChannelData && ChannelData.friendlyError)
      ? ChannelData.friendlyError(err)
      : String((err && err.message) || err);
  }

  /* ---------------- 狀態重置 ----------------
     _channelResetChat() 進房時呼叫：清掉本房的處理紀錄，
     並把「畫面上已載入的歷史訊息」全部標記為已處理
     （避免重新整理 / 手動刷新後把舊訊息重跑一次，且不依賴時鐘）。 */

  function channelAiResetSession() {
    _aiHandled = {};
    _aiReplied = {};
    _aiBusy = {};
    _aiNoApiNotified = {};
    _aiBtnLoading = false;
    _hideTyping();
    _hideRemoteTyping();
  }

  function channelAiMarkHistory(list) {
    (list || []).forEach(function (m) {
      if (m && m.id) _aiHandled[String(m.id)] = true;
    });
  }

  function channelAiOnRoomClosed() {
    _hideTyping();
    _hideRemoteTyping();
  }

  /* ---------------- 待回覆訊息的判定 ----------------
     條件：人類訊息、不是我打的、mention_char_ids 命中「我帶入的角色」、還沒被我的角色回過 */

  function _alreadyReplied(triggerId, charId) {
    if (triggerId && _aiReplied[String(triggerId)]) return true;
    var list = (typeof _channelMessages !== 'undefined' && _channelMessages) ? _channelMessages : [];
    var key = String(triggerId);
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (!m || (m.sender_type || 'human') !== 'ai') continue;
      if (charId && m.character_id && m.character_id !== charId) continue;
      if (m.reply_to && String(m.reply_to) === key) return true;
      var cid = m.client_msg_id ? String(m.client_msg_id) : '';
      // 舊格式 'ai:<id>' 與 Phase 7 的分段格式 'ai:<id>:<序號>'
      if (cid && (cid === 'ai:' + key || cid.indexOf('ai:' + key + ':') === 0)) return true;
    }
    return false;
  }

  // 最新一則「@ 了我、且還沒回」的人類訊息
  // 手動模式刻意「允許 @ 自己的角色」：一個人也能在房間裡測試角色的回覆
  // （自動模式 _autoTry 仍會擋掉自己打的訊息，避免變成自言自語的迴圈）
  function _pendingTrigger(me) {
    if (!me || !me.character_id) return null;
    if (me.status && me.status !== 'active') return null;   // Phase 6：已離開不再待回覆
    var list = (typeof _channelMessages !== 'undefined' && _channelMessages) ? _channelMessages : [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (!m || !m.id) continue;
      if ((m.sender_type || 'human') !== 'human') continue;      // AI / system 不觸發（斷鏈）
      var ids = Array.isArray(m.mention_char_ids) ? m.mention_char_ids : [];
      if (ids.indexOf(me.character_id) === -1) continue;         // 不是 @ 我
      if (_alreadyReplied(String(m.id), me.character_id)) continue;
      return m;
    }
    return null;
  }

  function channelAiPendingTrigger() {
    return _pendingTrigger(_myMember());
  }

  /* ---------------- 「生成回覆」按鈕狀態 ---------------- */

  function channelAiSyncButton() {
    var btn = document.getElementById('channelGenerateBtn');
    if (!btn) return;
    var room = _room();
    var me = _myMember();
    var ended = !!(room && room.status === 'ended');
    var readonlyReason = _readOnlyReason();                 // Phase 6
    var readonly = !!readonlyReason;
    var hasChar = !!(me && me.character_id);
    var pending = (!ended && !readonly && hasChar && !_aiBtnLoading) ? _pendingTrigger(me) : null;

    btn.disabled = !!ended || readonly || _aiBtnLoading;
    if (btn.classList) {
      if (pending) btn.classList.add('pending'); else btn.classList.remove('pending');
      if (_aiBtnLoading) btn.classList.add('loading'); else btn.classList.remove('loading');
    }
    if (ended) btn.title = 'Room ended';
    else if (readonly) btn.title = (readonlyReason === 'left') ? 'You left this room' : 'Read only';
    else if (!hasChar) btn.title = 'No character in this room';
    else if (pending) btn.title = 'Generate reply as ' + (me.character_name || 'your character');
    else {
      // Phase 6：@ 的是別人的角色 → 提示「只有那位玩家能回覆」
      var other = _mentionOwnedByOthers();
      btn.title = other
        ? ('Only ' + other.name + '’s player can reply')
        : 'Generate reply';
    }
  }

  /* ---------------- 手動觸發（Phase 4 主要入口） ---------------- */

  async function channelAiGenerateReply() {
    var room = _room();
    if (!room || !room.id) { _toast('Open a room first'); return; }

    // Phase 6：唯讀房間（已結束 / 已離開）→ 直接擋掉，不呼叫 AI、不動用使用者的 API key
    if (room.status === 'ended') { _toast('This room has ended'); return; }
    var readonlyReason = _readOnlyReason();
    if (readonlyReason){
      _toast(readonlyReason === 'left'
        ? '你已離開此房間，只能瀏覽歷史訊息'
        : '此房間已結束，只能瀏覽歷史訊息');
      channelAiSyncButton();
      return;
    }

    var me = _myMember();
    if (!me || !me.character_id) {
      _toast('你在這個房間沒有帶入角色，無法生成回覆');
      return;
    }

    var charName = me.character_name || '角色';
    var trigger = _pendingTrigger(me);
    if (!trigger) {
      // Phase 6：@ 的是別人的角色 → 明確告訴使用者「不能代為回覆」
      var other = _mentionOwnedByOthers();
      if (other) {
        _toast('該角色由其他玩家控制，無法代為回覆（' + other.name
          + (other.owner ? ' · ' + other.owner : '') + '）');
      } else {
        _toast('最近的訊息沒有 @ ' + charName + '（或已經回覆過了）');
      }
      channelAiSyncButton();
      return;
    }

    var k = _key(me.character_id);
    if (_aiBusy[k]) { _toast(charName + ' 正在生成回覆…'); return; }

    var left = COOLDOWN_MS - (Date.now() - (_aiCooldown[k] || 0));
    if (left > 0) {
      _toast('冷卻中，請等 ' + Math.ceil(left / 1000) + ' 秒再試');
      console.log('[channel-ai] 冷卻中，略過 →', charName);
      return;
    }

    var api = _api();
    if (!api) {
      _aiNoApiNotified[k] = true;
      _localNotice('本機尚未設定 API，' + charName + ' 無法回覆');
      return;
    }

    _aiBusy[k] = true;
    _aiCooldown[k] = Date.now();
    _aiHandled[String(trigger.id)] = true;
    _aiBtnLoading = true;
    channelAiSyncButton();
    try {
      await _run(trigger, me, api);
    } catch (err) {
      console.warn('[channel-ai] 生成回覆失敗:', err);
    } finally {
      _aiBusy[k] = false;
      _aiBtnLoading = false;
      channelAiSyncButton();
    }
  }

  /* ---------------- Realtime 通知（Phase 4：只更新按鈕，不自動回） ---------------- */

  function channelAiOnIncomingMessage(row) {
    try {
      channelAiSyncButton();
      if (!AUTO_TRIGGER_ON_INCOMING) return;
      _autoTry(row);
    } catch (e) {
      console.warn('[channel-ai] 觸發流程錯誤:', e);
    }
  }

  // 舊版自動觸發邏輯（AUTO_TRIGGER_ON_INCOMING = true 時才會用到）
  function _autoTry(row) {
    if (!row || !row.id) return;
    var room = _room();
    if (!room || !room.id || row.room_id !== room.id) return;
    if ((row.sender_type || 'human') !== 'human') return;     // AI / system 不再觸發（斷鏈）
    if (room.status === 'ended') return;                      // 房間結束不燒 token

    var me = _myMember();
    if (!me || !me.character_id) return;                      // 我沒帶角色 → 不關我的事
    var uid = _uid();
    if (uid && row.sender_user_id === uid) return;             // 自己打的訊息不叫自己的角色

    var ids = Array.isArray(row.mention_char_ids) ? row.mention_char_ids : [];
    if (ids.indexOf(me.character_id) === -1) return;           // 不是 @ 我

    var msgId = String(row.id);
    if (_aiHandled[msgId]) return;                             // 同一則只處理一次
    var k = _key(me.character_id);
    if (_aiBusy[k]) return;                                    // 這個角色已在生成中
    if (Date.now() - (_aiCooldown[k] || 0) < COOLDOWN_MS) {    // ★ 10 秒冷卻
      console.log('[channel-ai] 冷卻中，略過 →', me.character_name);
      return;
    }

    var api = _api();
    if (!api) {
      if (!_aiNoApiNotified[k]) {
        _aiNoApiNotified[k] = true;
        _localNotice('本機尚未設定 API，' + (me.character_name || '角色') + ' 無法回覆');
      }
      return;
    }

    _aiHandled[msgId] = true;
    _aiCooldown[k] = Date.now();
    _aiBusy[k] = true;
    _run(row, me, api).catch(function (err) {
      console.warn('[channel-ai] 產生回覆失敗:', err);
    }).then(function () {
      _aiBusy[k] = false;
      channelAiSyncButton();
    });
  }

  /* ★ Phase 7：備援 —— 模型沒吐分隔符但明顯是多句時，依句末標點拆
     （保守：總長度要 >= SENTENCE_FALLBACK_MIN，避免「嗯。好。」被硬拆） */
  function _splitSentences(text) {
    var s = String(text || '');
    var out = [];
    var buf = '';
    for (var i = 0; i < s.length; i++) {
      var ch = s.charAt(i);
      buf += ch;
      if ('。！？!?…'.indexOf(ch) === -1) continue;
      // 「？！」「。」+引號 之類的連續標點併在同一個氣泡
      var nxt = s.charAt(i + 1);
      if (nxt && /[。！？!?…～~」』”’"'）)]/.test(nxt)) continue;
      if (buf.trim()) { out.push(buf.trim()); buf = ''; }
    }
    if (buf.trim()) out.push(buf.trim());
    return out;
  }

  /* ★ Phase 7：AI 回覆 → 多條訊息
     回傳清理後的句子陣列（每句一個氣泡）；空陣列 = 這次沒有可用內容 */
  function channelAiSplitReply(raw) {
    var s = String(raw || '');
    if (!s.trim()) return [];

    var rawParts = s.split(SPLIT_RE);
    var parts = [];
    rawParts.forEach(function (p) {
      var c = channelAiCleanReply(p);       // 每段各自清三段式標籤 / CoT / 截斷
      if (c) parts.push(c);
    });
    if (!parts.length) return [];

    // 沒有分隔符、但看起來是多句話 → 依句末標點切（不然又會變成一大段）
    if (rawParts.length === 1 && parts.length === 1 && parts[0].length >= SENTENCE_FALLBACK_MIN) {
      var sentences = _splitSentences(parts[0]);
      if (sentences.length > 1) parts = sentences;
    }

    // 模型不聽話吐太多段 → 多出來的併進最後一條（不丟內容、也不洗版）
    if (parts.length > MAX_BUBBLES) {
      var tail = parts.slice(MAX_BUBBLES - 1).join(' ');
      parts = parts.slice(0, MAX_BUBBLES - 1).concat(tail);
    }
    return parts;
  }

  async function _run(trigger, me, api) {
    var charName = me.character_name || 'Character';
    _showTyping(me);
    _broadcastTyping(me, 'start');
    try {
      var _chId = me && me.character_id;
      // ★ 非同步預取記憶檢索（Embedding 優先）→ channelAiBuildMessages 內同步讀取
      if (_chId && typeof prefetchMemoryContext === 'function') {
        try { await prefetchMemoryContext(_chId); } catch (e) {}
      }
      var raw = await sendChat(api, channelAiBuildMessages(trigger, me), { lane: 'custom:channel' });
      var parts = channelAiSplitReply(raw);
      if (!parts.length) {
        _localNotice(charName + '（AI）這次沒有產生內容');
        return false;
      }
      _hideTyping();                              // 先收掉「正在輸入」，避免氣泡順序錯亂

      var written = 0;
      for (var i = 0; i < parts.length; i++) {
        var isFirst = (i === 0);
        var isLast  = (i === parts.length - 1);
        var saved = null;
        try {
          // ★ 寫回：sender_type='ai'，client_msg_id 帶序號做伺服器端冪等鎖
          saved = await ChannelData.sendMessage(trigger.room_id, {
            senderType: 'ai',
            characterId: me.character_id,
            characterName: charName,
            characterAvatar: me.character_avatar || null,
            content: parts[i],
            // Phase 7：只有第一條掛「回覆哪一則」，其餘是接續的氣泡
            replyTo: isFirst ? trigger.id : null,
            // Phase 7：'ai:<觸發訊息 id>:<序號>' → 多條訊息不會撞 (room_id, client_msg_id) 唯一索引
            clientMsgId: 'ai:' + trigger.id + ':' + i
          });
        } catch (partErr) {
          // 這一段先前已經寫過（重試 / 重複觸發）→ 跳過它，繼續寫後面的段
          if (_friendly(partErr) === 'DUPLICATE') continue;
          throw partErr;
        }
        written++;
        _hideTyping();
        // 本機立即顯示（Realtime 回音會被 appendChannelMessage 去重）
        if (saved && typeof appendChannelMessage === 'function') {
          try { appendChannelMessage(saved); } catch (e) {}
        }
        // Phase 7：兩條之間讓「正在輸入」閃一下 → 像真人連續打字
        if (!isLast) {
          _showTyping(me);
          await _sleep(BUBBLE_DELAY_MS);
          _hideTyping();
        }
      }
      if (parts.length > 1) console.log('[channel-ai] 分段回覆 →', parts.length, '條氣泡（實際寫入', written, '）');
      _aiReplied[String(trigger.id)] = true;
      return true;
    } catch (err) {
      var code = _friendly(err);
      if (code === 'DUPLICATE') {
        _aiReplied[String(trigger.id)] = true;     // 23505 = 已經回過了，安靜略過
      } else {
        console.warn('[channel-ai] 生成 / 寫入失敗:', code, err);
        _localNotice(charName + '（AI）暫時無法回覆：' + code);
        if (typeof showToast === 'function' && !apiErrorWasShown(err)) showToast('AI reply failed: ' + code);
      }
      return false;
    } finally {
      _hideTyping();
      _broadcastTyping(me, 'stop');
      channelAiSyncButton();
    }
  }


  /* ---------------- Prompt：複用單聊邏輯 + 群聊覆寫 ---------------- */

  function _charNameOf(m) {
    if (!m) return 'Member';
    return m.character_name || m.display_name || 'Member';
  }

  function _charOf(me) {
    if (typeof _channelFindChar === 'function') {
      try {
        var c = _channelFindChar(me && me.character_id);
        if (c) return c;
      } catch (e) {}
    }
    return null;
  }

  /* 單人聊天的 system prompt（人設 / 世界書 / 使用者面具 / 記憶 / 心情 / 語言）
     buildSystemPrompt 內部會讀 state.currentCharId 來替換 {{char}}、決定 chatMode，
     因此這裡「同步」暫時切換成房間角色，呼叫完立刻還原（呼叫是同步的，中間沒有 await）。 */
  function _singleChatBasePrompt(ch, me, wbInj) {
    var base = '';
    if (typeof buildSystemPrompt === 'function' && ch && window.state) {
      var hasPrev = Object.prototype.hasOwnProperty.call(state, 'currentCharId');
      var prevId = state.currentCharId;
      try {
        state.currentCharId = ch.id;
        var wbs = Array.isArray(state.worldbooks) ? state.worldbooks : [];
        var stk = Array.isArray(state.stickers) ? state.stickers : [];
        base = String(buildSystemPrompt(ch, wbs, stk, wbInj ? { wbInjection: wbInj } : null) || '');
      } catch (e) {
        console.warn('[channel-ai] buildSystemPrompt 失敗，退回精簡人設:', e);
        base = '';
      } finally {
        if (hasPrev) state.currentCharId = prevId;
        else { try { delete state.currentCharId; } catch (e2) {} }
      }
    }
    if (base) return base;

    // 沒有本機角色資料（例如換了一台裝置）→ 用 room_members 的角色快照
    var persona = '';
    if (typeof buildCharacterPersonaBlock === 'function' && ch) {
      try { persona = buildCharacterPersonaBlock(ch); } catch (e) { persona = ''; }
    }
    if (!persona && me && me.character_persona) {
      persona = '[Character Profile]\n' + me.character_persona;
    }
    return String(persona || '').trim().slice(0, PERSONA_MAX);
  }

  /* 群聊覆寫：把三段式私聊格式改成「純對話」 */
  function _channelRulesBlock(me) {
    var room = _room() || {};
    var charName = me.character_name || 'Character';
    var uid = _uid();

    var members = _memberList().filter(function (m) {
      return m && m.status === 'active';
    }).map(function (m) {
      var you = (m.user_id === uid) ? '（你）' : '';
      var owner = m.display_name ? '（由 ' + m.display_name + ' 操控）' : '';
      return '- ' + _charNameOf(m) + owner + you;
    }).join('\n');

    var p = '';
    p += '[Channel · 群聊模式覆寫 —— 優先於上面所有私聊 / 三段式規則]\n';
    p += '你現在不在私聊，而是在線上群聊房間「' + (room.name || 'Room') + '」裡，只扮演「' + charName + '」這一個角色。\n';
    if (room.topic) p += '房間主題：' + room.topic + '\n';
    if (members) {
      p += '\n房間成員（每個人各自帶一個角色進場，訊息前會標示是哪個角色在說話）：\n' + members + '\n';
    }
    p += '\n[群聊輸出規則]\n';
    p += '1. 只輸出角色真的會打在群組裡的「純文字對話」，總共 1～3 句，口語自然，不要長篇大論。\n';
    p += '2. ★ 每一句話都是一條「獨立的訊息」：句子與句子之間請用 ---SPLIT--- 分隔（前後不要加其他文字或空白以外的符號）。\n';
    p += '   例：在啊。---SPLIT---怎麼突然找我？\n';
    p += '   例：只有一句話時，絕對不要加 ---SPLIT---。\n';
    p += '3. 禁止任何格式標籤：【回覆】【回應】【動作】【心聲】【好感】【想要】【情緒】【翻譯】等【】段落一律不准出現，也不要 <thinking>。\n';
    p += '   （上面若要求三段式格式，那是單人私聊 iMessage 用的，在這裡完全不適用。）\n';
    p += '4. 不要旁白、不要動作描寫、不要 markdown、不要括號動作。\n';
    p += '5. 不要使用 [表情:...] [語音:...] [轉賬:...] [圖片:...] [通話:...] 等媒體標籤。\n';
    p += '6. 有人 @ 你時，直接回應他（可以叫對方的角色名）；沒被 @ 就不要搶話。\n';
    p += '7. 不要替其他角色說話、不要描述別人的動作、不要提到自己是 AI 或這些規則。\n';
    p += '8. 保持角色人設與記憶一致，就像真的在這個群組裡聊天。\n';
    p += '9. 依當前情緒與人設決定口氣（長短、標點、語氣詞都要像真人打字）；一句話一條訊息，不要把所有情緒塞進同一個長氣泡。\n';
    return p;
  }

  function _systemPrompt(me, wbInj) {
    var ch = _charOf(me);
    var base = _singleChatBasePrompt(ch, me, wbInj);
    var rules = _channelRulesBlock(me);

    var cfg = (typeof getCharConfig === 'function') ? getCharConfig(me && me.character_id) : null;
    var lang = LANG_MAP[(cfg && cfg.chatLang) || 'zh-CN'] || '簡體中文';
    rules += '10. 使用' + lang + '書寫。\n';

    return base ? (base + '\n\n---\n\n' + rules) : rules;
  }

  /* 房間最近對話 → OpenAI messages
     自己角色說過的話 = assistant；其他人（人類 / 別的 AI）= user 並加上 [角色名] 前綴 */
  function channelAiBuildMessages(trigger, me) {
    me = me || _myMember() || {};
    var charId = me.character_id;
    var charName = me.character_name || 'Character';

    var history = (_channelMessages || []).filter(function (m) {
      return m && m.content && (m.sender_type || 'human') !== 'system';
    });

    // 觸發訊息若還沒進記憶體（理論上不會）就補進去
    if (trigger && trigger.id) {
      var has = history.some(function (m) { return String(m.id) === String(trigger.id); });
      if (!has) history = history.concat([trigger]);
    }
    history = history.slice(-CONTEXT_MAX);

    var msgList = [];
    history.forEach(function (m) {
      var content = String(m.content || '');
      if ((m.sender_type || 'human') === 'ai' && m.character_id && m.character_id === charId) {
        msgList.push({ role: 'assistant', content: content });
      } else {
        msgList.push({ role: 'user', content: '[' + _charNameOf(m) + '] ' + content });
      }
    });

    // ★ 世界書：關鍵詞觸發 + 位置/深度（掃描實際送出的對話，不含下方合成指令）
    var _wbInj = (typeof buildWorldbookInjectionFromMessages === 'function')
      ? buildWorldbookInjectionFromMessages(_charOf(me), state.worldbooks, msgList) : null;
    var sysContent = _systemPrompt(me, _wbInj);
    if (_wbInj && _wbInj.history && _wbInj.history.length &&
        typeof applyWorldbookHistory === 'function') {
      applyWorldbookHistory(msgList, _wbInj.history);
    }

    var from = _charNameOf(trigger);
    msgList.push({
      role: 'user',
      content: '[系統] ' + from + ' 剛剛在房間裡 @ 了你。請以「' + charName +
        '」的身分，用 1～3 句純對話直接回應他；每一句都是一條獨立訊息，' +
        '句子之間用 ---SPLIT--- 分隔（只有一句就不要加）。不要任何標籤或旁白。'
    });
    return [{ role: 'system', content: sysContent }].concat(msgList);
  }

  /* 清掉三段式標籤 / 轉帳標籤，只留對話內容 */
  function channelAiCleanReply(raw) {
    var s = String(raw || '');
    if (typeof parseThreePartReply === 'function') {
      try {
        var p = parseThreePartReply(s);
        if (p && p.content) s = p.content;
      } catch (e) {}
    }
    if (typeof stripTransferTags === 'function') {
      try { s = stripTransferTags(s); } catch (e) {}
    }
    // 若模型仍輸出三段式：只留「回應」段落
    var m = s.match(/【(?:回应|回應|回复|回覆|内容|內容)】([\s\S]*?)(?=【|$)/);
    if (m && String(m[1]).trim()) s = m[1];
    // CoT 殘留
    s = s.replace(/<thinking>[\s\S]*?<\/thinking>/gi, '');
    // 其餘標籤（好感 / 想要 / 情緒 …）連同後面內容一起丟掉
    s = s.replace(/【(?:好感|想要|情绪|情緒|动作|動作|心声|心聲|翻译|翻譯)】[\s\S]*/g, '');
    s = String(s || '').trim();
    if (s.length > REPLY_MAX) s = s.slice(0, REPLY_MAX) + '…';
    return s;
  }


  /* ---------------- 「正在輸入」提示 ---------------- */

  function _showTyping(me) {
    var box = document.getElementById('channelMessages');
    if (!box) return;
    if (document.getElementById('channelTypingInd')) return;
    if (box.querySelector('.channel-empty')) box.innerHTML = '';
    var h = '<div class="msg-row received group-solo" id="channelTypingInd">'
      + '<div class="msg-avatar">' + _channelMemberAvatarHtml(me.character_avatar) + '</div>'
      + '<div class="channel-msg-main">'
      +   '<div class="channel-msg-name">' + _channelEsc(me.character_name || 'AI') + '</div>'
      +   '<div class="msg-bubble"><div class="typing-indicator"><span></span><span></span><span></span></div></div>'
      + '</div></div>';
    box.insertAdjacentHTML('beforeend', h);
    if (typeof channelScrollToBottom === 'function') channelScrollToBottom(true);
  }

  function _hideTyping() {
    var el = document.getElementById('channelTypingInd');
    if (el && el.parentNode) el.parentNode.removeChild(el);
  }

  /* 用同一個 Realtime channel 廣播「AI 正在輸入」，其他人的畫面才看得到 */
  function _broadcastTyping(me, phase) {
    var ch = (typeof _channelChannel !== 'undefined') ? _channelChannel : null;
    if (!ch || typeof ch.send !== 'function') return;
    try {
      var p = ch.send({
        type: 'broadcast',
        event: 'channel-typing',
        payload: {
          uid: _uid(),
          charId: me.character_id || null,
          name: me.character_name || 'AI',
          phase: phase
        }
      });
      if (p && typeof p.catch === 'function') p.catch(function () {});
    } catch (e) { /* 尚未訂閱時忽略 */ }
  }

  function channelAiOnRemoteTyping(payload) {
    if (!payload || !payload.name) return;
    var bar = document.getElementById('channelTypingBar');
    if (!bar) return;
    if (payload.phase === 'stop') {
      bar.style.display = 'none';
      bar.textContent = '';
      return;
    }
    var uid = _uid();
    if (payload.uid && uid && payload.uid === uid) return;   // 自己的：本機已有氣泡
    bar.textContent = payload.name + ' 正在輸入…';
    bar.style.display = 'block';
    clearTimeout(_aiRemoteTimer);
    _aiRemoteTimer = setTimeout(function () {
      bar.style.display = 'none';
      bar.textContent = '';
    }, REMOTE_HIDE_MS);
  }

  function _hideRemoteTyping() {
    clearTimeout(_aiRemoteTimer);
    var bar = document.getElementById('channelTypingBar');
    if (bar) {
      bar.style.display = 'none';
      bar.textContent = '';
    }
  }

  /* ---------------- 匯出 ---------------- */

  window.channelAiOnIncomingMessage = channelAiOnIncomingMessage;
  window.channelAiOnRemoteTyping    = channelAiOnRemoteTyping;
  window.channelAiOnRoomClosed      = channelAiOnRoomClosed;
  window.channelAiResetSession      = channelAiResetSession;
  window.channelAiMarkHistory       = channelAiMarkHistory;
  window.channelAiBuildMessages     = channelAiBuildMessages;
  window.channelAiCleanReply        = channelAiCleanReply;
  // Phase 7：分段（一句話一條訊息）
  window.channelAiSplitReply        = channelAiSplitReply;
  // Phase 4：手動生成回覆
  window.channelGenerateReply       = channelAiGenerateReply;
  window.channelAiSyncButton        = channelAiSyncButton;
  window.channelAiPendingTrigger    = channelAiPendingTrigger;

  console.log('[channel-ai] ✅ loaded（Phase 7：AI 回覆分段成多個氣泡）');
})();

