# 独立確認

- `node build.mjs`、`node --test tests/model.test.mjs`。
- Node.js（グローバル WebSocket が使える版）と Chromium がある場合、`RES_BROWSER_BIN` にブラウザーの実行ファイルを指定して `node tests/browser.mjs`。配布ファイルはループバック HTTP で検証する。
- Chromium 320、390、1120 CSS pxで、等価抵抗、各枝の電圧・電流、総電力、単位を切り替えても値を保持すること、0 V、0 Ω の拒否、第3抵抗とリセット、長い値での幅、外部リクエストがないことを確認した。iOS Safari 実機は未検証。
- 6 V、100 Ω・300 Ω：直列 400 Ω、0.015 A、電圧降下 1.5 V・4.5 V。並列 75 Ω、0.08 A、枝電流 0.06 A・0.02 A。消費電力は直列 0.09 W／並列 0.48 W。差は理想直流モデル内の比較であり、実配線の安全・定格は判定しない。

参考：[OpenStax University Physics Volume 2・10.2](https://openstax.org/books/university-physics-volume-2/pages/10-2-resistors-in-series-and-parallel)。
