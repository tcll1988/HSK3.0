# ライセンス（書く練習で使っているもの）

「漢字」→「書ける字」の書く練習は、次のものを使っています。

| 使っているもの | ファイル | ライセンス |
| --- | --- | --- |
| 筆画の形と書き順のデータ：[animCJK](https://github.com/parsimonhi/animCJK)（Copyright 2016-2026 FM&SH）。Arphic PL KaitiM GB / Big5 フォント（文鼎科技）と [Make Me a Hanzi](https://github.com/skishore/makemeahanzi) をもとにしています | `data/strokes/*.js` | Arphic Public License（[ARPHICPL.txt](ARPHICPL.txt)、[animCJK-COPYING.txt](animCJK-COPYING.txt)） |
| 書き順の判定と動画：[Hanzi Writer](https://github.com/chanind/hanzi-writer) 3.7.3（Copyright (c) 2014 David Chanin） | `js/vendor/hanzi-writer.min.js` | MIT License（[hanzi-writer-LICENSE.txt](hanzi-writer-LICENSE.txt)） |

## 変更したところ

`data/strokes/*.js` は animCJK のデータを変更したものです（2026-12-31）。HSK 3.0 の書写字 1,200 字だけを取り出し、日本の字形と中国の字形を一つにまとめ、項目の名前を短くしました。「兜」の書き順は『漢典』に合わせて直しました。変更後のデータも、同じ Arphic Public License のもとで、だれでも自由に複製・変更・配布できます。無保証です。

このフォルダーのファイルは、上のデータとプログラムを公開するために必要です。消さないでください。
