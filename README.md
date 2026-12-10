# 明日之後 · 輻射高校全服排行網頁查詢系統

- **正式網址**：`https://dapuerh.github.io/Lifeafter-data/deathhigh`
- **GitHub 專案**：`https://github.com/dapuerh/Lifeafter-data`

一套部署於 **GitHub Pages** 的純靜態「明日之後（LifeAfter）輻射高校全服排行榜」線上查詢與統計分析網站。  
日後只需將 Excel（`.xlsx`）或 CSV（`.csv`）原始檔上傳至 `raw_data/` 資料夾，**GitHub Actions** 即會自動執行清洗、去重、按賽季壓縮轉檔並更新網站，無需架設後端伺服器。

---

## 功能亮點

- **自動化資料管線（Python + GitHub Actions）**
  - 支援多賽季整合 `.xlsx`（僅自動讀取工作表名稱為 `S + 數字` 的分頁，如 `S18`～`S29`，自動忽略 `樓層範圍查詢`、`玩家查詢`、`樓層查詢`、`_全服資料` 等非資料頁）。
  - 支援單季或多季 `.csv`（支援 UTF-8 / UTF-8-SIG，並相容 Big5 / CP950 / GB18030）。
  - 同一賽季若同時存在新舊檔案，自動依 Git 提交時間（或檔案修改時間）以最新資料為主並去除重複。
  - 按賽季輸出為精簡陣列格式 `public/deathhigh/data/S{賽季}.json`，即使全資料達 11 萬筆以上，前端依需載入與快取依然流暢。
- **三大查詢與分析功能（支援電腦與手機 RWD）**
  1. **玩家名字查詢**：支援自訂賽季範圍與「一鍵全選」、切換「包含關鍵字（不分大小寫）」與「完全相符」、伺服器與段位篩選、全欄位點擊排序、無筆數上限分頁瀏覽、匯出完整查詢結果 CSV。
  2. **樓層範圍查詢**：支援單一賽季或全部賽季、自訂最低～最高樓層（含快捷範圍按鈕）、預設依「樓層由高到低、通關時間由短到長」排序、完整分頁與匯出 CSV。
  3. **樓層達標人數統計**：支援滑桿與數字輸入即時調整門檻樓層（≥ N 層），顯示全服達標總人數、佔該季總人數百分比、動態伺服器明細表與橫向長條圖（自動適應各賽季合服名稱變動），點擊伺服器可直接跳轉查看該服達標名單。

---

## 專案結構

```text
Lifeafter-data/
├── .github/
│   └── workflows/
│       └── deploy.yml                # GitHub Actions：自動轉檔並部署至 GitHub Pages
├── raw_data/
│   └── .gitkeep                      # 原始資料放置處（放 .xlsx 或 .csv）
├── scripts/
│   ├── build_data.py                 # 資料清洗、去重與精簡 JSON 轉換腳本
│   └── requirements.txt              # Python 相依套件（pandas, openpyxl）
├── public/
│   ├── .nojekyll                     # 停用 Jekyll 避免靜態檔案干擾
│   ├── index.html                    # 根目錄入口頁（連結至 /deathhigh/）
│   └── deathhigh/                    # 對應 https://dapuerh.github.io/Lifeafter-data/deathhigh
│       ├── index.html                # 輻射高校主查詢頁面
│       ├── css/
│       │   └── style.css             # 深色末日戰術高對比樣式（RWD）
│       ├── js/
│       │   ├── dataService.js        # meta.json 與各賽季 JSON 非同步載入與快取層
│       │   └── app.js                # 前端三大功能查詢、排序、分頁、圖表與匯出邏輯
│       └── data/
│           ├── .gitkeep              # 建置輸出目錄（JSON 由 Actions 自動產生）
│           ├── meta.json             # （自動產出）賽季清單、更新時間、伺服器與段位字典表
│           └── S{賽季}.json          # （自動產出）單季精簡陣列資料
├── .gitignore
└── README.md
```

---

## 原始資料格式規範

放置於 `raw_data/` 的 `.xlsx` 或 `.csv` 必須包含以下 **9 個固定欄位**（順序不拘，標題前後空白會自動清除）：

| 欄位名稱 | 型別 | 說明與範例 |
| --- | --- | --- |
| `區服` | 字串 | 區域或服組代稱 |
| `賽季` | 整數 | 如 `28`（亦可相容 `S28`） |
| `伺服器` | 字串 | 動態讀取，如 `方舟基地`、`觸星山脈`、`梅爾醫院、萊文市`、`觸星山脈、方舟基地` |
| `區內名次` | 整數 | 該伺服器內名次 |
| `段位` | 字串 | 如 `皇家騎士`、`鑽石騎士`、`黃金騎士`、`白銀騎士`（未來若有新段位亦會自動支援） |
| `名次` | 整數 | 排行名次 |
| `玩家名字` | 字串 | 自動防呆處理空值、純數字名字、`"NA"` / `"NULL"` 與各類特殊符號 |
| `樓層` | 整數 | 如 `317` |
| `通關時間` | 字串 | 如 `9分33秒`（系統自動解析秒數以供前端排序，亦相容 `45秒`、`09:33` 等格式） |

> **Excel 分頁規則**：`build_data.py` 僅會讀取工作表名稱完全符合 `S + 數字`（例如 `S18`、`S28`、`S29`）的分頁，其餘如 `樓層範圍查詢`、`玩家查詢`、`樓層查詢`、`_全服資料` 都會自動略過。

---

## 首次啟用 GitHub Pages 步驟

1. 進入 `https://github.com/dapuerh/Lifeafter-data`，點選上方 **Settings** → 左側選單 **Pages**。
2. 在 **Build and deployment** → **Source** 下拉選單選擇 **GitHub Actions**。
3. 將原始 Excel（`.xlsx`）或 CSV（`.csv`）上傳至 `raw_data/` 資料夾並提交到 `main` 分支。
4. 點選上方 **Actions** 分頁，等待 `Build Data & Deploy to GitHub Pages` 顯示綠色勾勾後，即可開啟：
   - 輻射高校查詢頁：`https://dapuerh.github.io/Lifeafter-data/deathhigh`
   - 根目錄入口頁：`https://dapuerh.github.io/Lifeafter-data/`

---

## 日後如何更新新賽季資料

### 方式一：直接透過 GitHub 網頁上傳（最簡單）

1. 開啟 Repository 中的 [`raw_data/`](raw_data/) 資料夾。
2. 點選右上角 **Add file** → **Upload files**。
3. 將新的賽季檔案（例如 `S29.csv` 或新版多賽季整合檔 `輻射高校全服排行.xlsx`）拖曳上傳。
4. 點選下方 **Commit changes** 提交至 `main` 分支。
5. GitHub Actions 會自動觸發轉檔並重新部署網站（約 1～2 分鐘完成）。

> **小提示**：若要覆蓋舊版多賽季 `.xlsx`，建議直接取代原檔案，或保持檔名更新；即使同時保留新舊檔案，腳本也會依 Git 提交時間優先採用最新檔案的紀錄並自動去除重複。

### 方式二：使用 Git 指令推送

```bash
git add raw_data/
git commit -m "新增 S29 輻射高校全服排行資料"
git push origin main
```

### 手動重新建置

若未修改檔案但想手動重新觸發建置，可前往 GitHub 的 **Actions** → 選擇 **Build Data & Deploy to GitHub Pages** → 點選右側 **Run workflow**。

---

## 本機開發與測試

1. 安裝 Python 3.10+ 與相依套件：

   ```bash
   pip install -r scripts/requirements.txt
   ```

2. 將測試用的 `.xlsx` 或 `.csv` 放入 `raw_data/`，執行轉檔腳本：

   ```bash
   python scripts/build_data.py
   ```

   執行後會在 `public/deathhigh/data/` 產生 `meta.json` 與各賽季 `S{賽季}.json`。

3. 啟動本機靜態伺服器預覽（不可直接雙擊 `index.html`，瀏覽器會因 CORS 阻擋 `fetch`）：

   ```bash
   python -m http.server 8000 -d public
   ```

   在瀏覽器開啟 `http://localhost:8000/deathhigh/` 即可測試。
