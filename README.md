
![](./screenshots/tradingview-watchlist-popup.png)

# 警告/Warning

### 日本語/Japanese

* この Chrome Extension は chrome.debugger permission を使用するため、Developer Mode での動作を前提としており、危険な機能拡張です。
* 実装については `implementation.md` を参照してください。

### English

* This Chrome Extension uses the chrome.debugger permission, so it is intended to run in Developer Mode and is a dangerous extension.
* Implementation details are provided only in Japanese and are documented in `implementation.md`.


---

# TradingView Watchlist Popup

TradingView を Google Chrome の popup window で開き、ネイティブの Watchlist パネルだけを表示します。

## インストール

1. `chrome://extensions/` を開きます。
2. Developer mode を有効にします。
3. `Load unpacked` をクリックします。
4. このディレクトリを選択します。

## 使い方

1. Chrome で任意のページを開きます。
2. 拡張機能アイコンをクリックします。
3. popup window が `https://www.tradingview.com/chart/` を開き、TradingView がチャートページへリダイレクトした後、注入されたスタイルがネイティブの Watchlist UI だけを表示するように画面をクロップします。

元のタブは変更されません。Watchlist-only 用のスタイルは、この拡張機能が作成した popup tab にだけ注入されます。

## オプション

拡張機能のオプションページで、固定する popup window の横幅と、起動時の初期縦幅を設定できます。拡張機能は Watchlist のクロップ準備が完了した後、popup の横幅を固定します。縦幅は起動時と reload 時に設定値を使いますが、その後はリサイズ可能なままです。

![](./screenshots/option-1.jpg)

![](./screenshots/optoin-2.jpg)


## 注意事項

- ローカルの Developer mode で使用することを想定しています。
- TradingView の Watchlist ボタンが DOM から生成したクリックを無視する場合に備え、この拡張機能は fallback として `debugger` 権限を使用します。
- fallback クリックの実行中、Chrome がこの拡張機能によって popup tab がデバッグされているという通知を表示する場合があります。
- TradingView は内部 DOM を随時変更します。この拡張機能は安定した属性を優先して使用しますが、将来の TradingView 更新により selector の調整が必要になる可能性があります。
- popup はまず `https://www.tradingview.com/chart/` を十分な横幅と設定済みの初期縦幅で開き、リダイレクト後に TradingView がネイティブのサイドパネルを描画できるようにします。その後、ページを Watchlist にクロップし、window を設定済みの横幅へ縮小します。
- popup は内部的には TradingView ページ全体を読み込むため、リソース使用量は TradingView のタブをもう 1 つ開く場合と同程度です。

---

# TradingView Watchlist Popup

TradingView can be opened in a Google Chrome popup window that shows only the native Watchlist panel.

## Installation

1. Open `chrome://extensions/`.
2. Enable Developer mode.
3. Click `Load unpacked`.
4. Select this directory.

## Usage

1. Open any page in Chrome.
2. Click the extension icon.
3. A popup window opens `https://www.tradingview.com/chart/`, then TradingView redirects to a chart page and the injected styles crop the view to the native Watchlist UI.

The original tab is not modified. The watchlist-only styles are injected only into popup tabs created by the extension.

## Options

Open the extension options page to set the fixed popup window width and the initial popup window height. The extension keeps the popup width fixed after the Watchlist crop is ready. The height is used when opening or reloading the popup, but remains resizable afterward.

![](./screenshots/option-1.jpg)

![](./screenshots/optoin-2.jpg)


## Notes

- This is intended for local Developer mode use.
- The extension uses the `debugger` permission as a fallback to click TradingView's Watchlist button when DOM-generated clicks are ignored.
- Chrome may show a notification that this extension is debugging the popup tab while the fallback click is running.
- TradingView changes its internal DOM over time. The extension uses stable attributes first, but future TradingView updates may require selector adjustments.
- The popup first opens `https://www.tradingview.com/chart/` with a wide staging width and the configured initial height so TradingView can render the native side panel after redirect, then crops the page to the Watchlist and narrows the window to the configured width.
- The popup still loads a full TradingView page internally, so resource usage is similar to opening another TradingView tab.
