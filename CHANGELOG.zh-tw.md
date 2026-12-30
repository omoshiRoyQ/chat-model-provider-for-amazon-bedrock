# 變更紀錄

[EN](CHANGELOG.md) | [JA](CHANGELOG.ja.md)

## 2.3.1（2026-12-31）

- 憑證過期或無效時，現在只會在狀態列顯示 **Bedrock：登入** 按鈕，不再同時彈出從狀態列登入後無法自動關閉的錯誤通知，Chat 錯誤訊息亦改為引導按狀態列按鈕或執行 `aws sso login`。變更或清空 `amazonBedrockProvider.profile` 時也會重設舊的登入提示狀態，讓狀態列顯示目前使用中的 profile。
- 強化錯誤診斷訊息的電子郵件遮蔽規則，避免超長重複字元錯誤訊息引發正規表達式二次方回溯延遲。

## 2.3.0（2026-12-29）

- 內建清單加入 Claude Opus 5.6 與 Claude Fable 5.2（套用公開的 1M context window、128K 最大輸出、prompt caching 與常駐 adaptive thinking 支援），並啟用已於 `bedrock-runtime` 支援 Native Converse 的 OpenAI GPT-5.4 與 GPT-5.5。同時補齊最新實測模型的工具與圖片能力紀錄（含 Fable 5／5.1／5.2、Opus 5.6、GPT-5.4／5.5、Qwen3 Coder Next 與 Mistral Small），並將不支援 Converse 的 TwelveLabs Pegasus 1.5 排除。
- 使用量統計現在除了 AWS profile、模型與路由之外，亦會依 AWS region 分組，使用量面板每列都會顯示所屬 region 並以該 region 的價格表估算費用（舊版未記錄 region 的資料仍可讀取並退回目前 region 價格表）。按下 **更新價格** 會同時下載目前 region 以及本期使用量中曾出現過的其他 region 價格表。
- 修正 AWS 公開價格檔解析，讓 `cached_input_tokens`（如 OpenAI GPT-5.5）正確對應至快取讀取單價而不再覆寫一般輸入單價，並更新價格表查詢規則，使所有 OpenAI GPT 模型都能正確比對公開價格檔中的 `OpenAI ...` 項目。
- **Thinking Effort** 選單現在會針對 AWS 模型卡有明寫的模型顯示預設 effort（例如 Claude Opus 5.6 顯示 `Default (Medium)`、Claude Fable 5.2 顯示 `Default (High)`）。當請求要求強制呼叫工具時，常駐思考模型會省略強制 `toolChoice`、可關閉思考的 adaptive 模型則改為暫停思考，避免觸發 400 錯誤。
- Bedrock 回傳 `data retention mode` 錯誤時，現在會顯示對應語系的引導提示，說明需設定帳號層級的 `aws_review`（或使用獲核准 ZDR 的帳號）並保留診斷資訊。手動按 **更新價格** 或變更 proxy 時不會再誤用進行中的背景非強制模型卡下載，已取消的對話請求也會在送出前立即中止。
- 內含的 AWS SDK 套件已更新至 3.1197.0，並更新 AWS 模型卡解析以相容小寫 `Output modalities` 表頭與 `on the bedrock-runtime endpoint` 標題。

## 2.2.0（2026-12-24）

- 內建清單加入 Claude Sonnet 5.6，套用公開的 1M context window、128K 最大輸出、prompt caching 與 adaptive thinking 支援。它的 thinking 無法關閉，選擇 **Off** 時會改用 low effort。
- 尚未收錄於內建清單的模型，現在會在背景或按下 **更新價格** 後，依 AWS 公開的模型卡與 prompt caching 頁面自動啟用 prompt caching 與模型卡載明的 Claude adaptive thinking，不必等新版本發布。這會多一個對 `docs.aws.amazon.com` 的 HTTPS GET，請求不含帳號資訊或憑證；模型卡沒有載明 thinking 格式的模型仍不提供 thinking 選項。
- 更新 AWS 模型卡解析以相容新版表格的 Yes／No 標記，並補齊最新實測模型的工具與圖片支援結果（含 Claude Sonnet 5.6、Amazon Ergo 1.0、Kimi K3.1 與近期 GPT 模型）。

## 2.1.2（2026-12-17）

- 內建清單加入 GPT-6.3 Astra，套用公開的 context window、130,000 token 最大輸出、272K 長 context 門檻與 thinking effort 支援。它的 reasoning effort 不能設為 `none`，選擇 **Off** 時會改用 low effort。
- 更新 `amazonBedrockProvider.modelPresets` 設定說明、README 的本機儲存段落與最低版本提示翻譯，使其符合目前的模型組合、共用儲存與模型顯示篩選行為。

## 2.1.1（2026-11-28）

- 下載的區域價格表與 AWS 模型卡快取現在與使用量統計一併儲存在 Default Profile 的共用擴充功能儲存區，共用同一本機路徑的 VS Code Profile 只需按一次 **更新價格** 即可共用並即時更新已開啟的使用量面板。當共用儲存區或寫入鎖無法使用時，下載會直接回報錯誤，不再回退儲存到各 Profile。
- 先前已儲存在 VS Code `globalState` 的價格表與模型卡快取會一次性遷移至共用儲存區，且不會覆蓋共用區較新的資料。

## 2.1.0（2026-11-23）

- 新增明確的 `amazonBedrockProvider.proxyUrl` 設定，可供 Bedrock 及 AWS 公開價格表／模型卡下載使用。擴充功能不再讀取一般 HTTP proxy 環境變數或已設定的 Bedrock 自訂端點，並會持續驗證 proxy 與目的端的 TLS 憑證。
- Chat Session Info 現在會顯示 Bedrock token 使用量，且不會計入 Copilot credit。可使用同一份本機使用量儲存的 Host 會安全協調寫入；儲存或鎖無法使用時會略過該筆本機記錄，因此估算可能偏低，但不影響 Chat 回應或 AWS 帳單。
- 新增 GPT-6.1 Terra、GPT-6.2 Astra 與 GPT-6.2 Sol，並套用公開的 context window、最大輸出與 thinking 支援資料。Claude Sonnet 4.5 不再收到不支援的 prompt cache point。
- AWS 公開價格表與模型卡下載現在有時間及大小上限，只跟隨原始 HTTPS 來源內的重新導向，取消串流時也會關閉底層連線。工具參數解析失敗及 SSO 紀錄會持續排除對話內容與敏感授權值。

## 2.0.1（2026-10-26）

- 內含的 AWS SDK 已更新至 3.1156.0。
- README 現在已補齊操作步驟，說明如何使用「設定模型顯示篩選」命令設定要顯示的模型，以及使用「管理模型組合」命令新增、修改或移除模型組合。
- AWS SSO 裝置授權碼現在會在 extension 紀錄中以 `[code redacted]` 取代。

## 2.0.0（2026-10-25）

- 可建立固定 thinking effort 與路由的獨立 Chat 模型組合，原始模型仍可使用。
- Model Visibility 可依供應商篩選，並為 Claude、一般 GPT、Grok 設定最低版本。版本未知的模型仍會保留；設定 GPT 門檻時，GPT-OSS 與 Safeguard 也會隱藏。
- **不相容的變更**：已移除 `amazonBedrockProvider.modelFilter`。若先前設為 `all`，請將 `amazonBedrockProvider.modelVisibility` 設為 `mode: "all"` 並使用空的 `providers` 陣列，繼續顯示所有符合條件的供應商；否則預設仍為 Anthropic 與 OpenAI，且不限版本。
- 設定頁現在依序排列 profile、region、inference scope、model visibility、model presets、usage reset day、usage reset hour 與 custom pricing。

## 1.4.1（2026-10-11）

- AWS SSO token 仍過期時，狀態列的「登入」按鈕不會再消失。先前 VS Code 重新讀取快取的模型清單就會隱藏按鈕；現在只有對 AWS 的請求成功或完成登入後才會隱藏。

## 1.4.0（2026-10-10）

- 即使 thinking effort 為預設，只要內建清單或 AWS model card 有公布最大輸出 token 數，請求現在都會送出該上限。先前 Claude Haiku 5.5 等模型的長回應會在 4,096 token 被截斷。沒有公布上限的模型仍不送出上限。
- 回應因達到最大輸出 token 數而停止時，紀錄會寫入一則警告，包含模型 ID 與上限值。
- 下載價格表時，等待超過 60 秒會逾時，不再無限期等待。
- 實測不支援工具的模型不再列出。
- 圖片輸入支援優先採用實測結果，其次才依 AWS 公布的輸入模態。
- 聊天紀錄中已知的 `stateful_marker` 項目遭略過時，不再記錄警告。

## 1.3.0（2026-10-09）

- 內建清單加入 Claude Haiku 5.5。輸入（含快取讀取與寫入）超過 100K token 的請求，依 Anthropic 價格頁的說明整個請求改用長 context 單價計算。只有這個版本之後記錄的使用量會分類。

## 1.2.1（2026-10-06）

- 使用量面板的估算費用現在會標示價格來源：自訂價格、AWS 價格表或 model card。

## 1.2.0（2026-10-04）

- [AWS 文件](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html)列為支援 prompt caching 的 Claude 模型改用 Bedrock prompt caching：在工具定義、system prompt 與最新一則訊息的結尾加上 cache point，使用預設的 5 分鐘 TTL。
- 使用量統計加入 prompt cache 的讀取與寫入。使用量面板的 **輸入 token** 分成 **輸入**（未快取）、**快取讀取**、**快取寫入**三欄，相加就是總輸入；狀態列的輸入數改為含快取 token 的總輸入。
- 費用估算依 AWS 價格表中的快取單價，分別計算快取讀取與寫入的費用；請再按一次 **更新價格**下載快取單價。自訂價格可選填 `cacheRead` 與 `cacheWrite`。模型有快取 token 但沒有快取單價時，費用欄顯示 **沒有快取價格**，不估算費用。
- **更新價格** 也會讀取 AWS model card 上的價格表，AWS 公開價格表沒有、但 model card 列有價格的模型（例如多數 GPT）也能估算費用。來自 model card 的價格會標示 **model card**，只在自訂價格與公開價格表都沒有該模型時使用。
- GPT 長 context 計價：輸入（含快取讀取與寫入）超過 272K token 的請求，依 model card 的說明整個請求改用長 context 單價計算。只有這個版本之後記錄的使用量會分類。
- 改用 AWS 公開價格表中 GPT-6 Astra 的 30 分鐘快取寫入單價。
- 內建清單加入 GPT-6.1 Sol。它的 reasoning effort 不能設為 `none`，選擇 **Off** 時會改用 low effort。

## 1.1.1（2026-10-02）

- 紀錄中的 AWS CLI 登入輸出會隱藏網址參數、Start URL 中的組織名稱與電子郵件地址。登入時瀏覽器沒有開啟的話，請在終端機執行 `aws sso login --profile <profile>`。

## 1.1.0（2026-10-01）

- VS Code 送出的 Chat 指示改用 Converse 的 system prompt 傳送，不再混進你的訊息。不接受 system prompt 的模型（例如 Mistral 7B Instruct）會自動改成把指示放在訊息文字中。
- Amazon Nova 在有工具可用時加入的 `<thinking>` 文字，以及 `<response>`、`<answer>` 標籤，不再顯示在回應中。
- 內建清單沒有的模型，改用 AWS 公開 model card 上的 context window 與最大輸出 token 數。Model card 會在背景讀取；這些模型仍不送 thinking 參數。
- AWS model card 表示 `bedrock-runtime` 不支援 Converse 的模型（例如 Nova 2 Sonic）不再列出。
- 完全查不到上限的模型，保守的 context window 從 32K 改為 128K。
- 內建清單加入 Claude Sonnet 5.5，附加的圖片不會再被移除。它的 thinking 不能關閉，選擇 **Off** 時會改用 low effort。
- 內建清單加入 gpt-oss 120b、gpt-oss 20b、gpt-oss-safeguard 120b 與 gpt-oss-safeguard 20b，可設定 thinking effort。
- GPT-5.x 與 GPT-6 的上限改成與目前的 AWS model card 一致（context window 1,050,000 token、最大輸出 128,000 token）。
- `bedrock:ListFoundationModels` 不再是必要權限，但仍建議授予。沒有這個權限時，只從 inference profile 載入模型，並對所有模型開放圖片輸入；對不支援圖片的模型附圖時會回傳錯誤。
- 查不到 foundation model 資訊的模型改為開放圖片輸入，不再停用。
- 缺少模型清單權限的錯誤訊息改為指出 `bedrock:ListInferenceProfiles`。

## 1.0.0（2026-09-29）

首次發布。

- 透過 AWS named profile（支援 AWS IAM Identity Center／SSO）在 VS Code Chat 使用 Amazon Bedrock 模型，只使用 `bedrock-runtime` 的 Native ConverseStream API。
- 從 AWS 帳戶載入可用模型，可選擇地理區域或 global inference profile 路由，並可篩選只顯示 Claude 與 GPT 或顯示所有模型。
- 支援模型提供的 Agent 工具呼叫與圖片輸入。
- 可依模型設定 thinking effort。
- 狀態列顯示本期的輸入／輸出 token；使用量面板依模型列出請求數、token 數與費用估算，並可更新價格表、設定自訂價格與每月重設排程。
- SSO 登入失效時提供登入按鈕；只有使用者按下時才執行 `aws sso login`。
- 不傳送遙測，也不會將分析資料傳送給作者。
