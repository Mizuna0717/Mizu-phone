// ========== js/ao3-prompt.js ==========
// AO3 提示詞構建器（Phase A：複用統一上下文引擎）
// 依賴（皆為全域）：buildCharacterPersonaBlock / buildUserPersonaBlock /
//   buildMemoryContext / resolveWorldbookInjection / getMaskForChar /
//   getCurrentUserMask / state
// 目的：讓 AO3 生成 / 聊天改編 / 續寫 / 評論 與 iMessage、Meeting 使用同一套
//   角色人設、用戶面具、世界書注入（trigger/position/depth）與記憶上下文。

// —— 世界書：走 resolveWorldbookInjection，支援 keyword 觸發 / 注入位置 / 深度 ——
function ao3BuildWorldBlock(charObj, contextText) {
  try {
    if (typeof resolveWorldbookInjection !== 'function') return '';
    var inj = resolveWorldbookInjection(charObj || null, state.worldbooks, {
      contextText: contextText || '',
      lastUserText: contextText || ''
    });
    if (!inj || !inj.inline || !inj.inline.length) return '';
    return '[World Setting]\n' + inj.inline.join('\n');
  } catch (e) {
    console.warn('[ao3-prompt] worldbook 注入失敗:', e);
    return '';
  }
}

// —— 統一上下文：人設 / 面具 / 世界書 / 記憶 ——
function ao3BuildContext(charObj, contextText) {
  if (!charObj) {
    return { persona: '', mask: '', maskName: 'User', world: '', memory: '', charName: '' };
  }

  var persona = '';
  try {
    persona = (typeof buildCharacterPersonaBlock === 'function')
      ? buildCharacterPersonaBlock(charObj)
      : [charObj.systemPrompt ? ('背景: ' + charObj.systemPrompt) : '',
         charObj.notes ? ('備註: ' + charObj.notes) : ''].filter(Boolean).join('\n');
    persona = String(persona || '').replace(/^\[Character Profile\]\s*/i, '');
  } catch (e) { persona = ''; }

  var mask = '';
  try {
    mask = (typeof buildUserPersonaBlock === 'function') ? buildUserPersonaBlock(charObj) : '';
    mask = String(mask || '').replace(/^\[User Identity\]\s*/i, '');
  } catch (e) { mask = ''; }

  var maskName = 'User';
  try {
    var m = (typeof getMaskForChar === 'function') ? getMaskForChar(charObj.id) : null;
    if (!m && typeof getCurrentUserMask === 'function') m = getCurrentUserMask();
    maskName = (m && m.name) ? m.name
      : ((state.userProfile && state.userProfile.name) ? state.userProfile.name : 'User');
  } catch (e) {
    maskName = (state.userProfile && state.userProfile.name) ? state.userProfile.name : 'User';
  }

  var world = ao3BuildWorldBlock(charObj, contextText);

  var memory = '';
  try {
    memory = (typeof buildMemoryContext === 'function' && charObj.id)
      ? buildMemoryContext(charObj.id) : '';
  } catch (e) { memory = ''; }

  return {
    persona: persona,
    mask: mask,
    maskName: maskName,
    world: world,
    memory: memory,
    charName: charObj.name || '角色'
  };
}

function _ao3CtxSections(ctx) {
  var out = '';
  if (ctx.persona) out += '【角色設定】\n' + ctx.persona + '\n\n';
  if (ctx.mask)    out += '【用戶設定】\n' + ctx.mask + '\n\n';
  if (ctx.world)   out += '【世界背景】\n' + ctx.world + '\n\n';
  if (ctx.memory)  out += '【近期記憶】\n' + ctx.memory + '\n\n';
  return out;
}

// —— 原創生成（一次可多篇）——
function ao3BuildGenPrompt(charObj, opts) {
  opts = opts || {};
  var count = opts.count || 1;
  var wordMin = opts.wordMin || 800;
  var wordMax = opts.wordMax || 2000;
  var world = opts.world || '现代都市';
  var trope = opts.trope || '无特定题材';
  var prompt = opts.prompt || '无特定要求，请自由发挥。';
  var ctx = ao3BuildContext(charObj, [world, trope, prompt].join(' '));

  return `你是一位顶级同人作者与文学编辑。请基于以下设定，创作 ${count} 篇极具电影感、小说感的同人文。
${_ao3CtxSections(ctx)}【核心创作指令】
1. 白描风格，多用名词和动词。通过动作、物件展现情绪。禁止直接写出“悲伤”或“愤怒”。
2. 对话必须使用「」括起来。
3. 世界观：${world}，题材：${trope}，剧情梗概：${prompt}
4. 字数限制：每篇正文在 ${wordMin} - ${wordMax} 中文字之间。

请**严格按照以下格式输出**（多篇请用 ===ARTICLE_START=== 分隔，不要包含 Markdown 标记）：
===ARTICLE_START===
===TITLE===
(文章标题1)
===SUMMARY===
(简介1)
===TAGS===
(标签1,标签2)
===CHAPTERTITLE===
(第一章标题1)
===CONTENT===
(第一章正文1)
===ARTICLE_START===
===TITLE===
(文章标题2)
===SUMMARY===
(简介2)
===TAGS===
(标签1,标签2)
===CHAPTERTITLE===
(第一章标题2)
===CONTENT===
(第一章正文2)
===END===`;
}

// —— 聊天改編 ——
function ao3BuildChatAdaptPrompt(charObj, opts) {
  opts = opts || {};
  var wordMin = opts.wordMin || 800;
  var wordMax = opts.wordMax || 2000;
  var trope = opts.trope || '日常';
  var chatText = opts.chatText || '';
  var charName = (charObj && charObj.name) ? charObj.name : '角色';
  var ctx = ao3BuildContext(charObj, [trope, chatText.slice(0, 300)].join(' '));

  return `你是一位顶级同人作者与文学编辑。现在有一份「用户」与「${charName}」的真实聊天记录。
请根据聊天记录，提取核心情感和张力，将其改编为一篇极具电影感、小说感的同人文。

${_ao3CtxSections(ctx)}【核心创作指令】
1. 白描风格，多用名词和动词，克制形容词。禁止直接写出“悲伤”或“愤怒”。
2. 绝对不要照抄聊天记录，要补充动作描写和心理描写。
3. 对话必须使用「」括起来。
4. 题材倾向：${trope}
5. 字数限制：本章正文必须在 ${wordMin} - ${wordMax} 中文字之间。

【聊天记录片段】
${chatText}

请**严格按照以下格式输出**（不要使用任何 Markdown 代码块标记）：
===TITLE===
(文章标题)
===SUMMARY===
(50字以内简介)
===TAGS===
(3个标签，用逗号隔开)
===CHAPTERTITLE===
(给本章起一个吸引人的章节名)
===CONTENT===
(正文内容)
===END===`;
}

// —— 續寫 ——
function ao3BuildContinuePrompt(fic, charObj, opts) {
  opts = opts || {};
  var count = opts.count || 1;
  var wordMin = opts.wordMin || 800;
  var wordMax = opts.wordMax || 2000;
  var userPrompt = opts.userPrompt || '无特定限制，请顺其自然地发展剧情。';
  var contextText = opts.contextText || '';
  var ctx = ao3BuildContext(charObj, userPrompt);

  return `你是一位顶级同人作者与文学编辑，正在续写作品《${(fic && fic.title) || '未命名'}》。
${_ao3CtxSections(ctx)}【前文剧情回顾（近三章）】
${contextText}

【后续剧情发展方向】
${userPrompt}

【核心续写指令】
1. 必须保持与前文的剧情、情感、人物关系高度连贯。绝对不要出现前后矛盾或情绪断层。
2. 保持白描风格：多用名词动词，少用形容词。通过动作、物件、沉默展现情绪。禁止直接写出“悲伤”或“愤怒”。
3. 对话必须使用「」括起来。
4. 请顺着上述剧情，续写 ${count} 章。每章字数必须在 ${wordMin} - ${wordMax} 中文字之间。

请**严格按照以下格式输出**（不要使用 Markdown 标记，直接输出纯文本，多章之间用分割线）：
===TITLE===
(第N章标题)
===CONTENT===
(本章正文内容)
===TITLE===
(第N+1章标题)
===CONTENT===
(本章正文内容)
===END===`;
}

// —— 章節讀者評論（10~20 條 JSON 陣列）——
function ao3BuildCommentPrompt(fic, chap) {
  var body = (chap && chap.content) ? chap.content.slice(0, 1500) : '';
  return `你是一个在 AO3/Lofter 看文的资深同人女。请根据以下同人文片段，生成 10 到 20 条真实的读者评论。
要求：
1. 极具网感，带点“发疯文学”或同人黑话（如：啊啊啊、太太饿饿饭饭、嗑死我了、神仙下凡、刀子精、救命）。
2. 语气要像真实的网友，简短真实。必须包含：催更、求多写几篇、角色发疯、心疼。
3. 返回严格的 JSON 数组格式：["评论1", "评论2", ... 10到20条]。

正文片段：
${body}`;
}

// —— 段落評論（10~20 條 JSON 陣列）——
function ao3BuildParaCommentPrompt(targetText) {
  return `你是一个在 AO3 看文的读者。请针对以下这段小说原文，生成 10 到 20 条极具网感的短评。
要求：带点同人黑话或发疯文学（如：啊啊啊、神仙句子、刀死我了、太太好会写），字数简短，控制在 20 字以内。
返回严格的 JSON 数组格式：["评论1", "评论2", ... 10到20条]。

原文片段：
"${targetText || ''}"`;
}

// —— 用戶評論的 AI 回覆（10 個物件）——
function ao3BuildCommentReplyPrompt(fic, text) {
  var title = (fic && fic.title) || '未命名';
  var cp = (fic && fic.cpName) || '角色';
  return `你是一个同人文社区的 AI 模拟器。用户刚刚在文章《${title}》下发了一条评论：“${text}”。
请模拟 10 条回复，一半是“路人读者”（网感、催更、发疯），一半是“作者（角色本人，CP包含${cp}）”（傲娇、温柔、或者催更互动）。
返回严格的 JSON 数组格式（包含 10 个对象）：
[
  {"user": "路人甲", "content": "回复内容"},
  {"user": "作者名", "content": "回复内容"}
]`;
}

// —— 聊天室：使用者分享同人文卡片 / 提到同人時，引導角色呼叫 read_fanfic ——
function ao3BuildFanficHintBlock(fic) {
  if (fic && fic.ficId) {
    return '[AO3 同人文分享]\n' +
      '使用者分享了同人文卡片《' + (fic.title || '') + '》by ' +
      (fic.author || fic.authorName || '匿名太太') +
      '（ficId=' + fic.ficId + '）。\n' +
      '你可以呼叫 read_fanfic(ficId) 讀取完整正文與評論，再以你的角色身份自然回覆；不要臆測故事內容。';
  }
  return '[AO3 同人文]\n' +
    '使用者提到了同人文。你可以呼叫 read_fanfic() 讀取最新一篇的正文與評論，再自然回覆；' +
    '若不確定是哪一篇，就先讀最新一篇。';
}

// 導出
window.ao3BuildFanficHintBlock = ao3BuildFanficHintBlock;
window.ao3BuildWorldBlock        = ao3BuildWorldBlock;
window.ao3BuildContext           = ao3BuildContext;
window.ao3BuildGenPrompt         = ao3BuildGenPrompt;
window.ao3BuildChatAdaptPrompt   = ao3BuildChatAdaptPrompt;
window.ao3BuildContinuePrompt    = ao3BuildContinuePrompt;
window.ao3BuildCommentPrompt     = ao3BuildCommentPrompt;
window.ao3BuildParaCommentPrompt = ao3BuildParaCommentPrompt;
window.ao3BuildCommentReplyPrompt = ao3BuildCommentReplyPrompt;
