Mizu Phone 全站 UI 英文化：全域盤點與實作 Roadmap
0. TL;DR（先看這段）
全站共 173 個檔案含中文；JS 內有 2,828 條中文字串常量（不含 LANG 字典本身），畫面靜態文字 537 條。
但真正屬於「UI 文案」的約 1,350 條；其餘是 AI Prompt（~900 條）、console log（352 條）、資料型字串（436 條）、種子內容與註解，不應翻譯。
現有字典 LANG 的有效 key 共 971 個（config.js 906 + meeting.js 78 + together-bridge.js 22 + i18n.js 4 的執行期注入），分散在 4 個檔案，需先整併回 config.js。
現有 i18n 有 3 個必修缺陷：applyLang() 因找不到 #helpAccordion 直接拋錯（導致語言初始化中斷）、data-i18n-placeholder 完全沒有被支援（已有 9 處在用）、data-i18n="worldbook" 這個 key 不存在（首頁會顯示原始 key）。
建議先做 Phase 0 地基（i18n runtime + 字典整併 + 檢查工具），再依序做 Shell/Auth → Chat → Meeting → AO3 → Forum → Phone → 其餘 App → 全域收尾。
完成後字典約 2,300–2,400 個 key（en + 簡體 zh 各一份），新增 key 約 1,200–1,400 個。
本計劃不會更動任何 AI Prompt、工具描述、JSON 格式、論壇 NPC 人設、使用者/AI 生成內容。
1. 目標與驗收標準
1.1 目標
lang=en 時，全站 UI（含 63 個 screen、所有彈窗、Toast、alert/confirm）零中文殘留。
lang=zh 時，所有 UI 文案可完整切換為簡體中文，不出現原始 key。
所有英文 key 與 en/zh 翻譯集中於 js/config.js 的 LANG.en / LANG.zh，不再有執行期字典注入。
以 Yume 現有機制為標竿：
HTML 預設英文 + data-i18n；
JS 用 T(key)（必要時 Tf/Tp）取得文案；
語言切換時以 per-app hook 即時重繪當前畫面。
預設語言維持 en（state.js 已是 lang: 'en'），不改變既有資料與行為。
1.2 Definition of Done（可量化）
#	驗收項	方法
1	0 個缺 key、0 個重複 key、0 個空值、en/zh key 數一致	node tools/i18n-check.js
2	lang=en 下 63 個 screen + 彈窗無 CJK UI	檢查工具 + 人工矩陣
3	lang=zh 下無 raw key、無英文殘留（品牌/專有名詞除外）	切換測試
4	任一畫面切換語言後即時重繪，不需 reload	63 畫面 × 2 語言切換測試
5	所有 JS 語法正確	node --check 全檔
6	LANG.zh 無繁體字（品牌/人名除外）、{} 佔位符 en/zh 一致	檢查工具 --zh / --placeholders
7	AI Prompt / 資料檔 diff 為空	git diff allowlist 審查
8	config.js 體積與載入時間可接受（目標 ≤ 300KB raw、gzip ≤ 60KB）	建置後量測
2. 全域盤點報告
2.1 掃描方法
JS：自製 tokenizer 區分「一般程式碼 / 行註解 / 區塊註解 / 字串 / template literal」；只統計字串常量，排除註解。
HTML：排除 <style>、<script>、<!-- --> 後，抽取 text node 與 placeholder/title/aria-label/alt/value 屬性。
字典：用 Node vm 實際執行 config.js 取得 LANG，並靜態解析 meeting.js / together-bridge.js / i18n.js 的注入 key。
掃描範圍：js/、screens/、index.html、css/、worker/、functions/、supabase/；排除 .bak、.py、images/。
2.2 檔案與字串總量
區域	含中文檔案	中文規模	說明
js/*.js	100（共 105）	2,828 條字串常量、29,623 個中文字	另有 22,338 個中文字在註解（不處理）
screens/*.html + index.html	27（共 44）	1,289 個靜態文字單元（去重 958）；其中中文 537 條（去重 430）	63 個 screen id
css/*.css	40	0 條 UI 文字	中文只在註解；content: 無中文
worker/ + functions/ + supabase/	6	多為註解與 SQL	35 條回傳訊息給 AI 工具結果，非 UI
js/config.js	1	LANG.en / LANG.zh 各 906 key	另有 65 個 key 由 3 個檔案執行期注入
結論：含中文的檔案 173 個，但「需要處理的 UI 字串」集中在 JS 1,055 條 + HTML 537 條。

2.3 JS 中文字串分類（2,828 條）
類別	數量	處理方式
AI Prompt / System Prompt / JSON 範例	779	不翻譯（維持中文）
console.* 除錯訊息	352	不翻譯
資料型字串（單字停用詞、同義詞、語言名、解析標記）	436	不翻譯
HTML markup template（含 <tag>）	187	改寫為 T()/Tf()
showToast(...)	105	改寫為 showToast(T('key'))
DOM 賦值（textContent/innerHTML/placeholder/title）	41	改寫為 T()/Tf()
alert(...) / confirm(...)	14 / 3	改寫為 T()/Tf()
其他短字串（標籤、空狀態、按鈕、動態片段）	911	逐條分類後改寫
依檔案過濾（排除 8 個 Prompt 檔、console、≤2 字資料型、HTML template）後，UI 候選字串 1,055 條、去重 935 條。

2.4 HTML 靜態文字
全部靜態文字單元：1,289（去重 958）。
中文文字單元：537（去重 430）；中文屬性值：placeholder 42、title 3、aria-label 1、value 1。
既有的 data-i18n：332 個屬性、259 個唯一 key；data-i18n-placeholder 9 處（目前不生效）。
全英文但尚未建 key 的畫面（Meeting、Phone、Shop、Channel、Home 等）約 528 個唯一文字單元，要做到完整雙語需補 key。
2.5 各 App 剩餘工作量（依畫面排序，含重複字串）
App / 區域	JS UI 字串	HTML 中文	合計（工作量指標）
Shell / Auth / Screen loader	145	54	199
Chat / iMessage	174	172	346
Call / Archive / Cloud	129	58	187
Meeting	2	0	2（另有 78 key 待整併）
AO3	87	65	152
Forum	191	41	232
Phone（30 個 App）	169	2	171
Together	24	30	54
Social / Couple	31	23	54
Wiki / Worldbook	24	49	73
MCP	25	3	28
Memory / Mood	40	0	40
Theme	13	16	29
Channel / Shop / Plaza	1	0	1
合計	1,055	513	1,568
註：上表含少量 Prompt 片段與種子內容；扣除後真正 UI 約 1,300–1,400 條。HTML 另有約 24 條未歸類（Yume 語言選項等）。

檔案級熱點（優先順序）

JS：forum.js 191、ao3.js 71、cloud.js 66、char-import.js 59、api-error.js 51、archive.js 43、mood.js 40、i18n.js 31、social-moments.js 30、auth.js 29、mcp.js 25、together-bridge.js 24、wiki.js 24、chat-settings.js 23、phone-calendar.js 21、call.js 20、phone-travel.js 19、chat-extras.js 18、phone-message.js 17、profile.js 16。
HTML：ao3.html 64、modals.html 44、forum.html 41、chat.html 38、settings.html 34、cloud.html 33、wb-edit.html 32、together.html 30、chat-settings.html 29、couple.html 23、group-modals.html 22、index.html 19、imessage.html 18、wiki.html 17、archive.html 17、theme.html 16。
2.6 現有 i18n 機制與缺陷（必須先修）
現況

T(k) = LANG[state.lang][k] || LANG.en[k] || k；state.lang 預設 'en'。
applyLang() 只更新 [data-i18n] 的 textContent／input placeholder，並針對 settings、imessage、worldbook、chat、yume 等少數畫面重繪。
Yume 是標竿：HTML 英文 + data-i18n，JS 用 tx(key, 'English fallback')，切換時 window.__yumeOnLangChange(screenId) 重繪。
字典實際有 971 個有效 key：config.js 906 + meeting.js 78 + together-bridge.js 22 + i18n.js 4（重疊後 971）。
目前已使用的 key 參照 628 處（T() + data-i18n），缺 key 只有 3 個：worldbook、helpQ、helpA。
已確認的缺陷（Phase 0 必修）

js/i18n.js:51 renderHelpAccordion() 直接 document.getElementById('helpAccordion').innerHTML = ...，但全站沒有 #helpAccordion → applyLang() 每次都在此拋錯。init 的 try/catch 吞掉錯誤，導致：
語言切換（setLang）實際只寫入 state，畫面不會正確更新；
applyLang() 前半段已把 data-i18n 套用，後半段（seg active、各畫面重繪）永遠不執行。
data-i18n-placeholder 在 meeting.html（5 處）與 together.html（4 處）已使用，但 applyLang 完全沒處理。
screens/home.html:98 使用 data-i18n="worldbook"，字典只有 wordbook（拼字不同），首頁 Worldbook 圖示標籤會顯示原始 key。
js/i18n.js 的 _THEME_TEXT_MAP_ZH 用「英文原文 → 中文」的 runtime DOM 文字替換，是 Theme 專用 hack，與「所有 key 進 LANG」的目標衝突。
api-error.js 用 inline { en, zh } 字典（17 組 × 3 欄位 = 51 條）；meeting.js、together-bridge.js、i18n.js 各自注入 LANG；meeting-core.js、meeting-ui.js、meeting-memory.js、chat-together-invite.js 用 state.lang === 'zh' 三元式；mood.js 用 zh/en 欄位。這些都要統一成 T()。
meeting-memory.js 已有 {turns}/{msgs} 手動 replace，可直接升級為 Tf()；meetingMemWrittenPre/Post 是片段拼接，需改成單一模板。
語言切換只覆蓋少數畫面；63 個 screen id 中 nav 只掛了 32 個重繪 hook，其餘動態畫面切換語言後會保留舊語言。
2.7 明確不處理（Allowlist）
類別	例子	原因
AI System Prompt / 角色指令	prompt.js、meeting-prompt.js、ao3-prompt.js、channel-ai.js、chat-ai.js、yume-ai.js、mcp-core.js 內文	直接影響角色行為與輸出格式
JSON 範例 / Schema	"date":"YYYY-MM-DD"、{ "mood": ... }	解析契約
工具描述（給 LLM 看）	mcp-core.js 的 tool description	非畫面文字
論壇種子人設 / 分區 tone	forum.js DEFAULT_CATEGORIES / DEFAULT_MEMBERS	內容資料；翻譯會改變論壇語氣
心情同義詞 / 記憶停用詞	mood.js MOOD_ALIAS、memory.js 停用詞	中文斷詞/比對邏輯
協定標記	[語音:...]、[表情:...]、[轉賬:...]、【回覆】、【情緒】	訊息解析格式
使用者 / AI 生成內容	聊天記錄、論壇文章、Phone App 生成資料	不是 UI chrome
console.*、註解、CSS 註解	全部	非畫面文字
後端工具結果	functions/_lib/social-link.js 的錯誤字串	回傳給 AI 的 tool result，非直接顯示
品牌 / 專有名詞	Mizu Phone、Yume、AO3、Meeting、Together、iMessage	不翻譯
3. 實作架構與規則
3.1 字典結構與 Key 命名
單一來源：所有 key 只放 js/config.js 的 LANG.en / LANG.zh；刪除 meeting.js、together-bridge.js、i18n.js 的注入 IIFE。
en 為 source of truth：T() 缺 zh 時 fallback 到 en，再 fallback 到 key。
命名規則：
既有 key 不改名（避免大規模 HTML/JS 變更）。
新 key 採 <app><Area><Thing> camelCase，例如 chatCollect、forumPostDeleteTitle、phoneWalletIncome、settingsApiConfig。
已存在的 dotted key（together.*）保留原名。
不放整句英文當 key，也不放中文 key。
config.js 分區：每個 App 一段註解分隔（// ═══ Chat ═══），en/zh 兩塊保持相同順序，方便 diff。
共用詞：優先重用既有 key（cancel、save、delete、send、done、copy、undo 等）；新的共用詞建 common* 前綴。
禁止重複 key：物件字面量重複 key 會靜默覆蓋，檢查工具必須在原始碼層級抓出。
範例：

js


// config.js — LANG.en
// ── Forum ──
forumTabHome: 'Home',
forumTabForum: 'Forum',
forumTabMine: 'Mine',
forumPostDeleteTitle: 'Delete post?',
forumPostDeleteBody: 'This cannot be undone.',
forumPostsCount_one: '{n} post',
forumPostsCount_other: '{n} posts',

// ── LANG.zh ──
forumTabHome: '首页',
forumTabForum: '论坛',
forumTabMine: '我的',
forumPostDeleteTitle: '删除帖子？',
forumPostDeleteBody: '此操作无法撤销。',
forumPostsCount_one: '{n} 篇帖子',
forumPostsCount_other: '{n} 篇帖子',
3.2 i18n Runtime（js/i18n.js）
新增／改寫：

js


function T(k) { return LANG[state.lang]?.[k] || LANG.en[k] || k; }

// 插值：Tf('ao3Chapter', { n: 3, title: '...' })
function Tf(k, vars) {
  var s = T(k);
  if (!vars) return s;
  return s.replace(/\{(\w+)\}/g, function (_, name) {
    return vars[name] != null ? vars[name] : '{' + name + '}';
  });
}

// 複數：en 用 _one/_other；zh 兩個都給同一句
function Tp(k, n, vars) {
  var suffix = Number(n) === 1 ? '_one' : '_other';
  return Tf(k + suffix in LANG.en ? k + suffix : k, Object.assign({ n: n }, vars || {}));
}

function locale() { return state.lang === 'zh' ? 'zh-CN' : 'en-US'; }
function fmtDate(ts, opts) { return new Intl.DateTimeFormat(locale(), opts).format(new Date(ts)); }
function fmtRelative(ts) { /* Intl.RelativeTimeFormat，處理剛剛/分鐘前/小時前/天前 */ }
function joinList(arr) { /* Intl.ListFormat(locale(), {type:'conjunction'}) */ }
applyLang() 改寫重點

每一步獨立 try/catch，不得因單一元素或缺失元素中斷。
支援：
[data-i18n] → textContent
[data-i18n-placeholder] → placeholder
[data-i18n-title] → title
[data-i18n-aria-label] → aria-label
[data-i18n-value] → value（僅 AO3 標籤 chip 1 處）
移除對 #helpAccordion 的無條件呼叫（改為 null guard；若確認該 UI 不存在，直接移除 dead code）。
更新 document.documentElement.lang（en / zh-CN）。
更新語言切換 seg 的 active 狀態。
呼叫所有已註冊的 lang hooks：
js


var _langHooks = [];
function registerLangHook(fn) { if (typeof fn === 'function') _langHooks.push(fn); }
function runLangHooks(screenId) {
  _langHooks.forEach(function (fn) { try { fn(screenId, state.lang); } catch (e) {} });
}
保留 window.__yumeOnLangChange 相容，並讓 Yume 以 registerLangHook 註冊。
缺 key 時（僅 window.__I18N_DEBUG）console.warn('[i18n] missing key', k)，方便抓漏。
移除 applyDataI18n（dead code）與 _THEME_TEXT_MAP_ZH / applyTextI18n（Theme 改 data-i18n 後）。
每條字串的處理 SOP

判斷是否 UI（見 2.7 allowlist）。
決定 key：先找既有 key；沒有才新增。
在 LANG.en / LANG.zh 加入對應值。
HTML：把文字換成英文 + data-i18n（或 data-i18n-placeholder 等）。
JS：T()、Tf()、Tp() 包裝；片段拼接改寫成完整句子模板。
若屬 Prompt/資料：在該行加 // i18n-ignore 或整檔 allowlist。
跑 node tools/i18n-check.js --file <path>、node --check、手動切換語言驗證。
3.3 HTML 撰寫規則
HTML 內預設放英文（避免載入時閃中文），再加 data-i18n。
data-i18n 只能放在沒有子元素的葉節點（避免 textContent 覆蓋掉 <span>/<svg>）；檢查工具會警告有子元素的節點。
巢狀句子拆 key，例如「沒有帳號？<a>去註冊</a>」分成兩個 key。
動態 slot（例如 id="heroApiName" 會被 JS 改寫）不可加 data-i18n，改由 JS 用 T() 設定。
<option> 可用 data-i18n（textContent 有效）；value 顯示文字用 data-i18n-value。
placeholder 用 data-i18n-placeholder，不要只靠 data-i18n 的 fallback。
語言選項（繁體中文/简体中文/日本語）與品牌名保持原文，不加 key。
3.4 動態字串策略（你問的第 3 點）
原則是：永遠翻譯「完整句子」，不要翻譯拼接片段；數字、日期、複數一律交給 formatter。

類型	現況例子	新做法
插值 template	`第 ${n} 頁`、`成功生成 ${n} 篇`	Tf('ao3Page', { page: n })；en: Page {page}、zh: 第 {page} 页
章節標題	【第 ${n} 章：${title}】	Tf('ao3Chapter', { n, title })
數量名詞	' 位成員'、' 個'、' 篇關於 '（共 327 條片段）	合併成完整模板；Tp('chatMemberCount', n) → {n} member(s)
複數	3 messages vs 1 message	Tp + _one / _other；中文兩者同句
相對時間	刚刚、分钟前、小时前、昨天（25 條）	fmtRelative(ts)；Intl.RelativeTimeFormat('zh-CN') / 'en-US'
日期	9月15日、Sep 15（69 條相關）	fmtDate(ts, { month:'short', day:'numeric' })；zh-CN 自動得到 9月15日
星期	wiki.js 的 周日…周六 陣列	Intl.DateTimeFormat(locale(), { weekday:'short' })
載入中	加载中…、正在读取文件…（44 條）	commonLoading、commonReadingFile 等 key
頁碼/進度	第 {n} 頁，共 {total} 頁	Tf('commonPageOf', { page, total })
錯誤 + 詳情	'生成失敗：' + e.message	Tf('ao3GenerateFailed', { error: e.message })
清單串接	items.join('、')	joinList(items)（Intl.ListFormat）
書名/作品名	《${title}》	Tf('ao3WorkTitle', { title })；en 用 “{title}”、zh 用 《{title}》
單位/金額	$1,234、3.5 MB	保留；需要時用 Intl.NumberFormat
動態 HTML	`<div>...中文...</div>`	保留 HTML 結構，只把文字節點換成 T()/Tf()；插入 innerHTML 前先 esc() 使用者資料
明確禁止

不要用 String.replace('中文', ...) 做語言切換。
不要翻譯 [語音:...]、[表情:...]、[轉賬:...]、[圖片:...]、[通話:...]、【回覆】 等協定標記。
不要把使用者資料（角色名、標題、訊息）套進 Tf 後再 escape 兩次。
不要在 Tf 變數中放 HTML；需要粗體/顏色時拆成前後兩個 key 或保留外層 HTML。
3.5 語言切換與畫面重繪
在 i18n.js 建 registerLangHook(fn)；每個 App 檔尾註冊自己的 hook：
js


registerLangHook(function (screenId) {
  if (screenId === 'screen-forum') renderForumAll();
  else if (screenId === 'screen-forum-home') renderForumHome();
});
優先沿用既有 Yume 模式（window.__yumeOnLangChange），其他 App 照抄。
63 個 screen id 需逐一盤點 refresh 函式；沒有 hook 的畫面至少要有 data-i18n，或切換時導回父畫面再進入。
動態彈窗（_showTextInputModal、生成參數 modal 等）若在開啟中被切換語言：
有 data-i18n 的靜態標題會即時更新；
JS 生成的標題／按鈕由 hook 重繪，或保持原語言（列為已知限制，需人工測試確認可接受）。
切換後同步 state.lang、localStorage fallback、document.documentElement.lang。
3.6 既有字典整併清單
來源	key 數	動作
js/config.js	906	保留，補 worldbook，加註解分區
js/meeting.js _add(...)	~78 × en/zh	搬進 config.js，刪除 IIFE
js/together-bridge.js _injectTogetherBridgeI18n	22	搬進 config.js，刪除 IIFE
js/i18n.js _injectScheduleAwareI18n	4	搬進 config.js
js/api-error.js CATALOG inline {en,zh}	51	改成 titleKey/reasonKey/suggestionKey，值放 LANG；保留 CATALOG 結構與對外 API
js/i18n.js _THEME_TEXT_MAP_ZH	31	Theme 畫面改 data-i18n，刪除文字替身 hack
js/mood.js MOOD_KINDS.zh/en	10	顯示改用 T('moodHappy') 等；MOOD_ALIAS 中文同義詞保留
meeting-*.js / chat-together-invite.js 的 state.lang === 'zh'	7 處	改用 Tf()；AI 回覆語言設定不動
整併後 grep -n "LANG\[" js/*.js 應只剩下 T() 的讀取，不再有寫入。

3.7 zh 簡體正規化
現有 906 個 zh 值：180 個偏繁體、126 個偏簡體、600 個中性/ASCII。
決策：全部統一為簡體中文。
做法：
Phase 0 先做一輪「zh 正規化」，逐條改寫 180 個偏繁體值（無 OpenCC 可用，採人工/LLM 改寫 + 逐條 diff 審查）。
新 key 一律寫簡體。
檢查工具 --zh 以「繁體專用字元集」偵測殘留（例如 書、語、這、個、們、來、時、開、關、檔、資、訊、頁、電、話、傳、體、會、發、現、實、東、車、馬、萬、與、為、國、學、點、樣、給、裡、邊、還、進、過、認、識、說、讀、寫、聽、買、賣、錢、價、愛、戀、憶、願、臉、頭）。
標點統一：zh 用全形（，。？！：），en 用半形；中英混排保留半形空格。
品牌、人名、語言名稱（日本語）列入 allowlist。
4. 分階段 Roadmap（你問的第 2 點）
原則：每個 App 的 Toast / alert / confirm 在該 App 階段一起做，不等到最後才全域掃。這樣每次改動都能在該畫面立即驗證，避免最後一次改幾百條 Toast 難以回歸。Phase 8 只做「漏網字串 + 動態格式 + 全域 QA」。

Phase 0 — 地基、字典整併、檢查工具（0.5–1 天）
範圍

js/i18n.js：Tf/Tp/fmtDate/fmtRelative/joinList、registerLangHook、applyLang 重寫、data-i18n-* 支援、null guard、移除 dead code。
js/config.js：整併 meeting/together/schedule 的 104 個 key；補 worldbook；建立 App 分區註解。
js/meeting.js、js/together-bridge.js、js/i18n.js：刪除注入 IIFE。
js/api-error.js：51 條 inline 字典改為 key 參照。
js/mood.js：10 個心情標籤改 T()。
js/i18n.js + screens/theme.html：Theme 31 條 map 改 data-i18n（或先保留 map，但值改由 LANG 提供；建議一次改乾淨）。
新增 tools/i18n-check.js；.wranglerignore 加 tools、tmp。
zh 正規化第一輪（180 條偏繁體值）。
修 screens/home.html:98 的 worldbook key。
交付物

可用的 i18n runtime（語言切換不再拋錯、placeholder/title 可切換）。
單一字典來源（971 key），LANG.en / LANG.zh 對齊。
檢查工具 0 error（允許既有 CJK 以 warning 列出，作為後續 backlog）。
node --check 全綠。
Exit criteria

在 settings 按 EN/CH，當前畫面靜態文字立即更新。
data-i18n-placeholder 在 Meeting/Together 生效。
無 raw key。
Phase 1 — Shell / Auth / Home / Settings / 全域彈窗（0.5–1 天，~150–200 條）
檔案

index.html（登入/註冊 19 條）
screens/settings.html 34、screens/api-edit.html 11、screens/modals.html 44、screens/drawer.html 8、screens/game.html 2、screens/home.html（英文補 key ~35）
js/auth.js 29、js/settings.js 13、js/api.js 2、js/version.js 19、js/ui.js 3、js/init.js 4、js/persist.js 2、js/home.js 1、js/screen-loader.js 4（多為 console，保留）
重點

登入/註冊表單、錯誤訊息、auth 流程 toast。
Settings 全部列項、語言切換器、危險區域、版本頁（含更新確認彈窗）、API 編輯器。
全域 modals（語音、轉賬、圖片、貼圖等）與 drawer。
Home 的 app 圖示標籤與 widget 文案（目前多為英文，補 key 以支援 zh）。
Exit criteria：登入到首頁、Settings、版本頁、所有全域 modal 在 en/zh 下都正確；切換語言即時更新。

Phase 2 — Chat / iMessage（1–1.5 天，~300–350 條）
檔案

HTML：chat.html 38、imessage.html 18、group-modals.html 22、chat-settings.html 29、char-edit.html 11、mask-edit.html 9
JS：chat-settings.js 23、chat-extras.js 18、chat-actions.js 15、chat-bubbles.js 8、characters.js 10、profile.js 16、bubble-menu.js 6、char-import.js 59、chat-config.js、chat-render.js、chat-together-invite.js、chat-parse.js
所有 chat 相關 toast/alert/confirm（含長按選單、撤回、刪除、群組管理、貼圖、語音、轉賬）。
重點

char-import.js 的 59 條大量是 JS 內建 HTML modal（取消/解析/直接導入/僅解析/解析並補全…），可整段改為 key。
聊天室選單（收藏、刪除、記憶設定、聊天設定、角色設定、信息收藏、群管理、表情包、電話、重回）。
iMessage 的篩選、排序、空狀態、面具管理、角色編輯。
註冊 __chatOnLangChange，重繪 chat 列表、bubble menu、char list。
Exit criteria：聊天室所有按鈕、選單、空狀態、Toast 在 en/zh 正確；不影響訊息解析與既有聊天記錄。

Phase 3 — Meeting（0.5 天，少量 UI + 78 key 整併）
範圍

meeting.html（已 73 個 data-i18n，補齊剩餘）、meeting-ui.js、meeting-chat.js、meeting-memory.js、meeting.js。
把 meetingMemWrittenPre/Post 片段改成 Tf('meetingMemWritten', { n })。
mtgFormatDate / mtgFormatDateTime 改用 fmtDate（zh 由 Intl 產生 9月15日）。
確認 meetingEndMsg 的 {turns}/{msgs} 由 Tf 處理。
註冊 __meetingOnLangChange。
Exit criteria：Meeting 所有畫面（列表、建立、設定、管理、寫作）en/zh 無 raw key；日期格式正確。

Phase 4 — AO3（1 天，~150 條）
檔案

screens/ao3.html 64、js/ao3.js 71、js/ao3-chat-bridge.js 16。
不動 js/ao3-prompt.js。
重點

四個 tab（Discover / Library / Zones / Me）、生成表單、作品卡、詳情/閱讀器、留言、個人頁、分享到聊天室。
AO3 的 《》 書名、章節標題、時間顯示（刚刚/分鐘前）改用 Tf + fmtRelative。
生成中的 loading、成功/失敗 toast。
Exit criteria：AO3 全流程 en/zh 正確；AI 生成 prompt 與解析格式不變。

Phase 5 — Forum（1–1.5 天，~200–230 條）
檔案

screens/forum.html 41、js/forum.js 191（其中約 60 條種子/NPC/Prompt 保留）。
重點

首頁/論壇/我的、分區、帖子列表、帖子詳情、留言、發文編輯器、生成彈窗、個人資料、篩選/排序、刪除確認、Toast。
內建分區名稱（水區/角色專版/同人版/日常）在顯示層用 T('forumBoardWater') 映射；已存在的使用者資料不改寫。
DEFAULT_MEMBERS、DEFAULT_CATEGORIES.tone、AI 生成 flavor 文字保留中文（加 // i18n-ignore）。
註冊 __forumOnLangChange。
Exit criteria：Forum 全部 chrome en/zh 正確；既有帖子/分區資料不被改寫。

Phase 6 — Phone（1–1.5 天，~150–170 條）
檔案

screens/phone.html、screens/phone-message.html；js/phone.js、js/phone-context.js、js/phone-app-utils.js、js/phone-detail.js、30 個 phone-*.js。
不動 各 App 內的 AI prompt 區塊（phone-calendar.js、phone-notes.js、phone-shopping.js 等）。
重點

30 個 App 逐一檢查：標題、按鈕、空狀態、詳情頁、Toast、日期/金額格式。
目前多數標籤已是英文（Transaction、Category、Status…），主要是殘留中文（收入/支出/已完成/交易明細/內心想法…）。
phone-calendar、phone-wallet、phone-travel、phone-message 是熱點。
註冊 __phoneOnLangChange，記住目前開啟的 App 並重繪。
Exit criteria：30 個 App 在 en 無中文；zh 可切換；Phone 資料與 AI 生成流程不變。

Phase 7 — 其餘 App（1.5–2 天，~350–450 條）
依序：

Call：call.js 20、call-screen.html 8、meeting 通話相關。
Archive：archive.js 43、archive.html 17（匯出/匯入/清除確認、資料分類）。
Cloud：cloud.js 66、cloud.html 33（URL/Key 驗證、上傳/下載錯誤、RLS 提示）。
Together：together.js、together.html 30（字典已整併；剩 UI 與場景模板句）。
Social / Couple：social-moments.js 30、social-groups.js、couple.html 23。
Wiki / Worldbook：wiki.js 24、wiki.html 17、worldbook、wb-edit 32（資料 alias 保留）。
MCP：mcp.js 25、mcp.html 3（工具列表 UI；mcp-core.js prompt 保留）。
Memory / Mood：memory 畫面、mood.js 40（心情標籤已 key 化，剩 UI）。
Theme：theme.js 13、theme.html 16（移除 text map 後的驗證）。
Channel / Shop / Plaza：channel.js/html、shop.js/html、plaza。
每個 App 都要註冊自己的 __<app>OnLangChange。

Phase 8 — 全域收尾與 QA（1 天）
全站 Toast/alert/confirm 最終掃描（原始 105/14/3 條；確認 0 殘留）。
日期/相對時間/載入中/頁碼/清單串接等動態格式全站統一。
node tools/i18n-check.js --strict 0 error。
zh 簡體正規化複查（0 繁體字）。
Prompt / 資料 diff 審查（確認 0 改動）。
63 screen × 2 語言手動矩陣；語言切換、重新載入、PWA 離線、iOS 安全區。
量測 config.js 大小與首屏載入時間。
更新 version.json、清 SW 快取、部署（deploy.bat / wrangler）。
補一份 docs/i18n-guide.md（key 命名、新增字串 SOP、檢查指令）。
5. 檢查工具與測試
5.1 tools/i18n-check.js（新檔，零依賴 Node）
模式：

bash


node tools/i18n-check.js            # 全部檢查
node tools/i18n-check.js --keys     # key 對齊、缺 key、重複、空值、placeholder
node tools/i18n-check.js --cjk      # 掃 JS/HTML 的 CJK UI 殘留（含 allowlist）
node tools/i18n-check.js --zh       # 偵測 LANG.zh 繁體字
node tools/i18n-check.js --report   # 依檔案輸出待處理清單（給人看）
node tools/i18n-check.js --file js/forum.js
檢查內容：

LANG.en / LANG.zh key 數一致、無空值、無重複 key（原始碼層級）。
所有 T('key')、Tf('key')、Tp('key')、data-i18n*="key" 的 key 都存在；Tp 檢查 _one/_other。
en/zh 同一 key 的 {var} 集合一致。
data-i18n 元素不得有子元素（warning）。
JS CJK 殘留：排除註解、console、allowlist 檔案、// i18n-ignore 行、協定標記、單字資料。
HTML CJK 殘留：排除 <style>/<script>/<!-- -->，允許品牌與語言名稱。
--strict 下 warning 也視為失敗。
5.2 靜態檢查
bash


Get-ChildItem js -Filter *.js | ForEach-Object { node --check $_.FullName }
5.3 手動測試矩陣
63 個 screen id × {en, zh}：
靜態文字、placeholder、title、空狀態、錯誤訊息、Toast。
在該畫面切換語言 → 內容立即更新且不丟失表單輸入。
彈窗：語音、轉賬、圖片、貼圖、生成參數、刪除確認、版本更新。
流程 smoke test：登入 → 首頁 → Chat 發訊 → Meeting 建立/結束 → AO3 生成 → Forum 發文 → Phone 3 個 App → Together → Cloud 備份。
重新整理後語言保持；PWA 快取更新後仍正確。
iOS/手機寬度 375px 無破版（英文通常較長，需檢查按鈕換行）。
5.4 每階段 Gate
node --check 全綠。
node tools/i18n-check.js --file <本階段檔案> 0 error。
本階段畫面 en/zh 手動切換通過。
git diff 只含 UI/字典，不含 Prompt/資料。
6. 風險與緩解
風險	影響	緩解
誤翻 AI Prompt / JSON 範例	角色行為、輸出解析損壞	檔案 allowlist + // i18n-ignore + 每階段 git diff 審查；Prompt 檔禁止出現在 diff
翻譯拼接片段導致英文語序錯誤	文案不通順、數字位置錯	一律改成完整句子 + {var}；禁止 ' 位成員' 這類片段 key
缺 key 顯示原始字串	UI 出現 forumPostDeleteTitle	檢查工具 + T() fallback en + debug 模式 warn
applyLang 重繪造成表單/滾動狀態丟失	使用者體驗	hook 內只重繪內容區、保留 input value；逐一測試
zh 簡體轉換錯誤	文案錯字	180 條逐條 diff 審查 + 繁體字檢查器 + 人工抽樣
config.js 變大拖慢首屏	載入變慢	量測 raw/gzip；值保持精簡；必要時壓縮字典（仍保留在 config.js）
Service Worker 快取舊檔	使用者看到舊版	部署時更新 version.json、走版本頁清快取流程、必要時改 cache 策略
既有中文資料（論壇分區、Phone 生成內容）	切到 en 仍見中文	視為內容不翻譯；內建分區名稱只在顯示層映射
meeting-ui.js 檔頭註解 mojibake	編輯時可能擴大亂碼	只改字串、不動註解；統一 UTF-8 儲存
語言切換時開啟中的動態 modal	標題不變	優先 hook 重繪；無法重繪者列為已知限制並記錄
7. 工作量估算
階段	內容	估時（人工等效）
Phase 0	地基 + 字典整併 + 工具 + zh 正規化	0.5–1 天
Phase 1	Shell / Auth / Settings / Modals	0.5–1 天
Phase 2	Chat / iMessage	1–1.5 天
Phase 3	Meeting	0.5 天
Phase 4	AO3	1 天
Phase 5	Forum	1–1.5 天
Phase 6	Phone（30 App）	1–1.5 天
Phase 7	其餘 App	1.5–2 天
Phase 8	收尾 + QA + 部署	1 天
合計		8–11 個工作天
以本 Agent 執行，預估 10–16 個實作回合（每回合一個 Phase 或半個 Phase），每回合結尾跑檢查與回報。

8. 已確認的決策與假設
8.1 你已確認
LANG.zh 全部統一為簡體中文。
只做 UI；AI Prompt、工具描述、JSON 範例、論壇 NPC 人設維持中文。
完整雙語：所有靜態文字都要有 key，包含目前全英文的畫面。
8.2 本計劃的假設
只支援 en / zh 兩種 UI 語言，不新增語言。
保留原生 alert / confirm 樣式，只翻譯文字。
品牌名（Mizu Phone、Yume、AO3、Meeting、Together、iMessage）不翻譯。
使用者資料、AI 生成內容、既有 localStorage/IDB 資料不改寫。
後端 functions/_lib/social-link.js 回傳給 AI 的錯誤字串不在本次範圍；若日後直接顯示於 UI，再以前端 error code 映射。
不改 .bak、.py 輔助檔、worker/、supabase/。
沿用現有部署流程（deploy.bat → wrangler pages deploy），不引入 bundler。
註解維持原樣（可保留中文），本次只處理「會被使用者看到的文字」。
開發以 Node（已內建於環境）執行檢查工具，不需 npm install。
9. 交付物
js/config.js：LANG.en / LANG.zh 完整字典（約 2,300–2,400 key，zh 全簡體）。
js/i18n.js：T/Tf/Tp、applyLang 重寫、registerLangHook、日期/相對時間/清單 formatter。
約 40 個 JS 檔、30 個 HTML 檔的 UI 字串 key 化。
tools/i18n-check.js（+ 可選 --report 輸出）。
每階段 QA 結果與最終 docs/i18n-guide.md。
一份最終盤點對照表：修改前 / 修改後的中文檔案數、字串數、字典 key 數。
部署版本號更新與清快取說明。
10. 下一步
請確認此 Roadmap。確認後我會從 Phase 0 開始實作：

先建立 tools/i18n-check.js 與 i18n runtime（不動畫面文案）。
整併 971 個既有 key，修掉 applyLang 崩潰、worldbook 缺 key、data-i18n-placeholder 三個問題。
產出第一份「CJK 殘留清單」報告，再依 Phase 1 → 8 逐段遷移。