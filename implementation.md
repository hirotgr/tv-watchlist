# 実装説明

この Chrome Extension は、TradingView のネイティブ Watchlist UI を別 popup window に表示するための Manifest V3 拡張です。独自の Watchlist UI を再実装するのではなく、TradingView の実ページを popup window 内で開き、DOM と CSS を調整して Watchlist 部分だけが見えるようにしています。

## 全体構成

- `manifest.json`
  - Manifest V3 の定義ファイルです。
  - service worker として `background.js` を登録します。
  - option page として `options.html` を登録します。
  - TradingView ページへ `content.js` と `styles.css` を注入するため、`scripting` と `https://www.tradingview.com/*` の host permission を使用します。
  - Watchlist ボタンが通常の DOM click を無視する場合の fallback として、`debugger` permission を使用します。

- `background.js`
  - Extension アイコンのクリックを受け取り、TradingView の popup window を作成します。
  - popup tab の管理、CSS/JS 注入、popup 横幅固定、CDP fallback クリックを担当します。

- `content.js`
  - TradingView ページ内で実行されます。
  - Watchlist を開き、Watchlist DOM が ready になるまで待機します。
  - Watchlist が表示されたら、ページ全体を crop して Watchlist だけが popup viewport に見えるようにします。
  - TradingView の再描画に備えて `MutationObserver` と `resize` で layout を再適用します。

- `styles.css`
  - `body.tvwl-popup` が付いた popup tab にだけ Watchlist-only 表示用 CSS を適用します。
  - 右ツールバーや Watchlist 以外の widget を非表示にします。

- `options.js`
  - popup window の固定横幅と初期縦幅を `chrome.storage.local` に保存します。
  - 横幅のデフォルトは `360px`、許容範囲は `240px` から `800px` です。
  - 縦幅のデフォルトは `900px`、許容範囲は `400px` から `1400px` です。

## 起動フロー

1. ユーザーが Extension アイコンをクリックします。
2. `background.js` が `chrome.windows.create()` で popup window を作成します。
3. popup window は常に `https://www.tradingview.com/chart/` を開きます。
4. TradingView 側が実チャート URL へリダイレクトします。
5. `background.js` は作成した tab ID を `chrome.storage.session` に保存します。
6. popup tab が TradingView URL を読み込むたびに、`styles.css` と `content.js` を注入します。
7. `content.js` が Watchlist を開き、Watchlist DOM の表示準備が完了したら layout を crop します。
8. `content.js` が `TVWL_CROP_READY` message を送ります。
9. `background.js` が popup window を option 設定の横幅へ縮小し、以降は横幅を固定します。

元のブラウザタブには CSS や JS は注入されません。注入対象は Extension が作成して `chrome.storage.session` に登録した popup tab だけです。

## popup window の幅制御

TradingView は狭い viewport では右ペインや Watchlist DOM を描画しない場合があります。そのため popup は最初から設定幅で開かず、まず `STAGING_WINDOW_WIDTH = 1300` の広い幅で開きます。

Watchlist が ready になり crop が完了すると、`content.js` が `TVWL_CROP_READY` を送信します。`background.js` はこの message を受けて、保存済みの `popupWidth` へ window 幅を縮小します。

その後、`chrome.windows.onBoundsChanged` で popup の横幅変更を監視し、ユーザーが横幅を変更した場合は設定値へ戻します。縦幅は起動時と reload staging 時に設定値を使いますが、固定していないため、起動後はユーザーが自由に変更できます。

## Watchlist の表示判定

`content.js` は以下の selector を使って Watchlist を検出します。

- Watchlist root:
  - `[data-test-id-widget-type="watchlist"]`
  - `.widgetbar-widget-watchlist`
- Watchlist button:
  - `button[aria-label="Watchlist, details, and news"]`
- Watchlist list:
  - `[data-name="symbol-list-wrap"]`
  - `[data-name="tree"]`
  - `[data-symbol-full]`

Watchlist root が存在するだけでは ready とは判定しません。空のコンテナを誤判定すると、黒画面や誤 crop の原因になるためです。

ready 条件は次の通りです。

- Watchlist root が十分な幅と高さを持つ
- `[data-symbol-full]` の行が 1 件以上ある、または list/tree の高さが十分にある
- chart page の layout root である `.js-rootresizer__contents` が存在する
- crop 位置が右ペインとして妥当な `cropLeft` を持つ

## Watchlist を開く処理

TradingView は前回右ペインで開いていた widget を記憶します。前回 Watchlist を開いていた場合、チャートロード時点で Watchlist DOM が描画されるため、Extension はそのまま crop 処理へ進めます。

前回 Watchlist が閉じていた場合、`content.js` は Watchlist ボタンに対して以下の DOM event を送信します。

- `pointerdown`
- `mousedown`
- `pointerup`
- `mouseup`
- `click`
- `button.click()`

ただし TradingView 側が synthetic click を無視する場合があります。そのため、一定回数 DOM click を試しても Watchlist が ready にならない場合は、CDP fallback を使います。

## CDP fallback

CDP fallback は `chrome.debugger` API を使って、Watchlist ボタンの座標に実入力に近い mouse event を送る処理です。

処理の流れは次の通りです。

1. `content.js` が Watchlist ボタンの `getBoundingClientRect()` を取得します。
2. ボタン中央の viewport CSS pixel 座標を `TVWL_CLICK_WATCHLIST_BUTTON` message として `background.js` へ送ります。
3. `background.js` は sender tab が管理中 popup tab か確認します。
4. 対象 tab URL が `https://www.tradingview.com/*` であることを確認します。
5. popup window を focus し、対象 tab を active にします。
6. `chrome.debugger.attach({ tabId }, "1.3")` で対象 tab に attach します。
7. `Input.dispatchMouseEvent` で `mouseMoved`、`mousePressed`、`mouseReleased` を同じ座標へ送信します。
8. 最後に `chrome.debugger.detach()` します。

同じ tab に対する CDP click は `1500ms` の cooldown を持ち、過剰な連打を避けています。CDP click が失敗しても即座に失敗扱いにはせず、既存の 45 秒 timeout までは retry します。

この fallback のため、Chrome は「この拡張機能がブラウザをデバッグしています」という通知を表示する場合があります。

## crop の仕組み

この Extension は Watchlist DOM を別 document に移動していません。TradingView のチャートページ全体は popup 内で通常通り読み込まれます。その上で、チャートページの layout root を左へずらし、Watchlist だけが viewport に入るようにしています。

基準になる要素は `.js-rootresizer__contents` です。Watchlist や右ペインの `getBoundingClientRect()` を測定し、Watchlist 左端が popup viewport の左端に来るように `left: -cropLeft` を適用します。

主な layout 調整は次の通りです。

- `html` / `body`
  - `100vw x 100vh`
  - `overflow: hidden`
- `.js-rootresizer__contents`
  - `position: fixed`
  - `left: -cropLeft`
  - `top: -cropTop`
- Watchlist root
  - viewport 幅以上へ拡張
  - `height: 100vh`
- Watchlist body / list / tree
  - viewport 幅へ拡張
  - list/tree は縦スクロール可能
- `[data-name="right-toolbar"]`
  - `display: none`
  - 右ツールバーの予約幅を消し、Watchlist の表示領域を広げる
- Watchlist 以外の `.widgetbar-widget`
  - `display: none`

TradingView は DOM を再描画するため、`MutationObserver` と `resize` event で `applyLayout()` を再実行します。

## 右端余白対策

TradingView の右ツールバーは非表示にしても、`visibility: hidden` だけでは幅を占有します。このため、以前は popup 幅 `360px` に対して Watchlist は約 `319px` しか使えず、右端に約 `40px` の空きが残っていました。

現在は以下の対策を行っています。

- `[data-name="right-toolbar"]` を `display: none` にする
- `watchlistWidth` を `window.innerWidth` 以上に補正する
- Watchlist root、body、list、tree、pages content を同じ幅に揃える
- crop state cache に保存された viewport 幅・高さが現在値と一致しない場合は再計算する

これにより popup window の横幅いっぱいに Watchlist を表示できます。

## storage の使い分け

- `chrome.storage.local`
  - ユーザー設定を保存します。
  - 現在は `popupWidth` と `popupHeight` を保存します。

- `chrome.storage.session`
  - Extension が作成した popup tab の管理に使用します。
  - tab ID ごとに `windowId`、`fixedWidth`、`fixedHeight`、`lockWidth` を保存します。
  - ブラウザセッション内だけで必要な管理情報なので、永続化はしていません。

## option page

`options.html` / `options.js` は popup window の横幅設定と初期縦幅設定を提供します。

- 横幅デフォルト: `360px`
- 横幅最小/最大: `240px` / `800px`
- 縦幅デフォルト: `900px`
- 縦幅最小/最大: `400px` / `1400px`

保存時は `normalizeDimension()` で数値化、丸め、範囲 clamp を行います。`background.js` 側でも同じ範囲で再正規化し、不正値が保存されていても安全に扱います。

## 失敗時の挙動

Watchlist が 45 秒以内に ready にならない場合、`content.js` は全面 overlay ではなく、右下に小さな失敗バナーを表示します。この状態でもページ全体は残るため、ユーザーが手動で Watchlist を開くことができます。

手動で Watchlist が開かれると、`watchForManualWatchlistOpen()` の `MutationObserver` が検出し、通常の crop 処理に復帰します。

## 制約と注意点

- TradingView の内部 DOM に依存しています。
  - `data-name`
  - `data-test-id-widget-type`
  - `.js-rootresizer__contents`
  - `.widgetbar-widget-watchlist`
  - `aria-label`
- TradingView 側の DOM 変更により selector や layout 計算の修正が必要になる可能性があります。
- popup 内では TradingView ページ全体を読み込むため、リソース使用量は TradingView のタブをもう 1 つ開く場合と同程度です。
- `debugger` permission を使用するため、Chrome がデバッグ通知を表示する場合があります。
- Watchlist UI 自体は TradingView の実 UI なので、銘柄リスト、価格更新、Add symbol、Settings などの挙動は TradingView 側に依存します。

## 確認方法

静的確認:

```sh
node --check background.js
node --check content.js
node --check options.js
node -e 'JSON.parse(require("fs").readFileSync("manifest.json", "utf8")); console.log("manifest ok")'
```

実機確認:

1. `chrome://extensions/` で Developer mode を有効にします。
2. `Load unpacked` でこのディレクトリを読み込みます。
3. 任意のページで Extension アイコンをクリックします。
4. popup が `https://www.tradingview.com/chart/` を開き、チャートページへリダイレクトすることを確認します。
5. Watchlist が表示され、popup 横幅が設定値へ縮小し、初期縦幅に設定値が使われることを確認します。
6. TradingView で前回 Watchlist を閉じていた状態でも、CDP fallback により Watchlist が開くことを確認します。
7. popup の右端に不要な余白が残らず、Watchlist が横幅いっぱいに表示されることを確認します。
