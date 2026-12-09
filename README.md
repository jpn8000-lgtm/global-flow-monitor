# Global Flow Monitor

世界の通貨圏間の資金の流れを、地図上を飛ぶ粒（大きさ＝金額、数＝量）で示す投資判断用モニターです。

- 公開URL: https://jpn8000-lgtm.github.io/global-flow-monitor/
- サーバー不要。`index.html` 1ファイルでブラウザだけで動きます。

## データ（すべて実データ）
- **リアルタイム**: Coinbase・Kraken・Bitstamp・bitFlyer・Upbit・Binance の BTC / ETH 約定（WebSocket）。取引通貨で国・地域に振り分け。
- **24時間推移・1時間〜1か月**: 各取引所の1時間足・日足の出来高（Coinbase, bitbank, Upbit, Kraken, Binance）。
- **米ドル換算**: Frankfurter（欧州中央銀行の参照レート）。
- **資産クラス**: Twelve Data の ETF 日足・1時間足（利用者が自分の無料APIキーを画面で入力。キーはブラウザ内にのみ保存）。
- **ニュース**: 主要経済メディア・中央銀行の RSS、Mastodon、Hacker News、GDELT。英語などの見出しは Google 翻訳で日本語化。

## 推定を含む部分
- 粒の送り元・送り先の組み合わせ（ある通貨圏の買いを、同時刻に売りが多い通貨圏へ割り当て）。
- 買い／売りの内訳（Binance 以外はローソク足からの推定）。
- 資産クラスの資金流出入（チャイキン・マネーフロー方式）。

投資判断の前に、必ず一次情報を確認してください。
