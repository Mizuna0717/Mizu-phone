// ========== chat-parse.js ==========
// Three-part reply parsing, transfer processing, group positions

/* ═══════════════════════════════════════════
   ★ splitReasoning(raw) → { content, reasoning, source }
   全站共用的思維鏈抽取器（iMessage / Meeting / Yume 都走這裡）

   抽取策略（由安全到寬鬆）：
     1. 已閉合的思考標籤：<thinking> / <thought> / <reasoning> / [thinking] …
     2. 未閉合的 <thinking>（模型被 max_tokens 截斷）：
        切到第一個結構標籤為止；切不到就整段視為思考（正文留給呼叫端補提示）
     3. 【思考】 只切到「下一個結構標籤」為止 —— 絕不吃到字串尾
     4. 「思考：/分析：/推理：」開頭，且後面確實還有結構標籤才切
     5. 任何情況下若切完正文變空，且來源是 3/4 這兩條易誤判的規則 → 完全回退

   ★ 這裡是「開了 CoT 卻像沒輸出」的根治點：
     舊版 pattern 用 $ 收尾，遇到「思考：…」+ 純散文（沒有【回复】）
     會把整段回覆吃掉，導致 content 為空、一個氣泡都不產生。
   ═══════════════════════════════════════════ */
var _COT_STRUCT_TAGS = ['回复', '回覆', '回應', '动作', '動作', '心声', '心聲',
                        '翻译', '翻譯', '好感', '想要', '情绪', '情緒', '选项', '選項'];

function _cotStructTail() {
  return '【(?:' + _COT_STRUCT_TAGS.join('|') + ')】';
}

/* 儲存上限：思考全文可能長達數萬字，存進 state 會把 IndexedDB 撐爆。
   顯示端另有 12k 的顯示上限（COT_DISPLAY_MAX），這裡只保留最前面的內容。 */
var COT_STORE_MAX = 20000;

function clampCot(text) {
  var s = String(text == null ? '' : text).trim();
  return s.length > COT_STORE_MAX ? s.slice(0, COT_STORE_MAX) : s;
}

function splitReasoning(raw) {
  var text = (raw == null ? '' : String(raw));
  if (!text.trim()) return { content: text, reasoning: '', source: '' };

  // ── 1. 已閉合的思考標籤 ──
  var closed = [
    /<thinking>([\s\S]*?)<\/thinking>/i,
    /<thought>([\s\S]*?)<\/thought>/i,
    /<reasoning>([\s\S]*?)<\/reasoning>/i,
    /<思考>([\s\S]*?)<\/思考>/,
    /\[thinking\]([\s\S]*?)\[\/thinking\]/i,
    /【thinking】([\s\S]*?)【\/thinking】/i,
    /【思考】([\s\S]*?)【\/思考】/
  ];
  for (var i = 0; i < closed.length; i++) {
    var m = text.match(closed[i]);
    if (m) {
      var rest = text.replace(m[0], '').trim();
      // 只抽到標籤、正文全空 → 保留思考，正文交由呼叫端提示
      return { content: rest, reasoning: (m[1] || '').trim(), source: 'prompt' };
    }
  }

  var structRe = _cotStructTail();

  // ── 2. 未閉合的 <thinking>（思考被截斷） ──
  var open = text.match(/^\s*<thinking>([\s\S]*)$/i);
  if (open) {
    var inner = open[1];
    var cut = inner.search(new RegExp(structRe));
    if (cut > 0) {
      return {
        content: inner.slice(cut).trim(),
        reasoning: inner.slice(0, cut).trim(),
        source: 'prompt'
      };
    }
    return {
      content: '',
      reasoning: inner.replace(/<\/thinking>/gi, '').trim(),
      source: 'prompt'
    };
  }

  // ── 3. 【思考】只切到下一個結構標籤（★ 不含 $，避免吃光正文） ──
  var brk = text.match(new RegExp('【思考】\\s*([\\s\\S]*?)(?=' + structRe + ')'));
  if (brk) {
    var rest3 = text.replace(brk[0], '').trim();
    if (rest3) {
      return { content: rest3, reasoning: (brk[1] || '').trim(), source: 'prompt' };
    }
  }

  // ── 4. 「思考：」開頭，且後面還有結構標籤 ──
  var head = text.match(new RegExp('^(?:思考|分析|推理)[:：]\\s*([\\s\\S]*?)(?=' + structRe + ')'));
  if (head) {
    var rest4 = text.replace(head[0], '').trim();
    if (rest4) {
      return { content: rest4, reasoning: (head[1] || '').trim(), source: 'prompt' };
    }
  }

  // ── 5. 沒有安全的切分點 → 整段視為正文。
  //     ★ 關鍵：只把「裸露的思考標記」拿掉，內容一字不丟。
  //     （舊版會把整段當思考刪掉，造成 content 為空、氣泡全部消失）
  var cleaned = text
    .replace(/^\s*【思考】\s*/, '')
    .replace(/^\s*(?:思考|分析|推理)[:：]\s*/, '')
    .trim();
  return { content: cleaned || text, reasoning: '', source: '' };
}

function parseThreePartReply(raw) {
  var _split = splitReasoning(raw);
  var body = _split.content;

  var result = {
    content: body,
    innerAction: '',
    innerThought: '',
    translation: '',
    affection: '',
    wannaDo: '',
    reasoning: _split.reasoning || '',
    reasoningSource: _split.source || '',
    emotions: ''
  };

  // ═══════════════════════════════════════════
  //  三段式解析（原有逻辑 + 【情绪】）
  // ═══════════════════════════════════════════
  var tags = ['回复', '动作', '心声', '翻译', '好感', '想要', '情绪'];
  var tagPattern = tags.map(function(t) { return '【' + t + '】'; }).join('|');
  var hasAny = new RegExp(tagPattern).test(body);
  if (!hasAny) return result;

  var LA = '(?=' + tags.map(function(t) { return '【' + t + '】'; }).join('|') + '|$)';

  var replyMatch       = body.match(new RegExp('【回复】\\s*([\\s\\S]*?)' + LA));
  var actionMatch      = body.match(new RegExp('【动作】\\s*([\\s\\S]*?)' + LA));
  var thoughtMatch     = body.match(new RegExp('【心声】\\s*([\\s\\S]*?)' + LA));
  var translationMatch = body.match(new RegExp('【翻译】\\s*([\\s\\S]*?)' + LA));
  var affectionMatch   = body.match(new RegExp('【好感】\\s*([\\s\\S]*?)' + LA));
  var wannaMatch       = body.match(new RegExp('【想要】\\s*([\\s\\S]*?)' + LA));
  var emotionMatch     = body.match(new RegExp('【情绪】\\s*([\\s\\S]*?)' + LA));

  if (replyMatch)       result.content      = replyMatch[1].trim();
  if (actionMatch)      result.innerAction  = actionMatch[1].trim();
  if (thoughtMatch)     result.innerThought = thoughtMatch[1].trim();
  if (translationMatch) result.translation  = translationMatch[1].trim();
  if (affectionMatch)   result.affection    = affectionMatch[1].trim();
  if (wannaMatch)       result.wannaDo      = wannaMatch[1].trim();
  if (emotionMatch)     result.emotions     = emotionMatch[1].trim();

  return result;
}

function processTransferDecision(charId, rawText) {
  var hasAccept  = /\[\s*领取转账\s*\]/.test(rawText);
  var hasDecline = /\[\s*拒绝转账\s*\]/.test(rawText);
  if (hasAccept || hasDecline) {
    var msgs = state.chats[charId] || [];
    for (var i = msgs.length - 1; i >= 0; i--) {
      if (msgs[i].role === 'user' && msgs[i].type === 'transfer' && !msgs[i].transferStatus) {
        msgs[i].transferStatus = hasAccept ? 'accepted' : 'declined';
        saveState();
        break;
      }
    }
  }
}

function stripTransferTags(contentStr) {
  return contentStr
    .replace(/\[\s*领取转账\s*\]/g, '')
    .replace(/\[\s*拒绝转账\s*\]/g, '')
    .trim();
}

// ========== Compute group positions (1:1 chat) ==========
function _computeGroupPositions(msgs) {
  var positions = new Array(msgs.length);
  for (var i = 0; i < msgs.length; i++) {
    if (msgs[i].type === 'call-summary') {
      positions[i] = 'system';
      continue;
    }
    var prevIdx = -1;
    for (var j = i - 1; j >= 0; j--) {
      if (msgs[j].type !== 'call-summary') { prevIdx = j; break; }
    }
    var nextIdx = -1;
    for (var k = i + 1; k < msgs.length; k++) {
      if (msgs[k].type !== 'call-summary') { nextIdx = k; break; }
    }

    var prevSameGroup = prevIdx >= 0 &&
      msgs[prevIdx].role === msgs[i].role &&
      (msgs[i].timestamp - msgs[prevIdx].timestamp <= 180000);

    var nextSameGroup = nextIdx >= 0 &&
      msgs[nextIdx].role === msgs[i].role &&
      (msgs[nextIdx].timestamp - msgs[i].timestamp <= 180000);

    if      (prevSameGroup && nextSameGroup)  positions[i] = 'middle';
    else if (prevSameGroup && !nextSameGroup) positions[i] = 'last';
    else if (!prevSameGroup && nextSameGroup) positions[i] = 'first';
    else                                      positions[i] = 'solo';
  }
  return positions;
}

// ========== Compute group positions (group chat, by sender) ==========
function _computeGroupChatPositions(msgs) {
  var positions = new Array(msgs.length);
  for (var i = 0; i < msgs.length; i++) {
    if (msgs[i].type === 'call-summary') {
      positions[i] = 'system';
      continue;
    }
    var mySender = msgs[i].role === 'user' ? '__user__' : (msgs[i].senderId || '__unknown__');

    var prevIdx = -1;
    for (var j = i - 1; j >= 0; j--) {
      if (msgs[j].type !== 'call-summary') { prevIdx = j; break; }
    }
    var nextIdx = -1;
    for (var k = i + 1; k < msgs.length; k++) {
      if (msgs[k].type !== 'call-summary') { nextIdx = k; break; }
    }

    var prevSender = prevIdx >= 0 ? (msgs[prevIdx].role === 'user' ? '__user__' : (msgs[prevIdx].senderId || '__unknown__')) : null;
    var nextSender = nextIdx >= 0 ? (msgs[nextIdx].role === 'user' ? '__user__' : (msgs[nextIdx].senderId || '__unknown__')) : null;

    var prevSameGroup = prevSender !== null && prevSender === mySender && (msgs[i].timestamp - msgs[prevIdx].timestamp <= 180000);
    var nextSameGroup = nextSender !== null && nextSender === mySender && (msgs[nextIdx].timestamp - msgs[i].timestamp <= 180000);

    if      (prevSameGroup && nextSameGroup)  positions[i] = 'middle';
    else if (prevSameGroup && !nextSameGroup) positions[i] = 'last';
    else if (!prevSameGroup && nextSameGroup) positions[i] = 'first';
    else                                      positions[i] = 'solo';
  }
  return positions;
}

// ========== Pick a group responder (backward compat) ==========
function pickGroupResponder(groupId) {
  var grp = getGroupById(groupId);
  if (!grp || !grp.members || !grp.members.length) return null;
  var idx = Math.floor(Math.random() * grp.members.length);
  return state.characters.find(function(c) { return c.id === grp.members[idx]; }) || null;
}

// ========== Build per-character chat messages for group API call ==========
function _buildGroupChatMsgsForChar(groupId, targetCharId, contextCount) {
  var grp = getGroupById(groupId);
  var userName = (grp && grp.userNickname) ? grp.userNickname : (state.userProfile.name || 'User');
  var rawMsgs = (state.chats[groupId] || []);

  var transformed = rawMsgs.map(function(m) {
    var content = m.content;
    if (m.recalled) content = '[Message recalled]';
    else if (m.type === 'voice') content = '[Voice]: ' + m.content;
    else if (m.type === 'sticker') {
  var _stk = (state.stickers || []).find(function(x){ return x.dataUrl === m.content || x.id === m.content; });
  content = (_stk && _stk.name) ? '[用户发送贴纸: ' + _stk.name + ']' : '[用户发送了一个贴纸]';
}
    else if (m.type === 'transfer') {
      var d;
      try {
        d = typeof m.content === 'string' && m.content.startsWith('{')
          ? JSON.parse(m.content) : m.content;
      } catch(e) { d = m.content; }
      content = '[Transfer $' + (d.amount || d) + ']';
    }
    else if (m.type === 'image') content = '[Image]';
    else if (m.type === 'simImage') content = '[Image: ' + m.content + ']';
    else if (m.type === 'call') {
      var ct2 = m.callType === 'video' ? 'Video' : 'Voice';
      content = '[' + ct2 + ' Call]';
    }
    else if (m.role === 'system' || m.type === 'call-summary') {
      return { role: 'system', content: m.content };
    }

    if (m.role === 'user') {
      return { role: 'user', content: '[' + userName + ']: ' + content };
    }

    if (m.senderId === targetCharId) {
      return { role: 'assistant', content: content };
    } else {
      var sc = state.characters.find(function(c) { return c.id === m.senderId; });
      var sn = sc ? sc.name : 'Unknown';
      return { role: 'user', content: '[' + sn + ']: ' + content };
    }
  });

  return transformed.slice(-(contextCount || 50));
}

window.pickGroupResponder = pickGroupResponder;
window.splitReasoning = splitReasoning;
window.clampCot = clampCot;
window.COT_STORE_MAX = COT_STORE_MAX;

/* ═══════════════════════════════════════════
   CoT 自我檢測（console 執行 __cotSelfTest()）
   驗證：思維鏈抽取不會吃掉正文、原生思考能正確接上
   ═══════════════════════════════════════════ */
function __cotSelfTest() {
  // wantParsed：走完 parseThreePartReply 後「氣泡實際顯示」的內容
  // wantContentKeep：splitReasoning 的正文必須非空、且不得殘留思考標記
  var cases = [
    {
      name: '1. 標準 <thinking> + 三段式',
      raw: '<thinking>用户在试探我。</thinking>\n【回复】嗯\n【动作】抬头',
      wantParsed: '嗯',
      wantReasoning: '用户在试探我。'
    },
    {
      name: '2. 【思考】後面有【回复】（舊版 OK）',
      raw: '【思考】他在生气。\n【回复】我知道了',
      wantParsed: '我知道了',
      wantReasoning: '他在生气。'
    },
    {
      name: '3. ★ 【思考】+ 純散文、沒有【回复】（舊版會把整段吃掉）',
      raw: '【思考】他大概想道歉。\n那就先不說話，等他先開口。',
      wantContentKeep: true,
      wantReasoning: ''
    },
    {
      name: '4. ★「思考：」開頭 + 純散文（舊版整段消失）',
      raw: '思考：他今天語氣不太對。\n我覺得該主動問一句。',
      wantContentKeep: true,
      wantReasoning: ''
    },
    {
      name: '5. 未閉合的 <thinking>（被 max_tokens 截斷）',
      raw: '<thinking>他問我吃了沒，應該是關心。\n【回复】剛吃完',
      wantParsed: '剛吃完',
      wantReasoning: '他問我吃了沒，應該是關心。'
    },
    {
      name: '6. 只有思考、沒有正文',
      raw: '<thinking>想不出怎麼回。</thinking>',
      wantParsed: '',
      wantReasoning: '想不出怎麼回。'
    },
    {
      name: '7. 完全沒有思考（純正文）',
      raw: 'just a normal reply',
      wantParsed: 'just a normal reply',
      wantReasoning: ''
    },
    {
      name: '8. 繁體【選項】不應被吃進思考',
      raw: '【思考】他要選。\n【選項】\n1. A\n2. B',
      wantReasoning: '他要選。'
    }
  ];

  var pass = 0, fail = 0;
  console.log('%c══ CoT 自我檢測 ══', 'color:#007aff;font-weight:bold');

  cases.forEach(function (c) {
    var split = splitReasoning(c.raw);
    var parsed = (typeof parseThreePartReply === 'function') ? parseThreePartReply(c.raw) : null;
    var ok = true, why = [];

    if (c.wantParsed !== undefined) {
      var got = parsed ? String(parsed.content || '').trim() : String(split.content || '').trim();
      if (got !== c.wantParsed) {
        ok = false;
        why.push('正文期望「' + c.wantParsed + '」得到「' + got.slice(0, 60) + '」'); // i18n-ignore
      }
    }

    if (c.wantContentKeep) {
      if (!split.content || !split.content.trim()) {
        ok = false; why.push('正文被吃光（空）'); // i18n-ignore
      }
      if (/^【思考】/.test(split.content.trim()) || /^(?:思考|分析|推理)[:：]/.test(split.content.trim())) {
        ok = false; why.push('正文殘留思考標記'); // i18n-ignore
      }
    }

    var gotReason = String((parsed ? parsed.reasoning : split.reasoning) || '').trim();
    if (c.wantReasoning !== undefined && gotReason !== c.wantReasoning) {
      ok = false; why.push('reasoning 期望「' + c.wantReasoning + '」得到「' + gotReason.slice(0, 40) + '」'); // i18n-ignore
    }

    if (ok) { pass++; console.log('%c  ✅ ' + c.name, 'color:#34c759'); }
    else { fail++; console.log('%c  ❌ ' + c.name + ' → ' + why.join('；'), 'color:#ff3b30'); }
  });

  // 原生 reasoning_content 萃取測試
  var natives = [
    { name: 'reasoning_content 字串', msg: { content: 'hi', reasoning_content: 'think' }, want: 'think' },
    { name: 'reasoning 欄位', msg: { content: 'hi', reasoning: 'think2' }, want: 'think2' },
    { name: 'reasoning_details[]', msg: { content: 'hi', reasoning_details: [{ text: 'a' }, { text: 'b' }] }, want: 'a\n\nb' },
    { name: 'content parts thinking', msg: { content: [{ type: 'thinking', text: 'c' }, { type: 'text', text: 'hi' }] }, want: 'c' },
    { name: '無思考', msg: { content: 'hi' }, want: '' }
  ];
  if (typeof window._msgReasoningText === 'function') {
    natives.forEach(function (c) {
      var got = (window._msgReasoningText(c.msg) || '').trim();
      if (got === c.want) { pass++; console.log('%c  ✅ ' + c.name, 'color:#34c759'); }
      else { fail++; console.log('%c  ❌ ' + c.name + ' → 得到「' + got + '」', 'color:#ff3b30'); }
    });

    var arr = window._msgContentText({ content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] });
    if (arr === 'ab') { pass++; console.log('%c  ✅ content parts 合併', 'color:#34c759'); }
    else { fail++; console.log('%c  ❌ content parts 合併 → 「' + arr + '」', 'color:#ff3b30'); }
  } else {
    console.log('%c  ⚠️ 找不到 _msgReasoningText（api.js 未載入？）', 'color:#ff9500');
  }

  console.log('%c══ 結果：' + pass + ' 通過 / ' + fail + ' 失敗 ══',
    fail === 0 ? 'color:#34c759;font-weight:bold' : 'color:#ff3b30;font-weight:bold');
  return { pass: pass, fail: fail };
}
window.__cotSelfTest = __cotSelfTest;
