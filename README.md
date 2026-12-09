# Global Flow Monitor

世界の通貨圏間の資金の流れを、地図上を飛ぶ粒（大きさ＝金額、数＝量）で示す投資判断用モニターです。

- 公開URL: https://jpn8000-lgtm.github.io/global-flow-monitor/
- サーバー不要。ブラウザだけで動きます（公式統計は GitHub Actions が毎日 `data/macro.json` に取得）。

## データ（すべて実データ）
- **リアルタイム**: Coinbase・Kraken・Bitstamp・bitFlyer・Upbit・Binance の BTC / ETH 約定（WebSocket）。取引通貨で国・地域に振り分け。
- **24時間推移・1時間〜1か月**: 各取引所の1時間足・日足の出来高（Coinbase, bitbank, Upbit, Kraken, Binance）。
- **米ドル換算**: Frankfurter（欧州中央銀行の参照レート）。
- **資産クラス**: Twelve Data の ETF 日足・1時間足（利用者が自分の無料APIキーを画面で入力。キーはブラウザ内にのみ保存）。
- **資産の移り変わり**: ①暗号資産の通貨ペア別出来高（25ペア）、②財務省「対外及び対内証券売買契約等の状況（週次）」、③米財務省 TIC SLT Table 1（国別・証券別の買い越し、月次）、④ETFの資金の出入り。②③は `scripts/fetch-data.js` を `.github/workflows/update-data.yml` が毎日実行して取得。
- **国別パネル**: 地図の丸をクリックすると、為替（対ドル・前日比・1か月）、暗号資産の取引、株式ETF、米国の証券の売買（日本は財務省の週次も）を表示。
- **ニュース**: 主要経済メディア・中央銀行の RSS、Mastodon、Hacker News、GDELT。英語などの見出しは Google 翻訳で日本語化。

## 推定を含む部分
- 粒の送り元・送り先の組み合わせ（ある通貨圏の買いを、同時刻に売りが多い通貨圏へ割り当て）。
- 買い／売りの内訳（Binance 以外はローソク足からの推定）。
- 資産クラスの資金流出入（チャイキン・マネーフロー方式）と、資産クラス間の乗り換え（同じ期間の流出を流入へ按分）。

投資判断の前に、必ず一次情報を確認してください。
