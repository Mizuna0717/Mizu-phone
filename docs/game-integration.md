# Game Hub：獨立 HTML 遊戲整合指南

> 適用於 `screen-game`（Home 上的 Game App）與 `games/` 目錄。
> 遊戲本體是「單檔自包含 HTML」，由 Game Hub 以 **sandbox iframe + srcdoc** 執行；
> 世界書／角色／面具／API 由宿主組裝後注入，遊戲本身拿不到 API Key。

---

## 1. 運作方式

```
Home → Game Hub（screens/game.html + js/game.js）
        ├─ 設定面板（世界書／角色／面具／API／遊戲選項）
        └─ Stage
             └─ iframe sandbox="allow-scripts allow-forms allow-downloads allow-modals"
                  srcdoc = [game-theme.css] + [boot JSON] + [game-runtime.js] + 遊戲原始 HTML
```

- `js/game-catalog.js`：遊戲目錄（新增遊戲只改這裡）。
- `js/game.js`：Hub、設定面板、context 組裝、啟動/關閉。
- `js/game-bridge.js`：父頁 postMessage 路由（純邏輯、可被 node 測試）。
- `games/runtime/game-runtime.js`：注入 iframe 的 `MizuHost` 與 `localStorage` shim。
- `games/runtime/game-theme.css`：注入 iframe 的共用皮膚 tokens/元件。

**版本戳**：遊戲 HTML、runtime、theme 都由父頁以 `?v=<version.json current>` fetch 後內嵌，
不依賴 iframe 內的 `<link>/<script src>`，避免 Service Worker 舊快取。

---

## 2. 新增一款遊戲

1. 把 HTML 放進 `games/<id>.html`（單檔、CSS/JS 內嵌）。
2. 在 `js/game-catalog.js` 的 `GAME_CATALOG` 加一筆：
   ```js
   {
     id: 'my-game',
     file: 'games/my-game.html',
     titleKey: 'gameMyTitle',
     descKey: 'gameMyDesc',
     icon: '<path d="..."/>',            // viewBox 0 0 32 32，stroke=currentColor
     tags: ['ai'], tagKeys: ['gameTagAI'],
     requiresApi: true,
     permissions: [],                    // 需要存大型成品才加 'artifacts'
     options: [],                        // { key,type,min,max,default,labelKey,choices? }
     i18nKeys: []                        // JS 內動態 t('key') 用到的 key
   }
   ```
3. 在 `js/config.js` 的 `LANG.en` / `LANG.zh` 補 `titleKey`、`descKey`、`i18nKeys`、選項 label 等
   （兩邊 key 必須一致；`node tools/i18n-check.js --keys` 會檢查）。
4. 用 `games/_template/game-template.html` 起手，照下面的 `MizuHost` API 接資料。

---

## 3. 執行環境限制（sandbox）

| 限制 | 影響 | 解法 |
|---|---|---|
| 沒有 `allow-same-origin` | 拿不到父頁 `state`／DOM、真實 `localStorage` 不可用 | 用 `MizuHost`（該檔已把 `localStorage` 換成快照 shim） |
| 不能開新視窗／導航父頁 | `window.open`、`target=_blank` 被擋 | 需要「下載」用 `allow-downloads`；其他改在遊戲內呈現 |
| `alert/confirm/prompt` 體驗差 | 原生彈窗樣式不一致 | 用 `MizuHost.confirm({title,text,ok,cancel})`（回傳 Promise） |
| 相對路徑 | `srcdoc` 的 base 是父頁 URL | 圖片請用 `/images/...` 或 data URI；不要用 `../` |

技術驗證（Phase 0）請在真實裝置上確認：

1. sandbox + srcdoc 下 `parent.postMessage` 可通（已由 runtime 的 `ready` 驗證）。
2. `localStorage` 覆寫有效（runtime 已用 `Object.defineProperty`；若失效會在 console 警告）。
3. `MizuHost.confirm` 可開啟（自繪，不依賴原生 modal）。
4. `/images/...` 於 iframe 內可載入。
5. iOS Safari：鍵盤彈起、底部安全區、host 膠囊列不遮住內容。

---

## 4. MizuHost API

所有 API 都在注入的 runtime 中，遊戲腳本直接使用 `window.MizuHost`。

```js
MizuHost.boot            // { gameId, lang, context, options, storage, i18n, limits }
MizuHost.t(key, vars)    // 同步取字串（{n} 插值）
MizuHost.applyI18n(root) // 套用 [data-i18n]/[data-i18n-placeholder]/[data-i18n-title]/[data-i18n-value]
MizuHost.onLangChange(fn)
MizuHost.chat(messages, opts)     // Promise<string>；messages 可為字串或 [{role,content}]
MizuHost.chatJSON(messages, opts) // Promise<object>；容錯去 ```json 圍欄、失敗重試一次
MizuHost.getContext()             // Promise<context>；重新讀當前角色／面具／世界書
MizuHost.save(key, value)         // Promise；寫入該帳號 × 該遊戲的 kv（上限 32KB）
MizuHost.load(key) / remove(key) / keys()
MizuHost.toast(text)              // 交給 App 的底部膠囊 toast
MizuHost.busy(true/false)         // Stage 膠囊列顯示「AI 正在思考」小點
MizuHost.confirm({title,text,ok,cancel}) // Promise<boolean>
MizuHost.close()                  // 關閉遊戲並回到 Hub
```

### boot.context

```json
{
  "user":      { "name": "", "persona": "", "avatar": null, "personaBlock": "[User Identity]..." },
  "character": { "id": "", "name": "", "avatar": null, "personaBlock": "[Character Profile]..." },
  "mask":      { "id": "", "name": "", "persona": "", "avatar": null },
  "worldbook": { "ids": [], "names": [], "text": "[World Setting]...（上限 8000 字）" },
  "api":       { "id": "", "name": "", "model": "", "temperature": 0.8 }
}
```

- `api` **不含 key**；所有 AI 呼叫都由父頁用 `sendChat` 代打。
- 世界書與角色人設都有長度上限，超出會截斷並標記 `…[truncated]`。
- 世界書文字以「面板實際勾選的清單」為準（不受角色 `worldbookIds` 過濾）；沒勾就不注入。

### 錯誤處理與重試（v2）

- `MizuHost.chat()` 失敗時 reject 的 `Error` 會帶：
  ```js
  err.message   // friendly 文字（可直接顯示）
  err.apiError  // { key, status, code, type, detail, endpoint, apiLabel }
  err.notified  // true = App 已彈出全域 API 錯誤卡片
  ```
- 父頁（`js/game.js` `_gameChat`）會自動重試，順序如下（每種最多一次、最多 3 次嘗試）：
  1. `429` / rate limit → 等 1.2 秒重試。
  2. 400/422 內文提到 `max_tokens` / `max_completion_tokens` / unsupported parameter → 拿掉 `maxTokens` 重試。
  3. 400/422 內文提到 role/system 不支援 → 把 system 併入 user 重試。
  4. 400/413/422 內文提到 context/token length，或 prompt 超過 12000 字 → 截斷最大訊息到約 6000 字重試。
- 重試成功**不會**彈卡；全部失敗才呼叫一次 `ApiError.notify()`，卡片會顯示在遊戲 Stage 之上（`#apiErrorModal`，z-index 30000）。
- 遊戲端建議：顯示 `err.message`，不要自己再 toast；詳情交給卡片。
- Console 會印出 `[game-chat] failed`（gameId / apiId / model / via / promptChars / status / code / endpoint / message / body），**不含 API key**。

### 直接 fetch 攔截（讓舊式／生成頁面也能用）

- `games/runtime/game-runtime.js` 會覆寫 `window.fetch`：
  - 只攔截 URL 含 `/chat/completions` 或 `/completions` 且 body 有 `messages` 的請求；
  - 轉給 `MizuHost.chat()`，回傳合成的 OpenAI 格式 `Response`（`choices[0].message.content`，同時附 `choices[0].text`）；
  - **不轉發任何 `Authorization` / key**；
  - `stream: true` 目前不支援，會回 400 並提示改用 `MizuHost.chat()`；
  - 其他 URL 照常 passthrough。
- HTML 生成器的預覽頁也會注入同樣的 shim，並補一個記憶體版 `localStorage`；生成的頁面若自己寫 `fetch('/chat/completions')`，不會再直打上游。
- `XMLHttpRequest` 不在攔截範圍（文件限制）。

---

## 5. 儲存

- 遊戲端直接使用 `localStorage.setItem/getItem`：runtime 已把它換成
  「boot 快照 + 寫穿宿主」的 shim，key 會存在該帳號 × 該遊戲的 `state.gameHub.games[gameId].kv`。
- 上限 32KB；超過時 `MizuHost.save` 會拒絕，`localStorage.setItem` 會靜默失敗（仍可用記憶體版）。
- 大型成品（例如生成的 HTML）用 `permissions: ['artifacts']` 的
  `artifact.save/load/list/remove`，實際存在 `AI_DB` 的 media store（≤2MB／筆）。
- 舊版 standalone 遊戲的 key（`app_preset`、`quiz_history`…）由 `js/game.js` 的
  `migrateLegacyForGame()` 一次性遷移，**API key 一律不遷移**。

### 生成器類遊戲（`games/html-studio.html`）

- 需要 `permissions: ['artifacts']`，才有 `MizuHost.artifact.*`：
  - `save(name, html)` → `{ key }`（存 `AI_DB` media，`kind:'game-artifact'`，≤2MB／筆）
  - `load(key)` → HTML 字串
  - `list()` → `[{ key, name }]`
  - `remove(key)`
- 生成的頁面本身也是「不可信 HTML」，一律放在**巢狀 sandbox iframe**（`srcdoc`）裡預覽；
  不注入 API key，也不放 `__API_CONFIG__`。
- Studio 會往生成頁注入一個小小的 `window.MizuHost`：
  - `boot.context`（user / character / mask / worldbook，無 API）
  - `chat(messages, opts)` → 以 `postMessage` 轉給 Studio，再由 Studio 呼叫宿主的 `MizuHost.chat`
  - `toast(text)`
  - Studio 只接受 `event.source === previewFrame.contentWindow` 的訊息。
- 生成頁若要保存資料，請留在記憶體；sandbox 內沒有可用的持久化儲存（Studio 的成品由宿主保存）。

---

## 6. i18n

- 靜態文字：`<button data-i18n="gameXxx">中文</button>`（葉節點，不能包子元素）。
- 動態文字：`MizuHost.t('gameXxx', { n: 3 })`。
- 語言切換：`MizuHost.onLangChange(applyI18n)`。
- boot.i18n 只包含「這款遊戲 HTML 出現的 data-i18n key + catalog.i18nKeys」，
  不整包傳字典。
- 新增 key 後跑：
  ```bash
  node tools/i18n-check.js --keys
  node tools/i18n-check.js --file games/my-game.html
  ```

---

## 7. 安全規則（勿破壞）

1. 不要在遊戲內硬編碼 API URL/Key、也不要把 key 寫進檔案或歷史紀錄。
2. sandbox 不要加 `allow-same-origin`、`allow-top-navigation`、`allow-popups`。
3. 所有 `innerHTML` 插值都要 escape（使用者輸入、AI 回覆）。
4. 不要把整包 `state`（尤其 `apis[].key`）送進 iframe。
5. 不要用 `document.write` 覆寫整頁。

---

## 8. 測試

```bash
node --check js/game.js js/game-bridge.js js/game-catalog.js
node tests/game-catalog-test.js
node tests/game-context-test.js
node tests/game-bridge-test.js
node tests/game-chat-retry-test.js
node tests/game-runtime-test.js
node tests/game-studio-test.js
node tools/i18n-check.js --keys
```

手動驗收清單見 `tests/game-qa.md`。
