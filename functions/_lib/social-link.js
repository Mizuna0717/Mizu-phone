// ========== social-link.js ==========
// 小紅書／抖音連結解析核心（Cloudflare Pages Functions 與獨立 Worker 共用）
//
// 設計參考（皆為「Worker 原生 fetch + 頁面內嵌 JSON」流派，不使用無頭瀏覽器）：
//   1. shakenetwork/parse.shenzjd.com
//      - src/app/api/xhs/route.js   → 抓筆記頁，解析 window.__INITIAL_STATE__
//      - src/app/api/douyin/route.js→ 展開短連結後抓 iesdouyin 分享頁，解析 window._ROUTER_DATA
//   2. jiuhunwl/short_videos
//      - api/douyin-cloudflare workers/workers.js → api.amemv.com 免 Cookie 詳情 + vid 原畫
//      - api/xiaohongshu/XiaohongshuParser.php    → noteDetailMap / video.media.stream / imageList
//
// 僅使用 Web 標準 API：fetch / AbortController / URL / URLSearchParams / Response。

/* ── 共用常數 ── */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
};

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store'
};

// 解析結果在邊緣節點快取的時間（秒），可用環境變數 CACHE_TTL_SECONDS 覆寫
const DEFAULT_CACHE_TTL = 300;
// 單次請求的總預算（毫秒），可用環境變數 PARSE_TIMEOUT_MS 覆寫
const DEFAULT_PARSE_TIMEOUT = 12000;
// 單一上游請求上限（毫秒）
const UPSTREAM_TIMEOUT = 9000;
// 短連結最多跟幾次 302
const MAX_REDIRECT_HOPS = 8;
// 同一 isolate、同一 IP 每分鐘的軟性上限
const RATE_WINDOW_MS = 60000;
const DEFAULT_RATE_LIMIT = 30;
// 摘要文字上限（desc 給前端顯示用；全文另走 textContent）
const DESC_LIMIT = 500;
const MAX_TEXT_CHARS = 8000;

/* ── 錯誤型別 ── */

class SocialLinkError extends Error {
  constructor(message, status = 502, code = 'parse_failed') {
    super(message);
    this.name = 'SocialLinkError';
    this.status = status;
    this.code = code;
  }
}

/* ── 基礎工具 ── */

function jsonResponse(payload, status = 200, extraHeaders) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: Object.assign({}, JSON_HEADERS, CORS_HEADERS, extraHeaders || {})
  });
}

function createDeadline(totalMs) {
  const end = Date.now() + Math.max(1000, Number(totalMs) || DEFAULT_PARSE_TIMEOUT);
  return {
    remaining() { return end - Date.now(); },
    expired() { return Date.now() >= end; }
  };
}

function toHttps(url) {
  const value = String(url || '').trim();
  if (!value) return '';
  if (value.startsWith('//')) return 'https:' + value;
  if (value.startsWith('http://')) return 'https://' + value.slice(7);
  return value;
}

function normalizeText(value) {
  return String(value == null ? '' : value)
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function shortDesc(body) {
  return body.length > DESC_LIMIT ? body.slice(0, DESC_LIMIT) + '…' : body;
}

function fullTextOf(body, full, maxChars) {
  if (!full) return '';
  const limit = Math.min(Math.max(Number(maxChars) || 1500, 200), MAX_TEXT_CHARS);
  return body.slice(0, limit);
}

function safeHost(url) {
  try { return new URL(url).hostname.toLowerCase(); } catch (e) { return ''; }
}

function safeParseJson(text) {
  try { return JSON.parse(text); } catch (e) { return null; }
}

// 從分享文案（「3.95 復制打開抖音… https://v.douyin.com/xxx/」）取出第一個連結
function extractFirstUrl(text) {
  const match = String(text || '').match(
    /\bhttps?:\/\/(?:www\.|[-a-zA-Z0-9.@:%_+~#=]{1,256}\.[a-zA-Z0-9()]{1,6})\b(?:[-a-zA-Z0-9()@:%_+.~#?&/=]*)/i
  );
  return match ? match[0] : '';
}

// 把「1.2萬」「3.4亿」轉成數字；無法解析回傳 null
function parseCount(value) {
  if (value == null || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  const text = String(value).trim();
  const match = /^([\d.]+)\s*([万萬亿億]?)$/.exec(text);
  if (!match) return null;
  let n = parseFloat(match[1]);
  if (!Number.isFinite(n)) return null;
  if (match[2] === '万' || match[2] === '萬') n *= 10000;
  if (match[2] === '亿' || match[2] === '億') n *= 100000000;
  return Math.round(n);
}

/* ── 帶逾時的 fetch（全部上游請求都受同一個 deadline 約束） ── */

async function fetchWithDeadline(url, init, deadline, timeoutMs) {
  const budget = Math.min(timeoutMs || UPSTREAM_TIMEOUT, deadline.remaining());
  if (budget <= 0) throw new SocialLinkError('解析逾時，請稍後再試', 504, 'timeout');

  const controller = new AbortController();
  const timer = setTimeout(function () {
    try { controller.abort(); } catch (e) {}
  }, budget);

  try {
    return await fetch(url, Object.assign({}, init, { signal: controller.signal }));
  } catch (err) {
    if (controller.signal.aborted) throw new SocialLinkError('解析逾時，請稍後再試', 504, 'timeout');
    throw new SocialLinkError('連線到來源網站失敗：' + ((err && err.message) || err), 502, 'network_error');
  } finally {
    clearTimeout(timer);
  }
}

async function readBodyWithDeadline(response, deadline, timeoutMs, asJson) {
  const budget = Math.min(timeoutMs || UPSTREAM_TIMEOUT, deadline.remaining());
  if (budget <= 0) throw new SocialLinkError('解析逾時，請稍後再試', 504, 'timeout');

  let timer = null;
  const guard = new Promise(function (_, reject) {
    timer = setTimeout(function () {
      reject(new SocialLinkError('讀取來源網站內容逾時', 504, 'timeout'));
    }, budget);
  });

  try {
    return await Promise.race([asJson ? response.json() : response.text(), guard]);
  } catch (err) {
    if (err instanceof SocialLinkError) throw err;
    throw new SocialLinkError('來源網站回傳格式無法解析', 502, 'bad_body');
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchText(url, init, deadline, timeoutMs) {
  const response = await fetchWithDeadline(url, init, deadline, timeoutMs);
  const text = await readBodyWithDeadline(response, deadline, timeoutMs, false);
  return { response: response, text: text, finalUrl: response.url || url };
}

async function fetchJson(url, init, deadline, timeoutMs) {
  const response = await fetchWithDeadline(url, init, deadline, timeoutMs);
  if (!response.ok) {
    throw new SocialLinkError('來源介面 HTTP ' + response.status, 502, 'upstream_http_' + response.status);
  }
  const json = await readBodyWithDeadline(response, deadline, timeoutMs, true);
  return { response: response, json: json, finalUrl: response.url || url };
}

/* ── 平台偵測（短連結域名一併涵蓋） ── */

const XHS_HOST_SUFFIXES = ['xiaohongshu.com', 'xhslink.com', 'xhs.com'];
const DOUYIN_HOST_SUFFIXES = ['douyin.com', 'iesdouyin.com'];

function hostMatches(host, suffixes) {
  if (!host) return false;
  return suffixes.some(function (suffix) {
    return host === suffix || host.endsWith('.' + suffix);
  });
}

function detectPlatform(url) {
  const host = safeHost(extractFirstUrl(url) || url);
  if (hostMatches(host, XHS_HOST_SUFFIXES)) return 'xiaohongshu';
  if (hostMatches(host, DOUYIN_HOST_SUFFIXES)) return 'douyin';
  return '';
}

/* ══════════════════════════════════════════
   小紅書：筆記頁 → window.__INITIAL_STATE__
   ══════════════════════════════════════════ */

const XHS_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Safari/537.36 Edg/129.0.0.0';
const XHS_REFERER = 'https://www.xiaohongshu.com/';

// 分享連結有時是 http://xhslink.com/... 或舊的 xhs.com 域名，統一導正
function normalizeXhsUrl(rawUrl) {
  const raw = String(rawUrl || '').trim();
  let parsed;
  try {
    parsed = new URL(raw);
  } catch (e) {
    throw new SocialLinkError('小紅書連結格式不正確', 400, 'bad_url');
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'xhs.com' || host === 'www.xhs.com') {
    parsed.hostname = 'xhslink.com';
  }
  if (parsed.hostname.toLowerCase() === 'xhslink.com' && parsed.protocol === 'http:') {
    parsed.protocol = 'https:';
  }
  return parsed.toString();
}

// 取出 <script>window.__INITIAL_STATE__ = {...}</script> 內的 JSON
function parseXhsInitialState(html) {
  const match = /window\.__INITIAL_STATE__\s*=\s*([\s\S]*?)<\/script>/i.exec(html);
  if (!match || !match[1]) return null;

  let raw = match[1].trim();
  // 小紅書會把 JS 的 undefined 直接寫進 JSON
  raw = raw.replace(/undefined/g, 'null');
  raw = raw.replace(/;\s*$/, '');

  const direct = safeParseJson(raw);
  if (direct) return direct;

  // 少數情況 </script> 前還殘留其他語句，截到最後一個 } 再試一次
  const end = raw.lastIndexOf('}');
  if (end > 0) return safeParseJson(raw.slice(0, end + 1));
  return null;
}

// 新版 note.currentNoteId + note.noteDetailMap[id].note；舊版退回路徑
function resolveXhsNote(state) {
  const noteRoot = state && state.note;
  const detailMap = noteRoot && noteRoot.noteDetailMap;

  if (detailMap && typeof detailMap === 'object') {
    const currentId = noteRoot.currentNoteId;
    if (currentId && detailMap[currentId] && detailMap[currentId].note) {
      return detailMap[currentId].note;
    }
    const keys = Object.keys(detailMap);
    for (let i = 0; i < keys.length; i += 1) {
      const entry = detailMap[keys[i]];
      if (entry && entry.note && typeof entry.note === 'object') return entry.note;
    }
  }

  return (
    (state && state.noteData && state.noteData.data && state.noteData.data.noteData) ||
    (state && state.note && state.note.data) ||
    (state && state.noteDetail && state.noteDetail.data) ||
    (state && state.data && state.data.noteData) ||
    null
  );
}

function pickXhsImageUrl(image) {
  if (!image || typeof image !== 'object') return '';
  const direct =
    image.urlDefault ||
    image.url ||
    image.urlPre ||
    (Array.isArray(image.infoList) && image.infoList[0] && image.infoList[0].url) ||
    '';
  return direct ? toHttps(direct) : '';
}

// 影片串流：優先 h265、其次 h264；同 codec 取位元率最高
function pickXhsVideoUrl(note) {
  const stream = note && note.video && note.video.media && note.video.media.stream;
  if (stream && typeof stream === 'object') {
    const ranked = [];
    ['h265', 'h264'].forEach(function (codec) {
      const list = Array.isArray(stream[codec]) ? stream[codec] : [];
      list.forEach(function (item) {
        if (!item) return;
        const url = item.masterUrl || (Array.isArray(item.backupUrls) && item.backupUrls[0]) || '';
        if (!url) return;
        ranked.push({
          url: String(url),
          codec: codec,
          bitrate: Number(item.avgBitrate || item.videoBitrate || 0) || 0
        });
      });
    });

    if (ranked.length) {
      ranked.sort(function (a, b) {
        if (a.codec !== b.codec) return a.codec === 'h265' ? -1 : 1;
        return b.bitrate - a.bitrate;
      });
      return ranked[0].url;
    }
  }

  const originKey = note && note.video && note.video.consumer && note.video.consumer.originVideoKey;
  return originKey ? toHttps('http://sns-video-bd.xhscdn.com/' + originKey) : '';
}

function pickXhsLivePhotoCount(imageList) {
  let count = 0;
  imageList.forEach(function (image) {
    const stream = image && image.stream;
    if (!stream || typeof stream !== 'object') return;
    const hasH264 = Array.isArray(stream.h264) && stream.h264[0] && stream.h264[0].masterUrl;
    const hasH265 = Array.isArray(stream.h265) && stream.h265[0] && stream.h265[0].masterUrl;
    if (hasH264 || hasH265) count += 1;
  });
  return count;
}

function pickXhsStats(note) {
  const info = (note && note.interactInfo) || {};
  const stats = {};
  const mapping = {
    like: 'likedCount',
    collect: 'collectedCount',
    comment: 'commentCount',
    share: 'shareCount'
  };
  Object.keys(mapping).forEach(function (key) {
    const n = parseCount(info[mapping[key]]);
    if (n !== null) stats[key] = n;
  });
  return stats;
}

async function parseXiaohongshu(rawUrl, options) {
  const deadline = options.deadline;
  const target = normalizeXhsUrl(rawUrl);

  const fetched = await fetchText(
    target,
    {
      headers: {
        'User-Agent': XHS_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        Referer: XHS_REFERER
      },
      redirect: 'follow'
    },
    deadline,
    UPSTREAM_TIMEOUT
  );

  const html = fetched.text || '';
  if (!html) throw new SocialLinkError('小紅書回傳空白頁面', 502, 'empty_page');

  if (!/__INITIAL_STATE__/.test(html)) {
    if (/captcha|安全验证|安全驗證/i.test(html)) {
      throw new SocialLinkError('小紅書要求安全驗證，請稍後再試或改用 App 連結', 429, 'captcha');
    }
    throw new SocialLinkError('找不到小紅書筆記資料（連結可能失效或需要登入）', 422, 'no_state');
  }

  const state = parseXhsInitialState(html);
  if (!state) throw new SocialLinkError('小紅書頁面資料解析失敗', 502, 'bad_state');

  const note = resolveXhsNote(state);
  if (!note) throw new SocialLinkError('找不到筆記內容（連結可能已刪除）', 422, 'no_note');

  const imageList = Array.isArray(note.imageList) ? note.imageList : [];
  const images = [];
  imageList.forEach(function (image) {
    const url = pickXhsImageUrl(image);
    if (url) images.push(url);
  });

  const videoUrl = pickXhsVideoUrl(note);
  const liveCount = pickXhsLivePhotoCount(imageList);

  let type = 'unknown';
  if (videoUrl) type = 'video';
  else if (liveCount > 0) type = 'live';
  else if (images.length) type = 'image';

  const body = normalizeText(note.desc || note.description || '');
  const user = (note.user && typeof note.user === 'object') ? note.user : {};
  const capa = note.video && note.video.capa;

  return {
    type: type,
    title: normalizeText(note.title || ''),
    author: normalizeText(user.nickName || user.nickname || user.name || ''),
    avatar: toHttps(user.avatar || user.avatarUrl || ''),
    desc: shortDesc(body),
    textContent: fullTextOf(body, options.full, options.maxChars),
    images: images.slice(0, 18),
    videoUrl: videoUrl,
    cover: images[0] || '',
    duration: capa && Number.isFinite(Number(capa.duration)) ? Number(capa.duration) : null,
    stats: pickXhsStats(note),
    resolvedUrl: fetched.finalUrl || target,
    source: 'xiaohongshu'
  };
}

/* ══════════════════════════════════════════
   抖音：短連結展開 → 分享頁 _ROUTER_DATA / amemv 詳情
   ══════════════════════════════════════════ */

const DY_SHARE_USER_AGENT =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1';
const DY_MOBILE_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 13; 2210132C Build/TKQ1.220829.002) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Mobile Safari/537.36';
const DY_DESKTOP_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36';

function decodeHtmlEntities(text) {
  return String(text || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

// 手動跟隨 302：Workers 的 redirect:'manual' 會回傳 3xx 與 Location
async function resolveDouyinUrl(startUrl, deadline) {
  let current = startUrl;

  for (let hop = 0; hop < MAX_REDIRECT_HOPS; hop += 1) {
    // 注意：v.douyin.com 也是 douyin.com 子網域，必須「已能取出作品 ID」才算最終頁
    if (hostMatches(safeHost(current), DOUYIN_HOST_SUFFIXES) && extractAwemeId(current)) return current;
    if (deadline.expired()) break;

    let response;
    try {
      response = await fetchWithDeadline(
        current,
        {
          method: 'GET',
          redirect: 'manual',
          headers: {
            'User-Agent': DY_DESKTOP_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
            'Accept-Language': 'zh-CN,zh;q=0.9'
          }
        },
        deadline,
        6000
      );
    } catch (e) {
      break;
    }

    const location = response.headers.get('location');
    if (response.status >= 300 && response.status < 400 && location) {
      try {
        current = new URL(location, current).toString();
      } catch (e) {
        break;
      }
      continue;
    }

    // 有些短連結是 200 + meta refresh / JS 跳轉
    const html = await readBodyWithDeadline(response, deadline, 6000, false).catch(function () { return ''; });
    const jump =
      /http-equiv=["']refresh["'][^>]*url=([^"'>\s]+)/i.exec(html) ||
      /(?:location\.(?:replace|href)\s*=\s*|window\.location\s*=\s*)["']([^"']+)["']/i.exec(html) ||
      /<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']+)["']/i.exec(html);

    if (jump && jump[1]) {
      try {
        current = new URL(decodeHtmlEntities(jump[1].trim()), current).toString();
        continue;
      } catch (e) { /* fallthrough */ }
    }
    return response.url || current;
  }

  return current;
}

// 作品 ID 一定是 15~20 位純數字（合集 mix_id 不支援）
function extractAwemeId(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch (e) {
    return '';
  }

  const paramKeys = ['modal_id', 'aweme_id', 'vid', 'item_id', 'id', 'v'];
  for (let i = 0; i < paramKeys.length; i += 1) {
    const value = parsed.searchParams.get(paramKeys[i]);
    if (value && /^[1-9]\d{14,19}$/.test(value)) return value;
  }

  const pathMatch =
    /\/(?:video|note|share\/video|share\/note|slides)\/([1-9]\d{14,19})/.exec(parsed.pathname) ||
    /\/([1-9]\d{14,19})/.exec(parsed.pathname);

  return pathMatch ? pathMatch[1] : '';
}

// 方案 A：iesdouyin 分享頁（不需要 Cookie），解析 window._ROUTER_DATA
async function fetchDouyinShareItem(awemeId, deadline) {
  const url = 'https://www.iesdouyin.com/share/video/' + encodeURIComponent(awemeId);
  const fetched = await fetchText(
    url,
    {
      headers: {
        'User-Agent': DY_SHARE_USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'zh-CN,zh;q=0.9',
        Referer: 'https://www.douyin.com/'
      },
      redirect: 'follow'
    },
    deadline,
    UPSTREAM_TIMEOUT
  );

  const html = fetched.text || '';
  const match = /window\._ROUTER_DATA\s*=\s*([\s\S]*?)<\/script>/i.exec(html);

  if (!match || !match[1]) {
    if (/tiktok\.com|访问受限|訪問受限/i.test(html)) {
      throw new SocialLinkError('目前網路無法存取抖音分享頁', 403, 'douyin_blocked');
    }
    throw new SocialLinkError('抖音分享頁沒有內嵌資料', 422, 'no_router_data');
  }

  const raw = match[1].trim().replace(/;\s*$/, '');
  const json = safeParseJson(raw);
  if (!json) throw new SocialLinkError('抖音分享頁資料解析失敗', 502, 'bad_router_data');

  const loader = (json && json.loaderData) || {};
  const buckets = Object.keys(loader).map(function (key) { return loader[key]; });
  const bucket =
    loader['video_(id)/page'] ||
    loader['note_(id)/page'] ||
    buckets.find(function (item) { return item && item.videoInfoRes; }) ||
    null;

  const info = bucket && bucket.videoInfoRes;
  const item =
    (info && Array.isArray(info.item_list) && info.item_list[0]) ||
    (info && info.aweme_detail) ||
    null;

  if (!item) throw new SocialLinkError('抖音資料結構不符（作品可能已刪除）', 422, 'no_item');
  return item;
}

// 方案 B：api.amemv.com 免 Cookie 詳情介面（含 bit_rate / 圖集 / 實況）
async function fetchDouyinDetailItem(awemeId, deadline) {
  const params = new URLSearchParams({
    aweme_id: awemeId,
    aid: '6383',
    device_platform: 'web',
    version_code: '190500',
    version_name: '19.5.0'
  });

  const fetched = await fetchJson(
    'https://api.amemv.com/aweme/v1/aweme/detail/?' + params.toString(),
    {
      headers: {
        'User-Agent': DY_MOBILE_USER_AGENT,
        Accept: 'application/json, text/plain, */*'
      },
      redirect: 'follow'
    },
    deadline,
    UPSTREAM_TIMEOUT
  );

  const json = fetched.json;
  if (!json || typeof json !== 'object') {
    throw new SocialLinkError('抖音詳情介面回傳格式異常', 502, 'bad_detail');
  }
  if (typeof json.status_code === 'number' && json.status_code !== 0) {
    throw new SocialLinkError('抖音詳情介面 status_code=' + json.status_code, 502, 'detail_status');
  }

  const item = json.aweme_detail;
  if (!item || typeof item !== 'object') {
    throw new SocialLinkError('抖音詳情介面沒有回傳作品資料', 422, 'no_detail');
  }
  return item;
}

// 去掉「playwm」→「play」即為無水印播放地址
function cleanDouyinMediaUrl(url) {
  if (typeof url !== 'string' || !url) return '';
  return toHttps(url.replace(/playwm/g, 'play'));
}

function collectDouyinPlayUrls(source) {
  const urls = [];
  if (!source || typeof source !== 'object') return urls;

  // play_addr 是物件（{ uri, url_list }），不是陣列
  const playAddr = source.play_addr;
  if (playAddr && typeof playAddr === 'object' && Array.isArray(playAddr.url_list)) {
    playAddr.url_list.forEach(function (item) {
      if (typeof item === 'string') urls.push(item);
    });
  }
  if (!urls.length && Array.isArray(source.playAddr)) {
    source.playAddr.forEach(function (item) {
      if (item && typeof item.src === 'string') urls.push(item.src);
    });
  }
  return urls;
}

function pickDouyinVideo(item) {
  const video = item && item.video;
  if (!video || typeof video !== 'object') return { url: '', quality: '' };

  const rates = [];
  if (Array.isArray(video.bit_rate)) rates.push.apply(rates, video.bit_rate);
  if (Array.isArray(video.bitRateList)) rates.push.apply(rates, video.bitRateList);

  rates.sort(function (a, b) {
    return Number((b && (b.bit_rate || b.bitRate)) || 0) - Number((a && (a.bit_rate || a.bitRate)) || 0);
  });

  for (let i = 0; i < rates.length; i += 1) {
    const rate = rates[i];
    const candidates = collectDouyinPlayUrls(rate);
    for (let j = 0; j < candidates.length; j += 1) {
      const cleaned = cleanDouyinMediaUrl(candidates[j]);
      if (cleaned) {
        return {
          url: cleaned,
          quality: String((rate && (rate.gear_name || rate.gearName)) || '')
        };
      }
    }
  }

  const fallback = collectDouyinPlayUrls(video);
  for (let i = 0; i < fallback.length; i += 1) {
    const cleaned = cleanDouyinMediaUrl(fallback[i]);
    if (cleaned) return { url: cleaned, quality: '' };
  }

  const uri = (video.play_addr && video.play_addr.uri) || video.uri || '';
  if (uri) {
    return {
      url: 'https://aweme.snssdk.com/aweme/v1/play/?video_id=' + encodeURIComponent(String(uri)) + '&ratio=default&line=0',
      quality: 'original'
    };
  }

  return { url: '', quality: '' };
}

function pickDouyinImages(item) {
  const rawList = Array.isArray(item && item.images)
    ? item.images
    : (Array.isArray(item && item.image_list) ? item.image_list : []);

  const images = [];
  let liveCount = 0;

  rawList.forEach(function (image) {
    if (!image || typeof image !== 'object') return;
    const url =
      (Array.isArray(image.url_list) && image.url_list[0]) ||
      (Array.isArray(image.urlList) && image.urlList[0]) ||
      (Array.isArray(image.download_url_list) && image.download_url_list[0]) ||
      '';
    if (url) images.push(toHttps(String(url)));
    if (image.video && typeof image.video === 'object') liveCount += 1;
  });

  return { images: images, liveCount: liveCount, rawList: rawList };
}

function pickDouyinStats(item) {
  const info = (item && item.statistics) || {};
  const stats = {};
  const mapping = {
    like: 'digg_count',
    collect: 'collect_count',
    comment: 'comment_count',
    share: 'share_count'
  };
  Object.keys(mapping).forEach(function (key) {
    const value = info[mapping[key]];
    if (typeof value === 'number' && Number.isFinite(value)) stats[key] = value;
  });
  return stats;
}

function buildDouyinResult(item, options) {
  const body = normalizeText(item.desc || item.item_title || '');
  const authorInfo = (item.author && typeof item.author === 'object') ? item.author : {};
  const musicInfo = (item.music && typeof item.music === 'object') ? item.music : {};
  const video = (item.video && typeof item.video === 'object') ? item.video : {};

  const picked = pickDouyinImages(item);
  const videoPick = picked.images.length ? { url: '', quality: '' } : pickDouyinVideo(item);

  let type = 'unknown';
  if (picked.images.length) type = picked.liveCount > 0 ? 'live' : 'image';
  else if (videoPick.url) type = 'video';
  else if (body) type = 'text';

  const cover =
    toHttps(
      (Array.isArray(video.origin_cover && video.origin_cover.url_list) && video.origin_cover.url_list[0]) ||
      (Array.isArray(video.cover && video.cover.url_list) && video.cover.url_list[0]) ||
      picked.images[0] ||
      ''
    );

  // 抖音的 duration 是毫秒；>=1000 視為毫秒
  let duration = Number(video.duration);
  if (!Number.isFinite(duration) || duration <= 0) duration = null;
  else if (duration >= 1000) duration = Math.round(duration / 10) / 100;

  const createTime = Number(item.create_time || item.createTime);
  const publishedAt = Number.isFinite(createTime) && createTime > 0
    ? new Date(createTime * 1000).toISOString()
    : '';

  const titleSource = body.split('\n')[0] || '';

  return {
    type: type,
    title: titleSource.slice(0, 120),
    author: normalizeText(authorInfo.nickname || authorInfo.unique_id || ''),
    avatar: toHttps(
      (Array.isArray(authorInfo.avatar_medium && authorInfo.avatar_medium.url_list) && authorInfo.avatar_medium.url_list[0]) ||
      (Array.isArray(authorInfo.avatar_thumb && authorInfo.avatar_thumb.url_list) && authorInfo.avatar_thumb.url_list[0]) ||
      ''
    ),
    desc: shortDesc(body),
    textContent: fullTextOf(body, options.full, options.maxChars),
    images: picked.images.slice(0, 18),
    videoUrl: videoPick.url,
    videoQuality: videoPick.quality,
    cover: cover,
    duration: duration,
    stats: pickDouyinStats(item),
    music: {
      title: normalizeText(musicInfo.title || musicInfo.music_name || ''),
      author: normalizeText(musicInfo.author || musicInfo.owner_nickname || '')
    },
    publishedAt: publishedAt,
    resolvedUrl: options.resolvedUrl,
    source: 'douyin'
  };
}

async function parseDouyin(rawUrl, options) {
  const deadline = options.deadline;
  const input = extractFirstUrl(rawUrl) || String(rawUrl || '').trim();

  const resolved = await resolveDouyinUrl(input, deadline);
  const awemeId = extractAwemeId(resolved) || extractAwemeId(input);
  if (!awemeId) {
    throw new SocialLinkError('無法從連結取得抖音作品 ID（請貼作品連結，勿貼合集或直播間）', 422, 'no_aweme_id');
  }

  const diagnostics = [];
  const context = { full: options.full, maxChars: options.maxChars, resolvedUrl: resolved || input };

  // 先走分享頁（純 HTML、不需 Cookie），失敗再走 amemv 詳情介面
  try {
    return buildDouyinResult(await fetchDouyinShareItem(awemeId, deadline), context);
  } catch (err) {
    diagnostics.push('share=' + ((err && err.message) || err));
  }

  if (!deadline.expired()) {
    try {
      return buildDouyinResult(await fetchDouyinDetailItem(awemeId, deadline), context);
    } catch (err) {
      diagnostics.push('detail=' + ((err && err.message) || err));
    }
  }

  throw new SocialLinkError('抖音解析失敗（' + diagnostics.join('；') + '）', 502, 'douyin_parse_failed');
}

/* ══════════════════════════════════════════
   邊緣快取 / 軟性限流 / 請求處理
   ══════════════════════════════════════════ */

const rateBuckets = new Map();

function checkRateLimit(key, max) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);

  if (!bucket || now - bucket.start >= RATE_WINDOW_MS) {
    rateBuckets.set(key, { start: now, count: 1 });
    if (rateBuckets.size > 1000) {
      rateBuckets.forEach(function (value, mapKey) {
        if (now - value.start >= RATE_WINDOW_MS) rateBuckets.delete(mapKey);
      });
    }
    return true;
  }

  bucket.count += 1;
  return bucket.count <= max;
}

function getCache() {
  try {
    if (typeof caches !== 'undefined' && caches && caches.default) return caches.default;
  } catch (e) { /* 本機或其他 runtime 沒有 Cache API */ }
  return null;
}

async function cacheRead(key) {
  const cache = getCache();
  if (!cache) return null;
  try {
    const hit = await cache.match(key);
    if (!hit) return null;
    return await hit.json();
  } catch (e) {
    return null;
  }
}

async function cacheWrite(key, payload, ttlSeconds) {
  const cache = getCache();
  if (!cache) return;
  try {
    const stored = new Response(JSON.stringify(payload), {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=' + Math.max(30, ttlSeconds)
      }
    });
    await cache.put(key, stored);
  } catch (e) { /* 快取失敗不影響回覆 */ }
}

// 對外統一入口：解析單一連結並輸出 read_social_link 需要的 JSON
export async function parseSocialLink(rawUrl, options) {
  const opts = options || {};
  const deadline = opts.deadline || createDeadline(DEFAULT_PARSE_TIMEOUT);
  const target = extractFirstUrl(rawUrl) || String(rawUrl || '').trim();
  const platform = detectPlatform(target);

  if (!platform) {
    throw new SocialLinkError('目前只支援小紅書與抖音連結', 400, 'unsupported_platform');
  }

  const parseOptions = {
    deadline: deadline,
    full: opts.full === true,
    maxChars: opts.maxChars
  };

  return platform === 'xiaohongshu'
    ? parseXiaohongshu(target, parseOptions)
    : parseDouyin(target, parseOptions);
}

export async function handleSocialLinkRequest(request, env) {
  const environment = env || {};

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (request.method !== 'GET') {
    return jsonResponse({ ok: false, error: '只支援 GET 請求' }, 405);
  }

  const urlObj = new URL(request.url);

  // 健康檢查：GET /parse?ping=1
  if (urlObj.searchParams.get('ping') === '1') {
    return jsonResponse({
      ok: true,
      service: 'social-link-parser',
      platforms: ['xiaohongshu', 'douyin'],
      time: new Date().toISOString()
    });
  }

  // 若設定了 SOCIAL_LINK_TOKEN，必須帶 ?token=...
  if (environment.SOCIAL_LINK_TOKEN && urlObj.searchParams.get('token') !== environment.SOCIAL_LINK_TOKEN) {
    return jsonResponse({ ok: false, error: 'token 不正確' }, 401);
  }

  const rawUrl = (urlObj.searchParams.get('url') || '').trim();
  if (!rawUrl) {
    return jsonResponse({ ok: false, error: '缺少 url 參數' }, 400);
  }

  const target = extractFirstUrl(rawUrl) || rawUrl;
  const platform = detectPlatform(target);
  if (!platform) {
    return jsonResponse({ ok: false, error: '目前只支援小紅書與抖音連結' }, 400);
  }

  const full = urlObj.searchParams.get('full') === '1';
  let maxChars = parseInt(urlObj.searchParams.get('max'), 10);
  if (!Number.isFinite(maxChars) || maxChars < 200) maxChars = 1500;
  maxChars = Math.min(maxChars, MAX_TEXT_CHARS);

  const ip = request.headers.get('CF-Connecting-IP') || request.headers.get('x-forwarded-for') || 'unknown';
  const rateLimit = Number(environment.RATE_LIMIT_PER_MINUTE) || DEFAULT_RATE_LIMIT;
  if (!checkRateLimit(platform + ':' + ip, rateLimit)) {
    return jsonResponse({ ok: false, error: '請求過於頻繁，請稍後再試', code: 'rate_limited' }, 429);
  }

  const cacheTtl = Number(environment.CACHE_TTL_SECONDS) || DEFAULT_CACHE_TTL;
  const cacheKey = new Request(
    urlObj.origin + '/__social_link_cache/' + platform +
      '?u=' + encodeURIComponent(target) +
      '&f=' + (full ? '1' : '0') +
      '&m=' + maxChars,
    { method: 'GET' }
  );

  const cached = await cacheRead(cacheKey);
  if (cached && cached.ok) {
    return jsonResponse(Object.assign({}, cached, { cached: true }));
  }

  const deadline = createDeadline(Number(environment.PARSE_TIMEOUT_MS) || DEFAULT_PARSE_TIMEOUT);

  try {
    const data = await parseSocialLink(target, { deadline: deadline, full: full, maxChars: maxChars });
    const payload = Object.assign({ ok: true }, data, {
      platform: platform,
      cached: false,
      parsedAt: new Date().toISOString()
    });

    await cacheWrite(cacheKey, payload, cacheTtl);
    return jsonResponse(payload);
  } catch (err) {
    const status = err && err.status ? err.status : 502;
    const code = err && err.code ? err.code : 'parse_failed';
    const message = (err && err.message) || '解析失敗';
    return jsonResponse({ ok: false, error: message, code: code }, status);
  }
}

export { SocialLinkError, CORS_HEADERS };

