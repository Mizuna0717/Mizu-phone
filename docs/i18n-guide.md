# Mizu Phone i18n 指南（key 命名 · 新增字串 SOP · 檢查指令）

> 適用於本專案的全站 UI 英文化（en）與簡體中文（zh）雙語字典。
> 字典單一來源：`js/config.js` 的 `LANG.en` / `LANG.zh`。

---

## 1. 檔案與職責

| 檔案 | 職責 |
|---|---|
| `js/config.js` | `LANG.en` / `LANG.zh` 字典（唯一來源） |
| `js/i18n.js` | `T()` / `Tf()` / `Tp()`、`applyLang()`、`registerLangHook()` |
| `tools/i18n-check.js` | 靜態檢查：key 對齊、缺 key、重複、placeholder、CJK 殘留、zh 繁體字 |
| `tools/i18n-auto.js` | 自動化：scan / plan / 字典寫入 / en·zh 套用 / JS 改寫 / HTML 改寫 |
| `tools/i18n-lib.js` | 共用 tokenizer、allowlist、key 產生、字典插入、驗證 |

---

## 2. 指令速查

### 2.1 檢查

```bash
node tools/i18n-check.js              # 全部檢查
node tools/i18n-check.js --keys       # key 對齊 / 缺 key / 重複 / placeholder
node tools/i18n-check.js --cjk        # JS/HTML 的 CJK 殘留（warning）
node tools/i18n-check.js --zh         # LANG.zh 繁體字（warning）
node tools/i18n-check.js --strict     # warning 也視為失敗
node tools/i18n-check.js --file js/forum.js
```

### 2.2 掃描（唯讀）

```bash
node tools/i18n-auto.js --scan              # 全站掃描 → tmp/i18n-scan-report.md
node tools/i18n-auto.js --scan --file js/forum.js
node tools/i18n-auto.js --scan --json
```

### 2.3 字典（key 產生 / en·zh 套用）

```bash
node tools/i18n-auto.js --plan                    # 預覽將新增的 key（不寫檔）
node tools/i18n-auto.js --apply --dict-only       # 寫入 LANG.en / LANG.zh（.bak + vm 驗證）
node tools/i18n-auto.js --apply-en map.json       # { key: "English" }
node tools/i18n-auto.js --apply-zh fix.json       # { key: "简体中文" }
```

### 2.4 JS 改寫（toast / alert / DOM）

```bash
node tools/i18n-auto.js --apply-code --file js/x.js --dry-run
node tools/i18n-auto.js --apply-code --file js/x.js
node tools/i18n-auto.js --apply-code              # 全站（--dry-run 可先預覽）
```

### 2.5 HTML 改寫（data-i18n）

```bash
node tools/i18n-auto.js --apply-html --file screens/x.html --dry-run
node tools/i18n-auto.js --apply-html --file screens/x.html
node tools/i18n-auto.js --apply-html              # 全站
```

---

## 3. Key 命名規則

- 既有 key 不改名。
- 新 key 以 `<app><Area><Thing>` camelCase 為主，例如 `forumPostDeleteTitle`。
- 既有 dotted key（`together.*`）保留原名。
- 不使用整句英文或中文當 key。
- 自動產生的機械 key（`i18n-auto`）格式：
  - JS：`<app><Reason><hash6>`，例如 `forumToast1a2b3c`
  - HTML：`<screen><Text|Attr…><hash6>`，例如 `chatText9e8365`
- 禁止重複 key（物件字面量重複 key 會靜默覆蓋）。

---

## 4. 新增字串 SOP

1. **判斷是否 UI**：AI Prompt、工具描述、JSON 範例、論壇 NPC 人設、協定標記、console、註解 → **不翻譯**。
2. **找既有 key**：優先重用（`cancel`、`save`、`delete`、`send`…）。
3. **沒有才新增**：
   - 手動：在 `LANG.en` / `LANG.zh` 對應 App 分區加入同一個 key。
   - 自動：`node tools/i18n-auto.js --plan` → 確認 → `--apply --dict-only`。
4. **HTML**：預設英文 + `data-i18n`；葉節點才可加（不可有子元素）。
5. **JS**：`T('key')`；插值用 `Tf()`；複數用 `Tp()`。
6. **驗證**：
   ```bash
   node --check <改動檔>
   node tools/i18n-check.js --file <改動檔>
   ```
7. **語言切換**：在該 App 註冊 `registerLangHook()` 重繪。

---

## 5. 安全機制

- **tokenizer**：狀態機區分 code / line comment / block comment / string / template literal；只有 string token 才是候選。
- **四層防護**：檔案 allowlist → 命名啟發（`*PROMPT*`、`*SYSTEM*`、`schema`）→ 內容啟發（JSON、協議標記、多行長文）→ `// i18n-ignore`。
- **跳過**：`console.*` 參數、`RegExp` pattern、`[貼圖]` / `[語音:]` 等協議標記、詞彙表／種子資料。
- **改寫**：任何改寫前先備份 `.bak`，以 `tmp` → `rename` 原子寫入；改寫後以 `vm.Script` / `vm` 重載驗證。
- **保守原則**：片段（尾隨空白）、插值、HTML template、不確定者一律不自動改寫。

---

## 6. 目前狀態

| 項目 | 數量 |
|---|---|
| `LANG.en` / `LANG.zh` | 1784 / 1784（對齊） |
| JS `showToast` / `alert` / `dom` | **已清零** |
| JS `markup`（葉節點） | 89 處已改寫 |
| JS `auth` / `call` / `wiki` | 全數 key 化 |
| HTML `data-i18n` | 469 處（24 檔） |
| `i18n-check --keys` | 0 error / 0 warning |
| `i18n-check --zh` | 0 繁體字 |

### 尚未處理（需逐條語意判斷）

- `other` 約 649 條，內含三類：
  1. **真 UI**：資料驅動的標籤（如 `ARCHIVE_GROUPS` 的 `label`/`desc`），需在渲染層映射 key，不能直接包 `T()`。
  2. **片段／串接**：`'已選 ' + n`、`'（附帶 ' + n + ' 項）'` 等，需 `Tf` 合併。
  3. **非 UI 誤判**：debug 陣列訊息（`errors.push('⚠ …')`）、論壇種子/NPC 人設、mood 同義詞、Prompt 片段。
- `markup` 約 24 條：巢狀（含 `<br>`/`<span>`）或跨字串拼接，需人工拆 key。
- 動態日期／相對時間／複數：建議改用 `fmtDate` / `fmtRelative` / `Tp`。

> 判別原則：先確認字串「會不會被使用者看到」；不會（資料、Prompt、debug、協議標記）就不翻譯。

---

## 7. 注意事項

- `yume*.js` 各自有區域 `function T`；改寫這幾檔時要用該檔的 `tx`／區域 `T`，不要誤用全域 `T`。
- `<script>` / `<style>` / HTML 註解內的 CJK 不會被處理（已遮罩）。
- HTML 原始碼目前仍保留中文，靠執行期 `applyLang()` 換成 en/zh；若要做到「載入即英文」，需再把 en 值渲染回 HTML。
- 部署前確認 `.wranglerignore` 已忽略 `tools`、`tmp`、`*.bak`。
