// ========== together.js ==========
// Together — Tab switch + upload + playback engine

// ══════════════════════════════════════════════
// Utilities
// ══════════════════════════════════════════════

var _togetherIdCounter = 0;
function _nextTogetherId() {
  return Date.now() + '_' + (_togetherIdCounter++);
}

var _togetherPlaylistImportToken = 0;

function _truncate(str, n) {
  str = String(str || '');
  return str.length > n ? str.slice(0, n) + '...' : str;
}

// ══════════════════════════════════════════════
// Media storage（IndexedDB / window.AI_DB）
// 音訊、影片、封面一律存 Blob；state.together 只留 key
// ══════════════════════════════════════════════

var _TG_ALBUM_SVG = '<svg viewBox="0 0 80 80" class="tg-album-icon"><circle cx="40" cy="40" r="28"/><circle cx="40" cy="40" r="8"/><path d="M40 12v8M40 60v8M12 40h8M60 40h8"/></svg>';

var _tgCoverPreviewUrl = null;   // 封面預覽用的 object URL（只存在記憶體）
var _tgBusy = false;             // 送出表單時避免重複寫入

function _tgMediaDB() {
  var db = (typeof window !== 'undefined') ? window.AI_DB : null;
  if (!db || db._disabled) return null;
  return db;
}

function _tgNewMediaKey(kind) {
  return 'tg_' + (kind || 'blob') + '_' + _nextTogetherId();
}

// 把 File 存進 IDB，回傳 key（失敗回傳 ''）
async function _tgSaveFileToIdb(file, kind) {
  var db = _tgMediaDB();
  if (!db || !file) return '';
  var key = _tgNewMediaKey(kind);
  try {
    var ok = await db.saveMedia(key, file, { kind: kind, name: file.name || '', mime: file.type || '' });
    return ok ? key : '';
  } catch (e) {
    console.warn('[Together] saveMedia failed:', e && e.message);
    return '';
  }
}

// IDB 不可用時的退路（舊行為：data URL）
// ⚠️ 但 localStorage 只有幾 MB，大檔退回 data URL 會撐爆配額，因此上限 2 MB，超過直接回報失敗
var _TG_DATAURL_FALLBACK_LIMIT = 2 * 1024 * 1024; // 2 MB

async function _tgPersistFile(file, kind) {
  var key = await _tgSaveFileToIdb(file, kind);
  if (key) return { key: key, url: '', tooBig: false };
  if (file && file.size > _TG_DATAURL_FALLBACK_LIMIT) return { key: '', url: '', tooBig: true };
  return { key: '', url: await _tgFileToDataUrl(file), tooBig: false };
}

function _tgFileToDataUrl(file) {
  return new Promise(function(resolve) {
    if (!file) { resolve(''); return; }
    try {
      var reader = new FileReader();
      reader.onload  = function(e) { resolve((e.target && e.target.result) || ''); };
      reader.onerror = function()  { resolve(''); };
      reader.readAsDataURL(file);
    } catch (e) { resolve(''); }
  });
}

function _tgDataUrlToBlob(dataUrl) {
  var str = String(dataUrl || '');
  var comma = str.indexOf(',');
  if (comma < 0) return null;
  var head = str.slice(0, comma);
  var body = str.slice(comma + 1);
  var mimeMatch = /^data:([^;]+);base64$/i.exec(head);
  if (!mimeMatch) return null;
  try {
    var binary = atob(body);
    var len = binary.length;
    var bytes = new Uint8Array(len);
    for (var i = 0; i < len; i++) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: mimeMatch[1] });
  } catch (e) { return null; }
}

// media key → 可直接餵給 <img> / <audio> / <video> 的 object URL
async function _tgMediaUrl(key) {
  if (!key) return '';
  var db = _tgMediaDB();
  if (!db || typeof db.loadMediaUrl !== 'function') return '';
  try { return (await db.loadMediaUrl(key)) || ''; } catch (e) { return ''; }
}

// 只允許安全 scheme，避免 javascript: 等惡意 URL 進入 innerHTML / src
function _tgSafeUrl(url, allowAnyData) {
  var s = String(url == null ? '' : url).trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s)) return s;
  if (/^blob:/i.test(s)) return s;
  if (/^data:image\//i.test(s)) return s;
  if (allowAnyData && /^data:/i.test(s)) return s;
  if (/^(\.\/|\/|images\/)/.test(s)) return s;
  return '';
}

// 封面 URL：IDB key 優先，其次外部 URL（皆過濾 scheme）
async function _tgCoverUrl(item) {
  if (!item) return '';
  if (item.coverKey) {
    var url = await _tgMediaUrl(item.coverKey);
    if (url) return url;
  }
  return _tgSafeUrl(item.cover);
}

function _tgFmtSize(bytes) {
  var n = Number(bytes) || 0;
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / (1024 * 1024)).toFixed(1) + ' MB';
}

function _tgClearCoverPreviewUrl() {
  if (_tgCoverPreviewUrl) {
    try { URL.revokeObjectURL(_tgCoverPreviewUrl); } catch (e) {}
    _tgCoverPreviewUrl = null;
  }
}

// ══════════════════════════════════════════════
// Audio engine
// ══════════════════════════════════════════════

var _tgAudio = null;          // single HTMLAudioElement
var _tgCurrentIndex = 0;      // index into state.together.songs
var _tgIsPlaying = false;
var _tgLrcLines  = [];        // [{ time: seconds, text: string }]
var _tgProgressDragging = false;
var _tgLoadToken = 0;         // 切歌 token：非同步載入時防止舊資料覆蓋
var _tgVideoScreenToken = 0;  // 切影片 token：同上
var _tgLoadedIndex = -1;      // audio 目前實際載入的曲目索引（-1 = 沒載入）

var _tgVolume         = 0.65; // 0..1（持久化在 state.together.volume）
var _tgVolumeDragging = false;
var _tgDurations      = {};   // songId -> 秒數（載入 metadata 後才有）
var _tgVideoEl        = null; // Watch 目前使用的 <video>（B 站 iframe 時為 null）
var _tgVideoSeeking   = false;// 影片進度條拖曳中

var _tgReadFontSize   = 16;   // 閱讀字級（持久化在 state.together.novelFontSize）
var _tgNovelCache     = {};   // novelId -> { textLen, chapters, sig, pages }
var _tgReadInfo       = null; // 目前閱讀狀態（章 / 頁 / 總頁數 / 分頁 offset）
var _tgNovelMiss      = {};   // novelId -> true：IDB 裡已經拿不到正文，別再重試

function _getTgAudio() {
  if (!_tgAudio) {
    _tgAudio = new Audio();
    _tgAudio.preload = 'auto';
    try { _tgAudio.volume = _tgVolume; } catch (e) {}
    _tgAudio.addEventListener('timeupdate', _onTgTimeUpdate);
    _tgAudio.addEventListener('ended',      _onTgEnded);
    _tgAudio.addEventListener('loadedmetadata', _onTgLoadedMeta);
    _tgAudio.addEventListener('play',  function() { _tgIsPlaying = true;  _updatePlayBtn(); });
    _tgAudio.addEventListener('pause', function() { _tgIsPlaying = false; _updatePlayBtn(); });
    _tgAudio.addEventListener('error', function() {
      // 清空 src（removeAttribute）時瀏覽器也會發 error，這裡忽略
      if (!_tgAudio.getAttribute('src')) return;
      _setStatus('songPlayStatus', 'Audio not available', true);
    });
  }
  return _tgAudio;
}

// 拿到時長後記到 _tgDurations，讓 ALL TRACKS 顯示真實長度
function _onTgLoadedMeta() {
  var audio = _tgAudio;
  if (!audio) return;
  var dur = Number(audio.duration);
  if (!isFinite(dur) || dur <= 0) return;
  var songs = (typeof state !== 'undefined' && state.together && state.together.songs) || [];
  var song  = songs[_tgCurrentIndex];
  if (song && song.id) {
    _tgDurations[song.id] = dur;
    _refreshPlaylistDurations();
  }
  _updateProgressUI(audio.currentTime / dur, audio.currentTime, dur);
}

function _onTgTimeUpdate() {
  if (_tgProgressDragging) return;
  var audio = _tgAudio;
  if (!audio || !audio.duration) return;
  var pct = audio.currentTime / audio.duration;
  _updateProgressUI(pct, audio.currentTime, audio.duration);
  _syncLyrics(audio.currentTime);
}

function _onTgEnded() {
  _tgIsPlaying = false;
  _updatePlayBtn();
  tgPlayNext();
}

// Load song at index; autoPlay=true starts playback immediately
function _tgLoadSong(index, autoPlay) {
  _ensureTogetherState();
  var songs = state.together.songs || [];
  if (!songs.length) return;
  index = ((index % songs.length) + songs.length) % songs.length;

  var audio     = _getTgAudio();
  var prevIndex = _tgCurrentIndex;
  var sameTrack = (prevIndex === index) && !!audio.getAttribute('src');

  _tgCurrentIndex = index;
  _tgLoadedIndex  = index;   // 記錄 audio 目標曲目，供 tgTogglePlay 比對
  state.together.songIndex    = index;   // ★ 歌曲自己的索引
  state.together.currentIndex = index;   // 舊欄位相容

  var song  = songs[index];
  var token = ++_tgLoadToken;

  // Title / artist
  var titleEl  = document.querySelector('#togetherListen .tg-song-title');
  var artistEl = document.querySelector('#togetherListen .tg-song-artist');
  if (titleEl)  titleEl.textContent  = song.title  || 'Unknown';
  if (artistEl) artistEl.textContent = song.artist || 'Unknown';

  // Cover（本地封面存在 IDB，需要非同步取 object URL）
  _tgApplyCover(song, token);

  // Lyrics
  _tgLrcLines = _parseLrcToLines(song.lyrics || '');
  _renderLyricsStatic(_tgLrcLines, song.lyrics);
  _tgLastLrcIdx = -1;

  // Up Next (all tracks, current highlighted)
  _renderUpNext(index);

  // 同一首歌不要歸零進度（重新進入畫面時保留播放位置）
  if (sameTrack && audio.duration) {
    _updateProgressUI(audio.currentTime / audio.duration, audio.currentTime, audio.duration);
    _syncLyrics(audio.currentTime);
  } else {
    _updateProgressUI(0, 0, 0);
  }

  // Audio
  _hide('songPlayStatus');
  _tgApplyAudio(song, autoPlay, token, audio);
}

async function _tgApplyCover(song, token) {
  var coverEl = document.querySelector('#togetherListen .tg-album-cover');
  if (!coverEl) return;
  // token 有給才做「切歌後丟棄舊結果」的保護
  if (token != null && token !== _tgLoadToken) return;
  var url = await _tgCoverUrl(song);
  if (token != null && token !== _tgLoadToken) return;   // 已切到別首歌
  coverEl.innerHTML = url
    ? '<img src="' + _escHtml(url) + '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:50%;">'
    : _TG_ALBUM_SVG;
}

async function _tgApplyAudio(song, autoPlay, token, audio) {
  var url = '';
  if (song.audioKey) {
    url = await _tgMediaUrl(song.audioKey);
  } else {
    url = _tgSafeUrl(song.audioUrl, true);
  }
  if (token !== _tgLoadToken) return;         // 已切到別首歌

  if (!url) {
    try { audio.pause(); } catch (e) {}
    audio.removeAttribute('src');
    try { audio.load(); } catch (e) {}
    _setStatus('songPlayStatus', 'Audio not available', true);
    return;
  }

  // 同一個來源就不用重新 load，避免中斷正在播放的音樂
  if (audio.getAttribute('src') !== url) {
    audio.src = url;
    try { audio.load(); } catch (e) {}
  }

  if (autoPlay && audio.paused) {
    var p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(function(e) {
        console.warn('[Together] play() blocked:', e.message);
        _setStatus('songPlayStatus', 'Playback blocked. Tap play to start.', true);
      });
    }
  }
}

// ── Public playback controls ─────────────────
function tgTogglePlay() {
  _ensureTogetherState();
  var songs = state.together.songs || [];
  if (!songs.length) return;
  var audio = _getTgAudio();
  // audio 尚未載入，或目前載入的不是 state 記錄的曲目 → 重新載入
  if (!audio.src || audio.src === window.location.href || _tgLoadedIndex !== _tgCurrentIndex) {
    _tgLoadSong(_tgCurrentIndex, true);
    return;
  }
  if (_tgIsPlaying) {
    audio.pause();
  } else {
    var p = audio.play();
    if (p && typeof p.catch === 'function') {
      p.catch(function(e) { console.warn('[Together] play():', e.message); });
    }
  }
}

function tgPlayPrev() {
  _ensureTogetherState();
  if (!(state.together.songs || []).length) return;
  _tgLoadSong(_tgCurrentIndex - 1, true);
  _tgScrollPlaylistToActive(_tgCurrentIndex);
}

function tgPlayNext() {
  _ensureTogetherState();
  if (!(state.together.songs || []).length) return;
  _tgLoadSong(_tgCurrentIndex + 1, true);
  _tgScrollPlaylistToActive(_tgCurrentIndex);
}

// 點 ALL TRACKS 的某一首：換歌並播放；點「正在播的這首」＝播放/暫停切換
function tgPlayAt(index) {
  _ensureTogetherState();
  var songs = state.together.songs || [];
  if (!songs.length) return;
  var i = (((index | 0) % songs.length) + songs.length) % songs.length;

  var audio = _getTgAudio();
  var sameTrack = (i === _tgCurrentIndex) && (_tgLoadedIndex === i) && !!audio.getAttribute('src');
  if (sameTrack) {
    if (audio.paused) {
      var p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(function() {});
    } else {
      audio.pause();
    }
    return;
  }
  _tgLoadSong(i, true);
  _tgScrollPlaylistToActive(i);
}

// 把目前播放的列滑到歌單可視範圍（只捲動 Listen 面板）
function _tgScrollPlaylistToActive(idx) {
  var item = document.querySelector('#togetherListen .tg-playlist-item[data-idx="' + idx + '"]');
  if (!item || typeof item.scrollIntoView !== 'function') return;
  try { item.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } catch (e) {}
}

// ── Volume ───────────────────────────────────
function _syncVolumeUI() {
  var fill = document.getElementById('tgVolumeFill');
  if (fill) fill.style.width = Math.round(Math.max(0, Math.min(1, _tgVolume)) * 100) + '%';
}

function _tgSetVolume(v) {
  _tgVolume = Math.max(0, Math.min(1, Number(v) || 0));
  try { _getTgAudio().volume = _tgVolume; } catch (e) {}
  if (typeof state !== 'undefined' && state.together) state.together.volume = _tgVolume;
  _syncVolumeUI();
}

function tgVolumeFromEvent(e) {
  var track = document.getElementById('tgVolumeTrack');
  if (!track || !e) return;
  var rect = track.getBoundingClientRect();
  if (!rect.width) return;
  var x = (e.touches && e.touches[0]) ? e.touches[0].clientX : e.clientX;
  if (x == null) return;
  _tgSetVolume((x - rect.left) / rect.width);
}

function tgVolumeStep(delta) {
  _tgSetVolume(_tgVolume + (Number(delta) || 0));
  if (typeof saveState === 'function') saveState();
}

function _bindVolumeControl() {
  var track = document.getElementById('tgVolumeTrack');
  if (!track || track._tgVolBound) return;
  track._tgVolBound = true;
  track.addEventListener('pointerdown', function(e) {
    _tgVolumeDragging = true;
    try { track.setPointerCapture(e.pointerId); } catch (err) {}
    tgVolumeFromEvent(e);
    e.preventDefault();
  });
  track.addEventListener('pointermove', function(e) {
    if (_tgVolumeDragging) tgVolumeFromEvent(e);
  });
  var endDrag = function() {
    if (!_tgVolumeDragging) return;
    _tgVolumeDragging = false;
    if (typeof saveState === 'function') saveState();
  };
  track.addEventListener('pointerup', endDrag);
  track.addEventListener('pointercancel', endDrag);
  // 舊瀏覽器（無 pointer events）退回 click
  track.addEventListener('click', function(e) { tgVolumeFromEvent(e); });
}

// ── Progress bar ─────────────────────────────
function _fmtTime(sec) {
  if (!sec || isNaN(sec)) return '0:00';
  var m = Math.floor(sec / 60);
  var s = Math.floor(sec % 60);
  return m + ':' + (s < 10 ? '0' : '') + s;
}

function _updateProgressUI(pct, current, duration) {
  var fill  = document.querySelector('#togetherListen .tg-progress-fill');
  var thumb = document.querySelector('#togetherListen .tg-progress-thumb');
  var times = document.querySelectorAll('#togetherListen .tg-progress-time span');
  var p = Math.max(0, Math.min(1, pct || 0));
  if (fill)     fill.style.width  = (p * 100) + '%';
  if (thumb)    thumb.style.left  = (p * 100) + '%';
  if (times[0]) times[0].textContent = _fmtTime(current);
  if (times[1]) times[1].textContent = _fmtTime(duration);
}

function tgSeek(event) {
  var audio = _getTgAudio();
  if (!audio.duration) return;
  var track = document.querySelector('#togetherListen .tg-progress-track');
  if (!track) return;
  var rect = track.getBoundingClientRect();
  var x    = event.touches ? event.touches[0].clientX : event.clientX;
  var pct  = Math.max(0, Math.min(1, (x - rect.left) / rect.width));
  audio.currentTime = pct * audio.duration;
  _updateProgressUI(pct, audio.currentTime, audio.duration);
}

// ── Play button icon ─────────────────────────
function _updatePlayBtn() {
  var pane = document.getElementById('togetherListen');
  if (pane) pane.classList.toggle('tg-paused', !_tgIsPlaying);   // 暫停時停下歌單動畫
  var btn = document.querySelector('#togetherListen .tg-ctrl-play');
  if (!btn) return;
  if (_tgIsPlaying) {
    btn.innerHTML = '<svg viewBox="0 0 24 24" style="stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';
  } else {
    btn.innerHTML = '<svg viewBox="0 0 24 24" style="stroke:currentColor;fill:none;stroke-width:1.8;stroke-linecap:round"><path d="M8 5v14l11-7z"/></svg>';
  }
}

// ══════════════════════════════════════════════
// LRC lyrics parsing + rendering
// ══════════════════════════════════════════════

// LRC 時間標籤：[mm:ss] / [mm:ss.x] / [mm:ss.xx] / [mm:ss.xxx]
var _TG_LRC_TS = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/g;

function _tgLrcTimeToSec(min, sec, frac) {
  var m = parseInt(min, 10) || 0;
  var s = parseInt(sec, 10) || 0;
  var f = 0;
  if (frac) {
    var digits = String(frac).length;              // .5 → 0.5、.05 → 0.05、.005 → 0.005
    f = (parseInt(frac, 10) || 0) / Math.pow(10, digits);
  }
  return m * 60 + s + f;
}

// Parse LRC text into [{ time: seconds, text: string }] sorted by time.
// 支援：一行多個時間標籤、[mm:ss]、單/多/三位小數、[offset:±ms]、metadata 標籤
function _parseLrcToLines(lrc) {
  if (!lrc) return [];
  var lines   = String(lrc).split(/\r?\n/);
  var results = [];

  // 1) 先掃 [offset:±ms]（正值＝歌詞整體提前出現）
  var offsetSec = 0;
  for (var k = 0; k < lines.length; k++) {
    var om = /^\s*\[offset:\s*([+-]?\d+)\s*\]/i.exec(lines[k]);
    if (om) offsetSec = (parseInt(om[1], 10) || 0) / 1000;
  }

  // 2) 逐行解析
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (!line) continue;
    // 略過 [ti:][ar:][al:][by:][re:][ve:][length:] 等 metadata
    if (/^\s*\[(ti|ar|al|by|offset|re|ve|length|tool|kana):/i.test(line)) continue;

    _TG_LRC_TS.lastIndex = 0;
    var times = [];
    var match;
    while ((match = _TG_LRC_TS.exec(line)) !== null) {
      times.push(_tgLrcTimeToSec(match[1], match[2], match[3]));
    }
    if (!times.length) continue;

    var text = line.replace(_TG_LRC_TS, '').trim();
    if (!text) continue;

    for (var t = 0; t < times.length; t++) {
      results.push({ time: Math.max(0, times[t] - offsetSec), text: text });
    }
  }

  results.sort(function(a, b) { return a.time - b.time; });

  // 去掉完全重複（同時間 + 同文字）
  var out = [];
  for (var j = 0; j < results.length; j++) {
    var prev = out[out.length - 1];
    if (prev && prev.time === results[j].time && prev.text === results[j].text) continue;
    out.push(results[j]);
  }
  return out;
}

function _renderLyricsStatic(lines, rawLyrics) {
  var card = document.querySelector('#togetherListen .tg-lyrics-card');
  if (!card) return;
  if (!lines.length) {
    if (rawLyrics && rawLyrics.trim()) {
      var plainLines = rawLyrics.split('\n').filter(function(l) { return l.trim(); }).slice(0, 10);
      card.innerHTML = plainLines.map(function(l, i) {
        return '<div class="tg-lyric-line' + (i === 0 ? ' active' : '') + '">' +
          '<span class="tg-lyric-text">' + _escHtml(_truncate(l, 60)) + '</span></div>';
      }).join('');
    } else {
      card.innerHTML = '<div class="tg-lyric-line"><span class="tg-lyric-text tg-lyric-empty">No lyrics available</span></div>';
    }
    return;
  }
  card.innerHTML = lines.map(function(l, i) {
    return '<div class="tg-lyric-line" data-lrc-idx="' + i + '">' +
      '<span class="tg-lyric-text">' + _escHtml(_truncate(l.text, 60)) + '</span></div>';
  }).join('');
}

var _tgLastLrcIdx = -1;

function _syncLyrics(currentTime) {
  var lines = _tgLrcLines;
  if (!lines.length) return;
  var idx = -1;                     // 還沒到第一句歌詞前，不 highlight
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].time <= currentTime) idx = i; else break;
  }
  if (idx === _tgLastLrcIdx) return;
  _tgLastLrcIdx = idx;

  // ★ 場景 B：歌詞行改變 → 通知橋接層（房間內即時回饋，內部有節流）
  if (idx >= 0) _tgNotifyLyricReaction(idx);

  var card = document.querySelector('#togetherListen .tg-lyrics-card');
  if (!card) return;
  var allLines = card.querySelectorAll('.tg-lyric-line');
  allLines.forEach(function(el, i) { el.classList.toggle('active', i === idx); });
  if (idx >= 0 && allLines[idx]) _tgScrollLyricIntoCard(card, allLines[idx]);
}

// ★ 場景 B：把「目前這句歌詞」交給 together-bridge 決定要不要發一則即時回饋
function _tgNotifyLyricReaction(idx) {
  if (typeof togetherBridge === 'undefined' || !togetherBridge) return;
  if (typeof togetherBridge.maybeReact !== 'function') return;
  var line = _tgLrcLines[idx];
  if (!line || !line.text) return;

  var songs = (typeof state !== 'undefined' && state.together && state.together.songs) || [];
  var song  = songs[_tgCurrentIndex] || null;
  var playing = !!(_tgAudio && !_tgAudio.paused);

  try {
    var p = togetherBridge.maybeReact({
      type:   'lyric',
      line:   line.text,
      time:   line.time,
      songId: song ? song.id     : '',
      song:   song ? song.title  : '',
      artist: song ? song.artist : '',
      playing: playing
    });
    if (p && typeof p.catch === 'function') p.catch(function () {});
  } catch (e) {
    // 回饋只是加分項，任何錯誤都不該影響歌詞滾動
  }
}

// 只捲動歌詞卡本身（不帶動整個頁面），把當前句置中
function _tgScrollLyricIntoCard(card, line) {
  if (!card || !line) return;
  var cardRect, lineRect;
  try {
    cardRect = card.getBoundingClientRect();
    lineRect = line.getBoundingClientRect();
  } catch (e) { return; }
  var target = card.scrollTop + (lineRect.top - cardRect.top)
             - (card.clientHeight - lineRect.height) / 2;
  target = Math.max(0, Math.min(target, card.scrollHeight - card.clientHeight));
  if (Math.abs(target - card.scrollTop) < 2) return;
  try {
    card.scrollTo({ top: target, behavior: 'smooth' });
  } catch (e) {
    card.scrollTop = target;
  }
}

// ══════════════════════════════════════════════
// Up Next rendering (all tracks, current highlighted)
// ══════════════════════════════════════════════

function _renderUpNext(currentIdx) {
  _ensureTogetherState();
  var songs    = (state.together && state.together.songs) || [];
  var playlist = document.querySelector('#togetherListen .tg-playlist');
  if (!playlist) return;

  if (!songs.length) {
    playlist.innerHTML = '<div style="padding:12px 0;font-size:12px;color:#a0a0a5;text-align:center;">No tracks yet</div>';
    return;
  }

  playlist.innerHTML = songs.map(function(s, i) {
    var isCurrent = (i === currentIdx);
    var dur = _tgDurations[s.id];
    // 播放中的那列：右側換成跳動的三條 bar；其他列顯示已知長度（未知就顯示 ▶）
    var right = isCurrent
      ? '<div class="tg-pl-bars" title="Now playing"><span></span><span></span><span></span></div>'
      : '<span class="tg-pl-dur">' + (dur ? _fmtTime(dur) : '&#9654;') + '</span>';
    return '<div class="tg-playlist-item' + (isCurrent ? ' tg-pl-active' : '') + '" data-idx="' + i + '" onclick="tgPlayAt(' + i + ')">' +
      '<div class="tg-pl-cover"></div>' +
      '<div class="tg-pl-info">' +
        '<div class="tg-pl-title">'  + _escHtml(s.title  || 'Unknown') + '</div>' +
        '<div class="tg-pl-artist">' + _escHtml(s.artist || 'Unknown') + '</div>' +
      '</div>' +
      right +
      '</div>';
  }).join('');

  // 封面非同步補上（本地封面是 IDB blob）
  songs.forEach(function(s, i) {
    if (!s.cover && !s.coverKey) return;
    _tgCoverUrl(s).then(function(url) {
      if (!url) return;
      var coverEl = playlist.querySelector('.tg-playlist-item[data-idx="' + i + '"] .tg-pl-cover');
      if (coverEl) {
        coverEl.innerHTML = '<img src="' + _escHtml(url) + '" alt="" style="width:100%;height:100%;object-fit:cover;border-radius:8px;">';
      }
    });
  });
}

// 只更新各列右側的時長，不重繪整個歌單（避免重新抓封面）
function _refreshPlaylistDurations() {
  var songs = (typeof state !== 'undefined' && state.together && state.together.songs) || [];
  var items = document.querySelectorAll('#togetherListen .tg-playlist-item');
  items.forEach(function(el) {
    var idx = parseInt(el.getAttribute('data-idx'), 10);
    var s = songs[idx];
    if (!s || s.id == null) return;
    var dur = _tgDurations[s.id];
    if (!dur) return;
    var cell = el.querySelector('.tg-pl-dur');
    if (cell) cell.textContent = _fmtTime(dur);
  });
}

// ══════════════════════════════════════════════
// Tab switching
// ══════════════════════════════════════════════

function switchTogetherTab(tab) {
  var paneMap  = { listen: 'togetherListen', watch: 'togetherWatch', read: 'togetherRead' };
  var tabMap   = { listen: 'tabListen',      watch: 'tabWatch',      read: 'tabRead'      };
  var titleMap = { listen: 'together.listen',watch: 'together.watch',read: 'together.read' };
  var labelMap = { 'together.listen': 'Listen Together', 'together.watch': 'Watch Together', 'together.read': 'Read Together' };

  document.querySelectorAll('.together-pane').forEach(function(el) { el.classList.remove('active'); });
  document.querySelectorAll('.together-tab').forEach(function(el)  { el.classList.remove('active'); });

  var pane = document.getElementById(paneMap[tab]);
  var btn  = document.getElementById(tabMap[tab]);
  if (pane) pane.classList.add('active');
  if (btn)  btn.classList.add('active');

  var headerEl = document.getElementById('togetherHeaderTitle');
  if (headerEl) {
    var key = titleMap[tab];
    if (typeof t === 'function')      headerEl.textContent = t(key) || labelMap[key];
    else if (typeof T === 'function') headerEl.textContent = T(key) || labelMap[key];
    else                              headerEl.textContent = labelMap[key] || key;
  }

  // 面板顯示後才有正確寬高 → 切到 Read 時才做分頁計算
  var _afterShow = function() {
    if (tab === 'read')       _tgRenderNovelPage();
    else if (tab === 'watch') _tgSyncVideoControls();
  };
  if (typeof requestAnimationFrame === 'function') requestAnimationFrame(_afterShow);
  else setTimeout(_afterShow, 0);

  console.log('[Together] Tab ->', tab);
}

function _tgActiveTabName() {
  var pane = document.querySelector('.together-pane.active');
  if (!pane) return 'listen';
  if (pane.id === 'togetherWatch') return 'watch';
  if (pane.id === 'togetherRead')  return 'read';
  return 'listen';
}

function openTogether() {
  // ★ 單一入口：Home 圖示、其他頁面都走這裡。
  //   Together 已不在 WIP_APPS，navOrWarn 會直接進入畫面，
  //   而 nav('screen-together') 會呼叫 initTogether()（含 Tab 還原）。
  if (typeof navOrWarn === 'function') {
    navOrWarn('screen-together');
  } else if (typeof nav === 'function') {
    nav('screen-together');
  }
}

function initTogether() {
  _ensureTogetherState();

  // 還原上次播放的曲目（歌曲 / 影片 / 小說各有自己的索引）
  var t = state.together;
  _tgCurrentIndex = (t.songIndex != null) ? t.songIndex : (t.currentIndex || 0);

  // 音量 / 閱讀字級（持久化在 state.together）
  _tgVolume = (typeof t.volume === 'number' && t.volume >= 0 && t.volume <= 1) ? t.volume : _tgVolume;
  _tgReadFontSize = (typeof t.novelFontSize === 'number' && t.novelFontSize >= 12 && t.novelFontSize <= 26)
    ? t.novelFontSize : (_tgReadFontSize || 16);
  try { _getTgAudio().volume = _tgVolume; } catch (e) {}

  _wireTogetherStatic();
  _applyReadFontSize();
  _syncVolumeUI();
  _renderAllTogetherContent();
  // 保留上次看的 Tab（Listen / Watch / Read），避免每次進來都被拉回 Listen
  switchTogetherTab(_tgActiveTabName());
  _tgIsPlaying = !!(_tgAudio && !_tgAudio.paused);
  _updatePlayBtn();

  // 舊版把 base64 塞在 state 裡 → 搬到 IndexedDB，完成後重繪
  _tgMigrateLegacyMedia().then(function(changed) {
    if (!changed) return;
    _renderAllTogetherContent();
    if (typeof saveState === 'function') saveState();
  });

  console.log('[Together] Initialized');
}

function _wireTogetherStatic() {
  // 進度條點擊跳轉
  var track = document.querySelector('#togetherListen .tg-progress-track');
  if (track && !track._tgSeekBound) {
    track.addEventListener('click', tgSeek);
    track._tgSeekBound = true;
  }
  // 音量條 + 影片控制條（都做 idempotent 綁定，重複進畫面不會重複掛 listener）
  _bindVolumeControl();
  _bindVideoControls();
  _tgBindReadResize();
}

var _tgLegacyMigrationDone = false;

// 舊資料相容：state 裡的 data: URL（封面 / 音訊 / 影片）搬到 IDB，
// state 只留下 key，避免 base64 撐爆存檔。
async function _tgMigrateLegacyMedia() {
  if (_tgLegacyMigrationDone) return false;
  _tgLegacyMigrationDone = true;

  var db = _tgMediaDB();
  if (!db) return false;

  _ensureTogetherState();
  var t = state.together;
  var changed = false;

  async function move(obj, srcField, keyField, kind, nameField) {
    if (!obj) return;
    var src = obj[srcField];
    if (!src || !/^data:/i.test(String(src))) return;
    if (obj[keyField]) { obj[srcField] = ''; changed = true; return; }
    var blob = _tgDataUrlToBlob(src);
    if (!blob) return;
    var key = _tgNewMediaKey(kind);
    var ok = false;
    try {
      ok = await db.saveMedia(key, blob, { kind: kind, name: (nameField && obj[nameField]) || '' });
    } catch (e) { ok = false; }
    if (!ok) return;
    obj[keyField] = key;
    obj[srcField] = '';
    changed = true;
  }

  for (var i = 0; i < t.songs.length; i++) {
    await move(t.songs[i], 'cover',    'coverKey', 'cover');
    await move(t.songs[i], 'audioUrl', 'audioKey', 'audio', 'audioName');
  }
  for (var j = 0; j < t.videos.length; j++) {
    await move(t.videos[j], 'localUrl', 'localKey', 'video', 'localName');
  }

  if (changed) console.log('[Together] 舊版 base64 媒體已遷移到 IndexedDB');
  return changed;
}

// ══════════════════════════════════════════════
// State helpers
// ══════════════════════════════════════════════
function _ensureTogetherState() {
  if (typeof state === 'undefined') return;
  if (!state.together || typeof state.together !== 'object') {
    state.together = { songs: [], videos: [], novels: [], currentIndex: 0 };
  }
  var t = state.together;
  if (!Array.isArray(t.songs))  t.songs  = [];
  if (!Array.isArray(t.videos)) t.videos = [];
  if (!Array.isArray(t.novels)) t.novels = [];

  // ★ currentIndex 曾被三種媒材共用 → 已拆成 songIndex / videoIndex / novelIndex
  if (t.currentIndex == null) t.currentIndex = 0;
  if (t.songIndex  == null) t.songIndex  = t.currentIndex || 0;
  if (t.videoIndex == null) t.videoIndex = 0;
  if (t.novelIndex == null) t.novelIndex = 0;

  t.songIndex  = t.songs.length  ? Math.min(Math.max(0, t.songIndex  | 0), t.songs.length  - 1) : 0;
  t.videoIndex = t.videos.length ? Math.min(Math.max(0, t.videoIndex | 0), t.videos.length - 1) : 0;
  t.novelIndex = t.novels.length ? Math.min(Math.max(0, t.novelIndex | 0), t.novels.length - 1) : 0;
  t.currentIndex = t.songIndex;   // 舊欄位相容

  // ★ Phase 1：播放音量 / 閱讀字級 / 各書閱讀進度（章 + 頁）
  if (typeof t.volume !== 'number' || t.volume < 0 || t.volume > 1) t.volume = 0.65;
  if (typeof t.novelFontSize !== 'number' || t.novelFontSize < 12 || t.novelFontSize > 26) t.novelFontSize = 16;
  if (!t.readPos || typeof t.readPos !== 'object') t.readPos = {};

  // ★ Phase 2：Together 房間（聊天室邀請卡片 → 房間狀態）
  if (!t.room || typeof t.room !== 'object') {
    t.room = {
      active: false, type: '', mediaId: '', title: '', cover: '',
      subtitle: '', url: '', platform: '', startedAt: 0, ownerCharId: '', chatId: ''
    };
  } else {
    if (typeof t.room.active !== 'boolean') t.room.active = !!t.room.mediaId;
    if (typeof t.room.startedAt !== 'number') t.room.startedAt = 0;
    ['type', 'mediaId', 'title', 'cover', 'subtitle', 'url', 'platform', 'ownerCharId', 'chatId']
      .forEach(function(k) { if (typeof t.room[k] !== 'string') t.room[k] = ''; });
  }

  // ★ 場景 C：AI 主動邀請的冷卻記錄（charId → { lastAt, lastTrigger, count }）
  if (!t.inviteState || typeof t.inviteState !== 'object') t.inviteState = {};
}

// ══════════════════════════════════════════════
// + 按钮菜单
// ══════════════════════════════════════════════
function openTogetherAddMenu() {
  var overlay = document.getElementById('togetherAddOverlay');
  var menu    = document.getElementById('togetherAddMenu');
  if (!overlay || !menu) return;
  overlay.classList.add('active');
  menu.classList.add('active');
}

function closeTogetherAddMenu() {
  var overlay = document.getElementById('togetherAddOverlay');
  var menu    = document.getElementById('togetherAddMenu');
  if (overlay) overlay.classList.remove('active');
  if (menu)    menu.classList.remove('active');
}

// ══════════════════════════════════════════════
// 弹窗开关
// ══════════════════════════════════════════════
var _togetherModalState = { song: {}, video: {}, novel: {} };

function openTogetherModal(type) {
  closeTogetherAddMenu();
  // 【问题8】打开 song 弹窗时递增 token，使旧的定时器失效
  if (type === 'song') {
    _togetherPlaylistImportToken++;
  }
  var overlay = document.getElementById('modalOverlay' + _cap(type));
  var modal   = document.getElementById('modal'       + _cap(type));
  if (overlay) overlay.classList.add('active');
  if (modal)   modal.classList.add('active');
  _resetModal(type);
}

function closeTogetherModal(type) {
  var overlay = document.getElementById('modalOverlay' + _cap(type));
  var modal   = document.getElementById('modal'       + _cap(type));
  if (overlay) overlay.classList.remove('active');
  if (modal)   modal.classList.remove('active');
  // 預覽用的 object URL 只在 modal 生命週期內有效，關閉即釋放
  if (type === 'song') _tgClearCoverPreviewUrl();
}

function _cap(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function _resetModal(type) {
  _togetherModalState[type] = {};
  if (type === 'song') {
    _tgClearCoverPreviewUrl();
    var previewImg = document.getElementById('coverPreviewImg');
    if (previewImg) previewImg.removeAttribute('src');
    _setVal('songTitleInput', '');
    _setVal('artistNameInput', '');
    _setVal('coverUrlInput', '');
    _setText('coverLocalLabel', 'Tap to select image');
    _setText('lyricsFileLabel', 'txt / doc / docx');
    _setText('audioFileLabel',  'mp3');
    var cfi = document.getElementById('coverFileInput');
    var lfi = document.getElementById('lyricsFileInput');
    var afi = document.getElementById('audioFileInput');
    if (cfi) cfi.value = '';
    if (lfi) lfi.value = '';
    if (afi) afi.value = '';
    _hide('coverPreviewWrap');
    _hide('songUploadStatus');
    switchCoverTab('local');
    _setVal('playlistUrlInput', '');
    _hide('playlistImportStatus');
    var parseBtn = document.getElementById('parsePlaylistBtn');
    if (parseBtn) { parseBtn.textContent = 'Parse'; parseBtn.disabled = false; }
  } else if (type === 'video') {
    _setVal('biliUrlInput', '');
    var vfi = document.getElementById('videoFileInput');
    if (vfi) vfi.value = '';
    _setText('videoFileLabel', 'mp4 / mov / avi');
    _hide('biliResult');
    _hide('videoUploadStatus');
    switchVideoTab('bili');
  } else if (type === 'novel') {
    var nfi = document.getElementById('novelFileInput');
    if (nfi) nfi.value = '';
    _setText('novelFileLabel', 'txt / pdf / doc / docx');
    _hide('novelUploadStatus');
  }
}

function _t(key, fallback) {
  if (typeof t === 'function') return t(key) || fallback;
  if (typeof T === 'function') return T(key) || fallback;
  return fallback;
}
function _setVal(id, v)  { var el = document.getElementById(id); if (el) el.value = v; }
function _setText(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; }
function _show(id)  { var el = document.getElementById(id); if (el) el.style.display = ''; }
function _hide(id)  { var el = document.getElementById(id); if (el) el.style.display = 'none'; }
function _setStatus(id, msg, isErr) {
  var el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg;
  el.className = 'tg-upload-status' + (isErr ? ' tg-status-error' : ' tg-status-ok');
  el.style.display = msg ? '' : 'none';
}

// ══════════════════════════════════════════════
// 封面 Tab
// ══════════════════════════════════════════════
function switchCoverTab(tab) {
  document.getElementById('coverTabLocal').classList.toggle('active', tab === 'local');
  document.getElementById('coverTabUrl').classList.toggle('active', tab === 'url');
  document.getElementById('coverLocalPane').style.display = tab === 'local' ? '' : 'none';
  document.getElementById('coverUrlPane').style.display   = tab === 'url'   ? '' : 'none';
  _togetherModalState.song._coverTab = tab;
}

var _COVER_SIZE_LIMIT = 8 * 1024 * 1024; // 8 MB

function handleCoverFile(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  if (file.type && !/^image\//i.test(file.type)) {
    _setStatus('songUploadStatus', 'Please select an image file', true);
    input.value = '';
    return;
  }
  if (file.size > _COVER_SIZE_LIMIT) {
    _setStatus('songUploadStatus', 'Image too large. Please select a file under 8MB.', true);
    input.value = '';
    return;
  }
  var ms = _togetherModalState.song;
  ms.coverFile    = file;     // ★ 先存 File，送出時才寫進 IndexedDB
  ms.coverDataUrl = null;
  _tgClearCoverPreviewUrl();
  _tgCoverPreviewUrl = URL.createObjectURL(file);
  _setText('coverLocalLabel', file.name);
  var img = document.getElementById('coverPreviewImg');
  if (img) img.src = _tgCoverPreviewUrl;
  _show('coverPreviewWrap');
}

function clearCoverPreview() {
  _togetherModalState.song.coverFile    = null;
  _togetherModalState.song.coverDataUrl = null;
  _tgClearCoverPreviewUrl();
  var cfi = document.getElementById('coverFileInput');
  if (cfi) cfi.value = '';
  var img = document.getElementById('coverPreviewImg');
  if (img) img.removeAttribute('src');
  _setText('coverLocalLabel', 'Tap to select image');
  _hide('coverPreviewWrap');
}

// ══════════════════════════════════════════════
// Lyrics file handler
// ══════════════════════════════════════════════
function handleLyricsFile(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  _setText('lyricsFileLabel', file.name);
  _setStatus('songUploadStatus', 'Parsing...', false);
  var name = file.name.toLowerCase();
  if (name.endsWith('.txt')) {
    var reader = new FileReader();
    reader.onload = function(e) {
      _togetherModalState.song.lyrics = e.target.result;
      _setStatus('songUploadStatus', 'Lyrics loaded', false);
    };
    reader.onerror = function() { _setStatus('songUploadStatus', 'Parse failed', true); };
    reader.readAsText(file, 'utf-8');
  } else if (name.endsWith('.doc') || name.endsWith('.docx')) {
    var reader2 = new FileReader();
    reader2.onload = function() {
      _togetherModalState.song.lyrics = '[' + file.name + ']';
      _setStatus('songUploadStatus', 'Lyrics loaded', false);
    };
    reader2.readAsArrayBuffer(file);
  } else {
    _setStatus('songUploadStatus', 'Unsupported format', true);
  }
}

// ══════════════════════════════════════════════
// Audio file handler
// ══════════════════════════════════════════════
var _AUDIO_SIZE_LIMIT = 60 * 1024 * 1024; // 60 MB（存 IDB，不再受 localStorage 容量限制）

function handleAudioFile(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  if (file.size > _AUDIO_SIZE_LIMIT) {
    _setStatus('songUploadStatus', 'File too large. Please select an audio file under 60MB.', true);
    input.value = '';
    return;
  }
  var ms = _togetherModalState.song;
  ms.audioFile    = file;     // ★ 先存 File，送出時才寫進 IndexedDB
  ms.audioDataUrl = null;
  ms.audioName    = file.name;
  _setText('audioFileLabel', file.name);
  _setStatus('songUploadStatus', 'Audio ready (' + _tgFmtSize(file.size) + ')', false);
}

// ══════════════════════════════════════════════
// Submit song
// ══════════════════════════════════════════════
async function submitSong() {
  if (_tgBusy) return;
  _tgBusy = true;
  try {
    await _submitSongInner();
  } catch (e) {
    console.error('[Together] submitSong failed:', e);
    _setStatus('songUploadStatus', 'Save failed: ' + (e && e.message ? e.message : 'unknown error'), true);
  } finally {
    _tgBusy = false;
  }
}

async function _submitSongInner() {
  var title  = (document.getElementById('songTitleInput').value  || '').trim();
  var artist = (document.getElementById('artistNameInput').value || '').trim();
  var ms       = _togetherModalState.song;
  var coverTab = ms._coverTab || 'local';

  if (!title)  { _setStatus('songUploadStatus', 'Please enter a song title',   true); return; }
  if (!artist) { _setStatus('songUploadStatus', 'Please enter an artist name', true); return; }

  // 封面：本機檔案 → IndexedDB Blob（key），URL → 校驗後的 http(s)
  var cover    = '';
  var coverKey = '';
  if (coverTab === 'local') {
    if (ms.coverFile) {
      _setStatus('songUploadStatus', 'Saving cover...', false);
      var savedCover = await _tgPersistFile(ms.coverFile, 'cover');
      if (savedCover.tooBig) {
        _setStatus('songUploadStatus', 'Cover storage unavailable. Please use an image URL instead.', true);
        return;
      }
      coverKey = savedCover.key;
      cover    = savedCover.url;   // IDB 不可用才退回 data URL
    }
  } else {
    var rawCover = (document.getElementById('coverUrlInput').value || '').trim();
    if (rawCover) {
      cover = _tgSafeUrl(rawCover);
      if (!cover) {
        _setStatus('songUploadStatus', 'Invalid cover URL (only http / https is allowed)', true);
        return;
      }
    }
  }

  // 音訊：本機檔案 → IndexedDB Blob（key）
  var audioKey = '';
  var audioUrl = '';
  if (ms.audioFile) {
    _setStatus('songUploadStatus', 'Saving audio...', false);
    var savedAudio = await _tgPersistFile(ms.audioFile, 'audio');
    if (savedAudio.tooBig) {
      _setStatus('songUploadStatus', 'Storage unavailable: cannot save this audio file.', true);
      return;
    }
    audioKey = savedAudio.key;
    audioUrl = savedAudio.url;
  }

  var song = {
    id:        _nextTogetherId(),
    title:     title,
    artist:    artist,
    cover:     cover,           // 外部圖片 URL
    coverKey:  coverKey,        // IndexedDB blob key
    lyrics:    ms.lyrics    || '',
    audioUrl:  audioUrl,        // 外部 / 遠端音訊 URL
    audioKey:  audioKey,        // IndexedDB blob key
    audioName: ms.audioName || ''
  };

  _ensureTogetherState();
  state.together.songs.unshift(song);
  state.together.songIndex    = 0;
  state.together.currentIndex = 0;
  _tgCurrentIndex = 0;
  if (typeof saveState === 'function') saveState();

  _tgClearCoverPreviewUrl();
  closeTogetherModal('song');
  switchTogetherTab('listen');
  _tgLoadSong(0, false);
  console.log('[Together] Song added:', title);
}

// ══════════════════════════════════════════════
// 视频 Tab
// ══════════════════════════════════════════════
function switchVideoTab(tab) {
  document.getElementById('videoTabBili').classList.toggle('active',  tab === 'bili');
  document.getElementById('videoTabLocal').classList.toggle('active', tab === 'local');
  document.getElementById('videoBiliPane').style.display  = tab === 'bili'  ? '' : 'none';
  document.getElementById('videoLocalPane').style.display = tab === 'local' ? '' : 'none';
  _togetherModalState.video._videoTab = tab;
}

// ══════════════════════════════════════════════
// Bilibili URL parser
// ══════════════════════════════════════════════
function parseBiliUrl() {
  var raw = (document.getElementById('biliUrlInput').value || '').trim();
  if (!raw) { _setStatus('videoUploadStatus', 'Please enter a Bilibili URL', true); return; }
  if (/b23\.tv\//i.test(raw)) {
    _setStatus('videoUploadStatus', 'Short b23.tv links are not supported. Please use the full Bilibili URL.', true);
    return;
  }
  _setStatus('videoUploadStatus', 'Parsing...', false);
  var bvMatch = raw.match(/BV[0-9A-Za-z]{10}/);
  var avMatch = raw.match(/av(\d+)/i);
  var epMatch = raw.match(/ep(\d+)/i);
  var ssMatch = raw.match(/ss(\d+)/i);
  var vid = '';
  if (bvMatch)      vid = bvMatch[0];
  else if (avMatch) vid = 'av' + avMatch[1];
  else if (epMatch) vid = 'ep' + epMatch[1];
  else if (ssMatch) vid = 'ss' + ssMatch[1];
  else { _setStatus('videoUploadStatus', 'Could not identify Bilibili video ID. Please check the link.', true); return; }
  _togetherModalState.video.biliVid = vid;
  _togetherModalState.video.biliUrl = raw;
  _togetherModalState.video.title   = vid;
  _togetherModalState.video.source  = 'bili';
  var titleEl = document.getElementById('biliTitle');
  var metaEl  = document.getElementById('biliMeta');
  if (titleEl) titleEl.textContent = vid;
  if (metaEl)  metaEl.textContent  = 'bilibili.com';
  _show('biliResult');
  _setStatus('videoUploadStatus', 'Link parsed', false);
}

// ══════════════════════════════════════════════
// 本地视频文件
// ══════════════════════════════════════════════
// 本地影片改存 IndexedDB，容量只受瀏覽器配額限制（不再吃 localStorage）
var _VIDEO_SIZE_LIMIT = 300 * 1024 * 1024; // 300 MB

function handleVideoFile(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  if (file.type && !/^video\//i.test(file.type)) {
    _setStatus('videoUploadStatus', 'Please select a video file', true);
    input.value = '';
    return;
  }
  if (file.size > _VIDEO_SIZE_LIMIT) {
    _setStatus('videoUploadStatus', 'File too large. Please select a file under 300MB.', true);
    input.value = '';
    return;
  }
  var mv = _togetherModalState.video;
  mv.localFile    = file;     // ★ 先存 File，送出時才寫進 IndexedDB
  mv.localDataUrl = null;
  mv.localName    = file.name;
  mv.title        = file.name.replace(/\.[^.]+$/, '');
  mv.source       = 'local';
  _setText('videoFileLabel', file.name);
  _setStatus('videoUploadStatus', 'Video ready (' + _tgFmtSize(file.size) + ')', false);
}

// ══════════════════════════════════════════════
// Submit video
// ══════════════════════════════════════════════
async function submitVideo() {
  if (_tgBusy) return;
  _tgBusy = true;
  try {
    await _submitVideoInner();
  } catch (e) {
    console.error('[Together] submitVideo failed:', e);
    _setStatus('videoUploadStatus', 'Save failed: ' + (e && e.message ? e.message : 'unknown error'), true);
  } finally {
    _tgBusy = false;
  }
}

async function _submitVideoInner() {
  var mv  = _togetherModalState.video;
  var tab = mv._videoTab || 'bili';

  if (tab === 'bili') {
    if (!mv.biliVid) { _setStatus('videoUploadStatus', 'Please parse a Bilibili link first', true); return; }
  } else {
    if (!mv.localFile) { _setStatus('videoUploadStatus', 'Please select a video file', true); return; }
  }

  // 本地影片 → IndexedDB Blob（key）
  var localKey = '';
  var localUrl = '';
  if (tab === 'local' && mv.localFile) {
    _setStatus('videoUploadStatus', 'Saving video...', false);
    var savedVideo = await _tgPersistFile(mv.localFile, 'video');
    if (savedVideo.tooBig) {
      _setStatus('videoUploadStatus', 'Storage unavailable: cannot save this video file.', true);
      return;
    }
    localKey = savedVideo.key;
    localUrl = savedVideo.url;
  }

  // 抓一張縮圖（Canvas → 小 JPEG），讓影片列表有封面
  var thumb = '';
  if (tab === 'local' && mv.localFile) {
    _setStatus('videoUploadStatus', 'Generating thumbnail...', false);
    var tmpUrl = '';
    try { tmpUrl = URL.createObjectURL(mv.localFile); } catch (e) { tmpUrl = ''; }
    if (tmpUrl) {
      thumb = await _tgCaptureVideoFrame(tmpUrl, 0.4);
      try { URL.revokeObjectURL(tmpUrl); } catch (e) {}
    }
  }

  var video = {
    id:        _nextTogetherId(),
    title:     mv.title || mv.biliVid || mv.localName || 'Video',
    source:    mv.source || tab,
    biliUrl:   mv.biliUrl  || '',
    biliVid:   mv.biliVid  || '',
    thumb:     thumb,         // 列表縮圖（data:image/jpeg base64，約 10~30 KB）
    localUrl:  localUrl,      // IDB 不可用時的 fallback
    localKey:  localKey,      // IndexedDB blob key
    localName: mv.localName || ''
  };
  _ensureTogetherState();
  state.together.videos.unshift(video);
  state.together.videoIndex = 0;
  if (typeof saveState === 'function') saveState();
  closeTogetherModal('video');
  switchTogetherTab('watch');
  _renderWatchContent();
  console.log('[Together] Video added:', video.title);
}

// ══════════════════════════════════════════════
// Novel file handler
// ══════════════════════════════════════════════
// TXT 直接讀成文字；> _TG_NOVEL_IDB_THRESHOLD 字元時，送出後改存 IndexedDB，
// 避免幾 MB 的正文塞進 localStorage 撐爆配額。
var _TG_NOVEL_IDB_THRESHOLD = 32 * 1024;        // 32K 字元（約 64 KB UTF-16）
var _TG_NOVEL_INLINE_MAX    = 512 * 1024;       // IDB 不可用時，仍可留在 state 的上限
var _TG_NOVEL_SIZE_LIMIT    = 30 * 1024 * 1024; // 30 MB 原始檔上限

function handleNovelFile(input) {
  var file = input.files && input.files[0];
  if (!file) return;
  _setText('novelFileLabel', file.name);
  _setStatus('novelUploadStatus', 'Parsing...', false);
  var name = file.name.toLowerCase();
  _togetherModalState.novel.fileName = file.name;
  _togetherModalState.novel.title    = file.name.replace(/\.[^.]+$/, '');
  if (file.size > _TG_NOVEL_SIZE_LIMIT) {
    _togetherModalState.novel.content = '';
    _setStatus('novelUploadStatus', 'File too large. Please select a book under 30MB.', true);
    input.value = '';
    return;
  }
  if (name.endsWith('.txt')) {
    var reader = new FileReader();
    reader.onload = function(e) {
      var text = String((e.target && e.target.result) || '');
      _togetherModalState.novel.content = text;
      _setStatus('novelUploadStatus',
        'File loaded (' + text.length + ' characters)', false);
    };
    reader.onerror = function() { _setStatus('novelUploadStatus', 'Parse failed', true); };
    reader.readAsText(file, 'utf-8');
  } else if (name.endsWith('.pdf')) {
    _togetherModalState.novel.content = '[PDF: ' + file.name + ']\n\nPDF reading is not supported yet. Please add a TXT file.';
    _setStatus('novelUploadStatus', 'PDF is not supported yet', true);
  } else if (name.endsWith('.doc') || name.endsWith('.docx')) {
    _togetherModalState.novel.content = '[' + file.name + ']\n\nDOC reading is not supported yet. Please add a TXT file.';
    _setStatus('novelUploadStatus', 'DOC is not supported yet', true);
  } else {
    _setStatus('novelUploadStatus', 'Unsupported format', true);
  }
}

// ══════════════════════════════════════════════
// Submit novel
// ══════════════════════════════════════════════
async function submitNovel() {
  if (_tgBusy) return;
  _tgBusy = true;
  try {
    await _submitNovelInner();
  } catch (e) {
    console.error('[Together] submitNovel failed:', e);
    _setStatus('novelUploadStatus', 'Save failed: ' + (e && e.message ? e.message : 'unknown error'), true);
  } finally {
    _tgBusy = false;
  }
}

async function _submitNovelInner() {
  var mn = _togetherModalState.novel;
  if (!mn.fileName) { _setStatus('novelUploadStatus', 'Please select a novel file', true); return; }

  var text = String(mn.content || '');

  var novel = {
    id:        _nextTogetherId(),
    title:     mn.title    || mn.fileName,
    content:   text,                                   // 小檔直接存 state
    contentKey: '',                                    // 大檔存 IndexedDB
    charCount: text.length,
    fileName:  mn.fileName || ''
  };

  // 大檔：正文改存 IndexedDB（state 只留 key）
  if (text.length > _TG_NOVEL_IDB_THRESHOLD) {
    _setStatus('novelUploadStatus', 'Saving book...', false);
    var blob = null;
    try { blob = new Blob([text], { type: 'text/plain;charset=utf-8' }); } catch (e) { blob = null; }
    var key = blob ? await _tgSaveFileToIdb(blob, 'novel') : '';
    if (key) {
      novel.contentKey = key;
      novel.content    = '';
    } else if (text.length <= _TG_NOVEL_INLINE_MAX) {
      // IDB 不可用（例如隱私模式）→ 這本還塞得進 state，先讓它能讀
      novel.contentKey = '';
      _setStatus('novelUploadStatus', 'Stored in app data (storage fallback)', false);
    } else {
      _setStatus('novelUploadStatus',
        'Storage unavailable: this book is too large to keep. Please try a smaller TXT.', true);
      return;
    }
  }

  _ensureTogetherState();
  state.together.novels.unshift(novel);
  state.together.novelIndex = 0;
  if (!state.together.readPos || typeof state.together.readPos !== 'object') state.together.readPos = {};
  state.together.readPos[novel.id] = { chapter: 0, page: 0 };

  // 新書 → 丟掉舊快取
  delete _tgNovelCache[novel.id];
  delete _tgNovelTextCache[novel.id];
  delete _tgNovelMiss[novel.id];
  if (novel.content) _tgNovelTextCache[novel.id] = novel.content;

  if (typeof saveState === 'function') saveState();
  closeTogetherModal('novel');
  switchTogetherTab('read');
  _renderReadContent();
  console.log('[Together] Novel added:', novel.title, '(' + novel.charCount + ' chars)');
}

// ══════════════════════════════════════════════
// Content renderers
// ══════════════════════════════════════════════
function _renderAllTogetherContent() {
  _ensureTogetherState();
  _renderListenContent();
  _renderWatchContent();
  _renderReadContent();
}

function _renderListenContent() {
  _ensureTogetherState();
  var songs = (state.together && state.together.songs) || [];
  var idx   = (state.together.songIndex | 0) || 0;

  if (!songs.length) {
    // 空狀態：不要留下 HTML 裡的假 skeleton
    var tEl = document.querySelector('#togetherListen .tg-song-title');
    var aEl = document.querySelector('#togetherListen .tg-song-artist');
    if (tEl) tEl.textContent = 'No track yet';
    if (aEl) aEl.textContent = 'Tap + to add a song';
    var emptyCover = document.querySelector('#togetherListen .tg-album-cover');
    if (emptyCover) emptyCover.innerHTML = _TG_ALBUM_SVG;
    var emptyCard = document.querySelector('#togetherListen .tg-lyrics-card');
    if (emptyCard) {
      emptyCard.innerHTML = '<div class="tg-lyric-line"><span class="tg-lyric-text tg-lyric-empty">No lyrics available</span></div>';
    }
    _tgLrcLines = [];
    _tgLastLrcIdx = -1;
    _updateProgressUI(0, 0, 0);
    _renderUpNext(0);
    return;
  }

  if (idx < 0 || idx >= songs.length) idx = 0;
  var song = songs[idx];

  var titleEl  = document.querySelector('#togetherListen .tg-song-title');
  var artistEl = document.querySelector('#togetherListen .tg-song-artist');
  if (titleEl)  titleEl.textContent  = song.title  || 'Unknown';
  if (artistEl) artistEl.textContent = song.artist || 'Unknown';

  // 封面：本地封面在 IDB，非同步取 object URL 後再塞（避免 XSS 字串拼接）
  _tgApplyCover(song);

  var lyricsCard = document.querySelector('#togetherListen .tg-lyrics-card');
  if (lyricsCard) {
    var lrcLines = _parseLrcToLines(song.lyrics || '');
    _tgLrcLines   = lrcLines;
    _tgLastLrcIdx = -1;
    _renderLyricsStatic(lrcLines, song.lyrics);
  }

  _renderUpNext(idx);
}

// 依 B 站 ID 類型組出正確的播放器 embed URL
// bvid → bvid=、av123 → aid=123、ep/ss → 無法用 player.html 播放（需 bvid），回傳 ''
function _tgBiliEmbedUrl(vid) {
  if (!vid) return '';
  var v = String(vid).trim();

  var bv = /^BV[0-9A-Za-z]{10}$/.exec(v);
  if (bv) {
    return 'https://player.bilibili.com/player.html?bvid=' + encodeURIComponent(bv[0]) +
           '&page=1&high_quality=1&autoplay=0';
  }
  var av = /^av(\d+)$/i.exec(v);
  if (av) {
    return 'https://player.bilibili.com/player.html?aid=' + encodeURIComponent(av[1]) +
           '&page=1&high_quality=1&autoplay=0';
  }
  return '';
}

function _tgBiliHintHtml(video) {
  var vid = (video && video.biliVid) || '';
  var isEp = /^ep\d+$/i.test(vid);
  var isSs = /^ss\d+$/i.test(vid);
  var msg  = (isEp || isSs)
    ? (vid.toUpperCase() + ' is a season / episode ID and cannot be embedded directly. Open it on Bilibili, copy the BV id from the address bar, and add it again.')
    : 'This Bilibili video cannot be embedded. Please check the link.';
  return '<div class="tg-video-bili-label" style="padding:16px;text-align:center;font-size:12px;line-height:1.6;">' +
         _escHtml(msg) + '</div>';
}

// ══════════════════════════════════════════════
// Watch — 影片控制條（接真實 <video> 事件）
// ══════════════════════════════════════════════

function _bindVideoControls() {
  var bar = document.getElementById('tgVideoProgress');
  if (bar && !bar._tgSeekBound) {
    bar._tgSeekBound = true;
    bar.addEventListener('pointerdown', function(e) {
      _tgVideoSeeking = true;
      try { bar.setPointerCapture(e.pointerId); } catch (err) {}
      tgVideoSeek(e);
      e.preventDefault();
    });
    bar.addEventListener('pointermove', function(e) {
      if (_tgVideoSeeking) tgVideoSeek(e);
    });
    var endSeek = function() { _tgVideoSeeking = false; };
    bar.addEventListener('pointerup', endSeek);
    bar.addEventListener('pointercancel', endSeek);
    // 舊瀏覽器（無 pointer events）退回 click
    bar.addEventListener('click', tgVideoSeek);
  }
  _tgSyncVideoControls();
}

// 把畫面裡的 <video> 掛上事件；傳 null 代表目前是 B 站 iframe / 沒有影片
function _tgSetVideoEl(el) {
  if (_tgVideoEl === el) { _tgSyncVideoControls(); return; }
  _tgVideoEl = el || null;
  if (el) {
    try { el.volume = _tgVolume; } catch (e) {}
    el.addEventListener('timeupdate',       _tgOnVideoTime);
    el.addEventListener('loadedmetadata',   _tgOnVideoTime);
    el.addEventListener('durationchange',   _tgOnVideoTime);
    el.addEventListener('play',             _tgUpdateVideoPlayBtn);
    el.addEventListener('pause',            _tgUpdateVideoPlayBtn);
    el.addEventListener('ended',            _tgUpdateVideoPlayBtn);
    // 點畫面本身也能播放 / 暫停（自訂控制條之外的第二條路）
    el.addEventListener('click', tgVideoTogglePlay);
  }
  _tgSyncVideoControls();
}

function _tgOnVideoTime() {
  var v = _tgVideoEl;
  if (!v) return;
  var dur = isFinite(v.duration)    ? v.duration    : 0;
  var cur = isFinite(v.currentTime) ? v.currentTime : 0;
  var fill = document.getElementById('tgVideoFill');
  var time = document.getElementById('tgVideoTime');
  if (fill) fill.style.width = (dur > 0 ? (cur / dur * 100) : 0).toFixed(2) + '%';
  if (time) {
    time.textContent = (dur > 0)
      ? (_fmtTime(cur) + ' / ' + _fmtTime(dur))
      : (_fmtTime(cur) + ' / --:--');
  }
}

function _tgUpdateVideoPlayBtn() {
  var btn = document.getElementById('tgVideoPlayBtn');
  if (!btn) return;
  var playing = !!(_tgVideoEl && !_tgVideoEl.paused);
  btn.innerHTML = playing
    ? '<svg viewBox="0 0 20 20"><path d="M6 4h3v12H6zM11 4h3v12h-3z"/></svg>'
    : '<svg viewBox="0 0 20 20"><path d="M4 4l12 7-12 7z"/></svg>';
}

// 依目前有沒有可控制的 <video> 更新按鈕 / 時間顯示
function _tgSyncVideoControls() {
  var hasVideo = !!_tgVideoEl;
  var playBtn  = document.getElementById('tgVideoPlayBtn');
  var fsBtn    = document.getElementById('tgVideoFsBtn');
  if (playBtn) playBtn.disabled = !hasVideo;
  if (fsBtn)   fsBtn.disabled   = !hasVideo;
  if (!hasVideo) {
    var fill = document.getElementById('tgVideoFill');
    var time = document.getElementById('tgVideoTime');
    if (fill) fill.style.width = '0%';
    if (time) time.textContent = '--:-- / --:--';
  } else {
    _tgOnVideoTime();
  }
  _tgUpdateVideoPlayBtn();
}

function tgVideoTogglePlay() {
  var v = _tgVideoEl;
  if (!v) return;
  if (v.paused) {
    var p = v.play();
    if (p && typeof p.catch === 'function') p.catch(function() {});
  } else {
    v.pause();
  }
}

function tgVideoSeek(event) {
  var v = _tgVideoEl;
  var bar = document.getElementById('tgVideoProgress');
  if (!v || !bar || !isFinite(v.duration) || v.duration <= 0) return;
  var rect = bar.getBoundingClientRect();
  if (!rect.width) return;
  var x = (event.touches && event.touches[0]) ? event.touches[0].clientX : event.clientX;
  if (x == null) return;
  var pct = Math.max(0, Math.min(1, (x - rect.left) / rect.width));
  v.currentTime = pct * v.duration;
  _tgOnVideoTime();
}

function tgVideoFullscreen() {
  var v = _tgVideoEl;
  if (!v) return;
  var target = v;
  try {
    if (typeof target.requestFullscreen === 'function') { target.requestFullscreen(); return; }
    if (typeof target.webkitEnterFullscreen === 'function') { target.webkitEnterFullscreen(); return; }
    var wrap = document.querySelector('#togetherWatch .tg-video-player');
    if (wrap && typeof wrap.requestFullscreen === 'function') wrap.requestFullscreen();
  } catch (e) {}
}

// ══════════════════════════════════════════════
// Watch — 影片縮圖（抓第一幀存成小 JPEG data URL）
// ══════════════════════════════════════════════

var _tgThumbInFlight = {};

function _tgCaptureVideoFrame(srcUrl, atSec) {
  return new Promise(function(resolve) {
    var done = false;
    var captured = false;
    var v = document.createElement('video');
    var finish = function(res) {
      if (done) return;
      done = true;
      try { v.removeAttribute('src'); v.load(); } catch (e) {}
      resolve(res || '');
    };
    // 拿到畫面就存成小 JPEG（只做一次）
    var grab = function() {
      if (captured) return;
      captured = true;
      try {
        if (!v.videoWidth || !v.videoHeight) { finish(''); return; }
        var w = 320;
        var h = Math.max(1, Math.round(w * (v.videoHeight / v.videoWidth)));
        var c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        var ctx = c.getContext('2d');
        if (!ctx) { finish(''); return; }
        ctx.drawImage(v, 0, 0, w, h);
        finish(c.toDataURL('image/jpeg', 0.7));
      } catch (e) { finish(''); }
    };

    try {
      v.preload     = 'auto';
      v.muted       = true;
      v.playsInline = true;
      // 先跳到指定秒數（多數瀏覽器要等 metadata 才能 seek）
      v.addEventListener('loadedmetadata', function() {
        try {
          var dur = isFinite(v.duration) ? v.duration : 0;
          var t   = Math.max(0, Number(atSec) || 0);
          if (dur > 0.2) t = Math.min(t, dur - 0.1);
          v.currentTime = t;
        } catch (e) {}
      });
      v.addEventListener('seeked',     grab);
      v.addEventListener('loadeddata', function() { setTimeout(grab, 120); });
      v.addEventListener('error', function() { finish(''); }, { once: true });
      setTimeout(function() { finish(''); }, 8000);
      v.src = srcUrl;
      v.load();
    } catch (e) { resolve(''); }
  });
}

// 舊資料（沒有 thumb）第一次顯示時補抓一次，並寫回 state
function _tgEnsureVideoThumb(video) {
  if (!video || video.source !== 'local') return Promise.resolve('');
  if (_tgSafeUrl(video.thumb) && /^data:image\//i.test(video.thumb)) return Promise.resolve(video.thumb);
  var key = video.id || video.localKey || video.localName;
  if (!key) return Promise.resolve('');
  if (_tgThumbInFlight[key]) return _tgThumbInFlight[key];

  var p = (async function() {
    var url = '';
    if (video.localKey) {
      url = await _tgMediaUrl(video.localKey);
    } else {
      url = _tgSafeUrl(video.localUrl, true);
    }
    if (!url) return '';
    var thumb = await _tgCaptureVideoFrame(url, 0.4);
    if (thumb) {
      video.thumb = thumb;
      if (typeof saveState === 'function') saveState();
    }
    delete _tgThumbInFlight[key];
    return thumb;
  })();

  _tgThumbInFlight[key] = p;
  return p;
}

function _renderWatchContent() {
  _ensureTogetherState();
  var videos = (state.together && state.together.videos) || [];
  var idx    = (state.together.videoIndex | 0) || 0;
  if (videos.length && (idx < 0 || idx >= videos.length)) idx = 0;

  var titleEl = document.querySelector('#togetherWatch .tg-vi-title');
  var metaEl  = document.getElementById('tgVideoMeta');
  if (titleEl) titleEl.textContent = videos.length ? videos[idx].title : 'No video yet';
  if (metaEl) {
    if (!videos.length) {
      metaEl.textContent = 'Tap + to add a video';
    } else {
      var cur = videos[idx];
      metaEl.textContent = (cur.source === 'bili' ? 'Bilibili · ' : 'Local · ') +
        (cur.source === 'bili' ? (cur.biliVid || '') : (cur.localName || 'video'));
    }
  }

  // 切影片 / 重繪前先放掉舊的 <video> 控制（避免持有已移除的元素）
  _tgSetVideoEl(null);

  var screen = document.querySelector('#togetherWatch .tg-video-screen');
  if (screen) {
    if (!videos.length) {
      screen.innerHTML = '<div class="tg-video-bili-label">No video yet</div>';
    } else {
      var v = videos[idx];
      var token = ++_tgVideoScreenToken;

      if (v.source === 'local') {
        // 本地影片存在 IDB → 需要非同步拿 object URL
        if (v.localKey) {
          screen.innerHTML = '<div class="tg-video-bili-label">Loading video...</div>';
          _tgMediaUrl(v.localKey).then(function(url) {
            if (token !== _tgVideoScreenToken) return;
            if (!url) {
              screen.innerHTML = '<div class="tg-video-bili-label">' + _escHtml(v.title) + '</div>';
              _tgSetVideoEl(null);
              return;
            }
            screen.innerHTML = '';
            var el = document.createElement('video');
            el.controls = false;   // 用畫面下方自訂控制條（play / seek / 全螢幕）
            el.playsInline = true;
            el.preload = 'metadata';
            el.style.cssText = 'width:100%;height:100%;object-fit:cover;background:#000;';
            el.src = url;
            screen.appendChild(el);
            _tgSetVideoEl(el);
          });
        } else {
          // 舊資料 / IDB 不可用時的 data: URL 也要能播
          var localUrl = _tgSafeUrl(v.localUrl, true);
          if (localUrl) {
            screen.innerHTML = '';
            var el2 = document.createElement('video');
            el2.controls = false;
            el2.playsInline = true;
            el2.preload = 'metadata';
            el2.style.cssText = 'width:100%;height:100%;object-fit:cover;background:#000;';
            el2.src = localUrl;
            screen.appendChild(el2);
            _tgSetVideoEl(el2);
          } else {
            screen.innerHTML = '<div class="tg-video-bili-label">' + _escHtml(v.title) + '</div>';
          }
        }
      } else if (v.source === 'bili') {
        var embedSrc = _tgBiliEmbedUrl(v.biliVid);
        if (embedSrc) {
          screen.innerHTML = '';
          var iframe = document.createElement('iframe');
          iframe.src = embedSrc;
          iframe.width = '100%';
          iframe.height = '100%';
          iframe.frameBorder = '0';
          iframe.allowFullscreen = true;
          iframe.scrolling = 'no';
          iframe.setAttribute('allow', 'autoplay; fullscreen; picture-in-picture');
          iframe.style.cssText = 'width:100%;height:100%;border:0;';
          screen.appendChild(iframe);
        } else {
          screen.innerHTML = _tgBiliHintHtml(v);
        }
      } else {
        screen.innerHTML = '<div class="tg-video-bili-label">' + _escHtml(v.title) + '</div>';
      }
    }
  }
  _tgSyncVideoControls();

  // 影片列表：全部列出（含縮圖），點擊切換
  var list = document.querySelector('#togetherWatch .tg-video-list');
  if (list) {
    if (!videos.length) {
      list.innerHTML = '<div style="padding:12px 0;font-size:12px;color:#a0a0a5;text-align:center;">No videos yet</div>';
      return;
    }
    list.innerHTML = videos.map(function(v, i) {
      var active = (i === idx);
      var thumb  = (/^data:image\//i.test(v.thumb || '')) ? v.thumb : '';
      return '<div class="tg-vl-item' + (active ? ' active' : '') + '" data-idx="' + i + '"' +
        ' onclick="tgSelectVideo(' + i + ')">' +
        '<div class="tg-vl-thumb">' +
          (thumb ? '<img src="' + _escHtml(thumb) + '" alt="">' : '') +
          '<svg viewBox="0 0 32 32" class="tg-vl-play"' + (thumb ? ' style="display:none"' : '') + '><path d="M12 8l12 8-12 8z"/></svg>' +
          '<span class="tg-vl-badge">' + _escHtml(v.source === 'bili' ? 'Bili' : 'Local') + '</span>' +
        '</div>' +
        '<div class="tg-vl-info">' +
          '<div class="tg-vl-title">' + _escHtml(v.title) + '</div>' +
          '<div class="tg-vl-meta">' + (active ? 'Now Playing' : '') + '</div>' +
        '</div>' +
        '</div>';
    }).join('');

    // 沒有縮圖的舊資料：背景補抓一次
    videos.forEach(function(v, i) {
      if (v.source !== 'local' || /^data:image\//i.test(v.thumb || '')) return;
      _tgEnsureVideoThumb(v).then(function(url) {
        if (!url) return;
        var cell = list.querySelector('.tg-vl-item[data-idx="' + i + '"] .tg-vl-thumb');
        if (!cell || cell.querySelector('img')) return;
        var img = document.createElement('img');
        img.src = url;
        img.alt = '';
        cell.insertBefore(img, cell.firstChild);
        var icon = cell.querySelector('.tg-vl-play');
        if (icon) icon.style.display = 'none';
      });
    });
  }
}

function tgSelectVideo(i) {
  _ensureTogetherState();
  var videos = state.together.videos || [];
  if (!videos.length) return;
  i = Math.min(Math.max(0, i | 0), videos.length - 1);
  state.together.videoIndex = i;
  if (typeof saveState === 'function') saveState();
  _renderWatchContent();
}

function _renderReadContent() {
  _ensureTogetherState();
  var t = state.together;
  var novels = t.novels || [];
  var idx    = (t.novelIndex | 0) || 0;
  if (novels.length && (idx < 0 || idx >= novels.length)) idx = 0;

  if (!t.readPos || typeof t.readPos !== 'object') t.readPos = {};
  _tgReadFontSize = (typeof t.novelFontSize === 'number' && t.novelFontSize >= 12 && t.novelFontSize <= 26)
    ? t.novelFontSize : (_tgReadFontSize || 16);
  _applyReadFontSize();

  var titleEl = document.getElementById('readBookTitle');
  var metaEl  = document.getElementById('readBookMeta');
  var prLabel = document.getElementById('readProgressLabel');
  var prFill  = document.getElementById('readProgressFill');
  var indEl   = document.getElementById('readPageIndicator');
  var pageNum = document.getElementById('readPageNum');
  var chTitle = document.getElementById('readChapterTitle');
  var bodyEl  = document.getElementById('readNovelBody');
  var tocEl   = document.getElementById('readToc');

  if (!novels.length) {
    if (titleEl) titleEl.textContent = 'No book added yet';
    if (metaEl)  metaEl.textContent  = 'Tap + to add a novel';
    if (prLabel) prLabel.textContent = 'Chapter 0 / 0';
    if (prFill)  prFill.style.width  = '0%';
    if (indEl)   indEl.textContent   = 'Page 0 of 0';
    if (pageNum) pageNum.textContent = '';
    if (chTitle) chTitle.textContent = 'No chapter';
    if (bodyEl)  bodyEl.textContent  = '';
    if (tocEl)   tocEl.innerHTML = '<div class="tg-toc-empty">No chapters yet</div>';
    _renderReadBookList([], 0);
    _tgSetReadNavDisabled(true, true);
    _tgReadInfo = null;
    return;
  }

  var novel = novels[idx];
  if (titleEl) titleEl.textContent = novel.title || 'Untitled';
  if (metaEl) {
    metaEl.textContent = novel.charCount
      ? (novel.charCount + ' characters')
      : (novel.fileName || 'txt');
  }

  _renderReadBookList(novels, idx);
  _tgRenderNovelPage();
}

// 多本書時的切換 chips（只有一本時不顯示）
function _renderReadBookList(novels, idx) {
  var list = document.getElementById('readBookList');
  if (!list) return;
  if (!novels || novels.length <= 1) { list.innerHTML = ''; return; }
  list.innerHTML = novels.map(function(n, i) {
    return '<div class="tg-book-chip' + (i === idx ? ' active' : '') + '" data-idx="' + i + '"' +
      ' onclick="tgSelectNovel(' + i + ')" title="' + _escHtml(n.title || 'Untitled') + '">' +
      _escHtml(_truncate(n.title || 'Untitled', 18)) +
      '</div>';
  }).join('');
}

function _tgSetReadNavDisabled(prevDisabled, nextDisabled) {
  var prevBtn = document.getElementById('readPrevBtn');
  var nextBtn = document.getElementById('readNextBtn');
  if (prevBtn) prevBtn.disabled = !!prevDisabled;
  if (nextBtn) nextBtn.disabled = !!nextDisabled;
}

function tgSelectNovel(i) {
  _ensureTogetherState();
  var novels = state.together.novels || [];
  if (!novels.length) return;
  i = Math.min(Math.max(0, i | 0), novels.length - 1);
  state.together.novelIndex = i;
  if (typeof saveState === 'function') saveState();
  _renderReadContent();
}

// ══════════════════════════════════════════════
// Read — TXT 小說：章節切分 + 依容器高度分頁
// ══════════════════════════════════════════════

// 章節標題樣式：第X章 / 第X回 / 第X節 / 第X卷 / Chapter N / 序章 / 番外…
var _TG_CHAPTER_RE = /^(?:(?:第\s*[0-9０-９一二三四五六七八九十百千萬万零〇两兩]{1,12}\s*[章節节回卷部篇集幕話话])|(?:序章|楔子|前言|引子|序言)|(?:終章|终章|尾聲|尾声|後記|后记|番外)|(?:Chapter\s+[0-9IVXLCivxlc]+)|(?:CHAPTER\s+[0-9]+))[^\n]{0,48}$/;

function _tgIsChapterLine(line) {
  var s = String(line || '').trim();
  if (!s || s.length > 50) return false;
  return _TG_CHAPTER_RE.test(s);
}

// 把整本書切成 [{ title, text }]
function _tgSplitChapters(text) {
  var clean = String(text || '').replace(/\r\n?/g, '\n');
  if (!clean.trim()) return [];

  var lines = clean.split('\n');
  var chapters = [];
  var title = '';
  var buf = [];

  var flush = function() {
    var body = buf.join('\n').trim();
    if (!title && !body) return;
    chapters.push({ title: title || 'Start', text: body });
    buf = [];
  };

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i];
    if (_tgIsChapterLine(line)) {
      flush();
      title = line.trim();
      continue;
    }
    buf.push(line);
  }
  flush();

  if (!chapters.length) return [{ title: 'Full text', text: clean.trim() }];

  // 標題前若只有空白，就併到第一章，不要留一個空章
  if (chapters.length > 1 && !chapters[0].text && chapters[0].title === 'Start') {
    chapters.shift();
  }
  // 整本都沒有章節標記 → 用「Full text」當唯一一章的標題
  if (chapters.length === 1 && chapters[0].title === 'Start') {
    chapters[0].title = 'Full text';
  }
  return chapters;
}

/**
 * 依「可用高度」把一章切成多頁。
 * 做法：用一個隱藏的等寬等字級量測節點，先估每頁字數，再二分搜尋剛好塞得下的長度。
 * @returns {{ pages: string[], offsets: number[] }}
 */
function _tgPaginateText(text, heightPx, widthPx, fontSize) {
  var src = String(text || '');
  var pages = [];
  var offsets = [];
  if (!src) return { pages: [''], offsets: [0] };

  var fs = Number(fontSize) || 16;
  var h  = Math.max(60, Number(heightPx) || 300);
  var w  = Math.max(120, Number(widthPx) || 280);
  var lineH = fs * 1.9;

  var meas = document.createElement('div');
  meas.className = 'tg-novel-measure';
  meas.style.fontSize = fs + 'px';
  meas.style.lineHeight = lineH + 'px';
  meas.style.width = w + 'px';
  document.body.appendChild(meas);

  var fits = function(str) {
    meas.textContent = str;
    return meas.scrollHeight <= h;
  };

  // 粗估每頁字數（CJK 約 1 字 ≒ 1 字寬），後續用二分逼近真實可塞字數
  var perLine = Math.max(1, Math.floor(w / (fs * 1.02)));
  var lines   = Math.max(1, Math.floor(h / lineH));
  var est     = Math.max(20, Math.floor(perLine * lines));
  var ceiling = Math.floor(est * 1.6) + 30;

  try {
    var off = 0;
    var len = src.length;
    var guard = 0;

    while (off < len && guard++ < 5000) {
      var rest = src.slice(off);
      var take;

      // ① 剩下不到一頁的量 → 直接量；② 明顯超過一頁 → 先粗估再二分。
      //    （不先量整段，避免幾 MB 的字串反覆排版導致卡頓）
      if (rest.length <= ceiling && fits(rest)) {
        take = rest.length;
      } else {
        var lo = Math.max(1, Math.floor(est * 0.5));
        var hi = Math.min(rest.length, ceiling);
        var best = lo;

        if (fits(rest.slice(0, hi))) {
          best = hi;
        } else {
          while (lo <= hi) {
            var mid = (lo + hi) >> 1;
            if (fits(rest.slice(0, mid))) { best = mid; lo = mid + 1; }
            else { hi = mid - 1; }
          }
        }
        take = Math.max(1, best);
      }

      var chunk = rest.slice(0, take);
      var nextOff = off + take;

      // 盡量斷在段落或句尾，避免一句話被切成兩半
      if (nextOff < len) {
        var cut = Math.max(
          chunk.lastIndexOf('\n'),
          chunk.lastIndexOf('。'),
          chunk.lastIndexOf('！'),
          chunk.lastIndexOf('？'),
          chunk.lastIndexOf('. ')
        );
        if (cut > take * 0.55) {
          chunk   = chunk.slice(0, cut + 1);
          nextOff = off + cut + 1;
        }
      }

      offsets.push(off);
      pages.push(chunk.replace(/^\n+/, ''));
      off = nextOff;
      while (off < len && src.charAt(off) === '\n' && src.charAt(off + 1) === '\n') off++;
    }
  } finally {
    if (meas.parentNode) meas.parentNode.removeChild(meas);
  }

  if (!pages.length) return { pages: [''], offsets: [0] };
  return { pages: pages, offsets: offsets };
}

// 讀取書本全文（大檔存在 IndexedDB，第一次讀取後快取在記憶體）
var _tgNovelTextCache = {};

function _tgNovelTextSync(novel) {
  if (!novel) return '';
  if (novel.id && _tgNovelTextCache[novel.id] != null) return _tgNovelTextCache[novel.id];
  return String(novel.content || '');
}

function _tgLoadNovelText(novel) {
  if (!novel) return Promise.resolve('');
  if (novel.id && _tgNovelTextCache[novel.id] != null) return Promise.resolve(_tgNovelTextCache[novel.id]);
  if (novel.content) {
    if (novel.id) _tgNovelTextCache[novel.id] = novel.content;
    return Promise.resolve(novel.content);
  }
  if (!novel.contentKey) return Promise.resolve('');

  return (async function() {
    var text = '';
    try {
      var db = _tgMediaDB();
      if (db && typeof db.loadMedia === 'function') {
        var blob = await db.loadMedia(novel.contentKey);
        if (blob) {
          text = (typeof blob.text === 'function') ? await blob.text() : await new Response(blob).text();
        }
      }
    } catch (e) {
      console.warn('[Together] load novel text failed:', e && e.message);
      text = '';
    }
    if (!text) console.warn('[Together] novel blob missing for key:', novel.contentKey);
    if (novel.id && text) _tgNovelTextCache[novel.id] = text;
    return text;
  })();
}

// 章節快取（依內文長度判斷是否失效）
function _tgGetChapters(novel, text) {
  if (!novel) return [];
  var key = novel.id || 'anon';
  var cache = _tgNovelCache[key];
  var src = String(text || '');
  if (cache && cache.textLen === src.length && cache.chapters) return cache.chapters;

  var chapters = _tgSplitChapters(src);
  _tgNovelCache[key] = { textLen: src.length, chapters: chapters, sig: '', pages: {} };
  return chapters;
}

// ── 閱讀：字級 / 頁面渲染 / 翻頁 ─────────────

function _applyReadFontSize() {
  var pane = document.getElementById('togetherRead');
  if (pane && pane.style && pane.style.setProperty) {
    pane.style.setProperty('--tg-read-fs', (_tgReadFontSize || 16) + 'px');
  }
  var val = document.getElementById('readFontVal');
  if (val) val.textContent = String(_tgReadFontSize || 16);
}

function _renderReadToc(chapters, activeIdx) {
  var toc = document.getElementById('readToc');
  if (!toc) return;
  if (!chapters || !chapters.length) {
    toc.innerHTML = '<div class="tg-toc-empty">No chapters yet</div>';
    return;
  }
  toc.innerHTML = chapters.map(function(c, i) {
    return '<div class="tg-toc-item' + (i === activeIdx ? ' active' : '') + '" data-ch="' + i + '"' +
      ' onclick="tgReadGoChapter(' + i + ')">' +
      '<span class="tg-toc-num">' + (i + 1) + '</span>' +
      '<span class="tg-toc-name">' + _escHtml(c.title || ('Chapter ' + (i + 1))) + '</span>' +
      (i === activeIdx ? '<span class="tg-toc-current">Reading</span>' : '') +
      '</div>';
  }).join('');

  // 章節很多時，把「正在讀」那項捲進目錄可視範圍
  if (activeIdx > 0) {
    try {
      var cur = toc.querySelector('.tg-toc-item.active');
      if (cur && toc.clientHeight > 0) {
        var tocRect = toc.getBoundingClientRect();
        var curRect = cur.getBoundingClientRect();
        var delta = (curRect.top - tocRect.top) - (toc.clientHeight - curRect.height) / 2;
        toc.scrollTop = Math.max(0, toc.scrollTop + delta);
      }
    } catch (e) {}
  }
}

// 依目前容器寬高把「當前章」分頁，並把當前頁畫到卡片上
function _tgRenderNovelPage() {
  _ensureTogetherState();
  var t = state.together;
  var novels = t.novels || [];
  var bodyEl = document.getElementById('readNovelBody');
  if (!bodyEl || !novels.length) return;

  var idx   = Math.min(Math.max(0, t.novelIndex | 0), novels.length - 1);
  var novel = novels[idx];
  var nid   = novel.id || ('idx_' + idx);
  var text  = _tgNovelTextSync(novel);

  // 大檔存在 IDB：第一次進來是非同步載入
  if (!text && novel.contentKey) {
    // 已嘗試載入但拿不到（IDB 被清、Blob 遺失）→ 直接顯示錯誤，避免無限重試
    if (_tgNovelMiss[nid]) {
      bodyEl.textContent = 'This book could not be loaded from storage.';
      _renderReadToc([], 0);
      _tgSetReadNavDisabled(true, true);
      return;
    }
    bodyEl.textContent = 'Loading book...';
    _tgLoadNovelText(novel).then(function(loaded) {
      if (!loaded) _tgNovelMiss[nid] = true;
      if ((state.together.novelIndex | 0) !== idx && novels.length > 1) return;
      _tgRenderNovelPage();
    });
    return;
  }
  if (!text) {
    bodyEl.textContent = 'This book has no readable text.';
    _renderReadToc([], 0);
    _tgSetReadNavDisabled(true, true);
    return;
  }

  var chapters = _tgGetChapters(novel, text);
  if (!chapters.length) {
    bodyEl.textContent = 'This book has no readable text.';
    _renderReadToc([], 0);
    _tgSetReadNavDisabled(true, true);
    return;
  }

  if (!t.readPos || typeof t.readPos !== 'object') t.readPos = {};
  var pos = t.readPos[nid];
  if (!pos || typeof pos !== 'object') pos = { chapter: 0, page: 0 };
  var ch = Math.min(Math.max(0, pos.chapter | 0), chapters.length - 1);
  var pg = Math.max(0, pos.page | 0);

  // 面板還隱藏時量不到可用空間 → 先記住狀態，切到 Read 再排版
  var width  = bodyEl.clientWidth;
  var height = bodyEl.clientHeight;
  if (!width || !height) {
    _tgReadInfo = {
      novelId: nid, chapters: chapters, chapter: ch, page: pg, pageCount: 1, pending: true
    };
    return;
  }

  var cache = _tgNovelCache[nid] || (_tgNovelCache[nid] = { chapters: chapters, pages: {} });
  cache.chapters = chapters;
  cache.pages = cache.pages || {};
  var sig = _tgReadFontSize + 'x' + Math.round(width) + 'x' + Math.round(height);
  if (cache.sig !== sig) { cache.sig = sig; cache.pages = {}; }

  var pageData = cache.pages[ch];
  if (!pageData) {
    pageData = _tgPaginateText(chapters[ch].text || chapters[ch].title || '',
                               height, width, _tgReadFontSize);
    cache.pages[ch] = pageData;
  }

  var pageCount = Math.max(1, pageData.pages.length);
  if (pg >= pageCount) pg = pageCount - 1;
  bodyEl.textContent = pageData.pages[pg] || '';

  var chTitle = document.getElementById('readChapterTitle');
  if (chTitle) chTitle.textContent = chapters[ch].title || ('Chapter ' + (ch + 1));

  var pageNum = document.getElementById('readPageNum');
  if (pageNum) pageNum.textContent = (pg + 1) + ' / ' + pageCount;

  var indEl = document.getElementById('readPageIndicator');
  if (indEl) indEl.textContent = 'Page ' + (pg + 1) + ' of ' + pageCount;

  var prLabel = document.getElementById('readProgressLabel');
  if (prLabel) prLabel.textContent = 'Chapter ' + (ch + 1) + ' / ' + chapters.length;

  var pct = ((ch + (pg + 1) / pageCount) / chapters.length) * 100;
  var prFill = document.getElementById('readProgressFill');
  if (prFill) prFill.style.width = Math.max(0, Math.min(100, pct)).toFixed(1) + '%';

  _tgSetReadNavDisabled(ch === 0 && pg === 0,
                        ch === chapters.length - 1 && pg === pageCount - 1);
  _renderReadToc(chapters, ch);

  // 記住看到哪一章哪一頁
  pos.chapter = ch;
  pos.page    = pg;
  t.readPos[nid] = pos;

  _tgReadInfo = {
    novelId:   nid,
    chapters:  chapters,
    chapter:   ch,
    page:      pg,
    pageCount: pageCount,
    offsets:   pageData.offsets
  };
}

// page < 0 代表「上一章的最後一頁」（渲染時會夾到該章最後一頁）
function _tgSetReadPos(chapter, page) {
  _ensureTogetherState();
  var t = state.together;
  var novels = t.novels || [];
  if (!novels.length) return;
  var idx = Math.min(Math.max(0, t.novelIndex | 0), novels.length - 1);
  var nid = novels[idx].id || ('idx_' + idx);
  if (!t.readPos || typeof t.readPos !== 'object') t.readPos = {};

  var pos = t.readPos[nid] || { chapter: 0, page: 0 };
  pos.chapter = Math.max(0, chapter | 0);
  pos.page    = (page < 0) ? 1e6 : Math.max(0, page | 0);
  t.readPos[nid] = pos;

  if (typeof saveState === 'function') saveState();
  _tgRenderNovelPage();
}

function tgReadPrev() {
  var info = _tgReadInfo;
  if (!info || info.pending) { _tgRenderNovelPage(); info = _tgReadInfo; }
  if (!info || info.pending) return;
  if (info.page > 0) { _tgSetReadPos(info.chapter, info.page - 1); return; }
  if (info.chapter > 0) { _tgSetReadPos(info.chapter - 1, -1); return; }
}

function tgReadNext() {
  var info = _tgReadInfo;
  if (!info || info.pending) { _tgRenderNovelPage(); info = _tgReadInfo; }
  if (!info || info.pending) return;
  if (info.page + 1 < info.pageCount) { _tgSetReadPos(info.chapter, info.page + 1); return; }
  if (info.chapter + 1 < info.chapters.length) { _tgSetReadPos(info.chapter + 1, 0); return; }
}

function tgReadGoChapter(i) {
  _tgSetReadPos(i | 0, 0);
  // 目錄在卡片下方 → 跳章後把正文卡片帶回視線內
  var card = document.querySelector('#togetherRead .tg-page-card');
  if (card && typeof card.scrollIntoView === 'function') {
    try { card.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
  }
}

function tgReadFontSize(delta) {
  _ensureTogetherState();
  var fs = (_tgReadFontSize || 16) + (delta > 0 ? 1 : -1);
  fs = Math.min(26, Math.max(12, fs));
  if (fs === _tgReadFontSize) return;
  _tgReadFontSize = fs;
  state.together.novelFontSize = fs;
  _applyReadFontSize();
  if (typeof saveState === 'function') saveState();
  _tgRenderNovelPage();
}

// 視窗尺寸變動 → 重新分頁（目前頁碼會被夾住，不會爆掉）
var _tgReadResizeBound = false;
var _tgReadResizeTimer = null;

function _tgBindReadResize() {
  if (_tgReadResizeBound || typeof window === 'undefined' || !window.addEventListener) return;
  _tgReadResizeBound = true;
  window.addEventListener('resize', function() {
    if (_tgReadResizeTimer) clearTimeout(_tgReadResizeTimer);
    _tgReadResizeTimer = setTimeout(function() {
      _tgReadResizeTimer = null;
      if (!_tgReadInfo) return;
      _tgRenderNovelPage();
    }, 250);
  });
}

function _escHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// ══════════════════════════════════════════════
// 歌单导入 — Playlist Import
// API base: https://together-music-zeta.vercel.app
// ══════════════════════════════════════════════
var _MUSIC_API_BASE = 'https://together-music-zeta.vercel.app';

/**
 * Extract platform and playlist ID from a raw input string.
 * Supports:
 *   NetEase long:  https://music.163.com/#/playlist?id=123
 *                  https://music.163.com/playlist?id=123
 *   NetEase short: https://163cn.tv/xxxxxx  (resolved via API)
 *   Pure numeric:  123456  (treated as NetEase by default)
 *   QQ long:       https://y.qq.com/n/ryqq/playlist/12345
 *   QQ short:      https://c.y.qq.com/...  (reserved)
 * @returns {{ platform: 'netease'|'qq'|null, id: string|null, isShort: boolean }}
 */
function _extractPlaylistInfo(raw) {
  raw = (raw || '').trim();
  if (!raw) return { platform: null, id: null, isShort: false };

  // NetEase long
  var neMatch = raw.match(/music\.163\.com\/(?:#\/)?playlist[?&]id=(\d+)/);
  if (neMatch) return { platform: 'netease', id: neMatch[1], isShort: false };

  // NetEase short
  if (/163cn\.tv\/[A-Za-z0-9]+/i.test(raw)) {
    return { platform: 'netease', id: null, isShort: true, shortUrl: raw.match(/163cn\.tv\/[A-Za-z0-9]+/i)[0] };
  }

  // QQ Music long: y.qq.com/n/ryqq/playlist/12345  or  /playlist/12345.html
  var qqMatch = raw.match(/y\.qq\.com\/.*?playlist[/\\](\d+)/);
  if (qqMatch) return { platform: 'qq', id: qqMatch[1], isShort: false };

  // QQ short / content domain — reserved, mark as qq short
  if (/c\.y\.qq\.com|qmusic\.cn/i.test(raw)) {
    return { platform: 'qq', id: null, isShort: true, shortUrl: raw };
  }

  // Pure numeric — assume NetEase
  if (/^\d{5,}$/.test(raw)) {
    return { platform: 'netease', id: raw, isShort: false };
  }

  return { platform: null, id: null, isShort: false };
}

/**
 * 【问题6】Resolve a NetEase short link via the /url/shorten API endpoint.
 * 浏览器环境下受 CORS 限制，不能直接 fetch 163cn.tv，
 * 所以只走后端 API 路径；不再做直连 HEAD 兜底。
 */
async function _resolveNeteaseShortUrl(shortUrlFragment) {
  var full = shortUrlFragment.startsWith('http') ? shortUrlFragment : 'https://' + shortUrlFragment;
  try {
    var resp = await fetch(_MUSIC_API_BASE + '/url/shorten?url=' + encodeURIComponent(full));
    if (resp.ok) {
      var data = await resp.json();
      var realUrl = (data && data.data && data.data.url) || (data && data.url) || '';
      if (realUrl) {
        var info = _extractPlaylistInfo(realUrl);
        if (info.id) return info.id;
      }
    }
  } catch (e) {
    console.warn('[Together] Short URL API failed:', e.message);
    // 浏览器下无法直连 163cn.tv（CORS），不做直连兜底
  }
  return null;
}

// _parseLrc: strip LRC timestamps to plain text (used in lyric fetch)
function _parseLrc(lrcText) {
  if (!lrcText) return '';
  return lrcText
    .split('\n')
    .map(function(line) { return line.replace(/\[\d+:\d+[.:]\d+\]/g, '').replace(/\[.*?\]/g, '').trim(); })
    .filter(function(line) { return line.length > 0; })
    .join('\n');
}

/**
 * Fetch playlist detail from NetEase API and return array of track objects.
 * Each track: { id, name, artist, cover }
 */
async function _fetchNeteasePlaylist(playlistId) {
  var url = _MUSIC_API_BASE + '/playlist/detail?id=' + encodeURIComponent(playlistId);
  var resp = await fetch(url);
  if (!resp.ok) throw new Error('Playlist request failed: HTTP ' + resp.status);
  var data = await resp.json();
  // NeteaseCloudMusicApi: data.playlist.tracks  or  data.playlist.trackIds
  var playlist = data && data.playlist;
  if (!playlist) throw new Error('Invalid playlist response');

  var tracks = playlist.tracks || [];
  if (!tracks.length && playlist.trackIds && playlist.trackIds.length) {
    // Tracks not embedded — need separate song/detail call
    var ids = playlist.trackIds.slice(0, 50).map(function(t) { return t.id; }).join(',');
    var detailResp = await fetch(_MUSIC_API_BASE + '/song/detail?ids=' + encodeURIComponent(ids));
    if (detailResp.ok) {
      var detailData = await detailResp.json();
      tracks = (detailData && detailData.songs) || [];
    }
  }

  return tracks.map(function(t) {
    var artist = '';
    if (t.ar && t.ar.length) {
      artist = t.ar.map(function(a) { return a.name; }).join(' / ');
    } else if (t.artists && t.artists.length) {
      artist = t.artists.map(function(a) { return a.name; }).join(' / ');
    }
    var cover = (t.al && t.al.picUrl) || (t.album && t.album.picUrl) || '';
    return { id: String(t.id), name: t.name || 'Unknown', artist: artist || 'Unknown', cover: cover };
  });
}

/**
 * Fetch audio URL for a single song ID via NetEase API.
 * Returns a string URL or empty string.
 */
async function _fetchNeteaseAudioUrl(songId) {
  try {
    var resp = await fetch(_MUSIC_API_BASE + '/song/url?id=' + encodeURIComponent(songId));
    if (!resp.ok) return '';
    var data = await resp.json();
    var item = data && data.data && data.data[0];
    return (item && item.url) || '';
  } catch (e) {
    console.warn('[Together] Audio URL fetch failed for', songId, e.message);
    return '';
  }
}

// Returns raw LRC text (timestamps preserved for time-sync)
async function _fetchNeteaseLyric(songId) {
  try {
    var resp = await fetch(_MUSIC_API_BASE + '/lyric?id=' + encodeURIComponent(songId));
    if (!resp.ok) return '';
    var data = await resp.json();
    return (data && data.lrc && data.lrc.lyric) || '';
  } catch (e) {
    console.warn('[Together] Lyric fetch failed for', songId, e.message);
    return '';
  }
}

/**
 * QQ Music playlist import — reserved for future implementation.
 * Returns a user-facing error so they know it's not yet supported.
 */
async function _fetchQQPlaylist(playlistId) {
  // TODO: implement when QQ Music API is available on the deployed service
  throw new Error('QQ Music playlist import is not yet supported. Please use a NetEase Music link.');
}

/**
 * Main entry point: called by the Parse button in the song modal.
 * Reads playlistUrlInput, detects platform+ID, fetches all songs
 * (with audio URLs and lyrics), bulk-adds them to state.together.songs,
 * saves state, closes the modal, and refreshes the listen pane.
 */
async function parseMusicPlaylist() {
  var raw = (document.getElementById('playlistUrlInput').value || '').trim();
  if (!raw) {
    _setStatus('playlistImportStatus',
      _t('together.pastePlaylistFirst', 'Please paste a playlist link first.'), true);
    return;
  }

  // 【问题8】记录本次导入的 token；定时器回调里比对，不一致则放弃
  _togetherPlaylistImportToken++;
  var currentToken = _togetherPlaylistImportToken;

  var btn = document.getElementById('parsePlaylistBtn');
  if (btn) { btn.textContent = 'Parsing...'; btn.disabled = true; }
  _setStatus('playlistImportStatus',
    _t('together.parsingPlaylist', 'Parsing playlist...'), false);

  try {
    var info = _extractPlaylistInfo(raw);

    if (!info.platform) {
      throw new Error(_t('together.unrecognizedLink',
        'Unrecognized link format. Please use a NetEase or QQ Music playlist link, or a numeric playlist ID.'));
    }

    if (info.isShort) {
      if (info.platform === 'netease') {
        _setStatus('playlistImportStatus',
          _t('together.resolvingShortLink', 'Resolving short link...'), false);
        info.id = await _resolveNeteaseShortUrl(info.shortUrl);
        if (!info.id) throw new Error(
          _t('together.shortLinkFailed', 'Could not resolve short link. Please use the full playlist URL.'));
      } else {
        throw new Error(
          _t('together.qqShortNotSupported', 'QQ Music short links are not yet supported. Please use the full playlist URL.'));
      }
    }

    _setStatus('playlistImportStatus',
      _t('together.fetchingPlaylist', 'Fetching playlist details...'), false);

    var tracks;
    if (info.platform === 'netease') {
      tracks = await _fetchNeteasePlaylist(info.id);
    } else {
      tracks = await _fetchQQPlaylist(info.id);
    }

    if (!tracks || !tracks.length) {
      throw new Error(_t('together.noTracksFound', 'No tracks found in this playlist.'));
    }

    _setStatus('playlistImportStatus',
      _t('together.fetchingAudio', 'Fetching audio & lyrics for ' + tracks.length + ' tracks...'), false);

    // Fetch audio URL and lyrics for each track (up to 50 to avoid overload)
    var limited = tracks.slice(0, 50);
    var songs = [];
    for (var i = 0; i < limited.length; i++) {
      var tr = limited[i];
      var audioUrl = '';
      var lyrics   = '';
      if (info.platform === 'netease') {
        // Fetch audio and lyrics in parallel
        var results = await Promise.allSettled([
          _fetchNeteaseAudioUrl(tr.id),
          _fetchNeteaseLyric(tr.id)
        ]);
        audioUrl = results[0].status === 'fulfilled' ? (results[0].value || '') : '';
        lyrics   = results[1].status === 'fulfilled' ? (results[1].value || '') : '';
      }
      // Skip tracks with no playable URL
      if (!audioUrl) continue;

      songs.push({
        id:       _nextTogetherId(), // 【问题3】
        title:    tr.name,
        artist:   tr.artist,
        cover:    tr.cover,
        lyrics:   lyrics,
        audioUrl: audioUrl,
        audioName: tr.name,
        source:   'playlist',
        platform: info.platform
      });
    }

    if (!songs.length) {
      throw new Error(_t('together.noPlayableTracks',
        'No playable tracks found. The audio URLs may be unavailable due to regional restrictions.'));
    }

    _ensureTogetherState();
    // Prepend imported songs (newest at front)
    for (var j = songs.length - 1; j >= 0; j--) {
      state.together.songs.unshift(songs[j]);
    }
    if (typeof saveState === 'function') saveState();

        _setStatus('playlistImportStatus', 'Playlist imported (' + songs.length + ' tracks added).', false);
    console.log('[Together] Playlist imported:', songs.length, 'tracks from', info.platform, 'ID', info.id);

    setTimeout(function() {
      if (_togetherPlaylistImportToken !== currentToken) return;
      _tgCurrentIndex = 0;
      state.together.songIndex    = 0;
      state.together.currentIndex = 0;
      closeTogetherModal('song');
      switchTogetherTab('listen');
      _tgLoadSong(0, true);
    }, 900);

  } catch (err) {
    console.error('[Together] Playlist import error:', err);
        _setStatus('playlistImportStatus', 'Failed: ' + (err.message || 'Please check the link.'), true);
  } finally {
    if (btn) { btn.textContent = 'Parse'; btn.disabled = false; }
  }
}
