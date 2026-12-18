# Changelog

本專案採用 [Semantic Versioning](https://semver.org/)：

- **主版本** `X.0.0`：重大架構／不兼容改動
- **次版本** `0.X.0`：新功能（向下兼容）
- **修訂** `0.0.X`：小修正、文案、設定

---

## [1.5.0] — 2026-12-18

### 新增
- **全港飲水機開放數據由 5 部擴至 844 個位置／1,546 部**，四個政府來源合併去重
  - 康文署 LCSD 場地飲水機：`lcsd_wd_en.csv` / `lcsd_wd_tc.csv`，782 個位置（1,451 部）
  - 食環署 FEHD 場地飲水機：`waterdispenser.csv`（英／繁中），56 個位置（82 部）
  - 水務署 WSD 場地飲水機：`water_dispensers_in_wsd_venues`（英／繁中），2 個位置（3 部）
  - 環保署 EPD 飲水機：保留原有 `EPD_Water_Dispenser_Eng.csv`，4 個位置（10 部）
- **同座標合併**：同一位置多部飲水機合成一個 pin，詳情卡以雙語標籤顯示部數、飲水機類別、水溫（冷／熱／環境）同室內外
- **飲水機雙語齊全**：`nameZh`/`nameEn`、`addressZh`/`addressEn`、`openHours`/`openHoursEn`、`remarks`/`remarksEn`；LCSD／FEHD／WSD 中英兩份檔案按行配對，唔會中英錯配
- **CSV 編碼同格式容錯**：LCSD 係 UTF-16LE + 「CSV 包 CSV」雙層引號（連引號內換行），FEHD／WSD 係 UTF-8 BOM，EPD 有引號內換行；四種都正確解析
- **FEHD 公廁全中文名**：同時抓 `fehd_map_c.xml` 同 `fehd_map_e.xml`，以 `mapID` 對應，中文模式顯示中文公廁名／地址／開放時間／備註，英文模式照舊顯示英文
- 飲水機服務時間例外（定期保養日、每週大清潔日、營期外、只於租用時段開放等）壓縮成可讀短句，中英各自顯示
- README／CHANGELOG／介面版本號升為 `v1.5.0`

### 改進
- 地圖標記改用 ref 保存 `onSelect`，篩選／語言以外嘅 state 變動唔再重建 3,000+ 個標記；選中暗淡改為 `setOpacity`
- 每個上游 fetcher 獨立 `.catch()` 容錯、`revalidate: 86400`（一日），單一來源失敗只令該來源變空

---

## [1.4.0] — 2026-12-18

### 新增
- **香港郵政三類設施接入 `/api/facilities`**（伺服器快取 1 日，各自容錯）
  - 智郵站 iPostal Station：`ipostal-station.json`，168 個
  - 智郵寄 iPostal Kiosk：`ipostal-kiosk.json`，27 部
  - 郵政局 Post Office：`post-office.json`，119 間
- 新設施類型篩選掣、地圖標記（📦 / 📤 / 🏤）同聚合、搜尋、18 區跳轉、詳情卡、收藏、半徑、`?types=ipostal` / `?types=kiosk` / `?types=postoffice` 分享，全部中英雙語
- **逐日開放時間表** `openScheduleByDay`（1=星期一 … 7=星期日）：智郵站／智郵寄分平日／六／日；郵政局分一至五、六、日（休息）
- **「現正開放」改用香港時區逐日判斷**（`isFacilityOpen`），並顯示郵政局繁忙時段
- 詳情卡／列表／地圖氣泡的開放時間同備註跟隨語言切換（新增 `openHoursEn`、`remarksEn`）
- Header 數據數量新增智郵站、智郵寄、郵政局（手機顯示總數）

### 修復
- 帶參數的分享／書籤連結（`?types=…&id=…&lang=…`）載入後不再被預設狀態覆寫，回復完整狀態

---

## [1.3.1] — 2026-12-18

### 修復
- **飲水機**：修正環保署 EPD CSV 引號內換行（quoted newline）解析，令飲水機資料正確載入。

---

## [1.3.0] — 2026-12-18

### 新增
- **香港郵筒偵探王**模式合併入設施地圖：新設施類型「郵筒」
- 香港郵政開放數據全港郵筒（位置、編號、地區、平日／星期六最後收信時間），經 `/api/facilities` 提供
- 最後收信倒數（列表同詳情，香港時間，未計公眾假期）
- 偵探打卡收集：分數、地區首打獎勵、連勝、徽章、每日任務，localStorage 永久儲存連重設

---

## [1.2.1] — 2026-10-10

### 新增
- 正式 `CHANGELOG.md` 版本紀錄
- 介面顯示版本號（頁尾 / 關於）
- 集中版本常數 `src/lib/version.ts`

---

## [1.2.0] — 2026-10-09

### 新增
- **多來源真實數據**
  - 公廁：食環署 FEHD XML（`/api/facilities`）
  - 飲水機：環保署 EPD CSV
- **天氣提示**：天文台 HKO Open Data（`/api/weather`）
  - 下雨／酷熱／寒冷／警告時頂部提示
- **衛星地圖**：一鍵切換街道 / Esri 衛星影像
- **PWA**
  - `manifest.json` + Service Worker
  - 可「加到主畫面」當 App 使用

### 變更
- 統一設施 API：`/api/facilities`（合併 FEHD + EPD）
- Header 顯示實時數據數量（公廁 / 飲水機）

---

## [1.1.0] — 2026-10-09

### 新增
- **真實公廁數據**：FEHD `fehd_map_e.xml`（`/api/fehd-toilets`）
- **標記聚合**（leaflet.markercluster）：縮小時自動聚類
- **可分享 URL**：篩選、語言、深色、選中設施、地圖位置寫入 query string
- 頂部分享掣（複製目前狀態連結）

### 變更
- 數據載入失敗時自動回退示範數據
- 伺服器端 cache 1 小時

---

## [1.0.0] — 2026-10-08

### 新增（首個可用版本）
- Next.js 15 + TypeScript + Tailwind + Leaflet 地圖
- 設施類型：公廁、飲水機、EV 充電器、Wi-Fi、診所、避雨亭
- 分類篩選、文字搜尋、附近半徑（500m–5km）
- 一鍵定位 + 距離排序
- 18 區快速跳轉
- 收藏（localStorage）
- 暢通易達／現正開放篩選
- 設施詳情卡片（步行路線、分享、電話）
- 繁中 / English 雙語
- 深色模式
- 手機優先（地圖 / 列表切換）
- 示範數據（真實香港座標結構）

---

## 版本對照（開發過程）

| 版本 | 重點 |
|------|------|
| 1.0.0 | 完整前端功能 + 示範數據 |
| 1.1.0 | 真實公廁 + 聚合 + 可分享連結 |
| 1.2.0 | 多數據源 + 天氣 + 衛星 + PWA |
| 1.2.1 | 版本紀錄 + 介面顯示 version |
| 1.3.0 | 香港郵筒偵探王（真實郵筒數據） |
| 1.3.1 | 飲水機 CSV 引號內換行修復 |
| 1.4.0 | 智郵站／智郵寄／郵政局 + 逐日開放時間 |
