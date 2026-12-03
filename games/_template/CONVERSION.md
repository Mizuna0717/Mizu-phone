# 遊戲轉換清單（從獨立 HTML → Game Hub）

> 目標：15–60 分鐘內把一款 standalone 遊戲接進 App，且不把 API Key 帶進來。

## 1. 檔案

- [ ] 存成 `games/<id>.html`，**單檔自包含**（CSS/JS 內嵌）。
- [ ] 圖片用 `/images/...` 或 data URI；不要用 `../`。
- [ ] 保留 `<meta name="viewport">`。
- [ ] `body` 不要 `display:flex; align-items:center` 或固定 `100vh`；改成滿版容器＋內部捲動。
- [ ] 頁面最上方預留 `calc(env(safe-area-inset-top,0px) + 62px)`，避免被 host 膠囊列遮住。

## 2. 資料來源

- [ ] 刪掉自帶的 API URL / Key / Model 輸入與 `fetchModels`。
- [ ] 姓名 / 人設欄位改成唯讀「來源 chips」，資料從：
      `MizuHost.boot.context.user` / `.character` / `.mask` / `.worldbook` / `.api`。
- [ ] 需要重新讀取時用 `MizuHost.getContext()`（回傳 Promise）。
- [ ] 沒有角色時提供 fallback 名稱（例如「伴侶 / Partner」），不要空白。

## 3. AI

- [ ] 所有 `fetch(.../chat/completions)` → `MizuHost.chat(messages, opts)`。
- [ ] 需要 JSON 時用 `MizuHost.chatJSON(messages, opts)`。
- [ ] 系統提示用 `context.character.personaBlock` + `context.user.personaBlock` +
      `context.worldbook.text` + 遊戲自己的指令。
- [ ] 錯誤只顯示訊息、不要 alert；長時間操作呼叫 `MizuHost.busy(true/false)`。

## 4. 儲存

- [ ] 直接沿用 `localStorage`（runtime 已 shim），或改用 `MizuHost.save/load`。
- [ ] 確認 key 有遊戲前綴（例如 `quiz_style`），避免不同遊戲撞名。
- [ ] 歷史紀錄**不可**包含 apiKey / apiUrl / model 以外的敏感資料，且要限制筆數與長度。
- [ ] 大型成品（HTML）改用 `permissions:['artifacts']` + `artifact.*`。

## 5. 樣式（黑白灰極簡 + 膠囊）

- [ ] 移除 `backdrop-filter`、漸層、大陰影、`2.8rem` 這類圓角。
- [ ] 顏色改用 `var(--mz-text)` / `var(--mz-text-3)` / `var(--mz-surface)` / `var(--mz-line)`。
- [ ] 按鈕 / 輸入框 / chip 用 `999px` 膠囊；卡片 14–20px。
- [ ] 主按鈕黑底白字、次按鈕 `--mz-chip` 底。
- [ ] 盡量重用 `game-theme.css` 的 `.mz-card`、`.mz-btn`、`.mz-input`、`.mz-textarea`、`.mz-pill`、`.mz-score`。
- [ ] Emoji 圖示改成線性 SVG 或純文字。

## 6. i18n

- [ ] 靜態文字加 `data-i18n="gameXxx"`（葉節點）。
- [ ] 動態文字改 `MizuHost.t('gameXxx', {...})`。
- [ ] `MizuHost.onLangChange(applyI18n)` 重新套用。
- [ ] 在 `js/config.js` 的 `LANG.en` / `LANG.zh` 補齊同一批 key。
- [ ] catalog 的 `i18nKeys` 補上 JS 內動態用到的 key。

## 7. 安全

- [ ] `grep -n "sk-\|apiKey\|api_key" games/<id>.html` 應為空。
- [ ] 所有 `innerHTML` 插值都 escape。
- [ ] 不使用 `window.open` / `target="_blank"` / `top.location`。

## 8. 收尾

- [ ] 在 `js/game-catalog.js` 新增一筆（id/file/titleKey/descKey/icon/tags/options）。
- [ ] `node --check`（若有拆檔）＋ `node tools/i18n-check.js --keys`。
- [ ] 在真實手機上跑一次：開局、AI 回覆、切語言、關閉再開、換角色／面具。
