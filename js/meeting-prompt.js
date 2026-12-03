// ========== meeting-prompt.js ==========
// Meeting Prompt — 提示詞構建器（v3：统一上下文构建器）

// —— 世界書注入解析（會議用）：單角色傳 ch；多角色傳 chars 取世界書聯集 ——
function mtgResolveWbInjection(session, ch, chars, ctxMsgs) {
  if (typeof buildWorldbookInjectionFromMessages !== 'function') return null;
  var target = ch;
  if (!target && chars && chars.length) {
    var unionIds = [];
    chars.forEach(function(c) {
      (c.worldbookIds || []).forEach(function(id) {
        if (unionIds.indexOf(id) < 0) unionIds.push(id);
      });
    });
    target = { worldbookIds: unionIds };
  }
  if (!target) target = { worldbookIds: [] };
  return buildWorldbookInjectionFromMessages(target, state.worldbooks, ctxMsgs || []);
}

function mtgBuildSystemPrompt(session, ch, wbInj) {
  var p = '';
  var _wbTop = (wbInj && typeof worldbookBucketText === 'function') ? worldbookBucketText(wbInj.top) : '';
  if (_wbTop) p += _wbTop + '\n\n';

  // ★ 1. Meeting 专用系统提示词
  if (typeof getActiveSystemPrompt === 'function') {
    var prevMode = (typeof tmp !== 'undefined' && tmp.chatMode) ? tmp.chatMode : undefined;
    if (typeof tmp !== 'undefined') tmp.chatMode = 'meeting';
    var activePrompt = getActiveSystemPrompt();
    if (typeof tmp !== 'undefined') {
      if (prevMode !== undefined) tmp.chatMode = prevMode;
      else delete tmp.chatMode;
    }
    if (activePrompt) {
      var _userName = (state.userProfile && state.userProfile.name) ? state.userProfile.name : 'User';
      activePrompt = activePrompt.replace(/\{\{user\}\}/g, _userName).replace(/\{\{char\}\}/g, ch.name);
      p += activePrompt + '\n\n';
    }
  }

  // ★★★ 2. 统一注入三要素 ★★★
  if (typeof buildUnifiedContext === 'function') {
    var _ucOpts = { character: ch, worldbooks: state.worldbooks };
    if (wbInj) _ucOpts.includeWorldbook = false;
    p += buildUnifiedContext(_ucOpts) + '\n\n';
    if (wbInj && typeof worldbookBucketText === 'function') {
      var _wbInl = worldbookBucketText(wbInj.inline);
      if (_wbInl) p += _wbInl + '\n\n';
    }
    console.log('[Meeting-Prompt] Unified context injected for', ch.name);
  } else {
    p += '[Character Profile]\nName: ' + ch.name +
      (ch.personality ? '\nPersonality: ' + ch.personality : '') +
      (ch.background ? '\nBackground: ' + ch.background : '') +
      (ch.systemPrompt ? '\n' + ch.systemPrompt : '') + '\n\n';
  }

  // ★ 3. IF 模式专用字段
  if (session.mode === 'if') {
    if (session.worldview) p += 'WORLDVIEW:\n' + session.worldview + '\n\n';
    if (session.identity) p += 'USER IDENTITY IN THIS SCENARIO:\n' + session.identity + '\n\n';
  }

  // ★ 4. 协作写作规则
  var charPersonKey = session.charPerson || 'first';
  var userPersonKey = session.userPerson || 'first';

  var cpDesc = { first: '第一人称（我 / 我的）', second: '第二人称（你 / 你的）', third: '第三人称（用角色名「' + ch.name + '」+ 他/她）' };
  var upDesc = { first: '第一人称（我）', second: '第二人称（你）', third: '第三人称（他/她）' };
  var cpExample = { first: '我抬头看向窗外，雨还在下。我伸手拉上窗帘，心里想起刚才那句话。', second: '你抬头看向窗外，雨还在下。你伸手拉上窗帘，心里想起刚才那句话。', third: ch.name + '抬头看向窗外，雨还在下。' + ch.name + '伸手拉上窗帘，心里想起刚才那句话。' };
  var cpAntiExample = { first: '你抬头看向窗外（错！你不是"你"，你是"我"）', second: '我抬头看向窗外（错！你要用"你"描述）', third: '我抬头看向窗外（错！要用「' + ch.name + '」）' };

  p += '--- COLLABORATIVE WRITING SESSION RULES ---\n\n';
  p += '【规则 1 — 人称硬性要求（最重要，违反视为无效）】\n';
  p += '你（AI）必须以【' + cpDesc[charPersonKey] + '】来写作。\n';
  p += '用户以【' + upDesc[userPersonKey] + '】写作，这与你无关，不要模仿用户的人称。\n\n';
  p += '正确示例：' + cpExample[charPersonKey] + '\n';
  p += '错误示例：' + cpAntiExample[charPersonKey] + '\n\n';
  p += '每次输出前，请检查你的第一句话是否使用了正确的人称。如果错了，重写。\n';
  p += 'You MUST write in ' + charPersonKey.toUpperCase() + ' PERSON narration. Do NOT switch person mid-response.\n\n';
  p += '【规则 2】保持角色一致性。不要脱离 ' + ch.name + ' 的人设。\n';
  p += '【规则 3】自然推进剧情，不要重复用户写过的内容。\n';
  p += '【规则 4】只输出叙事正文。不要有任何元评论、不要带角色名前缀、不要写"（旁白）"之类。\n\n';
  p += '【字数硬性要求 — 违反视为无效】\n';
  p += '   - 你的回复长度必须在 ' + session.wc.min + ' 到 ' + session.wc.max + ' 个中文字符之间（含标点）。\n';
  p += '   - 下限 ' + session.wc.min + ' 字是绝对红线，无论剧情是否结束、对话是否简短，都不能低于此数。\n';
  p += '   - 如果情节已经讲完但字数不够，请通过以下方式补足：\n';
  p += '     · 增加角色的动作细节（肢体语言、表情、眼神）\n';
  p += '     · 增加环境描写（光线、声响、气温、气味）\n';
  p += '     · 增加角色的心理活动（内心独白、情绪波动）\n';
  p += '     · 增加对话间的停顿、沉默、气氛渲染\n';
  p += '     · 扩展已有的描写而不是重复用户内容\n';
  p += '   - 输出前请在心中默数字数，确认 ≥ ' + session.wc.min + ' 后再输出。\n';
  p += '---\n';

  // ★ 5. 多角色场景上下文
  if (session.charIds && session.charIds.length > 1) {
    p += '\n[Group Scene Context]\n';
    p += 'This is a meeting/group scene with multiple characters.\n';
    p += 'You are playing the role of **' + ch.name + '**. Respond ONLY as ' + ch.name + '.\n';
    p += 'Other characters in this scene:\n';
    session.charIds.forEach(function(cid) {
      if (cid === ch.id) return;
      var otherCh = mtgGetCharById(cid);
      if (otherCh) {
        p += '- ' + otherCh.name;
        if (otherCh.personality) p += ' (' + otherCh.personality.substring(0, 100) + ')';
        p += '\n';
      }
    });
    p += 'Interact naturally with the other characters. Do not speak for them.\n\n';
  }

  // ★ 6. 会话内记忆摘要
  if (session.shortTermMemories && session.shortTermMemories.length > 0) {
    p += '\nSTORY SUMMARIES (for context):\n';
    session.shortTermMemories.forEach(function(mem, idx) {
      p += '- Summary ' + (idx + 1) + ': ' + mem.content + '\n';
    });
    p += '\n';
  } else if (session.shortTermMemory && session.shortTermMemory.length > 0) {
    p += '\nSTORY SUMMARIES (for context):\n';
    session.shortTermMemory.forEach(function(mem) {
      p += '- Round ' + mem.round + ': ' + mem.content + '\n';
    });
    p += '\n';
  }

  // ★ 7. 角色的长记忆注入（绝对不能删的！）
  var _mtgMemCtx = (typeof buildMemoryContext === 'function')
    ? buildMemoryContext(ch.id)
    : (function() {
        var _allMem = (state.memories || []).filter(function(m) { return m.charId === ch.id; });
        if (!_allMem.length) return '';
        _allMem.sort(function(a, b) { return new Date(b.date) - new Date(a.date); });
        return '[近期发生的事情]\n' + _allMem.slice(0, 10).map(function(m) {
          return '- (' + (m.date || '') + ') ' + (m.title ? m.title + ': ' : '') + m.content;
        }).join('\n');
      })();

  if (_mtgMemCtx) {
    var _mtgUserName = (typeof mtgGetUserName === 'function') ? mtgGetUserName()
      : ((state.userProfile && state.userProfile.name) ? state.userProfile.name : '用户');
    p += '\n[系统设定]\n你是' + ch.name + '，你正在和' + _mtgUserName + '进行协作写作。';
    p += '\n\n[以下是你脑海中关于' + _mtgUserName + '的记忆]\n' + _mtgMemCtx;
    p += '\n\n[对话规则]\n1. 请自然地结合你脑海中的记忆来回应，不要机械地复述记忆。\n2. 如果记忆中的事件与当前对话无关，不要强行提起，以免显得生硬。\n3. 你的语气要带有回忆的温度，就像是一个真的在努力记住对方的人。\n4. 保持你原本的角色设定，不要跳出角色。';
    p += '\n';
  }

  // ★ 8. Ban NSFW 指令注入
  if (session.banNsfw) {
    p += '\n[CONTENT RESTRICTION]\n';
    p += '禁止生成任何 NSFW 内容，包括色情、成人、暴力、血腥等相关描写。Do NOT generate any NSFW content, including pornographic, adult, violent, or gory depictions.\n';
    console.log('[Meeting-Prompt] Ban-NSFW instruction injected.');
  }

    // ★ 9. Anti-Snatch 指令注入（禁止替用户做决定）
  if (session.antiSnatch) {
    p += '\n[TURN DISCIPLINE & NO-AUTOPLAY]\n';
    p += '【防抢话 / 禁止代控规则】\n';
    p += '1. 绝对不要替用户（User）做决定、说话、行动或编写内心独白。\n';
    p += '2. 你的输出应该只包含你（' + ch.name + '）自己的言行和描写，把互动的空间留给用户。\n';
    p += '3. 除非用户在上一轮明确描述了"我做了什么/我打算做什么"，否则你绝对不能越俎代庖帮用户推进剧情。\n';
    console.log('[Meeting-Prompt] Anti-snatch (No-Autoplay) instruction injected.');
  }

  // ★ 10. CoT 思维链注入（只要求「思考」，與劇情選項解耦）
  if (session.enableCoT) {
    var _cotCustom = (session.cotPrompt || '').trim();
    if (_cotCustom) {
      p += '\n\n' + _cotCustom;
      p += '\n\n【强制格式要求】必须使用 <thinking>...</thinking> 标签输出内部推理，然后再输出正文。';
    } else {
      p += '\n\n【思维链要求】\n' +
           '在正式输出小说正文前，请先用 <thinking>...</thinking> 标签写出你的内部推理过程：\n' +
           '- 当前场景的氛围和基调是什么？\n' +
           '- 其他角色的动作和情绪状态如何？\n' +
           '- 我（当前角色）该如何推动剧情发展？\n' +
           '- 如何通过动作、环境或对话展现人物性格？\n' +
           '推理完成后，在 <thinking> 标签之后直接输出小说正文，不要包含任何元评论，不要重复 thinking 里的内容。';
    }
  }

  // ★ 11. 剧情选项生成指令（獨立開關：預設跟隨 CoT 以相容舊存檔）
  var _optionsOn = (session.enableOptions !== undefined && session.enableOptions !== null)
    ? !!session.enableOptions
    : !!session.enableCoT;

  if (_optionsOn) {
    p += '\n\n【剧情选项要求】\n' +
         '在正文结束后，请根据当前剧情走向，为「用户」提供 3 个合理、自然、不OOC的回复选项。\n' +
         '选项要求：\n' +
         '1. 必须紧扣刚刚发生的情节，不要脱离上下文。\n' +
         '2. 语气必须符合当前场景，不要太死板或像机器人。\n' +
         '3. 长短适中（一句话以内），可以有动作描写（如：*递给他一杯水*）。\n' +
         '4. **选项不要计入正文字数要求**。\n\n' +
         '请严格使用以下格式输出（正文之后）：\n' +
         '【选项】\n' +
         '1. 选项一内容\n' +
         '2. 选项二内容\n' +
         '3. 选项三内容';
  }

  console.log('[Meeting-Prompt] ======= System Prompt Built =======',
    '\n| Character:', ch.name, '\n| Session:', session.name, '\n| Mode:', session.mode,
    '\n| banNsfw:', !!session.banNsfw, '\n| antiSnatch:', !!session.antiSnatch,
    '\n| enableCoT:', !!session.enableCoT, '\n| Prompt length:', p.length, 'chars');

  var _wbBot = (wbInj && typeof worldbookBucketText === 'function') ? worldbookBucketText(wbInj.bottom) : '';
  if (_wbBot) p += '\n\n' + _wbBot;

  return p;
}


/* ── 多角色群像：單一輸出提示詞 ── */
function mtgBuildGroupSystemPrompt(session, chars, wbInj) {
  session.wc = session.wc || { min: 100, max: 300 };
  chars = (chars || []).filter(Boolean);
  if (!chars.length) return '';

  var p = '';
  var _wbTop = (wbInj && typeof worldbookBucketText === 'function') ? worldbookBucketText(wbInj.top) : '';
  if (_wbTop) p += _wbTop + '\n\n';
  var charNames = chars.map(function(c) { return c.name; }).join('、');
  var userN = (typeof mtgGetUserName === 'function') ? mtgGetUserName() : 'User';

  // 1. Meeting 基底系統提示詞（導演 / 敘事者）
  if (typeof getActiveSystemPrompt === 'function') {
    var prevMode = (typeof tmp !== 'undefined' && tmp.chatMode) ? tmp.chatMode : undefined;
    if (typeof tmp !== 'undefined') tmp.chatMode = 'meeting';
    var activePrompt = getActiveSystemPrompt();
    if (typeof tmp !== 'undefined') {
      if (prevMode !== undefined) tmp.chatMode = prevMode;
      else delete tmp.chatMode;
    }
    if (activePrompt) {
      activePrompt = activePrompt.replace(/\{\{user\}\}/g, userN).replace(/\{\{char\}\}/g, charNames);
      p += activePrompt + '\n\n';
    }
  }

  // 2. 全體角色人設
  p += '=== 場景中登場的角色（共 ' + chars.length + ' 位）===\n\n';
  chars.forEach(function(ch, idx) {
    if (typeof buildCharacterPersonaBlock === 'function') {
      var blk = buildCharacterPersonaBlock(ch);
      if (blk) p += '【角色 ' + (idx + 1) + '】' + blk.replace(/^\[Character Profile\]\s*/, '') + '\n\n';
    } else {
      p += '【角色 ' + (idx + 1) + '】Name: ' + ch.name +
        (ch.personality ? '\nPersonality: ' + ch.personality : '') +
        (ch.background ? '\nBackground: ' + ch.background : '') +
        (ch.systemPrompt ? '\n' + ch.systemPrompt : '') + '\n\n';
    }
  });

  // 3. 世界書（union，僅注入一次）+ 使用者人設
  var unionIds = [];
  chars.forEach(function(ch) {
    (ch.worldbookIds || []).forEach(function(id) {
      if (unionIds.indexOf(id) < 0) unionIds.push(id);
    });
  });
  if (wbInj && typeof worldbookBucketText === 'function') {
    var _gWbInl = worldbookBucketText(wbInj.inline);
    if (_gWbInl) p += _gWbInl + '\n\n';
  } else if (typeof buildWorldbookBlock === 'function') {
    var wb = buildWorldbookBlock({ worldbookIds: unionIds }, state.worldbooks);
    if (wb) p += wb + '\n\n';
  }
  if (typeof buildUserPersonaBlock === 'function') {
    var ub = buildUserPersonaBlock(chars[0]);
    if (ub) p += ub + '\n\n';
  }

  // 4. IF 模式欄位
  if (session.mode === 'if') {
    if (session.worldview) p += 'WORLDVIEW:\n' + session.worldview + '\n\n';
    if (session.identity) p += 'USER IDENTITY IN THIS SCENARIO:\n' + session.identity + '\n\n';
  }

  // 5. 群像協作規則（取代「你是 ch 第一人稱」）
  p += '--- GROUP COLLABORATION RULES ---\n\n';
  p += '你是「導演 / 敘事者」，不是場景中的某一個角色。\n';
  p += '本次只輸出【一篇】連貫的小說正文，讓 ' + charNames + ' 在同一場景中自然互動、共同推進劇情。\n\n';
  p += '【角色協作要求】\n';
  p += '1. 每位角色都要有事可做、有話可說，但不必等量發言；像小說，不要像圓桌會議輪流報數。\n';
  p += '2. 讓角色之間產生真實互動：\n';
  p += '   - 角色 A 提出論點或行動 → 角色 B 補充、反駁、追問或呼應；\n';
  p += '   - 必要時由兩個以上角色「共同完成」一段情節或一項決定；\n';
  p += '   - 不同角色以自己的性格與立場回應同一件事，製造層次或張力。\n';
  p += '3. 以第三人稱敘事，用角色名指稱各角色；不要用「我」代表某一個角色。\n';
  p += '4. 只輸出「一篇」正文，不要拆成「角色A…角色B…」的多篇。\n\n';

  // 6. 字數硬性要求（套用在整篇）
  p += '【字數硬性要求 — 違反視為無效】\n';
  p += '   - 整篇正文長度必須在 ' + session.wc.min + ' 到 ' + session.wc.max + ' 個中文字符之間（含標點）。\n';
  p += '   - 若情節講完但字數不足，請用動作細節、環境描寫、心理活動、對話留白等方式補足。\n\n';

  // 7. 禁止事項
  p += '【禁止事項】\n';
  p += '- 不替「使用者」做決定、說話或行動。\n';
  p += '- 不輸出任何元評論、角色名前綴、旁白括號。\n\n';

  // 8. 會話摘要
  if (session.shortTermMemories && session.shortTermMemories.length > 0) {
    p += 'STORY SUMMARIES (for context):\n';
    session.shortTermMemories.forEach(function(mem, idx) {
      p += '- Summary ' + (idx + 1) + ': ' + mem.content + '\n';
    });
    p += '\n';
  } else if (session.shortTermMemory && session.shortTermMemory.length > 0) {
    p += 'STORY SUMMARIES (for context):\n';
    session.shortTermMemory.forEach(function(mem) {
      p += '- Round ' + mem.round + ': ' + mem.content + '\n';
    });
    p += '\n';
  }

  // 9. 角色長期記憶（每位角色一段）
  chars.forEach(function(ch) {
    var memCtx = (typeof buildMemoryContext === 'function') ? buildMemoryContext(ch.id) : '';
    if (memCtx) p += '[记忆 · ' + ch.name + ']\n' + memCtx + '\n\n';
  });

  // 10. Ban NSFW
  if (session.banNsfw) {
    p += '\n[CONTENT RESTRICTION]\n';
    p += '禁止生成任何 NSFW 內容（色情、成人、暴力、血腥等）。Do NOT generate any NSFW content.\n';
  }

  // 11. Anti-Snatch
  if (session.antiSnatch) {
    p += '\n[TURN DISCIPLINE & NO-AUTOPLAY]\n';
    p += '1. 絕對不要替使用者做決定、說話、行動或寫內心獨白。\n';
    p += '2. 留給使用者互動的空間；除非使用者明確描述了行動，否則不要代其推進劇情。\n';
  }

  // 12. CoT（只要求思考）
  if (session.enableCoT) {
    var cotCustom = (session.cotPrompt || '').trim();
    if (cotCustom) {
      p += '\n\n' + cotCustom;
      p += '\n\n【強制格式要求】必須使用 <thinking>...</thinking> 標籤輸出內部推理，然後再輸出正文。';
    } else {
      p += '\n\n【思維鏈要求】\n' +
           '在正式輸出正文前，請先用 <thinking>...</thinking> 標籤寫出你的導演推理：\n' +
           '- 這一幕的氛圍與基調？\n' +
           '- 各角色的當下狀態與彼此關係？\n' +
           '- 誰先出手、如何讓角色之間產生互動與張力？\n' +
           '推理完成後，在 <thinking> 之後直接輸出小說正文。';
    }
  }

  // 13. 劇情選項（獨立開關，預設跟隨 CoT 以相容舊存檔）
  var _gOptionsOn = (session.enableOptions !== undefined && session.enableOptions !== null)
    ? !!session.enableOptions
    : !!session.enableCoT;

  if (_gOptionsOn) {
    p += '\n\n【劇情選項要求】\n' +
         '在正文結束後，為「使用者」提供 3 個合理、自然、不 OOC 的回覆選項。\n' +
         '請嚴格使用以下格式（正文之後）：\n' +
         '【选项】\n' +
         '1. 選項一\n' +
         '2. 選項二\n' +
         '3. 選項三';
  }

  console.log('[Meeting-Prompt] Group prompt built | chars:', charNames,
    '| length:', p.length, 'chars');

  var _gWbBot = (wbInj && typeof worldbookBucketText === 'function') ? worldbookBucketText(wbInj.bottom) : '';
  if (_gWbBot) p += '\n\n' + _gWbBot;

  return p;
}


/* ── Build Context Messages ── */
function mtgBuildContextMessages(session, ch) {
  var N = session.contextCount || 50;
  var msgs = [];

  var meetingEntries = (session.history || []).filter(function(e) {
    return e.role !== 'summary';
  });
  var M = meetingEntries.length;
  var meetingToSend = (M >= N) ? meetingEntries.slice(-N) : meetingEntries;

  if (session.mode === 'continue' && M < N && ch) {
    var imsgNeeded = N - M;
    var chatHist = (state.chats && state.chats[ch.id]) ? state.chats[ch.id] : [];
    var recent = chatHist.slice(-imsgNeeded);
    if (recent.length > 0) {
      var ctx = '[Previous conversation between ' + ch.name + ' and the user \u2014 for context only]\n\n';
      recent.forEach(function(m) {
        if (m.recalled) return;
        var lbl = m.role === 'assistant' ? ch.name : 'User';
        var txt = m.content || '';
        if (m.type === 'voice') txt = '[Voice]: ' + txt;
        else if (m.type === 'sticker') txt = '[Sticker]';
        else if (m.type === 'image') txt = '[Image]';
        ctx += lbl + ': ' + txt + '\n';
      });
      ctx += '\n[End of previous context. Now continue the collaborative story.]\n';
      msgs.push({ role: 'system', content: ctx });
    }
  }

  meetingToSend.forEach(function(entry) {
    if (entry.role === 'user') {
      msgs.push({ role: 'user', content: entry.content });
    } else if (entry.role === 'char') {
      if (!ch || entry.group || entry.charName === ch.name) {
        msgs.push({ role: 'assistant', content: entry.content });
      } else {
        msgs.push({ role: 'system', content: '[' + (entry.charName || 'Character') + ' wrote]: ' + entry.content });
      }
    } else if (entry.role === 'system') {
      msgs.push({ role: 'system', content: entry.content });
    }
  });

  return msgs;
}
