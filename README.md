# Betterwati — Wati 團隊收件箱的主題與介面精簡（Tampermonkey 版）

給 [Wati](https://live.wati.io) 團隊收件箱用的使用者腳本：自訂配色、隱藏用不到的區塊、微調外觀、對話排序。

## 安裝

1. 先裝 [Tampermonkey](https://chromewebstore.google.com/detail/tampermonkey/dhdgffkkebhmkfjojejmpbldmpobfkfo)（或任何支援 `==UserScript==` 的管理器）
2. 點這個連結，管理器會跳出安裝頁 → 按**安裝**：

   **https://raw.githubusercontent.com/8g6487/better-wati/main/betterwati.user.js**

3. 開 <https://live.wati.io/7/…>，右下角會出現半透明的調色盤圓鈕，點它打開設定面板

> 也可以把 `betterwati.user.js` 的內容複製起來，在管理器按「新增腳本」貼上、`Ctrl + S`。
> 如果你之前裝過原生擴充版，請到 `chrome://extensions` 把它停用，兩個同時開會互相覆蓋設定。

## 功能

| 分頁 | 內容 |
| --- | --- |
| **顏色** | 8 個預設主題（含 4 個深色）＋ 5 個顏色自訂（背景 / 面板 / 文字 / 主色 / 客戶氣泡），其餘顏色自動推導 |
| **精簡** | 10 個開關：升級推銷卡、Wati AI 提示列、其他頻道捷徑、篩選清單、左欄導覽列、對話摘要 / 自動化 / 通話記錄分頁、CX 評分、標籤框 |
| **微調** | 字級縮放、圓角、訊息間距、氣泡寬度、保留陰影、自訂 CSS |

另外還有：

- **訂單號自動變成連結**：聊天中的 9 位數字（`2` 開頭）直接開 Pegasus 訂單頁
- **右側面板底部的訂單查詢框**：只打數字就好，輸入時下方即時顯示會開哪一張單

  | 輸入 | 會開啟 |
  | --- | --- |
  | `123` | 當月訂單（`261200123`） |
  | `0201234` | 指定月份，取最近一次發生的該月（`260201234`） |
  | `261200034` | 完整單號，直接開 |

- **左欄對話排序**：新→舊 / 舊→新

## 更新

腳本已設 `@updateURL`，管理器會自動檢查更新（Tampermonkey 預設每 24 小時）。
想手動更新：管理器 → 儀表板 → 該腳本 → 檢查更新。

## 注意

- 設定存在瀏覽器 `localStorage`（key 前綴 `bw-`），不會上傳到任何地方
- 這是修改 Wati 介面的腳本，Wati 改版後某些選擇器可能需要調整
- 只在 `https://live.wati.io/7/*` 生效
