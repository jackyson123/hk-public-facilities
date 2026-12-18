# 香港公共設施地圖 | HK Public Facilities Map

一站式查看香港公廁、飲水機、郵筒、智郵站、智郵寄、郵政局、EV、Wi-Fi、診所及行山涼亭。

## v1.5 新功能：全港飲水機（844 個位置／1,546 部）+ 公廁中文名 💧🚻

- **飲水機由 5 部擴至 844 個位置**，四個政府開放數據來源合併去重：

  | 來源 | 檔案 | 位置 | 部數 |
  |------|------|------|------|
  | 康文署 LCSD | `lcsd_wd_en.csv` / `lcsd_wd_tc.csv` | 782 | 1,451 |
  | 食環署 FEHD | `waterdispenser.csv`（英／繁中） | 56 | 82 |
  | 水務署 WSD | `water_dispensers_in_wsd_venues`（英／繁中） | 2 | 3 |
  | 環保署 EPD | `EPD_Water_Dispenser_Eng.csv` | 4 | 10 |

- **同一位置多部飲水機會合成一個 pin**，詳情卡以雙語標籤顯示部數、飲水機類別（噴射式／非噴射式／盛水式等）、水溫（冷水／熱水／環境溫度）同室內外，唔會同一地點爆多粒 pin
- **飲水機資料中英齊全**：名稱、地址、開放時間、位置同備註都有中英版本；中英兩份官方檔案按行配對，名稱唔會錯配
- **飲水機來源容錯**：LCSD（UTF-16LE、整行再包一層引號、欄位內有換行）、FEHD／WSD（UTF-8 BOM）、EPD（引號內換行）四種格式全部正確解析；每個來源獨立 `.catch()`，一個來源失敗只令該來源變空
- **公廁全中文**：同時讀取食環署 `fehd_map_c.xml` 同 `fehd_map_e.xml`，以 `mapID` 對應，中文模式顯示中文公廁名／地址／開放時間／暫停服務備註，切英文模式照舊顯示英文
- 全部經 `/api/facilities` 提供，上游快取 1 日（`revalidate: 86400`）

## v1.4 新功能：香港郵政三類設施 📦

- **智郵站（iPostal Station）**：香港郵政開放數據 `ipostal-station.json`，全港 **168 個** 自助取件站（2026-12-14 更新）
- **智郵寄（iPostal Kiosk）**：`ipostal-kiosk.json`，全港 **27 部** 自助郵務寄件機（2026-12-14 更新）
- **郵政局（Post Office）**：`post-office.json`，全港 **119 間** 郵政局（2026-12-14 更新）
- 全部經 `/api/facilities` 提供，伺服器快取 1 日，單一上游失敗只會令該類設施變空，不會拖冧其他設施
- **逐日開放時間**：智郵站／智郵寄按平日、星期六、星期日分別顯示（大部分 24 小時開放）；郵政局顯示星期一至五、星期六、星期日（休息）同逐日分段時間
- **「現正開放」判斷升級**：新增逐星期幾（1=一 … 7=日）時間表，香港時區計算，郵政局星期日自動判為休息；另顯示郵政局**繁忙時段**
- 三類設施同樣支援篩選掣、地圖標記聚合、搜尋、18 區跳轉、詳情卡（地址、開放時間、編號、鄰近郵政局、步行路線、Google Maps）、收藏、半徑、`?types=` 分享（`?types=ipostal`、`?types=kiosk`、`?types=postoffice`）及中英雙語

### 修復
- 分享／書籤連結（`?types=…&id=…`）載入後唔再被預設狀態覆寫成空白 URL

## v1.3.1 修復

- **飲水機數據修復**：修正環保署 EPD CSV 引號內換行（quoted newline）解析，令飲水機資料正確載入。

## v1.3 新功能：香港郵筒偵探王 📮

- **真實郵筒數據**：香港郵政開放數據 `street-box.json`（經 `/api/facilities`，全港 1,158 個郵筒，2026-12-14 更新；伺服器快取 1 日）
- **最後收信倒數**：平日／星期六收信時間計出下一次收信同剩餘時間（未計公眾假期，以郵筒標示為準）
- **偵探打卡收集**：撳郵筒詳情打卡 +100 分、地區首打 +20、連勝、6 個徽章、每日任務地區，進度永久儲 localStorage 連重設
- 郵筒同其他設施一樣可搜尋、篩選、定位最近、收藏、步行路線、分享 URL（`?types=postbox`）

## v1.2 新功能

### 真實數據（多來源）
| 類型 | 來源 | API |
|------|------|-----|
| 公廁 | 食環署 FEHD XML（英＋繁中） | `/api/facilities` |
| 飲水機（康文署） | LCSD `lcsd_wd_en.csv` / `lcsd_wd_tc.csv` | `/api/facilities` |
| 飲水機（食環署） | FEHD `waterdispenser.csv`（英／繁中） | `/api/facilities` |
| 飲水機（水務署） | WSD `water_dispensers_in_wsd_venues`（英／繁中） | `/api/facilities` |
| 飲水機（環保署） | EPD `EPD_Water_Dispenser_Eng.csv` | `/api/facilities` |
| 郵筒 | 香港郵政開放數據 `street-box.json` | `/api/facilities` |
| 智郵站 | 香港郵政 `ipostal-station.json` | `/api/facilities` |
| 智郵寄 | 香港郵政 `ipostal-kiosk.json` | `/api/facilities` |
| 郵政局 | 香港郵政 `post-office.json` | `/api/facilities` |
| 其他 | 示範數據（可擴） | — |

### 天氣提示（天文台 HKO）
- `/api/weather` 讀取即時天氣 + 警告
- 下雨／酷熱／寒冷時頂部顯示實用提示
- 例如：「正下雨，建議優先搵有蓋公廁」

### 衛星地圖
- 頂部 🌐 掣切換街道 / Esri 衛星影像

### PWA 可安裝
- `manifest.json` + Service Worker
- 手機瀏覽器「加到主畫面」即可當 App 用
- API 網絡優先、靜態資源快取

## 其他功能

標記聚合 · 可分享 URL · 附近半徑 · 收藏 · 無障礙 · 現正開放 · 搜尋 · 18 區跳轉 · 詳情卡 · 步行路線 · 雙語 · 深色模式

## 版本

目前 **v1.5.0**。完整更新紀錄見 [CHANGELOG.md](./CHANGELOG.md)。

## 快速開始

```bash
npm install
npm run dev
```

## 部署

Push → Vercel Import。無需額外環境變數。

## 數據來源聲明

- FEHD public toilets XML (`fehd_map_e.xml` + `fehd_map_c.xml`)  
- LCSD water dispensers CSV (`lcsd_wd_en.csv` / `lcsd_wd_tc.csv`)  
- FEHD water dispensers CSV (`waterdispenser.csv`, English / Traditional Chinese)  
- WSD water dispensers CSV (`water_dispensers_in_wsd_venues`, English / Traditional Chinese)  
- EPD water dispensers CSV (`EPD_Water_Dispenser_Eng.csv`)  
- HKO Open Data API (`rhrread`, `warnsum`, `flw`)  
- Hongkong Post street posting box open data (`street-box.json`)  
- Hongkong Post iPostal Station open data (`ipostal-station.json`)  
- Hongkong Post iPostal Kiosk open data (`ipostal-kiosk.json`)  
- Hongkong Post post office open data (`post-office.json`)  
- Map tiles: OSM / CARTO / Esri World Imagery  

請遵守各部門開放數據條款並註明來源。

---

Built for Hong Kong ❤️
