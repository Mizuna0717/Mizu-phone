// ==========================================================
//  PHONE CONTEXT — 統一手機 App 上下文建造器
//  ★ 所有「角色手機 App」在呼叫 AI 生成前，統一經過這裡組裝：
//    ① 角色人設（buildCharacterPersonaBlock）
//    ② 使用者 / 面具人設（buildUserPersonaBlock）
//    ③ 最近聊天記錄（state.chats[ownerCharId]）
//    ④ 長期 / 短期 / 核心 / 臨時記憶（buildMemoryContext）
//    ⑤ 世界書（resolveWorldbookInjection，含關鍵詞觸發 / 位置 / 深度）
//  載入順序：phone.js → phone-context.js → phone-*.js
//  依賴（皆為全域，runtime 時才取用）：
//    state / buildCharacterPersonaBlock / buildUserPersonaBlock /
//    buildMemoryContext / prefetchMemoryContext / resolveWorldbookInjection /
//    _pmsgPullOwnerChatHistory / _pmsgBuildOwnerBlock
// ==========================================================

;(function () {
  'use strict';

  function _pcEscape(s) {
    if (typeof esc === 'function') return esc(s);
    return String(s == null ? '' : s);
  }

  // ── ① 拉「角色 ↔ 使用者」最近聊天（複用 messages app 的實作）──
  function _pcPullRecentChats(ownerCharId, limit) {
    limit = (typeof limit === 'number' && limit > 0) ? limit : 20;
    if (!ownerCharId) return [];

    if (typeof _pmsgPullOwnerChatHistory === 'function') {
      try {
        var arr = _pmsgPullOwnerChatHistory(ownerCharId, limit) || [];
        if (arr.length) return arr;
      } catch (e) { /* fall through */ }
    }

    // 降級：直接從 state.chats 拉
    if (!state || !state.chats) return [];
    var raw = state.chats[ownerCharId];
    if (!Array.isArray(raw) || !raw.length) return [];
    var msgs = [];
    for (var i = 0; i < raw.length; i++) {
      var m = raw[i];
      if (!m) continue;
      var content = String(m.content || '').replace(/<[^>]*>/g, '').trim();
      if (!content) continue;
      var isUser = (m.role === 'user' || m.sender === 'user' || m.isUser === true);
      msgs.push({ sender: isUser ? 'user' : 'owner', content: content, timestamp: m.ts || m.timestamp || 0 });
    }
    if (!msgs.length) return [];
    msgs.sort(function (a, b) { return a.timestamp - b.timestamp; });
    return msgs.slice(-limit);
  }

  function _pcBuildChatHistoryBlock(ownerCharId, limit) {
    var recent = _pcPullRecentChats(ownerCharId, limit);
    if (!recent.length) return '';
    var out = '=== RECENT iMESSAGE (owner \u2194 user) ===\n';
    recent.forEach(function (m) {
      out += '  [' + (m.sender || '?') + '] ' + (m.content || '') + '\n';
    });
    return out + '\n';
  }

  // ── ② 角色人設（優先複用 messages app 的 _pmsgBuildOwnerBlock）──
  function _pcBuildOwnerBlock(ownerChar) {
    if (!ownerChar) return { name: 'the character', block: '', lang: 'zh', char: null };

    if (typeof _pmsgBuildOwnerBlock === 'function') {
      try {
        var r = _pmsgBuildOwnerBlock(ownerChar);
        if (r && r.block) return r;
      } catch (e) { /* fall through */ }
    }

    var name = ownerChar.name || 'the character';
    var pers = ownerChar.personality || ownerChar.persona || ownerChar.notes || ownerChar.desc || ownerChar.description || '';
    var bg = ownerChar.background || ownerChar.setting || ownerChar.bio || '';
    var sys = ownerChar.systemPrompt || '';

    var b = '  - Name: "' + name + '"\n';
    if (pers) b += '  - Personality: "' + pers + '"\n';
    if (bg) b += '  - Background: "' + bg + '"\n';
    if (sys) b += '  - Full persona: "' + sys.replace(/\s+/g, ' ').slice(0, 800) + '"\n';

    var lang = 'zh';
    if (typeof _pmsgDetectOwnerLang === 'function') {
      try { lang = _pmsgDetectOwnerLang(ownerChar) || 'zh'; } catch (e) {}
    }
    b += '  - Native language: "' + lang + '"\n';
    return { name: name, block: b, lang: lang, char: ownerChar };
  }

  // ── ③ 使用者 / 面具人設 ──
  function _pcBuildUserBlock(ownerChar) {
    if (typeof buildUserPersonaBlock === 'function') {
      try {
        var b = buildUserPersonaBlock(ownerChar || null) || '';
        return String(b).replace(/^\[User Identity\]\s*/i, '');
      } catch (e) { /* fall through */ }
    }
    var up = (state && state.userProfile) || {};
    return '  - Name: "' + (up.name || 'User') + '"\n';
  }

  // ── ④ 最近一次使用者訊息（給世界書 keyword 觸發用）──
  function _pcLastUserText(ownerCharId) {
    var recent = _pcPullRecentChats(ownerCharId, 60);
    for (var i = recent.length - 1; i >= 0; i--) {
      if (recent[i] && recent[i].sender === 'user' && recent[i].content) {
        return String(recent[i].content).slice(0, 300);
      }
    }
    return '';
  }

  // ── ⑤ 世界書（關鍵詞觸發 + 位置/深度；回傳純內容行，外層自行加標題）──
  function _pcBuildWorldBlock(ownerChar, contextText, lastUserText) {
    if (typeof resolveWorldbookInjection !== 'function') return '';
    try {
      var wbs = (state && state.worldbooks) || [];
      var inj = resolveWorldbookInjection(ownerChar || null, wbs, {
        contextText: contextText || '',
        lastUserText: lastUserText || ''
      });
      if (!inj) return '';
      var lines = [];
      if (Array.isArray(inj.top)) lines = lines.concat(inj.top);
      if (Array.isArray(inj.inline)) lines = lines.concat(inj.inline);
      // history 位置（depth 注入）在「純生成」場景沒有訊息陣列可插，退化為 inline 內容
      if (Array.isArray(inj.history)) {
        inj.history.forEach(function (u) { if (u && u.content) lines.push(u.content); });
      }
      if (Array.isArray(inj.bottom)) lines = lines.concat(inj.bottom);
      if (!lines.length) return '';
      return lines.join('\n');
    } catch (e) {
      console.warn('[phone-context] worldbook injection failed:', e && e.message || e);
      return '';
    }
  }

  // ── ⑥ 長期 / 短期記憶 ──
  function _pcBuildMemoryBlock(ownerCharId) {
    if (!ownerCharId || typeof buildMemoryContext !== 'function') return '';
    try {
      return buildMemoryContext(ownerCharId) || '';
    } catch (e) {
      console.warn('[phone-context] memory build failed:', e && e.message || e);
      return '';
    }
  }

  // ==========================================================
  //  同步版：直接組裝（記憶可能只走 TF-IDF 相關回憶）
  // ==========================================================
  function phoneBuildContext(ownerChar, opts) {
    opts = opts || {};
    var chatLimit = (typeof opts.chatLimit === 'number' && opts.chatLimit > 0) ? opts.chatLimit : 20;
    var ownerCharId = ownerChar ? ownerChar.id : null;

    var owner = _pcBuildOwnerBlock(ownerChar);
    var chatBlock = _pcBuildChatHistoryBlock(ownerCharId, chatLimit);
    var lastUser = _pcLastUserText(ownerCharId);

    var worldBlock = (opts.includeWorld === false) ? '' : _pcBuildWorldBlock(ownerChar, chatBlock, lastUser);
    var memoryBlock = (opts.includeMemory === false) ? '' : _pcBuildMemoryBlock(ownerCharId);
    var userBlock = (opts.includeUser === false) ? '' : _pcBuildUserBlock(ownerChar);

    return {
      ownerName: owner.name,
      ownerLang: owner.lang,
      ownerBlock: owner.block,
      ownerChar: owner.char,
      userName: (state && state.userProfile && state.userProfile.name) || 'User',
      userBlock: userBlock,
      chatHistoryBlock: chatBlock,
      worldBlock: worldBlock,
      memoryBlock: memoryBlock
    };
  }

  // ==========================================================
  //  非同步版：先 prefetch 記憶（啟用 Embedding 相關回憶），再同步組裝
  //  所有 App 的骰子主入口都應該 await 這一支
  // ==========================================================
  async function phonePrefetchContext(ownerChar, opts) {
    opts = opts || {};
    var ownerCharId = ownerChar ? ownerChar.id : null;
    if (ownerCharId && opts.skipPrefetch !== true && typeof prefetchMemoryContext === 'function') {
      try {
        await prefetchMemoryContext(ownerCharId);
      } catch (e) {
        console.warn('[phone-context] prefetch failed (fallback TF-IDF):', e && e.message || e);
      }
    }
    return phoneBuildContext(ownerChar, opts);
  }

  window._phoneBuildOwnerBlock = _pcBuildOwnerBlock;
  window._phoneBuildUserBlock = _pcBuildUserBlock;
  window._phoneBuildWorldBlock = _pcBuildWorldBlock;
  window._phoneBuildMemoryBlock = _pcBuildMemoryBlock;
  window.phoneBuildContext = phoneBuildContext;
  window.phonePrefetchContext = phonePrefetchContext;

  console.log('[phone-context.js] loaded — unified phone context builder ready');
})();
