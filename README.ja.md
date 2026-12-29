# Chat Model Provider for Amazon Bedrock

[EN](README.md) | [TW](README.zh-tw.md)

指定した AWS 名前付きプロファイル（SSO 対応）を使用して、VS Code Chat で Amazon Bedrock のモデルを利用できます。API key は使用も保存もせず、使用状況や診断ログを作者に送信しません。Chat リクエストは Amazon Bedrock に送信され、使用量、モデルごとの thinking 設定、ダウンロードした価格表は VS Code のローカル extension storage に保存されます。

この extension は `bedrock-runtime` endpoint の Native ConverseStream API のみを使用します。`bedrock-mantle` endpoint、および `bedrock-runtime` で利用できる OpenAI 互換 Chat Completions／Responses API と Anthropic Messages API は使用しません。

## 機能

- AWS アカウントから利用可能な Bedrock モデルを取得し、地理的またはグローバルな推論プロファイルを選択できます。
- Claude、GPT などの対象モデルを利用できます。プロバイダーで絞り込み、Anthropic（Claude）、OpenAI（GPT、GPT-OSS）、xAI（Grok）、NVIDIA（Nemotron）などのモデルシリーズを確認できます。Claude、通常の GPT、Grok にはそれぞれ最低バージョンを設定でき、バージョン不明のモデルは表示を維持し、下限の適用時に示します。
- 対応モデルでは Chat Agent の tool calling と画像入力を利用できます。
- モデルごとに thinking effort を設定できます。未対応の設定は extension 側で調整されるか、Bedrock に拒否される場合があります。
- thinking を設定できるモデルには、固定 effort の追加 Chat モデルを作成できます。元のモデルも引き続き利用できます。プリセット名はベースモデルの表示名、effort、固定ルートから自動生成されます（例：`Luna-Medium (Geo)`）。
- 今期の入力／出力 token の累計をステータスバーに、モデルごとのリクエスト数、token 数（プロンプトキャッシュの読み取りと書き込みを含む）、推定費用を使用量パネルに表示します。各リクエストの Bedrock token 使用量は、Chat Session Info／コンテキストウィンドウ情報のために VS Code へ別途報告します。これは今期の累計とは別で、Copilot のクレジット合計には加算されません。
- プロンプトキャッシュに対応した Claude モデルでは Bedrock の prompt caching を使用し、繰り返し送信される会話内容をキャッシュから読み取れるようにします。
- 価格表の更新、独自価格の設定、月次使用量リセットの日付と UTC 時刻の設定ができます。同じ共有ローカルストレージにアクセスできる Host 間でのみ使用量（AWS プロファイル別）、ダウンロードしたリージョン別価格表、モデルカードキャッシュを共有し、価格の更新やスケジュールされたリセット時刻になるとステータスバーと開いている使用量パネルが自動更新されます。

## 必要条件

- VS Code 1.106 以降。
- AWS CLI v2 と設定済みの AWS プロファイル。この extension は AWS プロファイルのみを使用し、API key や直接入力した access key は受け付けません。
- AWS アカウントで Amazon Bedrock が有効であり、選択したモデルを設定済みのリージョンと推論範囲で利用できること。

## 使い始めるには

1. AWS CLI v2 で SSO プロファイルを設定します。
   ```powershell
   aws configure sso
   ```
2. プロファイルにサインインします。
   ```powershell
   aws sso login --profile <profile>
   ```
3. VS Code 設定の `amazonBedrockProvider.profile` に `bedrock` などのプロファイル名を入力します。プロファイルにリージョンが設定されていない場合は、`amazonBedrockProvider.region` も設定します。
4. Chat のモデル選択を開き、Amazon Bedrock のモデルを選択して会話を開始します。

## AWS 権限

| 権限 | 用途 | 必須 |
| --- | --- | --- |
| `bedrock:ListInferenceProfiles` | 呼び出せるモデルの一覧を取得 | 必須 |
| `bedrock:InvokeModelWithResponseStream` | モデルとストリーミングで会話 | 必須 |
| `bedrock:ListFoundationModels` | 画像対応の有無など、モデルの機能を取得 | 推奨 |

`bedrock:ListFoundationModels` がなくても会話はできますが、次の違いがあります。

- **画像**：モデルごとに、利用可能な最初の情報源を採用します。extension に組み込まれた画像の実測結果、次に `bedrock:ListFoundationModels` が返す `inputModalities`。どちらも情報がない場合、そのモデルは画像の添付を許可します。モデルが画像に対応していない場合は、送信後にエラーが表示されます。画像非対応と判断されたモデルには画像が送信されず、extension が代わりにテキストの注記を送ります。Agent の tool が返す画像（スクリーンショットなど）も同じ規則に従います。
- **モデル一覧**：ID が `us.` や `global.` などのプレフィックスで始まるモデルのみ表示されます。モデル ID で直接呼び出すしかないモデル（例：`openai.gpt-oss-20b-1:0`）は表示されません。
- **Model Visibility ですべてのプロバイダーを表示する場合**：画像生成や embedding など、会話できないモデルも選択肢に表示されます。

既定の Anthropic と OpenAI のみを選択した状態では、主な違いは画像の扱いだけです。

一部のサードパーティ Marketplace モデルでは、`aws-marketplace:ViewSubscriptions` と `aws-marketplace:Subscribe` に加え、そのモデルのサブスクリプションが必要です。resource ARN と条件は、利用するモデル、リージョン、組織のポリシーに合わせて AWS 管理者が設定してください。

モデル一覧の権限を確認するには、ご自身のプロファイルとリージョンを指定して次のコマンドを実行します。これらのコマンドはモデルを呼び出さず、料金も発生しません。

```powershell
aws bedrock list-inference-profiles --profile <profile> --region <region>
aws bedrock list-foundation-models --profile <profile> --region <region>
```

1 つ目のコマンドが失敗する場合、モデル一覧を読み込めません。2 つ目のコマンドだけが失敗する場合は、上記の違いはありますが会話はできます。これらのコマンドでは `bedrock:InvokeModelWithResponseStream` を確認できません。この権限を確認するには、Chat でメッセージを送信してください。

## 設定

### コマンドパレットで操作する（推奨）

`Ctrl+Shift+P`（macOS：`Cmd+Shift+P`）でコマンドパレットを開き、`Bedrock` と入力して以下のコマンドを探します。通常の操作では JSON の編集やモデル ID の確認は不要です。下の JSON 例は詳細設定用です。

**Model Visibility：表示するモデルを選ぶ**

1. **Chat Model Provider for Amazon Bedrock: モデル表示フィルターを設定** を実行します。
2. **すべてのプロバイダー** を選ぶか、**プロバイダーを選択** を選び、表示したいプロバイダーにチェックを入れて Enter を押します。何も選択しない場合、モデルは表示されません。
3. 案内に従って Claude、GPT、Grok の最低バージョン（例：`4.6`、`6`）を設定します。空欄で Enter を押すと下限なしになります。選択したプロバイダーに対応するシリーズだけを尋ねます。すべてのプロバイダーを選ぶと、3 つのシリーズを尋ねます。
4. 設定内容を確認して **保存** を選び、Chat のモデル選択を開いて結果を確認します。途中で Esc を押してキャンセルした場合、変更は保存されません。

**Model Presets：thinking effort を固定したプリセットを作る**

プリセットは主に、Agent や sub-agent を自動で呼び出すワークフロー向けです。モデルは選択できても thinking effort を別途指定できない場合、同じベースモデルに異なる思考レベルのプリセットを作成することで、ユーザーやタスクを割り当てる Agent が難易度に応じて選択できます。例えば、通常のタスクには `medium`、複雑な推論には `max` のプリセットを使い、実行のたびに元のモデルの thinking 設定を手動で変更する必要がなくなります。どのプリセットを使うかはユーザーまたは呼び出し元が決定します。extension が難易度を自動判定したりプリセットを切り替えたりすることはなく、effort はモデルが対応する範囲に従います。

1. Chat のモデル選択を一度開いて、現在利用可能なモデル一覧を読み込みます。
2. `Ctrl+Shift+P`（macOS：`Cmd+Shift+P`）で **Chat Model Provider for Amazon Bedrock: モデルプリセットを管理** を実行し、**プリセットを追加** を選びます。
3. 表示名からベースモデルを選び、その項目のルート（`Geo`、`Global`、`In-Region`）を確認します。thinking を設定できるモデルだけが表示され、モデル ID の入力は不要です。
4. thinking effort を選び、自動生成されたプリセット名を確認して **保存** を選びます。モデル ID、UUID、固定ルートは設定に自動で書き込まれます。Chat のモデル選択を開き直すと新しいプリセットを選択でき、元のモデルも引き続き利用できます。
5. 後から編集するには **モデルプリセットを管理** を再実行して既存のプリセットを選びます。**thinking effort を変更** で新しい effort を選んで保存するか、**プリセットを削除** で削除を確認します。キャンセルした場合、変更は保存されません。

プリセットのメニューが編集するのは User 設定のみです。ワークスペースで上書きされている場合は、直接変更せずワークスペース設定の JSON を開くよう案内します。追加時にモデルがない場合は、一覧が読み込まれていること、表示フィルターで対象モデルが許可されていること、thinking の設定に対応していることを確認してください。

### 設定と JSON の例

- **Model Visibility**：**モデル表示フィルターを設定** コマンドを使うか、設定 JSON で `amazonBedrockProvider.modelVisibility` を編集します。既定では Anthropic と OpenAI を選択し、バージョンの下限はありません。プロバイダーのグループには、Anthropic（Claude）、OpenAI（GPT、GPT-OSS、GPT-OSS Safeguard）、xAI（Grok）、NVIDIA（Nemotron）などのモデルシリーズが表示されます。`all` モードでは将来追加されるプロバイダーも含み、`selected` モードで `providers` が空配列の場合はプロバイダーを何も選択しません。メニューで最低バージョンを尋ねるのは、選択したプロバイダーの分だけです。保存時に、選択していないプロバイダーに設定済みの下限を削除します。モデルは引き続き Bedrock と Chat の既存の条件を満たす必要があります。

  バージョン 2.0.0 で従来の `amazonBedrockProvider.modelFilter` を削除しました。以前 `all` を設定していた場合、すべてのプロバイダーを表示し続けるには `amazonBedrockProvider.modelVisibility` を `{"mode":"all","providers":[]}` に設定してください。それ以外の場合は、既定で Anthropic と OpenAI をバージョン制限なしで表示します。

  省略可能な `minimumVersions` は、Claude、通常の GPT、Grok に指定バージョンを含む下限を設定します。GPT の下限を設定すると、GPT-OSS と Safeguard のモデルも非表示になります。モデルのバージョン形式を判読できない場合は表示を維持し「バージョン不明」と示します。そのため、最低バージョンを設定しても、一覧のすべてのモデルがその下限を満たすとは限りません。例：

  ```json
  {
    "amazonBedrockProvider.modelVisibility": {
      "mode": "selected",
      "providers": ["anthropic", "openai", "xai"],
      "minimumVersions": {
        "claude": "4.6",
        "gpt": "6",
        "grok": "4.7"
      }
    }
  }
  ```

- **Model Presets**：**モデルプリセットを管理** コマンドで、現在一覧にある thinking 対応モデルとルートからプリセットを追加したり、effort を変更したり、削除したり、設定 JSON を開いたりできます。元のモデル設定は変更されません。メニューと JSON は `amazonBedrockProvider.modelPresets` を共有します。各項目には `id`、foundation model の `modelId`、固定ルート（`Geo`、`Global`、`In-Region`）、`effort`（`default`、`off`、`low`、`medium`、`high`、`xhigh`、`max`）を指定します。メニューで新規作成すると UUID が生成され、Chat の表示名はベースモデル名、effort、ルートから自動生成されます。表示名は保存も編集もできません。

  ```json
  {
    "amazonBedrockProvider.modelPresets": [
      {
        "id": "f603514d-c89f-4b7e-9c11-9255b4658467",
        "modelId": "openai.gpt-6-luna",
        "route": "Geo",
        "effort": "medium"
      },
      {
        "id": "31e8bb3c-40b6-4b0d-9163-1772b145941e",
        "modelId": "openai.gpt-6-luna",
        "route": "Geo",
        "effort": "max"
      }
    ]
  }
  ```

  未設定または空配列はプリセットなしを意味します。ワークスペース設定は User 配列全体を置き換えます。管理コマンドが編集するのは User 設定のみです。ワークスペースで上書きされている場合は、ワークスペースの設定 JSON を開くよう案内します。重複した `id`、または `modelId`、route、effort がすべて同一の項目は拒否されます。プリセットは、保存した route と同じ route でベースモデルが現在利用可能で、モデル表示フィルターも通過する場合にのみ表示されます。推論範囲を変更しても、プリセットの route は切り替わりません。ベースモデルまたは route が一時的に利用できない場合、プリセットは非表示になりますが設定は保持され、再び利用可能になると表示されます。

  プリセットは常に保存した effort を使用し、ベースモデルの thinking effort 設定や **すべてリセット** の影響を受けません。未対応の effort は既存のリクエスト処理に従って調整されるか Bedrock に拒否されます。プリセットを作成しても、Bedrock がその effort を受け付けるとは限りません。

- **Inference Scope**：`geo` は地理的推論プロファイルを使用し、グローバルプロファイルしかないモデルは表示されません。`global` はグローバルプロファイルを優先し、世界中の AWS リージョンにリクエストがルーティングされる場合があります。グローバルプロファイルがないモデルは地理的プロファイルを使用します。
- **Usage Reset Day／Hour**：月次リセットの日（1～31）と UTC 時刻（0～23）を設定します。その月に指定日がない場合は月末にリセットします。スケジュールを変更しても使用量はすぐに消去されず、新しいスケジュールの次回リセット時に消去されます。
- **Custom Pricing**：モデル ID ごとに、100 万 token あたりの米ドル価格を設定します。独自価格はダウンロードした価格表より優先されます。`cacheRead` と `cacheWrite` は省略可能なプロンプトキャッシュの価格です。省略した場合、プロンプトキャッシュを読み書きしたリクエストの費用は推定しません。例：

  ```json
  {
    "openai.gpt-6-astra": {
      "input": 5,
      "output": 20
    }
  }
  ```

- **Proxy URL**：任意の `amazonBedrockProvider.proxyUrl`（machine scope）に `http://` または `https://` のプロキシ URL を設定できます。この extension のみが Amazon Bedrock リクエストと AWS 公開価格表／モデルカードのダウンロードに使用します。`HTTP_PROXY` や `HTTPS_PROXY` の環境変数は読み取らず、URL への認証情報の埋め込みにも対応していません。

## 使用量と費用

Bedrock が返す入力／出力 token 数を AWS プロファイル、リージョン、モデル、推論 route ごとに、Default Profile の VS Code extension `globalStorage` ディレクトリ内の共有使用量ファイルへ累計します。同じ共有ローカルストレージにアクセスできる Host の使用量のみが集計され、AWS プロファイル別の内訳は維持されます。リージョンが記録されていない従来のデータも引き続き読み込め、現在のリージョンの価格表で推定します。各リクエストの Bedrock 入力／出力数は、Chat Session Info／コンテキストウィンドウ情報のために VS Code へ別途報告します。これは今期の累計とは別で、Copilot のクレジット合計には影響しません。スケジュールされたリセット時刻になると、ステータスバーと開いている使用量パネルが自動更新されます。同じローカルパスにアクセスできる Host は同じ JSON 使用量ファイルを使用します。Node 組み込みの SQLite は書き込みロックの調整にのみ使われ、使用量は保存しません。共有できるローカルパスがない場合、ロックがタイムアウトした場合、または保存先を利用できない場合、その使用量記録はスキップされます。VS Code Profile には保存されず、後から記録するために保留もされないため、推定値が実際より低くなることがあります。その記録をスキップしても既存の使用量は削除または移動されず、スケジュールまたは手動のリセットも通常どおり行われます。Chat の応答、Session Info の token 報告、AWS の請求には影響しません。既存の一度限りの VS Code `globalState` からの旧使用量移行は引き続き行われますが、新たにスキップされた記録は移行されません。費用は推定値で、AWS の請求額ではありません。実際の料金は AWS の請求書で確認してください。**価格を更新** を選択すると、現在のリージョンに加えて今期の使用量に記録された他のリージョンの AWS 公開価格表と、AWS モデルカードの価格表をダウンロードし、同じ Default Profile の `globalStorage` ディレクトリにある別々の共有 JSON ファイル（リージョン別の `shared-prices.json` と `shared-model-cards.json`）へそれぞれの独立した SQLite 書き込みロックを使って保存します。いずれかの VS Code Profile で更新すると、同じローカルパスを共有する他のウィンドウも即座に更新されます。共有できるローカルパスがない場合、ロックがタイムアウトした場合、または書き込みに失敗した場合はエラーを報告し、各 Profile の `globalState` へフォールバック保存しません。従来の `globalState` にある価格表とモデルカードキャッシュは一度限り移行され、共有領域の既存データは上書きしません。単価は独自価格、該当リージョンの公開価格表、モデルカードの順に取得するため、公開価格表にない GPT モデルも費用を推定できます。モデルカードの価格を使った費用には **モデルカード** と表示されます。いずれにも価格がないモデルは **価格データなし** と表示されます。

プリセットのリクエストはベースモデルと route に記録され、その route の元モデルの使用量と一緒に集計・価格計算されます。選択した effort によって Bedrock が返す token 数は変わる場合がありますが、別の価格体系は追加されず、費用の推定方法も変わりません。

一部の GPT モデルでは、1 回のリクエストの入力が 272K token を超えると、リクエスト全体にロングコンテキスト価格が適用されます（各モデルカードの記載による）。Claude Haiku 5.5 も 100K token を超えると同様です（Anthropic の価格ページの記載による。AWS のモデルカードには境界値の記載がありません）。extension はリクエストを記録するたびに、キャッシュの読み取りと書き込みも入力に含めて判定し、超えたリクエストはロングコンテキストの単価で計算します。このバージョンより前に記録された使用量は通常の単価で計算します。独自価格にはロングコンテキストの区分がないため、ロングコンテキストのリクエストがあり独自価格しかないモデルは **ロングコンテキスト価格なし** と表示されます。

[AWS ドキュメント](https://docs.aws.amazon.com/bedrock/latest/userguide/prompt-caching.html)で `system`、`messages`、`tools` のプロンプトキャッシュに対応とされている Claude モデルでは、tool 定義、システムプロンプト、最新メッセージの末尾に cache point を追加します。内蔵リストに未登録の新規モデルも、AWS の公開モデルカードとプロンプトキャッシュ一覧が更新されると（または **価格を更新** で手動再取得すると）、公開済みのプロンプトキャッシュとモデルカードに明記された Claude adaptive thinking 対応を自動で適用できます。GPT などほかのモデルも、モデル側でキャッシュの読み取りや書き込みを報告する場合があります。使用量パネルの **入力トークン** は **入力**（キャッシュなし）、**キャッシュ読み取り**、**キャッシュ書き込み** の 3 列に分かれ、足すと入力の合計になります。ステータスバーにはその合計を表示します。キャッシュの読み取りと書き込みは別の単価で計算します。キャッシュ単価は公開価格表またはモデルカードから取得します（GPT のキャッシュ書き込みは 30 分の単価）。以前のバージョンで価格をダウンロードした場合は、もう一度 **価格を更新** を選択してください。キャッシュ token があるのにキャッシュ単価がないモデルは、費用に **キャッシュ価格なし** と表示され、合計には含まれません。

ステータスバーには今期の入力／出力 token 数が表示されます。token 数を選択すると使用量パネルが開き、価格の更新、独自価格設定の表示、使用量のリセットができます。

## セキュリティとプライバシー

### データの取り扱いとネットワーク通信

この extension は使用状況、診断ログ、分析データを作者に送信しません。使用量は VS Code にローカル保存され、診断ログはローカルで確認して問題の調査に利用できます。Chat の内容は下記のとおり Amazon Bedrock に送信されます。extension が行うネットワークリクエストは次のとおりです。

1. AWS プロファイルを通じた、選択したリージョンの Amazon Bedrock への接続（モデル一覧の読み込みとストリーミング Chat）。この拡張機能は SDK 既定の Bedrock HTTPS エンドポイントを使用し、AWS 設定ファイルや環境変数による Bedrock エンドポイントの上書きを無視します。
2. **価格を更新** を選択したときの、AWS 公開価格ファイルへの HTTPS GET リクエスト。リクエストにアカウント情報や AWS 認証情報は含まれません。
3. AWS 公開ドキュメント（`docs.aws.amazon.com`）のモデルカードページとプロンプトキャッシュ対応表への HTTPS GET リクエスト。コンテキストウィンドウ、最大出力 token 数、価格、モデルカードに明記された Claude adaptive thinking 対応、Converse プロンプトキャッシュ対応を読み取ります。モデル一覧に内蔵リストにないモデルが含まれる場合はバックグラウンドで読み取り（7 日間キャッシュ）、**価格を更新** を選択したときはすべてのページを読み直します。リクエストにアカウント情報や AWS 認証情報は含まれません。

公開データのダウンロードでは、元の HTTPS オリジン内のリダイレクトのみをたどります。サイズの上限は展開前と展開後の両方に適用され、価格ファイルは 64 MiB、モデルカードと索引はそれぞれ 8 MiB です。

`amazonBedrockProvider.proxyUrl` を設定した場合、この extension のみが上記リクエストでその `http://` または `https://` プロキシを使用し、`HTTP_PROXY` と `HTTPS_PROXY` の環境変数は読み取りません。プロキシ URL への認証情報の埋め込みには対応していません。HTTPS プロキシと接続先の両方で、TLS 証明書が信頼される必要があります。Node.js 環境で証明書検証を無効にしても、この extension が TLS 検証を省略することはありません。

サインインボタンを選択すると、extension はローカルで AWS CLI の `aws sso login` を起動し、AWS CLI がブラウザーを開いてサインインを完了させます（アカウントの選択やアクセスの承認など）。バックグラウンドで自動的にサインインすることはありません。

VS Code 自体が送信する使用状況や診断データは、VS Code の `telemetry.telemetryLevel` 設定に従います。この extension では制御しません。

### AWS 認証情報

- Bedrock リクエストは、指定した AWS 名前付きプロファイルを使用して SigV4 で署名します。`AWS_BEARER_TOKEN_BEDROCK` を含む API キーや、アクセスキーの直接入力には対応していません。
- 選択したプロファイルが `credential_process` を使用する場合、AWS SDK はモデル一覧の読み込み時に、**サインイン** の選択を待たずに設定済みのローカルコマンドを実行することがあります。設定と認証コマンドを信頼できるプロファイルを選択してください。
- 認証情報はリクエストごとに AWS SDK がプロファイルを通じて取得します。この extension は access key、secret key、session token、SSO token を VS Code 設定、`globalState`、ログに保存しません。
- SSO サインインは AWS CLI が処理します。AWS SDK はプロファイルを解決するために `~/.aws/config` と `~/.aws/credentials` を読み取り、SSO token の期限が近づくと、AWS CLI と同様に `~/.aws/sso/cache/` の token を更新する場合があります。この extension がほかの AWS ファイルを変更することはありません。

### 会話の内容

- Chat のメッセージ、tool の結果、添付ファイルは、ご自身の AWS アカウントの Amazon Bedrock にのみ送信され、IAM 権限、AWS の請求、AWS の規約の下で管理されます。
- AWS のドキュメントによると、モデルプロバイダーは Amazon Bedrock の顧客のプロンプトと応答にアクセスできません。詳しくは [Amazon Bedrock Data protection](https://docs.aws.amazon.com/bedrock/latest/userguide/data-protection.html) を参照してください。
- 推論範囲を `global` にすると、リクエストが世界各地の AWS リージョンにルーティングされる場合があります。データの所在地に要件がある場合は `geo` を使用してください。
- プロンプトキャッシュ対応の Claude モデルでは、後続のリクエストで再利用できるよう、Bedrock がキャッシュしたプロンプトの先頭部分を 5 分間（既定の TTL）保持します。

### ローカル保存

- Default Profile の extension `globalStorage` ディレクトリ内の共有 JSON ファイルに、使用量（`shared-usage.json`：プロファイル名、model ID、token 数、リクエスト数）、ダウンロードしたリージョン別価格表（`shared-prices.json`）、AWS モデルカードから読み取った token 上限と価格のキャッシュ（`shared-model-cards.json`）を保存します。同じ共有ローカルストレージにアクセスできる Host がこれらのファイルを共有し、使用量の合計は AWS プロファイル別に維持されます。**価格を更新** を選択すると価格表とモデルカードキャッシュが更新され、価格の更新やスケジュールされたリセット時にはステータスバーと開いている使用量パネルが自動更新されます。
- VS Code `globalState` にはモデルごとの thinking 設定を保存します。これらはほかのデバイスに同期されず、**thinking effort を設定** コマンドで Default に戻せます。（以前のバージョンで `globalState` に保存されていた使用量、価格表、モデルカードキャッシュは、共有領域の既存データを上書きせずに共有ファイルへ一度限り移行されます。）
- Chat の内容をローカル保存やログに書き込むことはありません。

### ログ

- **ログを表示** で確認できるログに記録されるのは、プロファイル名、リージョン、model ID、メッセージ数、tool 名、エラーコードなどの診断情報のみで、Chat の内容は記録しません。エラーメッセージ中の AWS principal ARN とメールアドレスは伏せ字にします。
- 拡張機能は、URL のパラメーター、Start URL 内の組織名、メールアドレス、デバイス認証用のワンタイムコードを伏せてから、AWS CLI のサインイン出力を記録します。ログを共有する前に、個人情報が含まれていないか確認してください。サインイン時にブラウザーが開かない場合は、ターミナルで `aws sso login --profile <profile>` を実行してください。

### オープンソース

ソースコードは MIT ライセンスで [GitHub](https://github.com/omoshiRoyQ/chat-model-provider-for-amazon-bedrock) に公開しており、ご自身で確認やビルドができます。セキュリティ上の問題は、リポジトリの GitHub Security ページから非公開で報告してください。公開 issue に AWS 認証情報やログを貼らないでください。

## トラブルシューティング

- **AWS リージョンが設定されていません**：VS Code 設定の `amazonBedrockProvider.region`、または AWS プロファイルにリージョンを設定してください。
- **モデル一覧の権限が不足している**：管理者に `bedrock:ListInferenceProfiles` の付与を依頼してください。
- **モデル呼び出しが拒否される**：プロファイルに `bedrock:InvokeModelWithResponseStream` があり、モデルが選択したリージョンと推論範囲で利用可能か確認してください。Marketplace モデルではサブスクリプション権限も必要な場合があります。
- **SSO のサインイン期限が切れた**：Bedrock のサインインボタンを選択するか、`aws sso login --profile <profile>` を実行してから、失敗した Chat リクエストを再送してください。
- **設定したネットワーク経路が使用されない**：`amazonBedrockProvider.proxyUrl` が、認証情報を埋め込んでいない `http://` または `https://` URL であることを確認してください。この extension は `HTTP_PROXY` と `HTTPS_PROXY` を読み取りません。
- **詳細な診断情報**：コマンドパレットから **ログを表示** を実行してください。ログを共有する前に個人情報と検証情報を伏せてください。

## VSIX の生成

`pnpm run package` は、拡張機能のパッケージ化とパッケージ内容の一覧表示を実行します。パッケージ化時には `vscode:prepublish` が自動実行され、型チェック、ライセンスとローカライズのチェック、本番ビルド、すべての単体テストを行います。各前提処理は一度だけ実行され、失敗すると後続の処理は停止します。VSIX は `.tmp/chat-model-provider-for-amazon-bedrock-<version>.vsix` に生成されます。

`pnpm run verify` は VSIX を生成せずに全体をチェックします。`pnpm run package` の前に `verify` を重複実行する必要はありません。セキュリティレビュー、リリース監査、インストールした VSIX の検証は別途必要です。これらのスクリプトはインストールや公開、Bedrock モデルの呼び出しを行いません。失敗時は、以前の VSIX を今回の生成物と取り違えないでください。

## ライセンス

本プロジェクトは MIT ライセンスです。詳しくは [LICENSE](LICENSE) を参照してください。同梱する依存パッケージのライセンスと著作権表示は [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md) を参照してください。

本プロジェクトは作者が一人でメンテナンスしており、外部の pull request は受け付けていません。issue の報告や MIT ライセンスに基づく fork は歓迎しますが、本プロジェクトを出典として明記し、必要な著作権表示とライセンス表示を残してください。

Amazon Bedrock および AWS は Amazon.com, Inc. またはその関連会社の商標です。本プロジェクトは独立したものであり、Amazon.com, Inc. または AWS との提携関係はなく、承認や後援も受けていません。