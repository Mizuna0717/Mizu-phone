// ========== js/yume-ai.js ==========
// Yume AI 引擎：身分注入 / JSON 生成 / 留言 / 聊天 / 執念結算 / 翻譯 / 記憶總結
// 依賴：window.yume（yume.js）、sendChat / friendlyError（api.js）、parseThreePartReply（chat-parse.js）、
//       resolveWorldbookInjection（prompt.js）
(function () {
  'use strict';

  var LANG_LABEL = { 'zh-TW': '繁體中文', 'zh-CN': '简体中文', 'ja': '日本語', 'en': 'English' };

  function U() { return window.yume; }
  function langName(code) { return LANG_LABEL[code] || '繁體中文'; }
  function isChinese(code) { return code === 'zh-TW' || code === 'zh-CN'; }
  function T(key) {
    try { return (typeof window.T === 'function') ? window.T(key) : key; } catch (e) { return key; }
  }
  function tx(key, fallback) {
    var v = T(key);
    return (v && v !== key) ? v : fallback;
  }

  function friendly(e) {
    try { if (typeof friendlyError === 'function') return friendlyError(e); } catch (x) {}
    return String((e && e.message) || e);
  }

  function api() {
    // ★ Custom: Yume 車道（未綁定時回落 Main）
    if (typeof getApiForLane === 'function') {
      var laneApi = getApiForLane('custom:yume');
      if (laneApi && laneApi.url && laneApi.model) return laneApi;
    }
    var apis = (window.state && Array.isArray(state.apis)) ? state.apis : [];
    var act = null;
    if (state.activeApiId) act = apis.find(function (a) { return a && a.id === state.activeApiId; }) || null;
    if (!act && apis.length === 1) act = apis[0];
    if (!act || !act.url || !act.model) return null;
    return act;
  }

  async function withBusy(label, fn) {
    if (document.body.getAttribute('data-yume-busy')) {
      U().toast(tx('yumeBusy', 'Generating...'));
      return;
    }
    document.body.setAttribute('data-yume-busy', '1');
    U().toast(label + '…');
    try {
      await fn();
    } catch (e) {
      console.warn('[yume-ai] ' + label + ' failed:', e);
      U().toast(tx('yumeGenFailed', 'Generation failed') + ': ' + friendly(e));
    } finally {
      document.body.removeAttribute('data-yume-busy');
    }
  }

  /* ---------------- JSON 解析 ---------------- */
  function parseJson(raw) {
    if (!raw) return null;
    var s = String(raw).trim();
    var fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) s = fence[1].trim();
    var arr = s.match(/\[[\s\S]*\]/);
    if (arr) s = arr[0];
    try {
      var v = JSON.parse(s);
      if (Array.isArray(v)) return v;
      if (v && Array.isArray(v.items)) return v.items;
      if (v && Array.isArray(v.data)) return v.data;
    } catch (e) {}
    return null;
  }

  /* ---------------- 身分 / 世界觀 / 記憶 prompt ---------------- */
  function timelineText(world) {
    var arr = (world.timeline || []).slice(-15);
    if (!arr.length) return '';
    return arr.map(function (t) { return '- ' + (t.summary || ''); }).join('\n');
  }

  function worldbookText(world) {
    if (!Array.isArray(world.worldbooks) || !world.worldbooks.length) return '';
    if (typeof resolveWorldbookInjection !== 'function') return '';
    var pseudo = { worldbookIds: world.worldbooks.map(function (w) { return w.id; }) };
    var ctx = timelineText(world) + '\n' + (world.chat.messages || []).slice(-6).map(function (m) { return m.content || ''; }).join('\n');
    var inj = resolveWorldbookInjection(pseudo, world.worldbooks, { contextText: ctx, lastUserText: '' });
    if (!inj) return '';
    var parts = [];
    if (inj.top && inj.top.length) parts.push('[World Setting · priority]\n' + inj.top.join('\n'));
    if (inj.inline && inj.inline.length) parts.push(i18nWbHeader() + inj.inline.join('\n'));
    if (inj.bottom && inj.bottom.length) parts.push('[World Setting · bottom]\n' + inj.bottom.join('\n'));
    return parts.join('\n\n');
  }
  function i18nWbHeader() { return '[World Setting]\n'; }

  function memoryText(world) {
    var mems = (world.memories || []).slice();
    if (!mems.length) return '';
    var ltm = mems.filter(function (m) { return m.memType === 'ltm'; }).slice(-6);
    var stm = mems.filter(function (m) { return m.memType !== 'ltm'; }).slice(-4);
    return ltm.concat(stm).map(function (m) {
      return '- ' + (m.title ? m.title + ': ' : '') + String(m.content || '');
    }).join('\n');
  }

  function baseSystem(world, rules) {
    var idol = U().resolveIdol(world);
    var fan = world.fan || {};
    var lines = [];
    lines.push('[Yume · 夢男身分卡]');
    lines.push('你叫「' + (fan.name || 'Him') + '」，真實存在於三次元，是「' + idol.name + '」的狂熱粉絲（夢男）。');
    lines.push('「' + idol.name + '」是你的推：' + idol.dimText + '，存在於你永遠觸及不到的次元。');
    if (fan.personality) lines.push('你的性格：' + String(fan.personality).slice(0, 800));
    if (fan.bio) lines.push('你的背景：' + String(fan.bio).slice(0, 500));
    if (idol.personaText) lines.push('你眼中的' + idol.name + '：' + String(idol.personaText).slice(0, 700));
    lines.push('你們的距離：' + (world.idol.dimension === '3d'
      ? '他是三次元明星，你只能在螢幕外仰望。'
      : '他是二次元角色，你在三次元的現實裡，永遠碰不到他。'));

    var wb = worldbookText(world);
    if (wb) { lines.push(''); lines.push(wb); }

    var mem = memoryText(world);
    if (mem) { lines.push(''); lines.push('[Yume Memory]'); lines.push(mem); }

    if (world.mood) {
      lines.push('');
      lines.push('[執念狀態] 理智=' + Math.round(world.mood.sanity) + '/100，愛意=' + Math.round(world.mood.love) + '/100，相位=' + U().phaseLabel(world.mood.phase));
    }
    var tl = timelineText(world);
    if (tl) { lines.push(''); lines.push('[近期事件]'); lines.push(tl); }

    var lang = langName(world.language);
    var bi = '';
    if (!isChinese(world.language) && world.bilingual) {
      bi = '每段內容後用（繁體中文）括號附上中文對照。';
    }
    lines.push('');
    lines.push('[語言] 用' + lang + '書寫。' + bi);
    if (!isChinese(world.language)) {
      lines.push('若語言非中文，請在 translation 欄位提供繁體中文翻譯。');
    }

    if (rules) { lines.push(''); lines.push(rules); }
    return lines.join('\n');
  }

  /* ---------------- 共用資料正規化 ---------------- */
  function normComment(c) {
    if (!c || typeof c !== 'object') return null;
    var text = String(c.text || '').trim();
    if (!text) return null;
    return {
      id: U().uid(),
      author: String(c.author || 'anon'),
      handle: String(c.handle || '@x'),
      text: text,
      isFan: !!c.isFan,
      translation: String(c.translation || ''),
      createdAt: U().now()
    };
  }

  function pushTweet(world, t) {
    if (!t || typeof t !== 'object') return null;
    var text = String(t.text || '').trim();
    if (!text) return null;
    var comments = Array.isArray(t.comments) ? t.comments.map(normComment).filter(Boolean) : [];
    var tweet = {
      id: U().uid(),
      type: String(t.type || 'misc'),
      text: text,
      translation: String(t.translation || ''),
      likes: Number(t.likes) || Math.floor(Math.random() * 2000) + 20,
      reposts: Number(t.reposts) || Math.floor(Math.random() * 200) + 2,
      views: Number(t.views) || Math.floor(Math.random() * 20000) + 500,
      comments: comments,
      createdAt: U().now()
    };
    world.feed.push(tweet);
    return tweet;
  }

  function touchAutoSummary(world) {
    try {
      if (typeof window.yumeMaybeAutoSummarize === 'function') window.yumeMaybeAutoSummarize(world);
    } catch (e) {}
  }

  /* ---------------- Diary ---------------- */
  window.yumeGenerateDiary = function (n) {
    n = U().clamp(n, 1, 10);
    var world = U().currentWorld();
    if (!world) return;
    var a = api();
    if (!a) { U().toast(tx('yumeNoApi', 'Configure API first.')); return; }
    return withBusy(tx('yumeGenDiaryBusy', 'Generating diary'), async function () {
      var sys = baseSystem(world,
        '[任務] 生成 ' + n + ' 篇夢男日記，只輸出 JSON 陣列（不要 markdown 圍欄、不要解釋）。每筆欄位：\n'
        + '{"date":"YYYY-MM-DD","title":"短標題","body":"第一人稱日記正文","moodLabel":"devoted|delirious|void|calm","sanityDelta":-4,"loveDelta":2,"translation":"中文翻譯或空字串"}\n'
        + '規則：date 請在近 60 天內隨機挑選、彼此不重複、由你決定；body 300-600 字，口吻狂熱、卑微、幻想，偶爾因次元壁而痛苦。'
        + '這是他單方面的宣洩，絕對不要寫成與偶像的對話，不要出現「他回我」「他說」「他收到」這類句子。');
      var raw = await sendChat(a, [
        { role: 'system', content: sys },
        { role: 'user', content: '開始生成 ' + n + ' 篇日記。只輸出 JSON 陣列。' }
      ], { temperature: 0.95, suppressErrorModal: true, lane: 'custom:yume' });

      var arr = parseJson(raw);
      if (!arr || !arr.length) { U().toast(tx('yumeFormatError', 'AI returned an invalid format.')); return; }

      var added = 0, ds = 0, dl = 0;
      arr.slice(0, n).forEach(function (d) {
        if (!d || typeof d !== 'object') return;
        var body = String(d.body || d.content || '').trim();
        if (!body) return;
        world.diary.push({
          id: U().uid(),
          date: String(d.date || '').slice(0, 10),
          title: String(d.title || 'Untitled'),
          body: body,
          translation: String(d.translation || ''),
          moodLabel: String(d.moodLabel || 'devoted'),
          sanityDelta: Number(d.sanityDelta) || 0,
          loveDelta: Number(d.loveDelta) || 0,
          createdAt: U().now()
        });
        added++;
        ds += Number(d.sanityDelta) || 0;
        dl += Number(d.loveDelta) || 0;
      });
      if (!added) { U().toast(tx('yumeNoValidContent', 'No usable content.')); return; }

      U().applyMood(world, ds / added, dl / added);
      U().pushTimeline(world, 'diary', '', 'Wrote ' + added + ' diary entries');
      U().save();
      U().render();
      U().toast(tx('yumeDiaryGenerated', 'Diary generated') + ' (' + added + ')');
      touchAutoSummary(world);
    });
  };

  /* ---------------- Feed ---------------- */
  window.yumeGenerateFeed = function (n, m) {
    n = U().clamp(n, 1, 5);
    m = U().clamp(m, 0, 5);
    var world = U().currentWorld();
    if (!world) return;
    var a = api();
    if (!a) { U().toast(tx('yumeNoApi', 'Configure API first.')); return; }
    return withBusy(tx('yumeGenFeedBusy', 'Generating feed'), async function () {
      var sys = baseSystem(world,
        '[任務] 生成 ' + n + ' 條夢男小號（X/Twitter）推文，每條附 ' + m + ' 條評論。'
        + '只輸出 JSON 陣列，每筆：\n'
        + '{"type":"meltdown|data|argument|misc","text":"推文內容","translation":"中文翻譯或空","likes":123,"reposts":12,"views":2000,'
        + '"comments":[{"author":"帳號名","handle":"@xx","text":"留言","isFan":true,"translation":"中文或空"}]}\n'
        + 'type 說明：meltdown=為偶像發瘋、data=數據打卡、argument=跟黑粉對線、misc=日常碎念。'
        + '推文 60-200 字，口語；這是他的小號，只對自己／同好說話，不要寫成對偶像說話。'
        + 'comments 請混合同好、路人、黑粉，isFan=true 代表夢男本人。');
      var raw = await sendChat(a, [
        { role: 'system', content: sys },
        { role: 'user', content: '開始生成 ' + n + ' 條推文。只輸出 JSON 陣列。' }
      ], { temperature: 0.95, suppressErrorModal: true, lane: 'custom:yume' });

      var arr = parseJson(raw);
      if (!arr || !arr.length) { U().toast(tx('yumeFormatError', 'AI returned an invalid format.')); return; }

      var added = 0;
      arr.slice(0, n).forEach(function (t) {
        if (pushTweet(world, t)) added++;
      });
      if (!added) { U().toast(tx('yumeNoValidContent', 'No usable content.')); return; }

      U().applyMood(world, -added, added * 2);
      U().pushTimeline(world, 'feed', '', 'Posted ' + added + ' tweets');
      U().save();
      U().render();
      U().toast(tx('yumeFeedGenerated', 'Feed generated') + ' (' + added + ')');
      touchAutoSummary(world);
    });
  };

  /* ---------------- Comments（樓中樓） ---------------- */
  window.yumeGenerateComments = function (feedId, n) {
    n = U().clamp(n, 20, 40);
    var world = U().currentWorld();
    if (!world) return;
    var p = (world.feed || []).find(function (x) { return x.id === feedId; });
    if (!p) return;
    var a = api();
    if (!a) { U().toast(tx('yumeNoApi', 'Configure API first.')); return; }
    return withBusy(tx('yumeGenCommentsBusy', 'Generating comments'), async function () {
      var sys = baseSystem(world,
        '[任務] 為下面這則夢男小號貼文生成 ' + n + ' 條「樓中樓」留言。只輸出 JSON 陣列，每筆：\n'
        + '{"author":"帳號名","handle":"@xx","text":"留言內容","isFan":true|false,"translation":"中文或空"}\n'
        + 'isFan=true 是夢男本人的回覆／自問自答，其餘是同好、路人、黑粉。要有多樣性與吵架感，不要全部都附和。\n'
        + '貼文內容：\n"""' + String(p.text || '').slice(0, 600) + '"""');
      var raw = await sendChat(a, [
        { role: 'system', content: sys },
        { role: 'user', content: '開始生成 ' + n + ' 條留言。只輸出 JSON 陣列。' }
      ], { temperature: 0.95, suppressErrorModal: true, lane: 'custom:yume' });

      var arr = parseJson(raw);
      if (!arr || !arr.length) { U().toast(tx('yumeFormatError', 'AI returned an invalid format.')); return; }

      p.comments = p.comments || [];
      var added = 0;
      arr.forEach(function (c) {
        var nc = normComment(c);
        if (nc) { p.comments.push(nc); added++; }
      });
      if (!added) { U().toast(tx('yumeNoValidContent', 'No usable content.')); return; }

      U().applyMood(world, -1, 1);
      U().pushTimeline(world, 'feed', '', 'Post received ' + added + ' comments');
      U().save();
      var detail = document.getElementById('screen-yume-feed-detail');
      if (detail && detail.classList.contains('active')) U().renderFeedDetail();
      else U().render();
      U().toast(tx('yumeCommentsGenerated', 'Comments generated') + ' (' + added + ')');
    });
  };

  /* ---------------- Altar ---------------- */
  window.yumeGenerateAltar = function (n) {
    n = U().clamp(n, 1, 10);
    var world = U().currentWorld();
    if (!world) return;
    var a = api();
    if (!a) { U().toast(tx('yumeNoApi', 'Configure API first.')); return; }
    return withBusy(tx('yumeGenAltarBusy', 'Generating altar'), async function () {
      var sys = baseSystem(world,
        '[任務] 生成 ' + n + ' 件夢男為偶像準備／收藏的東西。只輸出 JSON 陣列，每筆：\n'
        + '{"kind":"merch|support|silent-deed","name":"名稱","desc":"描述","translation":"中文或空"}\n'
        + 'kind：merch=買的周邊、support=做的應援打榜、silent-deed=默默做的事（例如去廟裡求平安）。'
        + '描述 40-120 字，具體、卑微、帶執念。');
      var raw = await sendChat(a, [
        { role: 'system', content: sys },
        { role: 'user', content: '開始生成 ' + n + ' 件祭壇物。只輸出 JSON 陣列。' }
      ], { temperature: 0.95, suppressErrorModal: true, lane: 'custom:yume' });

      var arr = parseJson(raw);
      if (!arr || !arr.length) { U().toast(tx('yumeFormatError', 'AI returned an invalid format.')); return; }

      var added = 0;
      arr.slice(0, n).forEach(function (it) {
        if (!it || typeof it !== 'object') return;
        var name = String(it.name || '').trim();
        var desc = String(it.desc || it.description || '').trim();
        if (!name && !desc) return;
        world.altar.push({
          id: U().uid(),
          kind: String(it.kind || 'silent-deed'),
          name: name || 'Untitled',
          desc: desc,
          translation: String(it.translation || ''),
          image: '',
          date: ''
        });
        added++;
      });
      if (!added) { U().toast(tx('yumeNoValidContent', 'No usable content.')); return; }

      U().applyMood(world, 0, added * 3);
      U().pushTimeline(world, 'altar', '', 'Altar gained ' + added + ' items');
      U().save();
      U().render();
      U().toast(tx('yumeAltarGenerated', 'Altar generated') + ' (' + added + ')');
    });
  };

  /* ---------------- 偶像發新動態 → 狂喜反應 ---------------- */
  window.yumePostIdolUpdate = function (text) {
    var world = U().currentWorld();
    if (!world) return;
    world.idolPosts.push({ id: U().uid(), text: text, createdAt: U().now() });
    U().applyMood(world, -5, 14);
    U().pushTimeline(world, 'idolPost', '', 'You posted: ' + String(text).slice(0, 40));
    U().save();
    U().render();

    var a = api();
    if (!a) return;
    return withBusy(tx('yumeGenReactionBusy', 'Waiting for his reaction'), async function () {
      var sys = baseSystem(world,
        '[任務] 偶像「' + U().resolveIdol(world).name + '」剛發了一則新動態："' + String(text).slice(0, 300) + '"。'
        + '請生成 1-2 條夢男在崩潰／狂喜下發的小號推文。只輸出 JSON 陣列：\n'
        + '[{"type":"meltdown","text":"...","translation":"","likes":0,"reposts":0,"views":0,"comments":[]}]\n'
        + '不要寫成對話，不要出現他回我。');
      var raw = await sendChat(a, [
        { role: 'system', content: sys },
        { role: 'user', content: '生成狂喜反應。只輸出 JSON 陣列。' }
      ], { temperature: 1.0, suppressErrorModal: true, lane: 'custom:yume' });
      var arr = parseJson(raw);
      if (arr && arr.length) {
        var added = 0;
        arr.slice(0, 2).forEach(function (t) { if (pushTweet(world, t)) added++; });
        if (added) {
          U().applyMood(world, -3, 6);
          U().pushTimeline(world, 'feed', '', 'Meltdown after your post (' + added + ')');
          U().save();
          U().render();
        }
      }
    });
  };

  /* ---------------- Yume Chat ---------------- */
  function msgContentForAI(m) {
    if (m.type === 'voice') return '[Voice] ' + (m.content || '');
    if (m.type === 'image') return '[Image: ' + (m.desc || m.content || '') + ']';
    if (m.type === 'simImage') return '[Simulated image: ' + (m.content || '') + ']';
    return String(m.content || '');
  }

  window.yumeGenerateChatReply = function () {
    var world = U().currentWorld();
    if (!world) return;
    var a = api();
    if (!a) { U().toast(tx('yumeNoApi', 'Configure API first.')); return; }
    var cs = world.chat.settings || {};
    return withBusy(tx('yumeGenReplyBusy', 'He is replying'), async function () {
      var idolName = U().resolveIdol(world).name;
      var maxSeg = U().clamp(parseInt(cs.replyMax || 3, 10), 1, 10);
      var sys = baseSystem(world,
        '[Yume Chat · 妄想對話室] 你在腦內與「' + idolName + '」對話。這是虛構的妄想，你仍清楚他不可能真的回應。\n'
        + '使用者可能傳來語音（已轉文字）或圖片（已描述），請自然地回應。\n'
        + '輸出格式：先寫【回覆】你的話（1-' + maxSeg + ' 句，句與句之間用 ---SPLIT--- 分隔，只有一句就不要加）；'
        + (cs.enableCoT ? '最前面用 <thinking>...</thinking>（簡體中文）寫內部推理；' : '')
        + (cs.translation ? '最後用【翻译】附上簡體中文翻譯；' : '')
        + '不要任何其他標籤、旁白或 markdown。');
      if (cs.cotPrompt && cs.enableCoT) sys += '\n\n[Custom CoT]\n' + cs.cotPrompt;
      if (cs.timeAwareness) {
        try { sys += '\n\n[Current Time]\n' + new Date().toLocaleString(); } catch (e) {}
      }

      var ctx = (world.chat.messages || []).slice(-(U().clamp(parseInt(cs.contextCount || 50, 10), 5, 100)));
      var msgList = ctx.map(function (m) {
        return { role: m.role === 'user' ? 'user' : 'assistant', content: msgContentForAI(m) };
      });
      if (!msgList.length || msgList[msgList.length - 1].role !== 'user') {
        msgList.push({ role: 'user', content: '（沉默）' });
      }

      // ★ 同一次請求同時取得正文與原生思考（reasoning_content），不重複消耗 Token
      var _meta = {};
      var raw = await sendChat(a, [{ role: 'system', content: sys }].concat(msgList), {
        temperature: 0.9,
        suppressErrorModal: true,
        lane: 'custom:yume',
        meta: _meta
      });
      var _nativeCot = String((_meta && _meta.reasoning) || '').trim();

      if ((!raw || !String(raw).trim()) && !_nativeCot) {
        U().toast(tx('yumeNoReply', 'No response.'));
        return;
      }

      var parsed = (typeof parseThreePartReply === 'function')
        ? parseThreePartReply(raw)
        : { content: raw, translation: '', reasoning: '' };

      var _cotRaw = String((parsed && parsed.reasoning) || _nativeCot || '').trim();
      var _cot = (typeof clampCot === 'function') ? clampCot(_cotRaw) : _cotRaw;
      var _cotSource = (parsed && parsed.reasoning) ? 'prompt' : (_nativeCot ? 'native' : '');
      var _truncated = !!(_meta && _meta.truncated);

      var content = String((parsed && parsed.content) || '').trim();
      // 舊行為的保底：解析結果為空但原始回覆有內容 → 直接用原文（絕不吞掉回覆）
      if (!content && !_cot) content = String(raw || '').trim();

      var segs = content
        ? content.split(/---SPLIT---/i).map(function (s) { return s.trim(); }).filter(Boolean)
        : [];
      var transSegs = (parsed && parsed.translation)
        ? String(parsed.translation).split(/---SPLIT---/i).map(function (s) { return s.trim(); })
        : [];
      if (segs.length > maxSeg) segs = segs.slice(0, maxSeg - 1).concat([segs.slice(maxSeg - 1).join(' ')]);

      if (!segs.length) {
        // 只有思考、沒有正文 → 保留可折疊思考卡 + 提示
        if (!_cot) { U().toast(tx('yumeNoReply', 'No response.')); return; }
        world.chat.messages.push({
          id: U().uid(),
          role: 'fan',
          type: 'text',
          content: '',
          translation: '',
          timestamp: U().now(),
          reasoning: _cot,
          cotSource: _cotSource,
          cotOnly: true,
          truncated: _truncated
        });
      } else {
        segs.forEach(function (txt, i) {
          world.chat.messages.push({
            id: U().uid(),
            role: 'fan',
            type: 'text',
            content: txt,
            translation: transSegs[i] || '',
            timestamp: U().now(),
            reasoning: i === 0 ? _cot : '',
            cotSource: i === 0 ? _cotSource : ''
          });
        });
      }
      U().save();
      U().renderChat();
    });
  };

  /* ---------------- Memory 總結 ---------------- */
  function pickSourceItems(world, source, n) {
    var list = (source === 'feed') ? (world.feed || []) : (world.diary || []);
    list = list.slice().sort(function (a, b) {
      var ta = Number(a.createdAt) || 0, tb = Number(b.createdAt) || 0;
      return ta - tb;
    });
    var items = (n === 'all' || n === 0) ? list : list.slice(-n);
    return items;
  }

  async function summarizeInto(world, items, sourceLabel) {
    var a = api();
    if (!a) return null;
    var body = items.map(function (it, i) {
      var title = it.title || (it.text ? String(it.text).slice(0, 40) : '');
      var text = it.body || it.text || it.desc || '';
      return (i + 1) + '. ' + (title ? title + ': ' : '') + String(text).slice(0, 500);
    }).join('\n');
    var sys = baseSystem(world,
      '[任務] 把下面 ' + items.length + ' 則' + sourceLabel + '總結成「一條」長期記憶。'
      + '只輸出純文字（2-4 句，不要 markdown、不要標題），內容要像夢男自己記住的重要片段：他對偶像的執念、發生過的事、他的痛苦與幻想。');
    var raw = await sendChat(a, [
      { role: 'system', content: sys },
      { role: 'user', content: body }
    ], { temperature: 0.8, suppressErrorModal: true, lane: 'custom:yume' });
    return (raw && String(raw).trim()) ? String(raw).trim() : null;
  }

  window.yumeSummarizeMemory = function (source, n) {
    var world = U().currentWorld();
    if (!world) return;
    if (window.__yumeSummarizing) { U().toast(tx('yumeBusy', 'Generating...')); return; }
    var items = pickSourceItems(world, source, n);
    if (items.length < 2) { U().toast(tx('yumeSummaryEmpty', 'Not enough entries to summarize.')); return; }
    if (!api()) { U().toast(tx('yumeNoApi', 'Configure API first.')); return; }
    window.__yumeSummarizing = true;
    withBusy(tx('yumeGenSummaryBusy', 'Summarizing'), async function () {
      try {
        var content = await summarizeInto(world, items, source === 'feed' ? '貼文' : '日記');
        if (!content) { U().toast(tx('yumeNoValidContent', 'No usable content.')); return; }
        var ids = items.map(function (it) { return it.id; });
        world.memories.push({
          id: U().uid(),
          memType: 'ltm',
          source: 'summary',
          sourceIds: ids,
          title: 'Summary · ' + new Date().toISOString().slice(0, 10),
          content: content,
          date: new Date().toISOString().slice(0, 10),
          createdAt: U().now(),
          updatedAt: U().now()
        });
        world.memoryState.lastDiary = (world.diary || []).length;
        world.memoryState.lastFeed = (world.feed || []).length;
        U().save();
        U().toast(tx('yumeSummaryDone', 'Memory summarized'));
        if (window.yumeRenderMemory) window.yumeRenderMemory();
      } finally {
        window.__yumeSummarizing = false;
      }
    });
  };

  window.yumeMaybeAutoSummarize = function (world) {
    if (!world || !world.config || !world.config.autoMemory) return;
    if (window.__yumeSummarizing) return;
    var every = Number(world.config.memoryEvery) || 10;
    var lastD = Number(world.memoryState.lastDiary) || 0;
    var lastF = Number(world.memoryState.lastFeed) || 0;
    var newD = (world.diary || []).length - lastD;
    var newF = (world.feed || []).length - lastF;
    if (newD + newF < every) return;
    var source = newD >= newF ? 'diary' : 'feed';
    var items = pickSourceItems(world, source, every);
    if (items.length < 2) return;
    if (!api()) return;
    window.__yumeSummarizing = true;
    (async function () {
      try {
        var content = await summarizeInto(world, items, source === 'feed' ? '貼文' : '日記');
        if (!content) return;
        world.memories.push({
          id: U().uid(),
          memType: 'ltm',
          source: 'auto',
          sourceIds: items.map(function (it) { return it.id; }),
          title: 'Auto summary · ' + new Date().toISOString().slice(0, 10),
          content: content,
          date: new Date().toISOString().slice(0, 10),
          createdAt: U().now(),
          updatedAt: U().now()
        });
        world.memoryState.lastDiary = (world.diary || []).length;
        world.memoryState.lastFeed = (world.feed || []).length;
        U().save();
      } catch (e) {
        console.warn('[yume-ai] auto summary failed:', e);
      } finally {
        window.__yumeSummarizing = false;
      }
    })();
  };

  console.log('[yume-ai] ✅ loaded');
})();
