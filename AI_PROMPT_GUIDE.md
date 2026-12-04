# 🤖 AI 行程寫入指南（AI Prompt Guide）

這份指南讓任何 AI（ChatGPT、Claude、Gemini 等）都能把你的旅遊清單、PDF、Excel 或筆記，直接轉換成此旅遊 App 模板可讀取的標準 JSON 格式，並一鍵匯入使用。

---

## 快速 3 步驟匯入新行程

1. **開啟網頁右上角 `🤖 AI 寫入/切換行程`**。
2. 點擊 **`📋 一鍵複製給 AI 的提示詞模板`**，連同你的旅遊清單（文字、表格或 PDF）一起傳給 AI。
3. 將 AI 回傳的 JSON 貼回匯入框（或存成 `.json` 檔案上傳），點擊 **`✅ 驗證並載入此行程`** 即可立即使用所有地圖、即時匯率、天氣與轉乘功能！

---

## 資料結構關鍵欄位說明（對應 `schema/trip.schema.json`）

- **`meta`**：基本設定
  - `timezone`：IANA 時區字串（例如 `Asia/Tokyo`、`Asia/Seoul`、`Europe/Paris`），用於雙時區時鐘。
  - `localCurrency` / `homeCurrency`：3 碼 ISO 幣別（如 `JPY`、`KRW`、`TWD`、`USD`），用於即時匯率自動換算。
  - `icCard`、`generalNotes`、`emergencyInfo`：交通卡與緊急電話。
- **`flights[]`**：去回程航班、機場代碼、航廈、抵達／起飛時間與報到提醒。
- **`accommodations[]`**：住宿飯店中／當地語言名稱與地址（用於「給司機看大字卡」與地圖定位）、入住／退房時間與最近車站。
- **`days[]`**：每日行程陣列
  - `weatherCoords`：該日主要所在地的經緯度（例如市區 vs 富士山河口湖 vs 鎌倉），會自動抓取該區即時天氣。
  - `swappableWithDay`：若某兩天可依天氣彈性對調（如晴天給富士山），設定後介面會出現一鍵對調按鈕。
  - `stops[]`：當日每一站，**務必提供準確的 `lat`、`lng` 經緯度**，以及：
    - `category`：`flight` | `hotel` | `sight` | `food` | `shopping` | `transport` | `activity`
    - `transitFromPrev`：從上一站過來的交通方式（`mode`：`train` / `subway` / `walk` / `bus` / `taxi` / `ferry` / `mixed`）、路線摘要、詳細轉乘與替代方案、時間與車資，**地圖與側邊欄會據此產生一鍵轉乘導航連結**。
    - `costLocalMin` / `costLocalMax` / `costCategory`：系統會自動加總並以即時匯率換算為本國貨幣。
    - `bookingProvider` / `bookingUrl`：首選 Klook 中文訂票/訂位連結；若 Klook 無販售，可改填 TableCheck / 官網 / Google 地圖。
    - `backupOption`：備案餐廳／景點（含座標），點擊可直接開啟外部地圖。
- **`bookingsChecklist[]`**：需提前搶票或訂位的項目（首選 Klook 連結 `link` + `provider` + `fallbackLink`，並填入 `relatedDay` 與 `relatedStopId` 讓使用者可直接跳回對應行程地點）。
- **`unscheduledSpots[]`**：沒排進去的景點／口袋名單與可替換對象。
