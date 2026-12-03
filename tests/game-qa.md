# Game Hub 手動驗收清單

> 自動測試見 `tests/game-*-test.js`；這份是**要在真實瀏覽器 / 手機上做**的檢查。
> 建議順序：桌機 Chrome → iPhone Safari（或 iOS PWA）。

## A. 入口與 Hub

- [ ] Home 點 Game：**不再**出現「功能暫未開發完成」彈窗，直接進 Hub。
- [ ] Hub 顯示 hero、分類 chips、遊戲卡片（icon/標題/說明/tag）。
- [ ] 玩過一次後，Hub 出現「最近玩過」chips，且排序最新在前。
- [ ] 切換語言（en/zh）：nav 標題、large title、hero、分類、卡片、空狀態全部即時更新。

## B. 設定面板

- [ ] 點卡片 → 底部滑入面板；grabber/標題/icon 正常，遮罩可點擊關閉。
- [ ] 世界書：勾選/取消即時反映；預設勾選「角色綁定 + 全域」。
- [ ] 角色：可選「不指定」；選不同角色後，面具列表仍在、來源 chips 更新。
- [ ] 面具：預設「目前面具」；可選「不指定」；選具體面具後 chips 更新。
- [ ] API：預設「跟隨 Main」並顯示實際 API 名稱；可指定特定 API。
- [ ] 沒有 API 時：開始鈕禁用＋警示文案；「取消」可正常關閉。
- [ ] 沒有角色／世界書／面具：顯示空狀態，不報錯。
- [ ] 把 preset 指向的角色刪掉後再開面板：自動剔除並提示「部分選項已失效」。

## C. 遊戲內（情侶問答）

- [ ] 開始後 iframe 載入，無 console error；host 膠囊列（返回／標題／重設／設定）在最上層。
- [ ] 來源 chips 顯示角色／面具／世界書／API 模型，與面板選擇一致。
- [ ] 題數／題庫選擇生效；自訂題庫可上傳 txt、儲存、重開後還在。
- [ ] 人設生成：可產生題目、可編輯、可保存、可重新生成。
- [ ] 提交答案後，伴侶回答＋評價＋狀態條（心聲／好感度／心跳／占有欲）出現。
- [ ] AI 失敗（拔網路/填錯 API）時：遊戲內顯示錯誤，不白屏；可再提交。
- [ ] **錯誤卡片**：用錯 key 或錯模型提交 → 遊戲 Stage 之上出現全域 API 錯誤卡片，含 HTTP 狀態、code、raw detail；同時下層有 friendly 訊息。
- [ ] **不重複**：連續失敗不會堆疊多張卡；重試成功不彈卡。
- [ ] **重試**：刻意用會回 429 的 API → console 出現 `[game-chat] retry: rate`，成功後不彈卡。
- [ ] Console 的 `[game-chat] failed` 有 apiId / model / via / promptChars / status / body，且沒有 key。
- [ ] 換一題：有答案時跳確認框（膠囊樣式），確認後清空。
- [ ] 完成頁：總覽、三項評分、第三方總結；「重新開始」「返回設置」正常。
- [ ] 歷史：可載入設定、展開詳情、刪除；重開遊戲後歷史仍在。
- [ ] **安全**：DevTools 搜 `sk-`／`api-key`／`apiKey`，在 iframe DOM、srcdoc、localStorage 皆不應出現。

## C2. 遊戲內（HTML 生成器）

- [ ] 輸入指令按「生成」：出現進度、完成後自動切到 Preview，程式碼同步出現在 Code tab。
- [ ] Preview 在巢狀 sandbox 中執行；生成的頁面可操作、可滾動。
- [ ] 「追加指令」可基於目前頁面改版（回傳整份 HTML），完成後預覽更新。
- [ ] Code tab 可手動編輯並「套用代碼」，預覽立即更新。
- [ ] 複製、下載（`mizu-page.html`）、放大／縮小（覆蓋整個 iframe 畫面）正常。
- [ ] 生成頁面測試 AI：請 AI 生成一個會呼叫 `window.MizuHost.chat()` 的頁面，確認可回覆。
- [ ] 生成頁面若自己寫 `fetch('/chat/completions')`：Network 面板**不應**出現直打 provider 的請求；結果仍可回覆；console 有 `[game-fetch] intercepted`。
- [ ] 生成頁的 `stream: true` 請求：回 400 並提示改用 `MizuHost.chat()`，不會直打上游。
- [ ] 生成頁使用 `localStorage` 不會讓整個預覽崩潰（記憶體版 shim）。
- [ ] 「已保存頁面」：生成後自動入列；載入、刪除正常；重開遊戲後清單還在。
- [ ] **安全**：生成頁的 DOM／srcdoc 內沒有 API key、沒有 `__API_CONFIG__`；`allow-same-origin` 不存在。
- [ ] API 失敗時：顯示 `生成失敗：…`，不白屏；可重試。
- [ ] 切換語言：按鈕、提示、空狀態、歷史清單動作即時更新。

## D. 語言 / 帳號 / 生命週期

- [ ] 遊戲進行中切 en→zh：host 膠囊列、遊戲內按鈕與標籤即時切換（進行中的題目不會被重置）。
- [ ] 帳號 A 玩過、切到帳號 B：Hub 的最近遊玩、prefs、歷史不應沿用 A。
- [ ] 遊戲中按 host 返回 → 確認框 → 離開；iframe 被移除（DevTools Elements 內不再有 `#gameStageFrame`）。
- [ ] 重複開／關 10 次：記憶體沒有明顯累積、console 沒有殘留 timer 錯誤。
- [ ] 遊戲中切到 Home（用系統返回或導航）→ stage 自動關閉，回來時 Hub 正常。
- [ ] 在 iframe 內輸入時，iOS 鍵盤彈起不遮住輸入框；收起後版面復原。

## E. 部署 / 快取

- [ ] 改版後重新整理：遊戲 HTML、runtime、theme 都拿到新檔（不是舊快取）。
- [ ] 離線／飛航模式：已快取的遊戲可開；未快取顯示錯誤面板＋重試。
- [ ] `version.json` 更新後，舊分頁按「更新」可正常載入新版遊戲。

## F. 已知限制（可接受）

- App 沒有 History API，Android 實體返回鍵不會關閉遊戲 Stage；請用 host 膠囊列的返回。
- 遊戲內 `localStorage` 是宿主快照 shim，上限 32KB；超過時靜默失敗（歷史會自動降級）。
